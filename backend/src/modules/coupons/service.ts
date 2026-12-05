import { Errors } from '../../core/errors.js';
import { uuidv7 } from '../../core/ids.js';
import { mulBpsHalfUp } from '../../core/money.js';
import { nowMs } from '../../core/time.js';
import type { CouponsRepository } from './repository.js';
import type { CouponValidationResult } from './types.js';

export class CouponsService {
  constructor(private readonly repo: CouponsRepository) {}

  validateAndComputeDiscount(params: {
    code: string;
    purchaseSubtotalPaise: number;
    rentalSubtotalPaise: number;
  }): CouponValidationResult {
    const coupon = this.repo.findByCode(params.code);
    if (!coupon || coupon.is_active !== 1) {
      throw Errors.business('COUPON_INVALID', 'Coupon code is not valid');
    }

    const now = nowMs();
    if (coupon.starts_at && Date.parse(coupon.starts_at) > now) {
      throw Errors.business('COUPON_NOT_STARTED', 'Coupon is not active yet');
    }
    if (coupon.ends_at && Date.parse(coupon.ends_at) < now) {
      throw Errors.business('COUPON_EXPIRED', 'Coupon has expired');
    }
    if (coupon.uses_count >= coupon.max_uses) {
      throw Errors.business('COUPON_EXHAUSTED', 'Coupon usage limit reached');
    }

    const applicableSubtotal =
      params.purchaseSubtotalPaise + (coupon.applies_to_rentals === 1 ? params.rentalSubtotalPaise : 0);

    if (applicableSubtotal <= 0) {
      throw Errors.business(
        'COUPON_NOT_APPLICABLE',
        'This coupon does not apply to items in your cart',
      );
    }

    if (applicableSubtotal < coupon.min_order_paise) {
      throw Errors.business(
        'COUPON_MIN_SUBTOTAL',
        'Order subtotal does not meet coupon minimum requirement',
      );
    }

    let discount =
      coupon.type === 'percent' ? mulBpsHalfUp(applicableSubtotal, coupon.value) : coupon.value;
    if (coupon.max_discount_paise !== null) {
      discount = Math.min(discount, coupon.max_discount_paise);
    }
    discount = Math.min(discount, applicableSubtotal);

    return { coupon, discountPaise: discount };
  }

  createCoupon(input: {
    code: string;
    kind: 'percent' | 'fixed';
    value: number;
    appliesToRentals: boolean;
    minSubtotalPaise: number;
    maxDiscountPaise?: number | null;
    maxUses?: number | null;
    startsAt?: string | null;
    endsAt?: string | null;
    isActive: boolean;
  }) {
    if (this.repo.findByCode(input.code)) {
      throw Errors.conflict('COUPON_EXISTS', 'Coupon code already exists');
    }
    if (input.kind === 'percent' && input.value > 10_000) {
      throw Errors.validation('Percent coupon value cannot exceed 10000 bps (100%)');
    }
    return this.repo.create({
      id: uuidv7(),
      code: input.code,
      kind: input.kind,
      value: input.value,
      appliesToRentals: input.appliesToRentals,
      minSubtotalPaise: input.minSubtotalPaise,
      maxDiscountPaise: input.maxDiscountPaise ?? null,
      maxUses: input.maxUses ?? null,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      isActive: input.isActive,
    });
  }

  listCoupons() {
    return this.repo.listAll();
  }
}
