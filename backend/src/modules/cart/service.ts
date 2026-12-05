import type { BackendConfig } from '../../config/env.js';
import { sha256Hex } from '../../core/crypto.js';
import { Errors } from '../../core/errors.js';
import { calculateTaxForLine } from '../../core/money.js';
import type { CouponsService } from '../coupons/service.js';
import type { CartRepository } from './repository.js';
import type { ComputedCartDto, ComputedCartItemDto } from './types.js';

export class CartService {
  constructor(
    private readonly repo: CartRepository,
    private readonly couponsService: CouponsService,
    private readonly config: BackendConfig,
  ) {}

  private resolveOwner(userId?: string, guestToken?: string) {
    if (userId) return { userId };
    if (guestToken && guestToken.trim().length >= 8) {
      return { guestToken: guestToken.trim() };
    }
    throw Errors.validation('Provide authentication or X-Cart-Token header');
  }

  mergeGuestCart(guestToken: string, userId: string): void {
    if (!guestToken || guestToken.trim().length < 8) return;
    this.repo.mergeCarts(guestToken.trim(), userId);
  }

  computeCart(cartId: string, couponCode: string | null): ComputedCartDto {
    const rawItems = this.repo.listItems(cartId);
    const items: ComputedCartItemDto[] = [];
    let purchaseSubtotalPaise = 0;
    let rentalSubtotalPaise = 0;

    for (const row of rawItems) {
      if (row.book_format_id) {
        const fmt = this.repo.loadPublishedFormat(row.book_format_id);
        if (!fmt || fmt.bookStatus !== 'published' || fmt.isActive !== 1) continue;
        const unitPricePaise = fmt.pricePaise;
        const lineSubtotalPaise = unitPricePaise * row.quantity;
        purchaseSubtotalPaise += lineSubtotalPaise;
        const inStock = fmt.stock === null || fmt.stock >= row.quantity;
        items.push({
          id: row.id,
          kind: 'purchase',
          bookId: fmt.bookId,
          bookSlug: fmt.bookSlug,
          bookTitle: fmt.bookTitle,
          formatId: fmt.id,
          formatType: fmt.type,
          rentalPlanId: null,
          rentalDurationDays: null,
          quantity: row.quantity,
          unitPricePaise,
          lineSubtotalPaise,
          stockAvailable: fmt.stock,
          inStock,
        });
      } else if (row.rental_plan_id && this.config.RENTAL_ENABLED) {
        const plan = this.repo.loadRentalPlan(row.rental_plan_id);
        if (
          !plan ||
          plan.bookStatus !== 'published' ||
          plan.offerActive !== 1 ||
          plan.planActive !== 1
        ) {
          continue;
        }
        const lineSubtotalPaise = plan.pricePaise;
        rentalSubtotalPaise += lineSubtotalPaise;
        items.push({
          id: row.id,
          kind: 'rental',
          bookId: plan.bookId,
          bookSlug: plan.bookSlug,
          bookTitle: plan.bookTitle,
          formatId: null,
          formatType: null,
          rentalPlanId: plan.id,
          rentalDurationDays: plan.durationDays,
          quantity: 1,
          unitPricePaise: plan.pricePaise,
          lineSubtotalPaise,
          stockAvailable: null,
          inStock: true,
        });
      }
    }

    const subtotalPaise = purchaseSubtotalPaise + rentalSubtotalPaise;
    let activeCoupon: string | null = couponCode;
    let discountPaise = 0;

    if (activeCoupon && subtotalPaise > 0) {
      try {
        const check = this.couponsService.validateAndComputeDiscount({
          code: activeCoupon,
          purchaseSubtotalPaise,
          rentalSubtotalPaise,
        });
        discountPaise = check.discountPaise;
      } catch {
        activeCoupon = null;
        discountPaise = 0;
      }
    }

    let taxPaise = 0;
    let remainingDiscount = discountPaise;
    for (const item of items) {
      const shareDiscount =
        remainingDiscount > 0 ? Math.min(remainingDiscount, item.lineSubtotalPaise) : 0;
      remainingDiscount -= shareDiscount;
      const taxable = Math.max(0, item.lineSubtotalPaise - shareDiscount);
      const isDigital = item.kind === 'rental' || item.formatType === 'ebook';
      const tax = calculateTaxForLine({
        taxablePaise: taxable,
        country: 'IN',
        state: null,
        sellerState: 'MH',
        indiaGstBps: isDigital ? 1800 : 0,
        intlVatBps: isDigital ? 1800 : 500,
      });
      taxPaise += tax.taxPaise;
    }

    const totalPaise = Math.max(0, subtotalPaise - discountPaise + taxPaise);
    const cartDigest = sha256Hex(
      JSON.stringify({
        items: items.map((i) => ({
          k: i.kind,
          f: i.formatId,
          p: i.rentalPlanId,
          q: i.quantity,
          u: i.unitPricePaise,
        })),
        couponCode: activeCoupon,
        totalPaise,
      }),
    );

    return {
      id: cartId,
      couponCode: activeCoupon,
      currency: this.config.DEFAULT_CURRENCY,
      items,
      subtotalPaise,
      discountPaise,
      taxPaise,
      totalPaise,
      cartDigest,
    };
  }

  getCart(userId?: string, guestToken?: string): ComputedCartDto {
    const cart = this.repo.getOrCreateForOwner(this.resolveOwner(userId, guestToken));
    return this.computeCart(cart.id, cart.coupon_code);
  }

  addItem(
    ownerInput: { userId?: string; guestToken?: string },
    input:
      | { kind: 'purchase'; bookId: string; formatId: string; quantity: number }
      | { kind: 'rental'; bookId: string; rentalPlanId: string; quantity: 1 },
  ): ComputedCartDto {
    const owner = this.resolveOwner(ownerInput.userId, ownerInput.guestToken);
    const cart = this.repo.getOrCreateForOwner(owner);

    if (input.kind === 'rental') {
      if (!this.config.RENTAL_ENABLED) {
        throw Errors.notFound('RENTAL_DISABLED', 'Rental module is disabled');
      }
      const plan = this.repo.loadRentalPlan(input.rentalPlanId);
      if (
        !plan ||
        plan.bookId !== input.bookId ||
        plan.bookStatus !== 'published' ||
        plan.offerActive !== 1 ||
        plan.planActive !== 1
      ) {
        throw Errors.notFound('RENTAL_PLAN_NOT_FOUND', 'Rental plan not found or inactive');
      }
      this.repo.upsertRentalItem(cart.id, input.bookId, input.rentalPlanId);
      return this.computeCart(cart.id, cart.coupon_code);
    }

    const fmt = this.repo.loadPublishedFormat(input.formatId);
    if (!fmt || fmt.bookId !== input.bookId || fmt.bookStatus !== 'published' || fmt.isActive !== 1) {
      throw Errors.notFound('FORMAT_NOT_FOUND', 'Book format not found or unavailable');
    }

    const existing = this.repo.findPurchaseItem(cart.id, fmt.id);
    if (fmt.type === 'ebook') {
      if (input.quantity > 1 || existing) {
        if (!existing) {
          this.repo.upsertPurchaseItem(cart.id, fmt.bookId, fmt.id, 1);
        }
        return this.computeCart(cart.id, cart.coupon_code);
      }
    } else if (fmt.stock !== null) {
      const totalRequested = (existing?.quantity ?? 0) + input.quantity;
      if (totalRequested > fmt.stock) {
        throw Errors.conflict('INSUFFICIENT_STOCK', 'Requested quantity exceeds available stock', {
          availableStock: fmt.stock,
        });
      }
    }

    this.repo.upsertPurchaseItem(cart.id, fmt.bookId, fmt.id, input.quantity);
    return this.computeCart(cart.id, cart.coupon_code);
  }

  updateItem(
    ownerInput: { userId?: string; guestToken?: string },
    itemId: string,
    quantity: number,
  ): ComputedCartDto {
    const owner = this.resolveOwner(ownerInput.userId, ownerInput.guestToken);
    const cart = this.repo.getOrCreateForOwner(owner);
    const item = this.repo.findItemById(itemId);
    if (!item || item.cart_id !== cart.id) {
      throw Errors.notFound('CART_ITEM_NOT_FOUND', 'Cart item not found');
    }

    if (quantity === 0) {
      this.repo.deleteItem(item.id);
      return this.computeCart(cart.id, cart.coupon_code);
    }

    if (item.rental_plan_id && quantity > 1) {
      throw Errors.business('INVALID_RENTAL_QTY', 'Rental quantity is always 1');
    }

    if (item.book_format_id) {
      const fmt = this.repo.loadPublishedFormat(item.book_format_id);
      if (!fmt) {
        this.repo.deleteItem(item.id);
        return this.computeCart(cart.id, cart.coupon_code);
      }
      if (fmt.type === 'ebook' && quantity > 1) {
        throw Errors.business('INVALID_EBOOK_QTY', 'Digital ebook quantity cannot exceed 1');
      }
      if (fmt.stock !== null && quantity > fmt.stock) {
        throw Errors.conflict('INSUFFICIENT_STOCK', 'Requested quantity exceeds available stock', {
          availableStock: fmt.stock,
        });
      }
    }

    this.repo.updateItemQuantity(item.id, quantity);
    return this.computeCart(cart.id, cart.coupon_code);
  }

  removeItem(ownerInput: { userId?: string; guestToken?: string }, itemId: string): ComputedCartDto {
    const owner = this.resolveOwner(ownerInput.userId, ownerInput.guestToken);
    const cart = this.repo.getOrCreateForOwner(owner);
    const item = this.repo.findItemById(itemId);
    if (!item || item.cart_id !== cart.id) {
      throw Errors.notFound('CART_ITEM_NOT_FOUND', 'Cart item not found');
    }
    this.repo.deleteItem(item.id);
    return this.computeCart(cart.id, cart.coupon_code);
  }

  applyCoupon(ownerInput: { userId?: string; guestToken?: string }, code: string): ComputedCartDto {
    const owner = this.resolveOwner(ownerInput.userId, ownerInput.guestToken);
    const cart = this.repo.getOrCreateForOwner(owner);
    const snapshot = this.computeCart(cart.id, null);

    let purchaseSubtotalPaise = 0;
    let rentalSubtotalPaise = 0;
    for (const item of snapshot.items) {
      if (item.kind === 'purchase') purchaseSubtotalPaise += item.lineSubtotalPaise;
      else rentalSubtotalPaise += item.lineSubtotalPaise;
    }

    this.couponsService.validateAndComputeDiscount({
      code,
      purchaseSubtotalPaise,
      rentalSubtotalPaise,
    });

    this.repo.setCouponCode(cart.id, code.trim().toUpperCase());
    return this.computeCart(cart.id, code.trim().toUpperCase());
  }

  removeCoupon(ownerInput: { userId?: string; guestToken?: string }): ComputedCartDto {
    const owner = this.resolveOwner(ownerInput.userId, ownerInput.guestToken);
    const cart = this.repo.getOrCreateForOwner(owner);
    this.repo.setCouponCode(cart.id, null);
    return this.computeCart(cart.id, null);
  }
}
