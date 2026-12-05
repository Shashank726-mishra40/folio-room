import type { DbConnection } from '../../db/client.js';

export class DownloadsRepository {
  constructor(private readonly db: DbConnection) {}

  findEbookStorageKey(bookId: string): string | null {
    const row = this.db
      .prepare("SELECT storage_key FROM book_files WHERE book_id = ? AND kind = 'ebook_pdf'")
      .get(bookId) as { storage_key: string } | undefined;
    return row?.storage_key ?? null;
  }
}
