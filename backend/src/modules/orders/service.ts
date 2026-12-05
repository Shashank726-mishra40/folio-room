import type { BackendConfig } from '../../config/env.js';
import { encryptField, parseEncryptionKeyRing, sha256Hex } from '../../core/crypto.js';
import { decodeCursor, encodeCursor } from '../../core/cursor.js';
import { Errors } from '../../core/errors.js';
import { uuidv7 } from '../../core/ids.js';
import { calculateCommissionAndNet, calculateTaxForLine } from '../../core/money.js';
import { nowIso } from '../../core/time.js';
import type { PaymentGatewayName } from '../../integrations/payments.js';
import { CacheKeys, type RedisStore } from '../../integrations/redis.js';
import type { CartRepository } from '../cart/repository.js';
import type { CartService } from '../cart/service.js';
import type { CouponsService } from '../coupons/service.js';
import type { PaymentsService } from '../payments/service.js';
import type { OrdersRepository } from './repository.js';

export class OrdersService {
  private readonly rawEncryptionKey: string;

  constructor(
    private readonly repo: OrdersRepository,
    private readonly cartRepo: CartRepository,
    private readonly cartService: CartService,
    private readonly couponsService: CouponsService,
    private readonly paymentsService: PaymentsService,
    private readonly redis: RedisStore,
    private readonly config: BackendConfig,
  ) {
    parseEncryptionKeyRing(config.ENCRYPTION_KEY);
    this.rawEncryptionKey = config.ENCRYPTION_KEY;
  }

  async checkout(
    userId: string,
    idempotencyKey: string,
    input: {
      gateway: PaymentGatewayName;
      shippingAddress?: Record<string, string | undefined>;
      sameStateTax?: boolean;
      expectedCartDigest?: string;
    },
  ) {
    const requestHash = sha256Hex(JSON.stringify(input));
    const redisKey = CacheKeys.idempotencyOrder(userId, idempotencyKey);
    const cachedRaw = await this.redis.get(redisKey);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw) as {
        requestHash: string;
        response: Record<string, unknown>;
      };
      if (cached.requestHash !== requestHash) {
        throw Errors.conflict(
          'IDEMPOTENCY_PAYLOAD_MISMATCH',
          'Idempotency-Key reused with different request parameters',
        );
      }
      return cached.response;
    }

    const existingOrder = this.repo.findByIdempotencyKey(userId, idempotencyKey);
    if (existingOrder) {
      const gatewayPayload = await this.paymentsService.createGatewayOrder({
        gateway: existingOrder.gateway,
        orderId: existingOrder.id,
        orderNumber: existingOrder.number,
        amountPaise: existingOrder.total_paise,
        currency: existingOrder.currency,
        receiptEmail: this.repo.getUserEmail(userId) ?? 'reader@folioroom.test',
      });
      const response = {
        order: this.formatOrderSummary(existingOrder),
        gatewayPayload: gatewayPayload.clientPayload,
      };
      await this.redis.set(redisKey, JSON.stringify({ requestHash, response }), 24 * 60 * 60);
      return response;
    }

    const cart = this.cartRepo.getOrCreateForOwner({ userId });
    const computed = this.cartService.computeCart(cart.id, cart.coupon_code);
    if (computed.items.length === 0) {
      throw Errors.business('CART_EMPTY', 'Your cart is empty');
    }

    if (input.expectedCartDigest && input.expectedCartDigest !== computed.cartDigest) {
      throw Errors.conflict(
        'CART_CHANGED',
        'Prices or availability in your cart have changed since last view',
      );
    }

    const hasPhysical = computed.items.some(
      (i) => i.formatType === 'hardcover' || i.formatType === 'paperback',
    );
    if (hasPhysical && !input.shippingAddress) {
      throw Errors.validation('Shipping address is required for physical books', {
        shippingAddress: ['Required when cart contains hardcover or paperback editions'],
      });
    }

    for (const item of computed.items) {
      if (!item.inStock) {
        throw Errors.conflict(
          'OUT_OF_STOCK',
          `${item.bookTitle} (${item.formatType}) is out of stock`,
          { bookId: item.bookId, availableStock: item.stockAvailable },
        );
      }
      if (item.kind === 'rental') {
        const activeRental = this.repo.getActiveRentalForUserBook(userId, item.bookId, nowIso());
        if (activeRental) {
          throw Errors.conflict(
            'ACTIVE_RENTAL_EXISTS',
            `You already have an active rental for ${item.bookTitle}. Use POST /api/v1/rentals/${activeRental.id}/extend to extend it.`,
            { activeRentalId: activeRental.id },
          );
        }
      }
    }

    let purchaseSubtotalPaise = 0;
    let rentalSubtotalPaise = 0;
    for (const item of computed.items) {
      if (item.kind === 'purchase') purchaseSubtotalPaise += item.lineSubtotalPaise;
      else rentalSubtotalPaise += item.lineSubtotalPaise;
    }

    let verifiedDiscountPaise = 0;
    let appliedCouponCode: string | null = null;
    if (computed.couponCode) {
      const c = this.couponsService.validateAndComputeDiscount({
        code: computed.couponCode,
        purchaseSubtotalPaise,
        rentalSubtotalPaise,
      });
      verifiedDiscountPaise = c.discountPaise;
      appliedCouponCode = c.coupon.code;
    }

    const orderId = uuidv7();
    const orderNumber = `FR-${nowIso().slice(0, 10).replace(/-/g, '')}-${orderId.slice(-6).toUpperCase()}`;
    const countryCode = input.shippingAddress?.countryCode ?? 'IN';
    const orderItems: Array<any> = [];
    const taxLines: Array<any> = [];
    const pendingRentals: Array<any> = [];

    let remainingDiscount = verifiedDiscountPaise;
    let totalTaxPaise = 0;

    for (const item of computed.items) {
      const orderItemId = uuidv7();
      let authorId = '';
      if (item.formatId) {
        authorId = this.cartRepo.loadPublishedFormat(item.formatId)!.authorId;
      } else if (item.rentalPlanId) {
        authorId = this.cartRepo.loadRentalPlan(item.rentalPlanId)!.authorId;
      }

      const itemDiscount =
        remainingDiscount > 0 ? Math.min(remainingDiscount, item.lineSubtotalPaise) : 0;
      remainingDiscount -= itemDiscount;
      const netTaxable = Math.max(0, item.lineSubtotalPaise - itemDiscount);
      const isDigital = item.kind === 'rental' || item.formatType === 'ebook';

      const tax = calculateTaxForLine({
        taxablePaise: netTaxable,
        country: countryCode,
        state: input.sameStateTax ? 'MH' : input.shippingAddress?.state ?? null,
        sellerState: 'MH',
        indiaGstBps: isDigital ? 1800 : 0,
        intlVatBps: isDigital ? 1800 : 500,
      });
      totalTaxPaise += tax.taxPaise;

      for (const component of tax.lines) {
        taxLines.push({
          id: uuidv7(),
          taxType: component.kind,
          rateBps: component.rateBps,
          taxPaise: component.amountPaise,
        });
      }

      const commBps = this.repo.getAuthorCommissionBps(
        authorId,
        this.config.DEFAULT_COMMISSION_BPS,
      );
      const split = calculateCommissionAndNet(netTaxable, commBps);

      orderItems.push({
        id: orderItemId,
        bookId: item.bookId,
        authorId,
        formatId: item.formatId,
        rentalPlanId: item.rentalPlanId,
        itemKind: item.kind,
        titleSnapshot: item.bookTitle,
        quantity: item.quantity,
        unitPricePaise: item.unitPricePaise,
        discountPaise: itemDiscount,
        taxPaise: tax.taxPaise,
        lineTotalPaise: netTaxable + tax.taxPaise,
        commissionPaise: split.commissionPaise,
        authorNetPaise: split.authorNetPaise,
      });

      if (item.kind === 'rental' && item.rentalPlanId) {
        const rentalId = uuidv7();
        pendingRentals.push({
          id: rentalId,
          userId,
          bookId: item.bookId,
          planId: item.rentalPlanId,
          orderItemId,
          chainId: rentalId,
          durationDays: item.rentalDurationDays ?? 7,
          pricePaise: item.lineSubtotalPaise,
        });
      }
    }

    const totalPaise = Math.max(0, computed.subtotalPaise - verifiedDiscountPaise + totalTaxPaise);
    const shippingEncrypted = input.shippingAddress
      ? encryptField(JSON.stringify(input.shippingAddress), this.rawEncryptionKey)
      : null;

    const created = this.repo.createPendingOrder({
      order: {
        id: orderId,
        orderNumber,
        userId,
        currency: this.config.DEFAULT_CURRENCY as 'INR' | 'USD' | 'EUR',
        subtotalPaise: computed.subtotalPaise,
        discountPaise: verifiedDiscountPaise,
        taxPaise: totalTaxPaise,
        totalPaise,
        couponCode: appliedCouponCode,
        gateway: input.gateway,
        idempotencyKey,
        shippingAddressEncrypted: shippingEncrypted,
        shippingState: input.shippingAddress?.state ?? null,
        shippingCountry: countryCode,
      },
      items: orderItems,
      taxLines,
      pendingRentals,
    });

    const gatewayOrder = await this.paymentsService.createGatewayOrder({
      gateway: input.gateway,
      orderId: created.id,
      orderNumber: created.number,
      amountPaise: created.total_paise,
      currency: created.currency,
      receiptEmail: this.repo.getUserEmail(userId) ?? 'reader@folioroom.test',
    });

    const finalized = this.repo.setGatewayOrderId(created.id, gatewayOrder.gatewayOrderId);
    const response = {
      order: this.formatOrderSummary(finalized),
      gatewayPayload: gatewayOrder.clientPayload,
    };

    await this.redis.set(redisKey, JSON.stringify({ requestHash, response }), 24 * 60 * 60);
    return response;
  }

  private formatOrderSummary(order: any) {
    return {
      id: order.id,
      orderNumber: order.number,
      status: order.status,
      currency: order.currency,
      subtotalPaise: order.subtotal_paise,
      discountPaise: order.discount_paise,
      taxPaise: order.tax_paise,
      totalPaise: order.total_paise,
      couponCode: order.coupon_code,
      gateway: order.gateway,
      gatewayOrderId: order.gateway_order_id,
      trackingNumber: order.tracking_number,
      carrier: order.carrier,
      paidAt: order.paid_at,
      shippedAt: order.shipped_at,
      createdAt: order.created_at,
    };
  }

  listMyOrders(userId: string, limit: number, cursor?: string) {
    let cursorCreatedAt: string | undefined;
    if (cursor) {
      const parsed = decodeCursor(cursor);
      if (!parsed) throw Errors.validation('Invalid cursor');
      cursorCreatedAt = String(parsed.sortVal);
    }
    const rows = this.repo.listByUser(userId, limit + 1, cursorCreatedAt);
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map((o) => this.formatOrderSummary(o));
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last ? encodeCursor({ sortVal: last.createdAt, id: last.id }) : null;
    return { items, nextCursor };
  }

  getMyOrder(userId: string, orderId: string) {
    const order = this.repo.findById(orderId);
    if (!order) throw Errors.notFound('ORDER_NOT_FOUND', 'Order not found');
    if (order.user_id !== userId) {
      throw Errors.forbidden('ORDER_ACCESS_DENIED', 'You cannot view another user order');
    }
    return {
      order: this.formatOrderSummary(order),
      items: this.repo.listItems(order.id),
      taxLines: this.repo.listTaxLines(order.id),
    };
  }

  generateInvoicePdf(userId: string, orderId: string): { filename: string; pdfBuffer: Buffer } {
    const detail = this.getMyOrder(userId, orderId);
    const lines = [
      `Folio Room Tax Invoice`,
      `Order: ${detail.order.orderNumber} (${detail.order.status})`,
      `Currency: ${detail.order.currency}`,
      `Subtotal (paise): ${detail.order.subtotalPaise}`,
      `Discount (paise): ${detail.order.discountPaise}`,
      `Tax (paise): ${detail.order.taxPaise}`,
      `Total (paise): ${detail.order.totalPaise}`,
      ...detail.items.map(
        (i) =>
          `- ${i.title_snapshot} [${i.item_kind}] x${i.quantity} = ${i.unit_price_paise * i.quantity} paise`,
      ),
    ];

    const streamText = lines
      .map((l, idx) => `BT /F1 11 Tf 50 ${760 - idx * 18} Td (${l.replace(/[()\\]/g, '')}) Tj ET`)
      .join('\n');

    const pdf = [
      '%PDF-1.4',
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
      '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
      `4 0 obj << /Length ${Buffer.byteLength(streamText, 'utf8')} >> stream\n${streamText}\nendstream endobj`,
      '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
      'xref',
      '0 6',
      'trailer << /Root 1 0 R /Size 6 >>',
      '%%EOF',
    ].join('\n');

    return {
      filename: `invoice-${detail.order.orderNumber}.pdf`,
      pdfBuffer: Buffer.from(pdf, 'utf8'),
    };
  }
}
