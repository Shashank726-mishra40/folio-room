import { Errors } from '../../core/errors.js';
import type { StorageProvider } from '../../integrations/storage.js';
import type { EntitlementsRepository } from '../entitlements/repository.js';
import type { DownloadsRepository } from './repository.js';
import type { DownloadLinkResult } from './types.js';

export class DownloadsService {
  constructor(
    private readonly repo: DownloadsRepository,
    private readonly entitlementsRepo: EntitlementsRepository,
    private readonly storage: StorageProvider,
  ) {}

  async requestEbookDownload(userId: string, bookId: string): Promise<DownloadLinkResult> {
    const existing = this.entitlementsRepo.findByUserAndBook(userId, bookId);
    if (!existing) {
      throw Errors.forbidden(
        'DOWNLOAD_ENTITLEMENT_REQUIRED',
        'Download requires an outright ebook purchase entitlement (rentals are read-only in browser)',
      );
    }

    const updated = this.entitlementsRepo.incrementDownloadCountAtomically(userId, bookId);
    if (!updated) {
      throw Errors.rateLimited('Maximum download limit reached for this book');
    }

    const storageKey =
      this.repo.findEbookStorageKey(bookId) ?? `books/${bookId}/ebook_pdf/default.pdf`;
    const signed = await this.storage.createPresignedGetUrl(storageKey, 300);

    return {
      downloadUrl: signed.url,
      expiresAt: signed.expiresAt,
      downloadCount: updated.download_count,
      downloadLimit: updated.download_limit,
    };
  }
}
