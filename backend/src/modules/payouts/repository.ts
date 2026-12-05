import type { DbConnection } from '../../db/client.js';
import { Errors } from '../../core/errors.js';
import { uuidv7 } from '../../core/ids.js';
import { nowIso } from '../../core/time.js';
import type { PayoutRecord } from './types.js';

export class PayoutsRepository {
  constructor(private readonly db: DbConnection) {}

  findAuthorByUserId(userId: string) {
    return this.db
      .prepare('SELECT id, display_name, commission_bps FROM authors WHERE user_id = ?')
      .get(userId) as
      | { id: string; display_name: string; commission_bps: number | null }
      | undefined;
  }

  getOverviewAnalytics(authorId: string) {
    const sales = this.db
      .prepare(
        `SELECT COALESCE(SUM(oi.unit_price_paise * oi.quantity - oi.discount_paise), 0) AS grossRevenuePaise,
                COALESCE(SUM(oi.commission_paise), 0) AS commissionPaise,
                COALESCE(SUM(oi.author_net_paise), 0) AS netRevenuePaise,
                COALESCE(SUM(oi.quantity), 0) AS unitsSold
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.author_id = ? AND oi.item_kind = 'purchase'
           AND o.status IN ('paid', 'fulfilled')`,
      )
      .get(authorId) as {
      grossRevenuePaise: number;
      commissionPaise: number;
      netRevenuePaise: number;
      unitsSold: number;
    };

    const rentals = this.db
      .prepare(
        `SELECT COUNT(r.id) AS totalRentals,
                COALESCE(SUM(CASE WHEN r.status = 'active' THEN 1 ELSE 0 END), 0) AS activeRentals,
                COALESCE(SUM(oi.author_net_paise), 0) AS rentalNetRevenuePaise
         FROM rentals r
         JOIN books b ON b.id = r.book_id
         LEFT JOIN order_items oi ON oi.order_id = r.order_id AND oi.item_kind = 'rental' AND oi.book_id = r.book_id
         WHERE b.author_id = ? AND r.status IN ('active', 'expired')`,
      )
      .get(authorId) as {
      totalRentals: number;
      activeRentals: number;
      rentalNetRevenuePaise: number;
    };

    const topBooks = this.db
      .prepare(
        `SELECT b.id AS bookId, b.title, COALESCE(SUM(oi.quantity), 0) AS units,
                COALESCE(SUM(oi.author_net_paise), 0) AS netRevenuePaise
         FROM books b
         LEFT JOIN order_items oi ON oi.book_id = b.id
         LEFT JOIN orders o ON o.id = oi.order_id AND o.status IN ('paid', 'fulfilled')
         WHERE b.author_id = ? AND b.deleted_at IS NULL
         GROUP BY b.id, b.title
         ORDER BY netRevenuePaise DESC`,
      )
      .all(authorId);

    return { sales, rentals, topBooks };
  }

  getInventory(authorId: string) {
    return this.db
      .prepare(
        `SELECT b.id AS bookId, b.title, b.status, f.id AS formatId, f.type,
                f.price_paise AS pricePaise, f.currency, f.stock, f.is_active AS isActive
         FROM books b
         LEFT JOIN book_formats f ON f.book_id = b.id
         WHERE b.author_id = ? AND b.deleted_at IS NULL
         ORDER BY b.created_at DESC, f.type ASC`,
      )
      .all(authorId);
  }

  getAuthorReviews(authorId: string) {
    return this.db
      .prepare(
        `SELECT r.id, r.book_id AS bookId, b.title AS bookTitle, u.name AS reviewerName,
                r.rating, r.title, r.body, r.verified_purchase AS verifiedPurchase,
                r.created_at AS createdAt
         FROM reviews r
         JOIN books b ON b.id = r.book_id
         JOIN users u ON u.id = r.user_id
         WHERE b.author_id = ? AND r.status = 'approved'
         ORDER BY r.created_at DESC`,
      )
      .all(authorId);
  }

  getLedgerBalancePaise(authorId: string): number {
    const row = this.db
      .prepare('SELECT COALESCE(SUM(amount_paise), 0) AS balance FROM payout_ledger WHERE author_id = ?')
      .get(authorId) as { balance: number };
    return Number(row.balance ?? 0);
  }

  listPayouts(authorId: string): PayoutRecord[] {
    return this.db
      .prepare('SELECT *, created_at AS requested_at FROM payouts WHERE author_id = ? ORDER BY created_at DESC')
      .all(authorId) as PayoutRecord[];
  }

  listLedgerEntries(authorId: string) {
    return this.db
      .prepare(
        'SELECT id, source_type AS entryType, source_id AS sourceId, amount_paise AS amountPaise, created_at AS createdAt FROM payout_ledger WHERE author_id = ? ORDER BY created_at DESC LIMIT 50',
      )
      .all(authorId);
  }

  createPayoutAtomically(
    authorId: string,
    currency: string,
    minPayoutPaise: number,
    requestedAmountPaise?: number,
  ): PayoutRecord {
    const tx = this.db.transaction(() => {
      const available = this.getLedgerBalancePaise(authorId);
      if (available < minPayoutPaise) {
        throw Errors.business(
          'PAYOUT_BELOW_MINIMUM',
          `Available balance must be at least ${minPayoutPaise} paise to request a payout`,
          { availableBalancePaise: available, minPayoutPaise },
        );
      }

      const amount = requestedAmountPaise ?? available;
      if (amount < minPayoutPaise) {
        throw Errors.business(
          'PAYOUT_BELOW_MINIMUM',
          `Requested payout must be at least ${minPayoutPaise} paise`,
        );
      }
      if (amount > available) {
        throw Errors.conflict('INSUFFICIENT_PAYOUT_BALANCE', 'Requested amount exceeds available balance');
      }

      const ts = nowIso();
      const payoutId = uuidv7();
      this.db
        .prepare(
          `INSERT INTO payouts (id, author_id, amount_paise, currency, status, reference, paid_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'requested', NULL, NULL, ?, ?)`,
        )
        .run(payoutId, authorId, amount, currency, ts, ts);

      this.db
        .prepare(
          `INSERT INTO payout_ledger (id, author_id, source_type, source_id, amount_paise, created_at, updated_at)
           VALUES (?, ?, 'payout_debit', ?, ?, ?, ?)`,
        )
        .run(uuidv7(), authorId, payoutId, -amount, ts, ts);

      return this.db
        .prepare('SELECT *, created_at AS requested_at FROM payouts WHERE id = ?')
        .get(payoutId) as PayoutRecord;
    });
    return tx();
  }
}
