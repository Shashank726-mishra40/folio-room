import type { DbConnection } from '../../db/client.js';
import { sha256Hex } from '../../core/crypto.js';
import { uuidv7 } from '../../core/ids.js';
import { nowIso } from '../../core/time.js';
import type { CartItemRow, CartRecord } from './types.js';

export class CartRepository {
  constructor(private readonly db: DbConnection) {}

  findByUserId(userId: string): CartRecord | undefined {
    return this.db.prepare('SELECT * FROM carts WHERE user_id = ?').get(userId) as
      | CartRecord
      | undefined;
  }

  findByGuestToken(guestToken: string): CartRecord | undefined {
    const hash = sha256Hex(guestToken);
    return this.db.prepare('SELECT * FROM carts WHERE guest_token_hash = ?').get(hash) as
      | CartRecord
      | undefined;
  }

  getOrCreateForOwner(owner: { userId?: string; guestToken?: string }): CartRecord {
    const ts = nowIso();

    if (owner.userId) {
      const existing = this.findByUserId(owner.userId);
      if (existing) return existing;
      const id = uuidv7();
      this.db
        .prepare(
          `INSERT INTO carts (id, user_id, guest_token_hash, coupon_code, created_at, updated_at)
           VALUES (?, ?, NULL, NULL, ?, ?)`,
        )
        .run(id, owner.userId, ts, ts);
      return this.findByUserId(owner.userId)!;
    }

    const tokenHash = sha256Hex(owner.guestToken!);
    const existing = this.db
      .prepare('SELECT * FROM carts WHERE guest_token_hash = ?')
      .get(tokenHash) as CartRecord | undefined;
    if (existing) return existing;

    const id = uuidv7();
    this.db
      .prepare(
        `INSERT INTO carts (id, user_id, guest_token_hash, coupon_code, created_at, updated_at)
         VALUES (?, NULL, ?, NULL, ?, ?)`,
      )
      .run(id, tokenHash, ts, ts);
    return this.db.prepare('SELECT * FROM carts WHERE id = ?').get(id) as CartRecord;
  }

  listItems(cartId: string): CartItemRow[] {
    return this.db
      .prepare('SELECT * FROM cart_items WHERE cart_id = ? ORDER BY created_at ASC')
      .all(cartId) as CartItemRow[];
  }

  findItemById(itemId: string): CartItemRow | undefined {
    return this.db.prepare('SELECT * FROM cart_items WHERE id = ?').get(itemId) as
      | CartItemRow
      | undefined;
  }

  findPurchaseItem(cartId: string, formatId: string): CartItemRow | undefined {
    return this.db
      .prepare('SELECT * FROM cart_items WHERE cart_id = ? AND book_format_id = ?')
      .get(cartId, formatId) as CartItemRow | undefined;
  }

  findRentalItem(cartId: string, bookId: string): CartItemRow | undefined {
    return this.db
      .prepare(
        'SELECT * FROM cart_items WHERE cart_id = ? AND book_id = ? AND rental_plan_id IS NOT NULL',
      )
      .get(cartId, bookId) as CartItemRow | undefined;
  }

  upsertPurchaseItem(cartId: string, bookId: string, formatId: string, quantity: number): void {
    const ts = nowIso();
    const existing = this.findPurchaseItem(cartId, formatId);
    if (existing) {
      this.db
        .prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ?')
        .run(existing.quantity + quantity, ts, existing.id);
    } else {
      this.db
        .prepare(
          `INSERT INTO cart_items (id, cart_id, book_id, book_format_id, rental_plan_id, quantity, created_at, updated_at)
           VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
        )
        .run(uuidv7(), cartId, bookId, formatId, quantity, ts, ts);
    }
  }

  upsertRentalItem(cartId: string, bookId: string, rentalPlanId: string): void {
    const ts = nowIso();
    const existing = this.findRentalItem(cartId, bookId);
    if (existing) {
      this.db
        .prepare('UPDATE cart_items SET rental_plan_id = ?, quantity = 1, updated_at = ? WHERE id = ?')
        .run(rentalPlanId, ts, existing.id);
    } else {
      this.db
        .prepare(
          `INSERT INTO cart_items (id, cart_id, book_id, book_format_id, rental_plan_id, quantity, created_at, updated_at)
           VALUES (?, ?, ?, NULL, ?, 1, ?, ?)`,
        )
        .run(uuidv7(), cartId, bookId, rentalPlanId, ts, ts);
    }
  }

  updateItemQuantity(itemId: string, quantity: number): void {
    this.db
      .prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ?')
      .run(quantity, nowIso(), itemId);
  }

  deleteItem(itemId: string): void {
    this.db.prepare('DELETE FROM cart_items WHERE id = ?').run(itemId);
  }

  setCouponCode(cartId: string, code: string | null): void {
    this.db
      .prepare('UPDATE carts SET coupon_code = ?, updated_at = ? WHERE id = ?')
      .run(code, nowIso(), cartId);
  }

  loadPublishedFormat(formatId: string) {
    return this.db
      .prepare(
        `SELECT f.id, f.book_id AS bookId, f.type, f.price_paise AS pricePaise, f.currency, f.stock,
                f.is_active AS isActive, b.title AS bookTitle, b.slug AS bookSlug, b.status AS bookStatus,
                b.author_id AS authorId
         FROM book_formats f
         JOIN books b ON b.id = f.book_id
         WHERE f.id = ? AND b.deleted_at IS NULL`,
      )
      .get(formatId) as
      | {
          id: string;
          bookId: string;
          type: 'hardcover' | 'paperback' | 'ebook';
          pricePaise: number;
          currency: string;
          stock: number | null;
          isActive: number;
          bookTitle: string;
          bookSlug: string;
          bookStatus: string;
          authorId: string;
        }
      | undefined;
  }

  loadRentalPlan(planId: string) {
    return this.db
      .prepare(
        `SELECT rp.id, rp.offer_id AS offerId, rp.duration_days AS durationDays,
                rp.price_paise AS pricePaise, rp.currency, rp.is_active AS planActive,
                ro.is_enabled AS offerActive, ro.book_id AS bookId,
                b.title AS bookTitle, b.slug AS bookSlug, b.status AS bookStatus,
                b.author_id AS authorId
         FROM rental_plans rp
         JOIN rental_offers ro ON ro.id = rp.offer_id
         JOIN books b ON b.id = ro.book_id
         WHERE rp.id = ? AND b.deleted_at IS NULL`,
      )
      .get(planId) as
      | {
          id: string;
          offerId: string;
          durationDays: number;
          pricePaise: number;
          currency: string;
          planActive: number;
          offerActive: number;
          bookId: string;
          bookTitle: string;
          bookSlug: string;
          bookStatus: string;
          authorId: string;
        }
      | undefined;
  }

  mergeCarts(guestToken: string, userId: string): void {
    const guestCart = this.findByGuestToken(guestToken);
    if (!guestCart) return;
    const userCart = this.getOrCreateForOwner({ userId });
    const guestItems = this.listItems(guestCart.id);

    const tx = this.db.transaction(() => {
      for (const item of guestItems) {
        if (item.book_format_id) {
          const fmt = this.loadPublishedFormat(item.book_format_id);
          if (!fmt) continue;
          const qtyToAdd = fmt.type === 'ebook' ? 1 : item.quantity;
          const existing = this.findPurchaseItem(userCart.id, item.book_format_id);
          if (existing) {
            const finalQty = fmt.type === 'ebook' ? 1 : existing.quantity + qtyToAdd;
            this.updateItemQuantity(existing.id, finalQty);
          } else {
            this.upsertPurchaseItem(userCart.id, fmt.bookId, item.book_format_id, qtyToAdd);
          }
        } else if (item.rental_plan_id && item.book_id) {
          this.upsertRentalItem(userCart.id, item.book_id, item.rental_plan_id);
        }
      }
      if (!userCart.coupon_code && guestCart.coupon_code) {
        this.setCouponCode(userCart.id, guestCart.coupon_code);
      }
      this.db.prepare('DELETE FROM carts WHERE id = ?').run(guestCart.id);
    });
    tx();
  }
}
