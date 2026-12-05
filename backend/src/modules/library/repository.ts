import type { DbConnection } from '../../db/client.js';
import { nowMs } from '../../core/time.js';
import type { LibraryPurchasedBookDto, LibraryRentalDto } from './types.js';

export class LibraryRepository {
  constructor(private readonly db: DbConnection) {}

  listPurchasedBooks(userId: string): LibraryPurchasedBookDto[] {
    return this.db
      .prepare(
        `SELECT e.book_id AS bookId, b.slug, b.title, b.pages, b.cover_key AS coverUrl,
                b.spine_colour AS spineColour, e.download_count AS downloadCount,
                e.download_limit AS downloadLimit, e.granted_at AS grantedAt
         FROM entitlements e
         JOIN books b ON b.id = e.book_id
         WHERE e.user_id = ? AND e.revoked_at IS NULL AND b.deleted_at IS NULL
         ORDER BY e.granted_at DESC`,
      )
      .all(userId) as LibraryPurchasedBookDto[];
  }

  listRentalsForUser(userId: string): LibraryRentalDto[] {
    const rows = this.db
      .prepare(
        `SELECT r.id, r.book_id AS bookId, b.slug AS bookSlug, b.title AS bookTitle,
                r.plan_id AS planId, r.chain_id AS chainId, rp.duration_days AS durationDays,
                r.status, r.price_paise AS pricePaise, r.currency,
                r.starts_at AS startsAt, r.ends_at AS endsAt
         FROM rentals r
         JOIN books b ON b.id = r.book_id
         JOIN rental_plans rp ON rp.id = r.plan_id
         WHERE r.user_id = ?
         ORDER BY r.created_at DESC`,
      )
      .all(userId) as Array<Omit<LibraryRentalDto, 'remainingSeconds'>>;

    const currentMs = nowMs();
    return rows.map((row) => {
      const endsMs = row.endsAt ? Date.parse(row.endsAt) : null;
      const effectiveExpired =
        row.status === 'active' && endsMs !== null && currentMs >= endsMs;
      const effectiveStatus = effectiveExpired ? 'expired' : row.status;
      const remainingSeconds =
        effectiveStatus === 'active' && endsMs !== null
          ? Math.max(0, Math.floor((endsMs - currentMs) / 1000))
          : 0;
      return {
        ...row,
        status: effectiveStatus,
        remainingSeconds,
      };
    });
  }

  findBookMeta(bookId: string) {
    return this.db
      .prepare('SELECT id, title, pages FROM books WHERE id = ? AND deleted_at IS NULL')
      .get(bookId) as { id: string; title: string; pages: number } | undefined;
  }

  findEntitlement(userId: string, bookId: string): boolean {
    return Boolean(
      this.db
        .prepare('SELECT 1 FROM entitlements WHERE user_id = ? AND book_id = ? AND revoked_at IS NULL')
        .get(userId, bookId),
    );
  }

  findRentalsForUserAndBook(userId: string, bookId: string) {
    return this.db
      .prepare(
        `SELECT id, status, starts_at, ends_at
         FROM rentals
         WHERE user_id = ? AND book_id = ?
         ORDER BY created_at DESC`,
      )
      .all(userId, bookId) as Array<{
      id: string;
      status: string;
      starts_at: string | null;
      ends_at: string | null;
    }>;
  }

  findRentalById(id: string) {
    return this.db.prepare('SELECT * FROM rentals WHERE id = ?').get(id) as
      | {
          id: string;
          user_id: string;
          book_id: string;
          status: string;
          starts_at: string | null;
          ends_at: string | null;
        }
      | undefined;
  }
}
