import type { DbConnection } from '../../db/client.js';
import { uuidv7 } from '../../core/ids.js';
import { nowIso, nowMs } from '../../core/time.js';
import type { CouponsRepository } from '../coupons/repository.js';
import type { EntitlementsRepository } from '../entitlements/repository.js';
import type { OrderItemRecord, OrderRecord } from '../orders/types.js';

export class WebhooksRepository {
  constructor(
    private readonly db: DbConnection,
    private readonly entitlementsRepo: EntitlementsRepository,
    private readonly couponsRepo: CouponsRepository,
  ) {}

  findOrderForEvent(
    gatewayOrderId?: string,
    gatewayPaymentId?: string,
    orderIdHint?: string,
  ): OrderRecord | undefined {
    if (orderIdHint) {
      const byHint = this.db.prepare('SELECT * FROM orders WHERE id = ?').get(orderIdHint) as
        | OrderRecord
        | undefined;
      if (byHint) return byHint;
    }
    if (gatewayOrderId) {
      const byGwOrder = this.db
        .prepare('SELECT * FROM orders WHERE gateway_order_id = ?')
        .get(gatewayOrderId) as OrderRecord | undefined;
      if (byGwOrder) return byGwOrder;
    }
    if (gatewayPaymentId) {
      const byGwPay = this.db
        .prepare('SELECT * FROM orders WHERE gateway_payment_id = ?')
        .get(gatewayPaymentId) as OrderRecord | undefined;
      if (byGwPay) return byGwPay;
    }
    return undefined;
  }

  getOrderItems(orderId: string): OrderItemRecord[] {
    return this.db
      .prepare('SELECT * FROM order_items WHERE order_id = ?')
      .all(orderId) as OrderItemRecord[];
  }

  getUserEmail(userId: string): string | undefined {
    const row = this.db.prepare('SELECT email FROM users WHERE id = ?').get(userId) as
      | { email: string }
      | undefined;
    return row?.email;
  }

  markOrderReviewRequired(orderId: string): void {
    this.db
      .prepare("UPDATE orders SET status = 'review_required', updated_at = ? WHERE id = ?")
      .run(nowIso(), orderId);
  }

  markOrderFailed(orderId: string): void {
    const ts = nowIso();
    const tx = this.db.transaction(() => {
      this.db
        .prepare("UPDATE orders SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'pending'")
        .run(ts, orderId);
      this.db
        .prepare(
          "UPDATE rentals SET status = 'cancelled', updated_at = ? WHERE order_id = ? AND status = 'pending_payment'",
        )
        .run(ts, orderId);
    });
    tx();
  }

  markOrderRefundedFromWebhook(orderId: string): void {
    const ts = nowIso();
    const tx = this.db.transaction(() => {
      const items = this.getOrderItems(orderId);
      this.db
        .prepare("UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ?")
        .run(ts, orderId);
      this.entitlementsRepo.revokeForOrder(orderId);
      this.db
        .prepare("UPDATE rentals SET status = 'refunded', updated_at = ? WHERE order_id = ?")
        .run(ts, orderId);

      const ledgerStmt = this.db.prepare(
        `INSERT INTO payout_ledger (id, author_id, source_type, source_id, amount_paise, created_at, updated_at)
         VALUES (?, ?, 'refund_debit', ?, ?, ?, ?)`,
      );
      for (const item of items) {
        if (item.author_id && item.author_net_paise > 0) {
          ledgerStmt.run(uuidv7(), item.author_id, item.id, -item.author_net_paise, ts, ts);
        }
      }
    });
    tx();
  }

  applyCapturedPaymentAtomically(params: {
    order: OrderRecord;
    gatewayPaymentId: string | null;
    clearUserCart: boolean;
  }): { ebookBookIds: string[]; activatedRentalBookIds: string[]; finalStatus: string } {
    const { order } = params;
    const ebookBookIds: string[] = [];
    const activatedRentalBookIds: string[] = [];
    let finalStatus = 'paid';

    const tx = this.db.transaction(() => {
      const currentOrder = this.db
        .prepare('SELECT * FROM orders WHERE id = ?')
        .get(order.id) as OrderRecord;
      if (currentOrder.status === 'paid' || currentOrder.status === 'fulfilled') {
        finalStatus = currentOrder.status;
        return;
      }
      if (currentOrder.status !== 'pending') {
        throw new Error(`INVALID_ORDER_STATE_FOR_CAPTURE:${currentOrder.status}`);
      }

      const items = this.getOrderItems(order.id);
      let hasPhysical = false;

      for (const item of items) {
        if (item.item_kind === 'purchase' && item.book_format_id) {
          const fmt = this.db
            .prepare('SELECT id, type, stock FROM book_formats WHERE id = ?')
            .get(item.book_format_id) as { id: string; type: string; stock: number | null } | undefined;

          if (!fmt) {
            throw new Error(`FORMAT_MISSING:${item.book_format_id}`);
          }

          if (fmt.type === 'ebook') {
            this.entitlementsRepo.grant(order.user_id, item.book_id, fmt.id, item.id, 10);
            ebookBookIds.push(item.book_id);
          } else {
            hasPhysical = true;
            if (fmt.stock !== null) {
              const dec = this.db
                .prepare(
                  `UPDATE book_formats
                   SET stock = stock - ?, updated_at = ?
                   WHERE id = ? AND stock >= ?`,
                )
                .run(item.quantity, nowIso(), fmt.id, item.quantity);
              if (dec.changes !== 1) {
                throw new Error(`INSUFFICIENT_STOCK_AT_CAPTURE:${fmt.id}`);
              }
            }
          }
        }
      }

      if (order.coupon_code) {
        const coupon = this.couponsRepo.findByCode(order.coupon_code);
        if (coupon) {
          const incremented = this.couponsRepo.incrementUsedCountConditionally(coupon.id);
          if (!incremented) {
            throw new Error(`COUPON_EXHAUSTED_AT_CAPTURE:${order.coupon_code}`);
          }
        }
      }

      const pendingRentals = this.db
        .prepare(
          `SELECT r.*, rp.duration_days AS plan_duration_days
           FROM rentals r
           JOIN rental_plans rp ON rp.id = r.plan_id
           WHERE r.order_id = ? AND r.status = 'pending_payment'`,
        )
        .all(order.id) as Array<{
        id: string;
        user_id: string;
        book_id: string;
        chain_id: string;
        plan_duration_days: number;
      }>;

      const captureMs = nowMs();
      const ts = nowIso();
      for (const r of pendingRentals) {
        const priorActiveInChain = this.db
          .prepare(
            `SELECT ends_at FROM rentals
             WHERE chain_id = ? AND id != ? AND status = 'active' AND ends_at IS NOT NULL
             ORDER BY ends_at DESC LIMIT 1`,
          )
          .get(r.chain_id, r.id) as { ends_at: string } | undefined;

        const startsMs =
          priorActiveInChain && Date.parse(priorActiveInChain.ends_at) > captureMs
            ? Date.parse(priorActiveInChain.ends_at)
            : captureMs;
        const endsMs = startsMs + r.plan_duration_days * 24 * 60 * 60 * 1000;

        this.db
          .prepare(
            `UPDATE rentals
             SET status = 'active', starts_at = ?, ends_at = ?, updated_at = ?
             WHERE id = ?`,
          )
          .run(new Date(startsMs).toISOString(), new Date(endsMs).toISOString(), ts, r.id);
        activatedRentalBookIds.push(r.book_id);
      }

      finalStatus = hasPhysical ? 'paid' : 'fulfilled';
      this.db
        .prepare(
          `UPDATE orders
           SET status = ?, gateway_payment_id = COALESCE(?, gateway_payment_id), paid_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(finalStatus, params.gatewayPaymentId, ts, ts, order.id);

      const ledgerStmt = this.db.prepare(
        `INSERT INTO payout_ledger (id, author_id, source_type, source_id, amount_paise, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const item of items) {
        if (item.author_id && item.author_net_paise > 0) {
          ledgerStmt.run(
            uuidv7(),
            item.author_id,
            item.item_kind === 'rental' ? 'rental' : 'sale',
            item.id,
            item.author_net_paise,
            ts,
            ts,
          );
        }
      }

      if (params.clearUserCart) {
        const userCart = this.db
          .prepare('SELECT id FROM carts WHERE user_id = ?')
          .get(order.user_id) as { id: string } | undefined;
        if (userCart) {
          this.db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(userCart.id);
          this.db
            .prepare('UPDATE carts SET coupon_code = NULL, updated_at = ? WHERE id = ?')
            .run(ts, userCart.id);
        }
      }
    });

    tx();
    return { ebookBookIds, activatedRentalBookIds, finalStatus };
  }
}
