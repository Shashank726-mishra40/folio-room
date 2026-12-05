import type { DbConnection } from '../../db/client.js';
import { nowIso } from '../../core/time.js';
import type { ReviewRecord } from './types.js';

export class ReviewsRepository {
  constructor(private readonly db: DbConnection) {}

  publishedBookExists(bookId: string): boolean {
    return Boolean(
      this.db
        .prepare("SELECT 1 FROM books WHERE id = ? AND status = 'published' AND deleted_at IS NULL")
        .get(bookId),
    );
  }

  hasUserVerifiedAccess(userId: string, bookId: string): boolean {
    const owned = this.db
      .prepare('SELECT 1 FROM entitlements WHERE user_id = ? AND book_id = ? LIMIT 1')
      .get(userId, bookId);
    if (owned) return true;
    const rented = this.db
      .prepare(
        "SELECT 1 FROM rentals WHERE user_id = ? AND book_id = ? AND status IN ('active', 'expired') LIMIT 1",
      )
      .get(userId, bookId);
    if (rented) return true;
    const paidOrder = this.db
      .prepare(
        `SELECT 1 FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.user_id = ? AND oi.book_id = ? AND o.status IN ('paid', 'fulfilled')
         LIMIT 1`,
      )
      .get(userId, bookId);
    return Boolean(paidOrder);
  }

  findByUserAndBook(userId: string, bookId: string): ReviewRecord | undefined {
    return this.db
      .prepare('SELECT * FROM reviews WHERE user_id = ? AND book_id = ?')
      .get(userId, bookId) as ReviewRecord | undefined;
  }

  create(data: {
    id: string;
    bookId: string;
    userId: string;
    rating: number;
    title: string;
    body: string;
    verifiedPurchase: boolean;
  }): ReviewRecord {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO reviews (id, book_id, user_id, rating, title, body, verified_purchase, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?)`,
      )
      .run(
        data.id,
        data.bookId,
        data.userId,
        data.rating,
        data.title.trim(),
        data.body.trim(),
        data.verifiedPurchase ? 1 : 0,
        ts,
        ts,
      );
    return this.db.prepare('SELECT * FROM reviews WHERE id = ?').get(data.id) as ReviewRecord;
  }

  listApprovedForBook(bookId: string) {
    return this.db
      .prepare(
        `SELECT r.id, r.user_id AS userId, u.name AS authorName, r.rating, r.title, r.body,
                r.verified_purchase AS verifiedPurchase, r.created_at AS createdAt
         FROM reviews r
         JOIN users u ON u.id = r.user_id
         WHERE r.book_id = ? AND r.status = 'approved'
         ORDER BY r.created_at DESC`,
      )
      .all(bookId) as Array<{
      id: string;
      userId: string;
      authorName: string;
      rating: number;
      title: string;
      body: string;
      verifiedPurchase: number;
      createdAt: string;
    }>;
  }
}
