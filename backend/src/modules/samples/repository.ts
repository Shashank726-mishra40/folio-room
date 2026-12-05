import type { DbConnection } from '../../db/client.js';

export class SamplesRepository {
  constructor(private readonly db: DbConnection) {}

  findPublishedBookSample(bookId: string, pageNumber: number) {
    return this.db
      .prepare(
        `SELECT b.id AS bookId, b.title AS bookTitle, sp.page_number AS pageNumber,
                sp.content AS bodyText
         FROM books b
         JOIN book_samples sp ON sp.book_id = b.id
         WHERE b.id = ? AND b.status = 'published' AND b.deleted_at IS NULL AND sp.page_number = ?`,
      )
      .get(bookId, pageNumber) as
      | {
          bookId: string;
          bookTitle: string;
          pageNumber: number;
          bodyText: string;
        }
      | undefined;
  }
}
