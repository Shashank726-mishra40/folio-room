import type { BackendConfig } from '../../config/env.js';
import { hashIpAddress } from '../../core/crypto.js';
import { Errors } from '../../core/errors.js';
import { uuidv7 } from '../../core/ids.js';
import { divHalfUp } from '../../core/money.js';
import { nowIso, nowMs } from '../../core/time.js';
import type { DbConnection } from '../../db/client.js';
import { CacheKeys, type RedisStore } from '../../integrations/redis.js';
import type { JobQueue } from '../../jobs/queue.js';
import type { AuthRepository } from '../auth/repository.js';
import type { BooksRepository } from '../books/repository.js';
import type { CouponsService } from '../coupons/service.js';
import type { EntitlementsRepository } from '../entitlements/repository.js';
import type { OrdersRepository } from '../orders/repository.js';
import type { PaymentsRepository } from '../payments/repository.js';
import type { PaymentsService } from '../payments/service.js';
import type { RentalsRepository } from '../rentals/repository.js';
import type { UsersRepository } from '../users/repository.js';
import type { WebhooksService } from '../webhooks/service.js';
import type { AdminRepository } from './repository.js';

export class AdminService {
  constructor(
    private readonly db: DbConnection,
    private readonly repo: AdminRepository,
    private readonly booksRepo: BooksRepository,
    private readonly ordersRepo: OrdersRepository,
    private readonly entitlementsRepo: EntitlementsRepository,
    private readonly rentalsRepo: RentalsRepository,
    private readonly usersRepo: UsersRepository,
    private readonly authRepo: AuthRepository,
    private readonly couponsService: CouponsService,
    private readonly paymentsRepo: PaymentsRepository,
    private readonly paymentsService: PaymentsService,
    private readonly webhooksService: WebhooksService,
    private readonly redis: RedisStore,
    private readonly queue: JobQueue,
    private readonly config: BackendConfig,
  ) {}

  listBooks(status?: string) {
    return this.repo.listBooks(status);
  }

  async approveBook(
    actorId: string,
    bookId: string,
    ip: string,
    input: { curatorScore?: number; note?: string },
  ) {
    const book = this.booksRepo.findById(bookId);
    if (!book) throw Errors.notFound('BOOK_NOT_FOUND', 'Book not found');

    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE books
         SET status = 'published', curator_score = COALESCE(?, curator_score),
             note = COALESCE(?, note), rejection_reason = NULL, published_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.curatorScore !== undefined ? String(input.curatorScore) : null,
        input.note ?? null,
        ts,
        ts,
        book.id,
      );

    const updated = this.booksRepo.findById(book.id)!;
    this.repo.writeAuditLog({
      actorId,
      actorRole: 'admin',
      action: 'BOOK_APPROVED',
      entityType: 'book',
      entityId: book.id,
      before: { status: book.status },
      after: { status: updated.status, curatorScore: updated.curator_score },
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
    });

    await this.redis.delByPrefix(CacheKeys.catalogPrefix);
    await this.queue.enqueue('catalogue:reindex', { bookId: book.id });
    return { book: updated };
  }

  rejectBook(actorId: string, bookId: string, ip: string, reason: string) {
    const book = this.booksRepo.findById(bookId);
    if (!book) throw Errors.notFound('BOOK_NOT_FOUND', 'Book not found');

    const updated = this.booksRepo.update(book.id, {
      status: 'draft',
      rejectionReason: reason,
    });

    this.repo.writeAuditLog({
      actorId,
      actorRole: 'admin',
      action: 'BOOK_REJECTED',
      entityType: 'book',
      entityId: book.id,
      before: { status: book.status },
      after: { status: updated.status, reason },
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
    });
    return { book: updated };
  }

  listOrders() {
    return this.repo.listOrders();
  }

  async refundOrder(
    actorId: string,
    orderId: string,
    ip: string,
    input: { amountPaise?: number; reason: string },
  ) {
    const order = this.ordersRepo.findById(orderId);
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
    if (order.status !== 'paid' && order.status !== 'fulfilled' && order.status !== 'review_required') {
      throw Errors.conflict('ORDER_NOT_REFUNDABLE', `Cannot refund order in status ${order.status}`);
    }

    const amount = input.amountPaise ?? order.total_paise;
    if (amount > order.total_paise) {
      throw Errors.validation('Refund amount exceeds order total');
    }
    const isFull = amount === order.total_paise;

    if (order.gateway_payment_id) {
      await this.paymentsService.refundGatewayPayment({
        gateway: order.gateway,
        gatewayPaymentId: order.gateway_payment_id,
        amountPaise: amount,
        reason: input.reason,
      });
    }

    const nextStatus = isFull ? 'refunded' : 'partially_refunded';
    const ts = nowIso();
    const items = this.ordersRepo.listItems(order.id);

    const tx = this.db.transaction(() => {
      this.db
        .prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?')
        .run(nextStatus, ts, order.id);

      if (isFull) {
        this.entitlementsRepo.revokeForOrder(order.id);
        this.db
          .prepare("UPDATE rentals SET status = 'refunded', updated_at = ? WHERE order_id = ?")
          .run(ts, order.id);
        const ledgerStmt = this.db.prepare(
          `INSERT INTO payout_ledger (id, author_id, source_type, source_id, amount_paise, created_at, updated_at)
           VALUES (?, ?, 'refund_debit', ?, ?, ?, ?)`,
        );
        for (const item of items) {
          if (item.author_id && item.author_net_paise > 0) {
            ledgerStmt.run(
              uuidv7(),
              item.author_id,
              item.id,
              -item.author_net_paise,
              ts,
              ts,
            );
          }
        }
      }
    });
    tx();

    this.repo.writeAuditLog({
      actorId,
      actorRole: 'admin',
      action: 'ORDER_REFUNDED',
      entityType: 'order',
      entityId: order.id,
      before: { status: order.status },
      after: { status: nextStatus, amountPaise: amount, reason: input.reason },
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
    });

    return { orderId: order.id, status: nextStatus, refundedPaise: amount };
  }

  updateShipping(
    actorId: string,
    orderId: string,
    ip: string,
    input: { trackingNumber: string; carrier: string },
  ) {
    const order = this.ordersRepo.findById(orderId);
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE orders
         SET tracking_number = ?, carrier = ?, shipped_at = ?, status = 'fulfilled', updated_at = ?
         WHERE id = ?`,
      )
      .run(input.trackingNumber, input.carrier, ts, ts, order.id);

    const updated = this.ordersRepo.findById(order.id)!;
    this.repo.writeAuditLog({
      actorId,
      actorRole: 'admin',
      action: 'ORDER_SHIPPED',
      entityType: 'order',
      entityId: order.id,
      before: { status: order.status, trackingNumber: order.tracking_number },
      after: {
        status: updated.status,
        trackingNumber: input.trackingNumber,
        carrier: input.carrier,
      },
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
    });
    return { order: updated };
  }

  createCoupon(actorId: string, ip: string, body: any) {
    const coupon = this.couponsService.createCoupon(body);
    this.repo.writeAuditLog({
      actorId,
      actorRole: 'admin',
      action: 'COUPON_CREATED',
      entityType: 'coupon',
      entityId: coupon.id,
      after: { code: coupon.code, type: coupon.type, value: coupon.value },
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
    });
    return { coupon };
  }

  listRentals() {
    return this.repo.listRentals();
  }

  async refundRental(
    actorId: string,
    rentalId: string,
    ip: string,
    input: { prorate: boolean; reason: string },
  ) {
    const rental = this.rentalsRepo.findRentalById(rentalId);
    if (!rental) throw Errors.notFound('RENTAL_NOT_FOUND', 'Rental not found');
    if (rental.status !== 'active' && rental.status !== 'expired') {
      throw Errors.conflict(
        'RENTAL_NOT_REFUNDABLE',
        `Rental in status ${rental.status} cannot be refunded`,
      );
    }

    const order = rental.order_id ? this.ordersRepo.findById(rental.order_id) : undefined;
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Associated order not found');

    let refundPaise = order.total_paise;
    if (input.prorate && rental.starts_at && rental.ends_at) {
      const startMs = Date.parse(rental.starts_at);
      const endMs = Date.parse(rental.ends_at);
      const totalDuration = Math.max(1, endMs - startMs);
      const remaining = Math.max(0, endMs - nowMs());
      refundPaise = divHalfUp(order.total_paise * remaining, totalDuration);
    }

    if (refundPaise > 0 && order.gateway_payment_id) {
      await this.paymentsService.refundGatewayPayment({
        gateway: order.gateway,
        gatewayPaymentId: order.gateway_payment_id,
        amountPaise: refundPaise,
        reason: input.reason,
      });
    }

    const ts = nowIso();
    const orderStatus = refundPaise === order.total_paise ? 'refunded' : 'partially_refunded';
    const items = this.ordersRepo.listItems(order.id);
    const tx = this.db.transaction(() => {
      this.db
        .prepare("UPDATE rentals SET status = 'refunded', updated_at = ? WHERE id = ?")
        .run(ts, rental.id);
      this.db
        .prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?')
        .run(orderStatus, ts, order.id);

      const total = Math.max(1, order.total_paise);
      const ledgerStmt = this.db.prepare(
        `INSERT INTO payout_ledger (id, author_id, source_type, source_id, amount_paise, created_at, updated_at)
         VALUES (?, ?, 'rental_refund_debit', ?, ?, ?, ?)`,
      );
      for (const item of items) {
        const debit = divHalfUp(item.author_net_paise * refundPaise, total);
        if (item.author_id && debit > 0) {
          ledgerStmt.run(
            uuidv7(),
            item.author_id,
            item.id,
            -debit,
            ts,
            ts,
          );
        }
      }
    });
    tx();

    this.repo.writeAuditLog({
      actorId,
      actorRole: 'admin',
      action: 'RENTAL_REFUNDED',
      entityType: 'rental',
      entityId: rental.id,
      before: { status: rental.status },
      after: { status: 'refunded', refundPaise, prorate: input.prorate, reason: input.reason },
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
    });

    return { rentalId: rental.id, refundedPaise: refundPaise, status: 'refunded' };
  }

  async updateUser(
    actorId: string,
    targetUserId: string,
    ip: string,
    patch: { status?: 'active' | 'suspended'; role?: 'reader' | 'author' | 'admin' },
  ) {
    const target = this.usersRepo.findById(targetUserId);
    if (!target) throw Errors.notFound('USER_NOT_FOUND', 'User not found');

    const before = { status: target.status, role: target.role };
    if (patch.status) {
      this.usersRepo.setStatus(target.id, patch.status);
      if (patch.status === 'suspended') {
        const revoked = this.authRepo.revokeAllUserSessions(target.id);
        for (const sid of revoked) {
          await this.redis.set(CacheKeys.blacklistSession(sid), '1', this.config.JWT_ACCESS_TTL);
        }
      }
    }
    if (patch.role) {
      this.usersRepo.setRole(target.id, patch.role);
    }

    const updated = this.usersRepo.findById(target.id)!;
    this.repo.writeAuditLog({
      actorId,
      actorRole: 'admin',
      action: 'USER_UPDATED',
      entityType: 'user',
      entityId: target.id,
      before,
      after: { status: updated.status, role: updated.role },
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
    });

    return {
      user: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        status: updated.status,
      },
    };
  }

  updateSetting(actorId: string, ip: string, key: string, value: unknown) {
    const diff = this.repo.upsertSetting(key, value);
    this.repo.writeAuditLog({
      actorId,
      actorRole: 'admin',
      action: 'SETTING_UPDATED',
      entityType: 'setting',
      entityId: key,
      before: diff.before,
      after: diff.after,
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
    });
    return { key, value };
  }

  listFailedPaymentEvents() {
    return this.paymentsRepo.listFailed();
  }

  async retryFailedPaymentEvent(actorId: string, eventId: string, ip: string) {
    const result = await this.webhooksService.retryFailedEvent(eventId);
    this.repo.writeAuditLog({
      actorId,
      actorRole: 'admin',
      action: 'PAYMENT_EVENT_RETRIED',
      entityType: 'payment_event',
      entityId: eventId,
      after: result,
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
    });
    return result;
  }

  async markPayoutPaid(actorId: string, payoutId: string, ip: string, reference: string) {
    const payout = this.repo.findPayoutWithAuthorEmail(payoutId);
    if (!payout) throw Errors.notFound('PAYOUT_NOT_FOUND', 'Payout record not found');
    if (payout.status === 'paid') {
      throw Errors.conflict('PAYOUT_ALREADY_PAID', 'Payout has already been marked paid');
    }

    this.repo.markPayoutPaid(payout.id, reference);
    this.repo.writeAuditLog({
      actorId,
      actorRole: 'admin',
      action: 'PAYOUT_PAID',
      entityType: 'payout',
      entityId: payout.id,
      before: { status: payout.status },
      after: { status: 'paid', reference },
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
    });

    await this.queue.enqueue('emails:send', {
      to: payout.authorEmail,
      subject: 'Your Folio Room payout has been transferred',
      template: 'payout_paid',
      text: `Hello ${payout.authorName}, payout of ${payout.amount_paise} paise was sent (ref: ${reference}).`,
      html: `<p>Hello ${payout.authorName}, payout sent (${reference}).</p>`,
    });

    return { payoutId: payout.id, status: 'paid', reference };
  }

  listAuditLogs(limit = 50) {
    return this.repo.listAuditLogs(limit);
  }
}
