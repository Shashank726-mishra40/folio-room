import type { BackendConfig } from '../../config/env.js';
import { decodeCursor, encodeCursor } from '../../core/cursor.js';
import { Errors } from '../../core/errors.js';
import { uuidv7 } from '../../core/ids.js';
import { calculateCommissionAndNet, calculateTaxForLine } from '../../core/money.js';
import { nowIso, nowMs } from '../../core/time.js';
import type { PaymentGatewayName } from '../../integrations/payments.js';
import { CacheKeys, type RedisStore } from '../../integrations/redis.js';
import type { PaymentsService } from '../payments/service.js';
import type { RentalsRepository } from './repository.js';

export class RentalsService {
  constructor(
    private readonly repo: RentalsRepository,
    private readonly paymentsService: PaymentsService,
    private readonly redis: RedisStore,
    private readonly config: BackendConfig,
  ) {}

  getPublicOffer(bookId: string) {
    const found = this.repo.findPublicOfferForBook(bookId);
    if (!found) {
      throw Errors.notFound('RENTAL_OFFER_NOT_FOUND', 'No active rental offer for this book');
    }
    return {
      offer: {
        id: found.offer.id,
        bookId: found.offer.book_id,
        isActive: Boolean(found.offer.is_enabled),
      },
      plans: found.plans.map((p) => ({
        id: p.id,
        durationDays: p.duration_days,
        pricePaise: p.price_paise,
        currency: p.currency,
      })),
    };
  }

  private async buildPendingRentalOrder(params: {
    userId: string;
    bookId: string;
    planId: string;
    chainId: string;
    gateway: PaymentGatewayName;
    rentalId: string;
  }) {
    const plan = this.repo.findActivePlanForBook(params.bookId, params.planId);
    if (!plan) {
      throw Errors.notFound('RENTAL_PLAN_NOT_FOUND', 'Rental plan not found or inactive');
    }

    const tax = calculateTaxForLine({
      taxablePaise: plan.price_paise,
      country: 'IN',
      state: null,
      sellerState: 'MH',
      indiaGstBps: 1800,
      intlVatBps: 1800,
    });
    const commBps = this.repo.getAuthorCommissionBps(
      plan.author_id,
      this.config.DEFAULT_COMMISSION_BPS,
    );
    const split = calculateCommissionAndNet(plan.price_paise, commBps);
    const totalPaise = plan.price_paise + tax.taxPaise;
    const orderId = uuidv7();
    const orderNumber = `FR-R-${nowIso().slice(0, 10).replace(/-/g, '')}-${orderId.slice(-6).toUpperCase()}`;

    const rental = this.repo.createRentalCheckoutOrder({
      rentalId: params.rentalId,
      chainId: params.chainId,
      orderId,
      orderNumber,
      orderItemId: uuidv7(),
      userId: params.userId,
      bookId: plan.book_id,
      bookTitle: plan.book_title,
      authorId: plan.author_id,
      planId: plan.id,
      durationDays: plan.duration_days,
      subtotalPaise: plan.price_paise,
      taxPaise: tax.taxPaise,
      totalPaise,
      commissionPaise: split.commissionPaise,
      authorNetPaise: split.authorNetPaise,
      taxLines: tax.lines.map((c) => ({
        id: uuidv7(),
        taxType: c.kind,
        rateBps: c.rateBps,
        taxPaise: c.amountPaise,
      })),
      currency: plan.currency,
      gateway: params.gateway,
    });

    const gatewayOrder = await this.paymentsService.createGatewayOrder({
      gateway: params.gateway,
      orderId,
      orderNumber,
      amountPaise: totalPaise,
      currency: plan.currency,
      receiptEmail: this.repo.getUserEmail(params.userId) ?? 'reader@folioroom.test',
    });
    this.repo.setOrderGatewayId(orderId, gatewayOrder.gatewayOrderId);

    return {
      rental,
      order: {
        id: orderId,
        orderNumber,
        status: 'pending',
        subtotalPaise: plan.price_paise,
        taxPaise: tax.taxPaise,
        totalPaise,
        currency: plan.currency,
        gateway: params.gateway,
        gatewayOrderId: gatewayOrder.gatewayOrderId,
      },
      gatewayPayload: gatewayOrder.clientPayload,
    };
  }

  async startRental(
    userId: string,
    input: { bookId: string; planId: string; gateway: PaymentGatewayName },
  ) {
    const existingActive = this.repo.findActiveRentalForUserAndBook(
      userId,
      input.bookId,
      nowIso(),
    );
    if (existingActive) {
      throw Errors.conflict(
        'ACTIVE_RENTAL_EXISTS',
        `You already have an active rental for this book. Use POST /api/v1/rentals/${existingActive.id}/extend to renew.`,
        { activeRentalId: existingActive.id },
      );
    }

    const rentalId = uuidv7();
    return this.buildPendingRentalOrder({
      userId,
      bookId: input.bookId,
      planId: input.planId,
      chainId: rentalId,
      gateway: input.gateway,
      rentalId,
    });
  }

  async extendRental(
    userId: string,
    rentalId: string,
    input: { planId: string; gateway: PaymentGatewayName },
  ) {
    const existing = this.repo.findRentalById(rentalId);
    if (!existing) throw Errors.notFound('RENTAL_NOT_FOUND', 'Rental not found');
    if (existing.user_id !== userId) {
      throw Errors.forbidden('RENTAL_OWNERSHIP_DENIED', 'Cannot extend another reader rental');
    }
    if (existing.status !== 'active' || !existing.ends_at || Date.parse(existing.ends_at) <= nowMs()) {
      throw Errors.forbidden('RENTAL_EXPIRED', 'Only currently active rentals can be extended');
    }

    const newRentalId = uuidv7();
    return this.buildPendingRentalOrder({
      userId,
      bookId: existing.book_id,
      planId: input.planId,
      chainId: existing.chain_id,
      gateway: input.gateway,
      rentalId: newRentalId,
    });
  }

  cancelPendingRental(userId: string, rentalId: string) {
    const rental = this.repo.findRentalById(rentalId);
    if (!rental) throw Errors.notFound('RENTAL_NOT_FOUND', 'Rental not found');
    if (rental.user_id !== userId) {
      throw Errors.forbidden('RENTAL_OWNERSHIP_DENIED', 'Cannot cancel another reader rental');
    }
    if (rental.status !== 'pending_payment') {
      throw Errors.conflict(
        'CANNOT_CANCEL_NON_PENDING',
        'Only pending unpaid rentals can be cancelled',
      );
    }
    this.repo.cancelPendingRental(rental.id, rental.order_id);
    return { cancelled: true, rentalId: rental.id };
  }

  async upsertAuthorRentalOffer(
    userId: string,
    isAdmin: boolean,
    bookId: string,
    input: {
      isActive: boolean;
      plans: Array<{ durationDays: number; pricePaise: number; currency: string; isActive: boolean }>;
    },
  ) {
    const book = this.repo.findBookAndAuthor(bookId);
    if (!book) throw Errors.notFound('BOOK_NOT_FOUND', 'Book not found');

    if (!isAdmin) {
      const authorId = this.repo.getAuthorIdByUserId(userId);
      if (!authorId || book.author_id !== authorId) {
        throw Errors.forbidden('BOOK_OWNERSHIP_DENIED', 'You can only manage offers for your own books');
      }
    }

    const seenDurations = new Set<number>();
    for (const plan of input.plans) {
      if (seenDurations.has(plan.durationDays)) {
        throw Errors.validation('Duplicate rental plan durationDays are not allowed');
      }
      seenDurations.add(plan.durationDays);
    }

    const saved = this.repo.upsertOfferAndPlans(bookId, input.isActive, input.plans);
    await this.redis.delByPrefix(CacheKeys.catalogPrefix);
    return saved;
  }

  listAuthorRentals(userId: string, limit: number, cursor?: string) {
    const authorId = this.repo.getAuthorIdByUserId(userId);
    if (!authorId) {
      throw Errors.forbidden('AUTHOR_PROFILE_REQUIRED', 'Author profile required');
    }
    let cursorVal: string | undefined;
    if (cursor) {
      const decoded = decodeCursor(cursor);
      if (!decoded) throw Errors.validation('Invalid cursor');
      cursorVal = String(decoded.sortVal);
    }
    const rows = this.repo.listAuthorRentals(authorId, limit + 1, cursorVal);
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last ? encodeCursor({ sortVal: last.createdAt, id: last.id }) : null;
    return { items, nextCursor };
  }
}
