import type { DbConnection } from '../../db/client.js';
import { nowIso } from '../../core/time.js';
import type { OrderItemRecord, OrderRecord } from './types.js';

export class OrdersRepository {
  constructor(private readonly db: DbConnection) {}

  findById(id: string): OrderRecord | undefined {
    return this.db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as OrderRecord | undefined;
  }

  findByIdempotencyKey(userId: string, idempotencyKey: string): OrderRecord | undefined {
    return this.db
      .prepare('SELECT * FROM orders WHERE user_id = ? AND idempotency_key = ?')
      .get(userId, idempotencyKey) as OrderRecord | undefined;
  }

  listByUser(userId: string, limit: number, cursorCreatedAt?: string): OrderRecord[] {
    if (cursorCreatedAt) {
      return this.db
        .prepare(
          `SELECT * FROM orders
           WHERE user_id = ? AND created_at < ?
           ORDER BY created_at DESC LIMIT ?`,
        )
        .all(userId, cursorCreatedAt, limit) as OrderRecord[];
    }
    return this.db
      .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(userId, limit) as OrderRecord[];
  }

  listItems(orderId: string): OrderItemRecord[] {
    return this.db
      .prepare('SELECT * FROM order_items WHERE order_id = ?')
      .all(orderId) as OrderItemRecord[];
  }

  listTaxLines(orderId: string) {
    return this.db
      .prepare('SELECT * FROM tax_lines WHERE order_id = ?')
      .all(orderId) as Array<{
      id: string;
      order_id: string;
      kind: string;
      rate_bps: number;
      amount_paise: number;
    }>;
  }

  getAuthorCommissionBps(authorId: string, defaultBps: number): number {
    const author = this.db
      .prepare('SELECT commission_bps FROM authors WHERE id = ?')
      .get(authorId) as { commission_bps: number | null } | undefined;
    if (author && author.commission_bps !== null) {
      return author.commission_bps;
    }
    const setting = this.db
      .prepare("SELECT value FROM settings WHERE key = 'commission_bps'")
      .get() as { value: string } | undefined;
    if (setting) {
      try {
        const parsed = Number(JSON.parse(setting.value));
        if (Number.isInteger(parsed)) return parsed;
      } catch {
        // fallback
      }
    }
    return defaultBps;
  }

  getActiveRentalForUserBook(userId: string, bookId: string, nowIsoStr: string) {
    return this.db
      .prepare(
        `SELECT id, ends_at FROM rentals
         WHERE user_id = ? AND book_id = ? AND status = 'active' AND ends_at > ?`,
      )
      .get(userId, bookId, nowIsoStr) as { id: string; ends_at: string } | undefined;
  }

  getUserEmail(userId: string): string | undefined {
    const row = this.db.prepare('SELECT email FROM users WHERE id = ?').get(userId) as
      | { email: string }
      | undefined;
    return row?.email;
  }

  createPendingOrder(data: {
    order: {
      id: string;
      orderNumber: string;
      userId: string;
      currency: 'INR' | 'USD' | 'EUR';
      subtotalPaise: number;
      discountPaise: number;
      taxPaise: number;
      totalPaise: number;
      couponCode: string | null;
      gateway: 'razorpay' | 'stripe';
      idempotencyKey: string;
      shippingAddressEncrypted: string | null;
      shippingState: string | null;
      shippingCountry: string;
    };
    items: Array<{
      id: string;
      bookId: string;
      authorId: string;
      formatId: string | null;
      rentalPlanId: string | null;
      itemKind: 'purchase' | 'rental';
      titleSnapshot: string;
      quantity: number;
      unitPricePaise: number;
      discountPaise: number;
      taxPaise: number;
      lineTotalPaise: number;
      commissionPaise: number;
      authorNetPaise: number;
    }>;
    taxLines: Array<{
      id: string;
      taxType: string;
      rateBps: number;
      taxPaise: number;
    }>;
    pendingRentals: Array<{
      id: string;
      userId: string;
      bookId: string;
      planId: string;
      orderItemId: string;
      chainId: string;
      durationDays: number;
      pricePaise: number;
    }>;
  }): OrderRecord {
    const ts = nowIso();
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO orders (
            id, user_id, number, status, subtotal_paise, discount_paise, tax_paise, total_paise,
            currency, coupon_code, gateway, gateway_order_id, gateway_payment_id, idempotency_key,
            shipping_address, shipping_state, shipping_country, shipping_status, tracking_number,
            carrier, shipped_at, paid_at, created_at, updated_at
          ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, ?, ?)`,
        )
        .run(
          data.order.id,
          data.order.userId,
          data.order.orderNumber,
          data.order.subtotalPaise,
          data.order.discountPaise,
          data.order.taxPaise,
          data.order.totalPaise,
          data.order.currency,
          data.order.couponCode,
          data.order.gateway,
          data.order.idempotencyKey,
          data.order.shippingAddressEncrypted,
          data.order.shippingState,
          data.order.shippingCountry,
          ts,
          ts,
        );

      const insertItem = this.db.prepare(
        `INSERT INTO order_items (
          id, order_id, book_id, author_id, book_format_id, rental_plan_id, item_kind,
          title_snapshot, unit_price_paise, discount_paise, quantity, line_tax_paise,
          line_total_paise, commission_paise, author_net_paise, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const item of data.items) {
        insertItem.run(
          item.id,
          data.order.id,
          item.bookId,
          item.authorId,
          item.formatId,
          item.rentalPlanId,
          item.itemKind,
          item.titleSnapshot,
          item.unitPricePaise,
          item.discountPaise,
          item.quantity,
          item.taxPaise,
          item.lineTotalPaise,
          item.commissionPaise,
          item.authorNetPaise,
          ts,
          ts,
        );
      }

      const insertTax = this.db.prepare(
        `INSERT INTO tax_lines (id, order_id, kind, rate_bps, amount_paise, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const tl of data.taxLines) {
        insertTax.run(tl.id, data.order.id, tl.taxType, tl.rateBps, tl.taxPaise, ts, ts);
      }

      const insertRental = this.db.prepare(
        `INSERT INTO rentals (
          id, user_id, book_id, plan_id, chain_id, price_paise, duration_days,
          starts_at, ends_at, status, order_id, order_item_id, reminder_sent, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'pending_payment', ?, ?, 0, ?, ?)`,
      );
      for (const r of data.pendingRentals) {
        insertRental.run(
          r.id,
          r.userId,
          r.bookId,
          r.planId,
          r.chainId,
          r.pricePaise,
          r.durationDays,
          data.order.id,
          r.orderItemId,
          ts,
          ts,
        );
      }
    });
    tx();
    return this.findById(data.order.id)!;
  }

  setGatewayOrderId(orderId: string, gatewayOrderId: string): OrderRecord {
    this.db
      .prepare('UPDATE orders SET gateway_order_id = ?, updated_at = ? WHERE id = ?')
      .run(gatewayOrderId, nowIso(), orderId);
    return this.findById(orderId)!;
  }
}
