import type { DbConnection } from '../../db/client.js';
import { nowIso } from '../../core/time.js';
import type { ShelfItemDto } from './types.js';

export class ShelfRepository {
  constructor(private readonly db: DbConnection) {}

  listByUser(userId: string): ShelfItemDto[] {
    return this.db
      .prepare(
        `SELECT s.book_id AS bookId, b.slug AS bookSlug, b.title AS bookTitle,
                a.display_name AS authorDisplayName, s.preferred_format_id AS preferredFormatId,
                b.spine_colour AS spineColour, b.cover_key AS coverUrl, s.created_at AS addedAt
         FROM shelf_items s
         JOIN books b ON b.id = s.book_id
         JOIN authors a ON a.id = b.author_id
         WHERE s.user_id = ? AND b.status = 'published' AND b.deleted_at IS NULL
         ORDER BY s.created_at DESC`,
      )
      .all(userId) as ShelfItemDto[];
  }

  findItem(userId: string, bookId: string) {
    return this.db
      .prepare('SELECT * FROM shelf_items WHERE user_id = ? AND book_id = ?')
      .get(userId, bookId) as
      | { user_id: string; book_id: string; preferred_format_id: string | null }
      | undefined;
  }

  publishedBookExists(bookId: string): boolean {
    return Boolean(
      this.db
        .prepare("SELECT 1 FROM books WHERE id = ? AND status = 'published' AND deleted_at IS NULL")
        .get(bookId),
    );
  }

  defaultFormatId(bookId: string): string | null {
    const row = this.db
      .prepare(
        `SELECT id FROM book_formats
         WHERE book_id = ? AND is_active = 1 AND (stock IS NULL OR stock > 0)
         ORDER BY price_paise ASC LIMIT 1`,
      )
      .get(bookId) as { id: string } | undefined;
    return row?.id ?? null;
  }

  upsert(userId: string, bookId: string, preferredFormatId: string | null): void {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO shelf_items (user_id, book_id, preferred_format_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, book_id) DO UPDATE SET preferred_format_id = excluded.preferred_format_id, updated_at = excluded.updated_at`,
      )
      .run(userId, bookId, preferredFormatId, ts, ts);
  }

  remove(userId: string, bookId: string): boolean {
    const info = this.db
      .prepare('DELETE FROM shelf_items WHERE user_id = ? AND book_id = ?')
      .run(userId, bookId);
    return info.changes > 0;
  }
}
