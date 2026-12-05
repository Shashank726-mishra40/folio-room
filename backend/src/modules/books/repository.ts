import type { DbConnection } from '../../db/client.js';
import { uuidv7 } from '../../core/ids.js';
import { nowIso } from '../../core/time.js';
import type {
  BookFileKind,
  BookFileRecord,
  BookFormatRecord,
  BookFormatType,
  BookRecord,
  SamplePageRecord,
} from './types.js';

export class BooksRepository {
  constructor(private readonly db: DbConnection) {}

  findById(id: string): BookRecord | undefined {
    return this.db
      .prepare('SELECT * FROM books WHERE id = ? AND deleted_at IS NULL')
      .get(id) as BookRecord | undefined;
  }

  findBySlug(slug: string): BookRecord | undefined {
    return this.db
      .prepare('SELECT * FROM books WHERE slug = ? AND deleted_at IS NULL')
      .get(slug) as BookRecord | undefined;
  }

  categoryExists(categoryId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM categories WHERE id = ?').get(categoryId));
  }

  listByAuthor(authorId: string): BookRecord[] {
    return this.db
      .prepare(
        'SELECT * FROM books WHERE author_id = ? AND deleted_at IS NULL ORDER BY created_at DESC',
      )
      .all(authorId) as BookRecord[];
  }

  create(data: {
    id: string;
    authorId: string;
    categoryId: string;
    title: string;
    slug: string;
    year: number;
    pages: number;
    edition: string | null;
    note: string;
    coverUrl: string | null;
    spineColour: string;
    endpaperColour: string;
    accentColour: string | null;
  }): BookRecord {
    const ts = nowIso();
    const coverKey = data.coverUrl ?? `covers/${data.slug}.webp`;
    const searchVector = `${data.title} ${data.note}`;
    this.db
      .prepare(
        `INSERT INTO books (
          id, author_id, category_id, title, slug, year, pages, edition, curator_score, note,
          cover_key, spine_colour, endpaper_colour, accent_colour, status, rejection_reason,
          published_at, deleted_at, search_vector, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '0.0', ?, ?, ?, ?, ?, 'draft', NULL, NULL, NULL, ?, ?, ?)`,
      )
      .run(
        data.id,
        data.authorId,
        data.categoryId,
        data.title.trim(),
        data.slug,
        data.year,
        data.pages,
        data.edition ?? 'First Edition',
        data.note.trim(),
        coverKey,
        data.spineColour,
        data.endpaperColour,
        data.accentColour,
        searchVector,
        ts,
        ts,
      );
    return this.findById(data.id)!;
  }

  update(
    id: string,
    patch: Partial<{
      categoryId: string;
      title: string;
      slug: string;
      year: number;
      pages: number;
      edition: string | null;
      note: string;
      coverUrl: string | null;
      spineColour: string;
      endpaperColour: string;
      accentColour: string | null;
      status: BookRecord['status'];
      rejectionReason: string | null;
      publishedAt: string | null;
    }>,
  ): BookRecord {
    const existing = this.findById(id)!;
    const nextTitle = patch.title?.trim() ?? existing.title;
    const nextNote = patch.note?.trim() ?? existing.note;
    this.db
      .prepare(
        `UPDATE books SET
          category_id = ?, title = ?, slug = ?, year = ?, pages = ?, edition = ?, note = ?,
          cover_key = ?, spine_colour = ?, endpaper_colour = ?, accent_colour = ?,
          status = ?, rejection_reason = ?, published_at = ?, search_vector = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.categoryId ?? existing.category_id,
        nextTitle,
        patch.slug ?? existing.slug,
        patch.year ?? existing.year,
        patch.pages ?? existing.pages,
        patch.edition ?? existing.edition,
        nextNote,
        patch.coverUrl ?? existing.cover_key,
        patch.spineColour ?? existing.spine_colour,
        patch.endpaperColour ?? existing.endpaper_colour,
        patch.accentColour !== undefined ? patch.accentColour : existing.accent_colour,
        patch.status ?? existing.status,
        patch.rejectionReason !== undefined ? patch.rejectionReason : existing.rejection_reason,
        patch.publishedAt !== undefined ? patch.publishedAt : existing.published_at,
        `${nextTitle} ${nextNote}`,
        nowIso(),
        id,
      );
    return this.findById(id)!;
  }

  softDelete(id: string): void {
    const ts = nowIso();
    this.db
      .prepare('UPDATE books SET deleted_at = ?, updated_at = ? WHERE id = ?')
      .run(ts, ts, id);
  }

  listFormats(bookId: string): BookFormatRecord[] {
    return this.db
      .prepare('SELECT * FROM book_formats WHERE book_id = ? ORDER BY type ASC')
      .all(bookId) as BookFormatRecord[];
  }

  upsertFormats(
    bookId: string,
    actorUserId: string,
    formats: Array<{
      type: BookFormatType;
      pricePaise: number;
      currency: 'INR' | 'USD' | 'EUR';
      stock: number | null;
      isActive: boolean;
    }>,
  ): BookFormatRecord[] {
    const tx = this.db.transaction(() => {
      const ts = nowIso();
      for (const fmt of formats) {
        const effectiveStock = fmt.type === 'ebook' ? null : fmt.stock ?? 0;
        const existing = this.db
          .prepare('SELECT * FROM book_formats WHERE book_id = ? AND type = ?')
          .get(bookId, fmt.type) as BookFormatRecord | undefined;

        if (existing) {
          if (existing.price_paise !== fmt.pricePaise) {
            this.db
              .prepare(
                `INSERT INTO price_history (id, book_format_id, old_price_paise, new_price_paise, changed_by, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
              )
              .run(uuidv7(), existing.id, existing.price_paise, fmt.pricePaise, actorUserId, ts, ts);
          }
          this.db
            .prepare(
              `UPDATE book_formats SET price_paise = ?, currency = ?, stock = ?, is_active = ?, updated_at = ?
               WHERE id = ?`,
            )
            .run(fmt.pricePaise, fmt.currency, effectiveStock, fmt.isActive ? 1 : 0, ts, existing.id);
        } else {
          this.db
            .prepare(
              `INSERT INTO book_formats (id, book_id, type, price_paise, currency, stock, is_active, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              uuidv7(),
              bookId,
              fmt.type,
              fmt.pricePaise,
              fmt.currency,
              effectiveStock,
              fmt.isActive ? 1 : 0,
              ts,
              ts,
            );
        }
      }
    });
    tx();
    return this.listFormats(bookId);
  }

  createFilePlaceholder(data: {
    id: string;
    bookId: string;
    kind: BookFileKind;
    storageKey: string;
    mimeType: string;
    sizeBytes: number;
  }): BookFileRecord {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO book_files (id, book_id, kind, storage_key, mime_type, size_bytes, sha256, uploaded_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, '', NULL, ?, ?)
         ON CONFLICT(book_id, kind) DO UPDATE SET
           id = excluded.id,
           storage_key = excluded.storage_key,
           mime_type = excluded.mime_type,
           size_bytes = excluded.size_bytes,
           sha256 = '',
           uploaded_at = NULL,
           updated_at = excluded.updated_at`,
      )
      .run(data.id, data.bookId, data.kind, data.storageKey, data.mimeType, data.sizeBytes, ts, ts);
    return this.findFileById(data.id)!;
  }

  findFileById(fileId: string): BookFileRecord | undefined {
    return this.db.prepare('SELECT * FROM book_files WHERE id = ?').get(fileId) as
      | BookFileRecord
      | undefined;
  }

  markFileUploaded(fileId: string, sizeBytes: number, sha256: string): BookFileRecord {
    const ts = nowIso();
    this.db
      .prepare(
        'UPDATE book_files SET size_bytes = ?, sha256 = ?, uploaded_at = ?, updated_at = ? WHERE id = ?',
      )
      .run(sizeBytes, sha256, ts, ts, fileId);
    return this.findFileById(fileId)!;
  }

  upsertSamplePages(
    bookId: string,
    pages: Array<{ pageNumber: number; heading?: string | null; bodyText: string }>,
  ): SamplePageRecord[] {
    const tx = this.db.transaction(() => {
      const ts = nowIso();
      for (const page of pages) {
        const content = page.heading ? `${page.heading}\n\n${page.bodyText}` : page.bodyText;
        this.db
          .prepare(
            `INSERT INTO book_samples (id, book_id, page_number, content, watermark_text, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'Folio Room Sample Preview', ?, ?)
             ON CONFLICT(book_id, page_number) DO UPDATE SET
               content = excluded.content,
               updated_at = excluded.updated_at`,
          )
          .run(uuidv7(), bookId, page.pageNumber, content, ts, ts);
      }
    });
    tx();
    return this.listSamplePages(bookId);
  }

  listSamplePages(bookId: string): SamplePageRecord[] {
    return this.db
      .prepare('SELECT * FROM book_samples WHERE book_id = ? ORDER BY page_number ASC')
      .all(bookId) as SamplePageRecord[];
  }
}
