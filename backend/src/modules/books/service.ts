import { Errors } from '../../core/errors.js';
import { uuidv7 } from '../../core/ids.js';
import { CacheKeys, type RedisStore } from '../../integrations/redis.js';
import { MAX_UPLOAD_SIZE_BYTES, type StorageProvider } from '../../integrations/storage.js';
import type { JobQueue } from '../../jobs/queue.js';
import type { AuthorsRepository } from '../authors/repository.js';
import type { BooksRepository } from './repository.js';
import type { BookFileKind, BookFormatType } from './types.js';

export class BooksService {
  constructor(
    private readonly booksRepo: BooksRepository,
    private readonly authorsRepo: AuthorsRepository,
    private readonly storage: StorageProvider,
    private readonly redis: RedisStore,
    private readonly queue: JobQueue,
  ) {}

  private requireAuthorId(userId: string): string {
    const author = this.authorsRepo.findByUserId(userId);
    if (!author) {
      throw Errors.forbidden('AUTHOR_PROFILE_REQUIRED', 'An author profile is required');
    }
    return author.id;
  }

  private requireOwnedBook(bookId: string, userId: string, isAdmin: boolean) {
    const book = this.booksRepo.findById(bookId);
    if (!book) throw Errors.notFound('BOOK_NOT_FOUND', 'Book not found');
    if (isAdmin) return book;
    const authorId = this.requireAuthorId(userId);
    if (book.author_id !== authorId) {
      throw Errors.forbidden('BOOK_OWNERSHIP_DENIED', 'You can only manage your own books');
    }
    return book;
  }

  private async invalidateCatalogue(bookId?: string): Promise<void> {
    await this.redis.delByPrefix(CacheKeys.catalogPrefix);
    if (bookId) {
      await this.queue.enqueue('catalogue:reindex', { bookId });
    }
  }

  listMyBooks(userId: string) {
    const authorId = this.requireAuthorId(userId);
    return this.booksRepo.listByAuthor(authorId).map((book) => ({
      ...book,
      formats: this.booksRepo.listFormats(book.id),
    }));
  }

  async createBook(
    userId: string,
    input: {
      title: string;
      slug: string;
      categoryId: string;
      year: number;
      pages: number;
      edition?: string | null;
      note: string;
      coverUrl?: string | null;
      spineColour: string;
      endpaperColour: string;
      accentColour?: string | null;
    },
  ) {
    const authorId = this.requireAuthorId(userId);
    if (!this.booksRepo.categoryExists(input.categoryId)) {
      throw Errors.validation('Invalid categoryId', { categoryId: ['Category not found'] });
    }
    if (this.booksRepo.findBySlug(input.slug)) {
      throw Errors.conflict('BOOK_SLUG_EXISTS', 'A book with this slug already exists');
    }
    const created = this.booksRepo.create({
      id: uuidv7(),
      authorId,
      categoryId: input.categoryId,
      title: input.title,
      slug: input.slug,
      year: input.year,
      pages: input.pages,
      edition: input.edition ?? null,
      note: input.note,
      coverUrl: input.coverUrl ?? null,
      spineColour: input.spineColour,
      endpaperColour: input.endpaperColour,
      accentColour: input.accentColour ?? null,
    });
    return { book: created };
  }

  async updateBook(
    userId: string,
    isAdmin: boolean,
    bookId: string,
    patch: Partial<{
      title: string;
      slug: string;
      categoryId: string;
      year: number;
      pages: number;
      edition: string | null;
      note: string;
      coverUrl: string | null;
      spineColour: string;
      endpaperColour: string;
      accentColour: string | null;
    }>,
  ) {
    const book = this.requireOwnedBook(bookId, userId, isAdmin);
    if (patch.categoryId && !this.booksRepo.categoryExists(patch.categoryId)) {
      throw Errors.validation('Invalid categoryId', { categoryId: ['Category not found'] });
    }
    if (patch.slug && patch.slug !== book.slug && this.booksRepo.findBySlug(patch.slug)) {
      throw Errors.conflict('BOOK_SLUG_EXISTS', 'Slug already taken');
    }
    const updated = this.booksRepo.update(book.id, patch);
    await this.invalidateCatalogue(updated.id);
    return { book: updated };
  }

  async deleteDraftBook(userId: string, isAdmin: boolean, bookId: string) {
    const book = this.requireOwnedBook(bookId, userId, isAdmin);
    if (book.status !== 'draft') {
      throw Errors.business('CANNOT_DELETE_NON_DRAFT', 'Only draft books may be deleted');
    }
    this.booksRepo.softDelete(book.id);
    await this.invalidateCatalogue(book.id);
    return { deleted: true };
  }

  async submitBook(userId: string, isAdmin: boolean, bookId: string) {
    const book = this.requireOwnedBook(bookId, userId, isAdmin);
    if (book.status !== 'draft') {
      throw Errors.business('INVALID_BOOK_STATUS', 'Only draft books can be submitted for review');
    }
    const formats = this.booksRepo.listFormats(book.id).filter((f) => f.is_active === 1);
    if (formats.length === 0) {
      throw Errors.business('NO_ACTIVE_FORMATS', 'Add at least one active format before submitting');
    }
    const updated = this.booksRepo.update(book.id, {
      status: 'in_review',
      rejectionReason: null,
    });
    return { book: updated };
  }

  async updateFormats(
    userId: string,
    isAdmin: boolean,
    bookId: string,
    formats: Array<{
      type: BookFormatType;
      pricePaise: number;
      currency: 'INR' | 'USD' | 'EUR';
      stock: number | null;
      isActive: boolean;
    }>,
  ) {
    const book = this.requireOwnedBook(bookId, userId, isAdmin);
    const saved = this.booksRepo.upsertFormats(book.id, userId, formats);
    await this.invalidateCatalogue(book.id);
    return { formats: saved };
  }

  async createUploadUrl(
    userId: string,
    isAdmin: boolean,
    bookId: string,
    input: { kind: BookFileKind; mimeType: string; sizeBytes: number },
  ) {
    const book = this.requireOwnedBook(bookId, userId, isAdmin);
    if (input.sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
      throw Errors.validation('File exceeds 50 MB limit');
    }
    if (
      (input.kind === 'ebook_pdf' || input.kind === 'sample_pdf') &&
      input.mimeType !== 'application/pdf'
    ) {
      throw Errors.validation('PDF uploads must use application/pdf MIME type');
    }
    if (input.kind === 'cover_image' && !input.mimeType.startsWith('image/')) {
      throw Errors.validation('Cover upload must be an image MIME type');
    }

    const fileId = uuidv7();
    const ext = input.mimeType === 'application/pdf' ? 'pdf' : input.mimeType.split('/')[1] || 'bin';
    const storageKey = `books/${book.id}/${input.kind}/${fileId}.${ext}`;
    const record = this.booksRepo.createFilePlaceholder({
      id: fileId,
      bookId: book.id,
      kind: input.kind,
      storageKey,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
    });
    const signed = await this.storage.createPresignedPutUrl(storageKey, input.mimeType, 300);

    return {
      fileId: record.id,
      storageKey,
      uploadUrl: signed.url,
      expiresAt: signed.expiresAt,
    };
  }

  async completeUpload(
    userId: string,
    isAdmin: boolean,
    bookId: string,
    fileId: string,
    input: { sha256: string; sizeBytes: number },
  ) {
    const book = this.requireOwnedBook(bookId, userId, isAdmin);
    const file = this.booksRepo.findFileById(fileId);
    if (!file || file.book_id !== book.id) {
      throw Errors.notFound('FILE_NOT_FOUND', 'Upload record not found');
    }
    if (input.sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
      throw Errors.validation('File size exceeds 50 MB limit');
    }

    const storedStat = await this.storage.statObject(file.storage_key);
    if (storedStat) {
      if (storedStat.sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
        throw Errors.validation('Uploaded object exceeds 50 MB limit');
      }
      if (storedStat.sha256 !== input.sha256) {
        throw Errors.validation('Uploaded file SHA-256 checksum does not match', {
          sha256: ['Checksum mismatch with stored object'],
        });
      }
    }

    const updated = this.booksRepo.markFileUploaded(file.id, input.sizeBytes, input.sha256);
    return { file: updated };
  }

  async updateSamples(
    userId: string,
    isAdmin: boolean,
    bookId: string,
    pages: Array<{ pageNumber: number; heading?: string | null; bodyText: string }>,
  ) {
    const book = this.requireOwnedBook(bookId, userId, isAdmin);
    const saved = this.booksRepo.upsertSamplePages(book.id, pages);
    await this.invalidateCatalogue(book.id);
    return { pages: saved };
  }
}
