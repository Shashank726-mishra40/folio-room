import type { DbConnection } from '../../db/client.js';
import { uuidv7 } from '../../core/ids.js';
import { nowIso } from '../../core/time.js';
import type { RentalOfferRecord, RentalPlanRecord, RentalRecord } from './types.js';

export class RentalsRepository {
  constructor(private readonly db: DbConnection) {}

  findPublicOfferForBook(bookId: string) {
    const offer = this.db
      .prepare(
        `SELECT ro.* FROM rental_offers ro
         JOIN books b ON b.id = ro.book_id
         WHERE ro.book_id = ? AND ro.is_enabled = 1 AND b.status = 'published' AND b.deleted_at IS NULL`,
      )
      .get(bookId) as RentalOfferRecord | undefined;
    if (!offer) return null;
    const plans = this.db
      .prepare(
        `SELECT * FROM rental_plans
         WHERE offer_id = ? AND is_active = 1
         ORDER BY duration_days ASC`,
      )
      .all(offer.id) as RentalPlanRecord[];
    if (plans.length === 0) return null;
    return { offer, plans };
  }

  findActivePlanForBook(bookId: string, planId: string) {
    return this.db
      .prepare(
        `SELECT rp.*, ro.book_id, b.title AS book_title, b.author_id, b.status AS book_status
         FROM rental_plans rp
         JOIN rental_offers ro ON ro.id = rp.offer_id
         JOIN books b ON b.id = ro.book_id
         WHERE rp.id = ? AND ro.book_id = ? AND rp.is_active = 1 AND ro.is_enabled = 1
           AND b.status = 'published' AND b.deleted_at IS NULL`,
      )
      .get(planId, bookId) as
      | (RentalPlanRecord & { book_id: string; book_title: string; author_id: string; book_status: string })
      | undefined;
  }

  findRentalById(id: string): RentalRecord | undefined {
    return this.db.prepare('SELECT * FROM rentals WHERE id = ?').get(id) as RentalRecord | undefined;
  }

  findActiveRentalForUserAndBook(userId: string, bookId: string, nowIsoStr: string): RentalRecord | undefined {
    return this.db
      .prepare(
        `SELECT * FROM rentals
         WHERE user_id = ? AND book_id = ? AND status = 'active' AND ends_at > ?
         ORDER BY ends_at DESC LIMIT 1`,
      )
      .get(userId, bookId, nowIsoStr) as RentalRecord | undefined;
  }

  findBookAndAuthor(bookId: string) {
    return this.db
      .prepare('SELECT id, author_id, status FROM books WHERE id = ? AND deleted_at IS NULL')
      .get(bookId) as { id: string; author_id: string; status: string } | undefined;
  }

  getAuthorIdByUserId(userId: string): string | undefined {
    const row = this.db.prepare('SELECT id FROM authors WHERE user_id = ?').get(userId) as
      | { id: string }
      | undefined;
    return row?.id;
  }

  getAuthorCommissionBps(authorId: string, defaultBps: number): number {
    const row = this.db
      .prepare('SELECT commission_bps FROM authors WHERE id = ?')
      .get(authorId) as { commission_bps: number | null } | undefined;
    return row?.commission_bps ?? defaultBps;
  }

  getUserEmail(userId: string): string | undefined {
    const row = this.db.prepare('SELECT email FROM users WHERE id = ?').get(userId) as
      | { email: string }
      | undefined;
    return row?.email;
  }

  createRentalCheckoutOrder(data: {
    rentalId: string;
    chainId: string;
    orderId: string;
    orderNumber: string;
    orderItemId: string;
    userId: string;
    bookId: string;
    bookTitle: string;
    authorId: string;
    planId: string;
    durationDays: number;
    subtotalPaise: number;
    taxPaise: number;
    totalPaise: number;
    commissionPaise: number;
    authorNetPaise: number;
    taxLines: Array<{ id: string; taxType: string; rateBps: number; taxPaise: number }>;
    currency: 'INR' | 'USD' | 'EUR';
    gateway: 'razorpay' | 'stripe';
  }): RentalRecord {
    const ts = nowIso();
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO orders (
            id, user_id, number, status, subtotal_paise, discount_paise, tax_paise, total_paise,
            currency, coupon_code, gateway, gateway_order_id, gateway_payment_id, idempotency_key,
            shipping_address, shipping_state, shipping_country, shipping_status, tracking_number,
            carrier, shipped_at, paid_at, created_at, updated_at
          ) VALUES (?, ?, ?, 'pending', ?, 0, ?, ?, ?, NULL, ?, NULL, NULL, ?, NULL, NULL, 'IN', NULL, NULL, NULL, NULL, NULL, ?, ?)`,
        )
        .run(
          data.orderId,
          data.userId,
          data.orderNumber,
          data.subtotalPaise,
          data.taxPaise,
          data.totalPaise,
          data.currency,
          data.gateway,
          `rental:${data.rentalId}`,
          ts,
          ts,
        );

      this.db
        .prepare(
          `INSERT INTO order_items (
            id, order_id, book_id, author_id, book_format_id, rental_plan_id, item_kind,
            title_snapshot, unit_price_paise, discount_paise, quantity, line_tax_paise,
            line_total_paise, commission_paise, author_net_paise, created_at, updated_at
          ) VALUES (?, ?, ?, ?, NULL, ?, 'rental', ?, ?, 0, 1, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          data.orderItemId,
          data.orderId,
          data.bookId,
          data.authorId,
          data.planId,
          data.bookTitle,
          data.subtotalPaise,
          data.taxPaise,
          data.totalPaise,
          data.commissionPaise,
          data.authorNetPaise,
          ts,
          ts,
        );

      const taxStmt = this.db.prepare(
        `INSERT INTO tax_lines (id, order_id, kind, rate_bps, amount_paise, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const tl of data.taxLines) {
        taxStmt.run(tl.id, data.orderId, tl.taxType, tl.rateBps, tl.taxPaise, ts, ts);
      }

      this.db
        .prepare(
          `INSERT INTO rentals (
            id, user_id, book_id, plan_id, chain_id, price_paise, currency, duration_days,
            starts_at, ends_at, status, order_id, order_item_id, reminder_sent, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'pending_payment', ?, ?, 0, ?, ?)`,
        )
        .run(
          data.rentalId,
          data.userId,
          data.bookId,
          data.planId,
          data.chainId,
          data.subtotalPaise,
          data.currency,
          data.durationDays,
          data.orderId,
          data.orderItemId,
          ts,
          ts,
        );
    });
    tx();
    return this.findRentalById(data.rentalId)!;
  }

  setOrderGatewayId(orderId: string, gatewayOrderId: string): void {
    this.db
      .prepare('UPDATE orders SET gateway_order_id = ?, updated_at = ? WHERE id = ?')
      .run(gatewayOrderId, nowIso(), orderId);
  }

  cancelPendingRental(rentalId: string, orderId: string | null): void {
    const ts = nowIso();
    const tx = this.db.transaction(() => {
      this.db
        .prepare("UPDATE rentals SET status = 'cancelled', updated_at = ? WHERE id = ?")
        .run(ts, rentalId);
      if (orderId) {
        this.db
          .prepare("UPDATE orders SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending'")
          .run(ts, orderId);
      }
    });
    tx();
  }

  upsertOfferAndPlans(
    bookId: string,
    isActive: boolean,
    plans: Array<{ durationDays: number; pricePaise: number; currency: string; isActive: boolean }>,
  ) {
    const ts = nowIso();
    let offerId = '';
    const tx = this.db.transaction(() => {
      const existing = this.db
        .prepare('SELECT id FROM rental_offers WHERE book_id = ?')
        .get(bookId) as { id: string } | undefined;

      if (existing) {
        offerId = existing.id;
        this.db
          .prepare('UPDATE rental_offers SET is_enabled = ?, updated_at = ? WHERE id = ?')
          .run(isActive ? 1 : 0, ts, offerId);
        this.db.prepare('UPDATE rental_plans SET is_active = 0, updated_at = ? WHERE offer_id = ?').run(ts, offerId);
      } else {
        offerId = uuidv7();
        this.db
          .prepare(
            'INSERT INTO rental_offers (id, book_id, is_enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          )
          .run(offerId, bookId, isActive ? 1 : 0, ts, ts);
      }

      for (const plan of plans) {
        this.db
          .prepare(
            `INSERT INTO rental_plans (id, offer_id, duration_days, price_paise, currency, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(offer_id, duration_days) WHERE is_active = 1 DO UPDATE SET
               price_paise = excluded.price_paise,
               currency = excluded.currency,
               is_active = excluded.is_active,
               updated_at = excluded.updated_at`,
          )
          .run(uuidv7(), offerId, plan.durationDays, plan.pricePaise, plan.currency, plan.isActive ? 1 : 0, ts, ts);
      }
    });
    tx();

    const offer = this.db.prepare('SELECT * FROM rental_offers WHERE id = ?').get(offerId) as RentalOfferRecord;
    const savedPlans = this.db
      .prepare('SELECT * FROM rental_plans WHERE offer_id = ? AND is_active = 1 ORDER BY duration_days ASC')
      .all(offerId) as RentalPlanRecord[];
    return { offer, plans: savedPlans };
  }

  listAuthorRentals(authorId: string, limit: number, cursorCreatedAt?: string) {
    if (cursorCreatedAt) {
      return this.db
        .prepare(
          `SELECT r.id, r.book_id AS bookId, b.title AS bookTitle, rp.duration_days AS durationDays,
                  r.status, r.price_paise AS pricePaise, r.currency, r.starts_at AS startsAt,
                  r.ends_at AS endsAt, r.created_at AS createdAt
           FROM rentals r
           JOIN books b ON b.id = r.book_id
           JOIN rental_plans rp ON rp.id = r.plan_id
           WHERE b.author_id = ? AND r.created_at < ?
           ORDER BY r.created_at DESC LIMIT ?`,
        )
        .all(authorId, cursorCreatedAt, limit) as Array<any>;
    }
    return this.db
      .prepare(
        `SELECT r.id, r.book_id AS bookId, b.title AS bookTitle, rp.duration_days AS durationDays,
                r.status, r.price_paise AS pricePaise, r.currency, r.starts_at AS startsAt,
                r.ends_at AS endsAt, r.created_at AS createdAt
         FROM rentals r
         JOIN books b ON b.id = r.book_id
         JOIN rental_plans rp ON rp.id = r.plan_id
         WHERE b.author_id = ?
         ORDER BY r.created_at DESC LIMIT ?`,
      )
      .all(authorId, limit) as Array<any>;
  }

  expireDueRentals(nowIsoStr: string): string[] {
    const due = this.db
      .prepare("SELECT id FROM rentals WHERE status = 'active' AND ends_at <= ?")
      .all(nowIsoStr) as Array<{ id: string }>;
    if (due.length === 0) return [];
    this.db
      .prepare("UPDATE rentals SET status = 'expired', updated_at = ? WHERE status = 'active' AND ends_at <= ?")
      .run(nowIsoStr, nowIsoStr);
    return due.map((d) => d.id);
  }

  findRentalsNeeding24hReminder(nowIsoStr: string, plus24hIsoStr: string) {
    return this.db
      .prepare(
        `SELECT r.id, r.user_id, r.ends_at, u.email, b.title AS bookTitle
         FROM rentals r
         JOIN users u ON u.id = r.user_id
         JOIN books b ON b.id = r.book_id
         WHERE r.status = 'active' AND r.reminder_sent = 0
           AND r.ends_at > ? AND r.ends_at <= ?`,
      )
      .all(nowIsoStr, plus24hIsoStr) as Array<{
      id: string;
      user_id: string;
      ends_at: string;
      email: string;
      bookTitle: string;
    }>;
  }

  markReminderSent(rentalId: string): void {
    const ts = nowIso();
    this.db
      .prepare('UPDATE rentals SET reminder_sent = 1, updated_at = ? WHERE id = ?')
      .run(ts, rentalId);
  }
}
