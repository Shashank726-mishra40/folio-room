import { SupportedCurrency } from '../config.js';

export interface PriceableFormat {
  id: string;
  bookId: string;
  type: 'ebook' | 'paperback' | 'hardcover';
  priceMinor: number;
  salePriceMinor: number | null;
  stock: number | null;
  isActive: boolean;
}

export interface CouponRecord {
  id: string;
  code: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  minOrderMinor: number;
  maxUses: number;
  usedCount: number;
  expiresAt: string | Date | null;
  applicableBookIds: string[] | null;
  isActive: boolean;
}

export interface PricedLineInput {
  bookId: string;
  format: PriceableFormat;
  quantity: number;
}

export interface OrderPricingInput {
  lines: PricedLineInput[];
  coupon?: CouponRecord | null;
  currency: SupportedCurrency;
  fxRates: Record<string, number>;
  shippingCountry: string;
  shippingState?: string | null;
  sellerState: string;
  indiaGstPercent: number;
  intlVatPercent: number;
  now?: Date;
}

export interface OrderPricingResult {
  currency: SupportedCurrency;
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
  totalMinor: number;
  couponError?: string;
  items: Array<{
    bookId: string;
    formatId: string;
    formatType: 'ebook' | 'paperback' | 'hardcover';
    unitPriceMinor: number;
    quantity: number;
    lineTotalMinor: number;
  }>;
}

export function effectiveFormatPriceMinor(format: PriceableFormat): number {
  if (
    format.salePriceMinor !== null &&
    format.salePriceMinor > 0 &&
    format.salePriceMinor < format.priceMinor
  ) {
    return format.salePriceMinor;
  }
  return format.priceMinor;
}

/**
 * Converts INR minor units (paise) to target currency minor units using integer micro-rate arithmetic.
 */
export function convertInrMinor(
  inrMinor: number,
  currency: SupportedCurrency,
  fxRates: Record<string, number>
): number {
  if (currency === 'INR') return Math.round(inrMinor);
  const rate = fxRates[currency];
  if (!rate || rate <= 0) return Math.round(inrMinor);
  const microRate = Math.round(rate * 1_000_000);
  return Math.round((inrMinor * microRate) / 1_000_000);
}

export function validateCouponForLines(
  coupon: CouponRecord,
  lineItems: Array<{ bookId: string; lineTotalInrMinor: number }>,
  subtotalInrMinor: number,
  now = new Date()
): { valid: boolean; discountInrMinor: number; error?: string } {
  if (!coupon.isActive) {
    return { valid: false, discountInrMinor: 0, error: 'Coupon is inactive.' };
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < now.getTime()) {
    return { valid: false, discountInrMinor: 0, error: 'Coupon has expired.' };
  }
  if (coupon.usedCount >= coupon.maxUses) {
    return { valid: false, discountInrMinor: 0, error: 'Coupon usage limit reached.' };
  }
  if (subtotalInrMinor < coupon.minOrderMinor) {
    return {
      valid: false,
      discountInrMinor: 0,
      error: `Minimum order of ₹${Math.ceil(coupon.minOrderMinor / 100)} required for this coupon.`
    };
  }

  let eligibleInrMinor = subtotalInrMinor;
  if (coupon.applicableBookIds && coupon.applicableBookIds.length > 0) {
    const allowed = new Set(coupon.applicableBookIds);
    eligibleInrMinor = lineItems
      .filter((l) => allowed.has(l.bookId))
      .reduce((sum, l) => sum + l.lineTotalInrMinor, 0);
    if (eligibleInrMinor <= 0) {
      return {
        valid: false,
        discountInrMinor: 0,
        error: 'Coupon does not apply to the books in your cart.'
      };
    }
  }

  let discountInrMinor = 0;
  if (coupon.discountType === 'percent') {
    const pct = Math.max(0, Math.min(90, Math.round(coupon.discountValue)));
    discountInrMinor = Math.round((eligibleInrMinor * pct) / 100);
  } else {
    discountInrMinor = Math.min(eligibleInrMinor, Math.max(0, Math.round(coupon.discountValue)));
  }

  return { valid: true, discountInrMinor };
}

export function calculateOrderTotals(input: OrderPricingInput): OrderPricingResult {
  const {
    lines,
    coupon,
    currency,
    fxRates,
    shippingCountry,
    shippingState,
    sellerState,
    indiaGstPercent,
    intlVatPercent,
    now = new Date()
  } = input;

  const inrLineBreakdown = lines.map((line) => {
    const qty = Math.max(1, Math.floor(line.quantity));
    const unitInrMinor = effectiveFormatPriceMinor(line.format);
    return {
      bookId: line.bookId,
      formatId: line.format.id,
      formatType: line.format.type,
      unitInrMinor,
      quantity: qty,
      lineTotalInrMinor: unitInrMinor * qty
    };
  });

  const subtotalInrMinor = inrLineBreakdown.reduce((sum, l) => sum + l.lineTotalInrMinor, 0);

  let discountInrMinor = 0;
  let couponError: string | undefined;
  if (coupon) {
    const check = validateCouponForLines(coupon, inrLineBreakdown, subtotalInrMinor, now);
    if (check.valid) {
      discountInrMinor = check.discountInrMinor;
    } else {
      couponError = check.error;
    }
  }

  // Convert line items into target currency using integer arithmetic
  const items = inrLineBreakdown.map((l) => {
    const unitPriceMinor = convertInrMinor(l.unitInrMinor, currency, fxRates);
    return {
      bookId: l.bookId,
      formatId: l.formatId,
      formatType: l.formatType,
      unitPriceMinor,
      quantity: l.quantity,
      lineTotalMinor: unitPriceMinor * l.quantity
    };
  });

  const subtotalMinor = items.reduce((sum, i) => sum + i.lineTotalMinor, 0);
  const discountMinor =
    subtotalInrMinor > 0
      ? Math.min(
          subtotalMinor,
          currency === 'INR'
            ? discountInrMinor
            : Math.round((subtotalMinor * discountInrMinor) / subtotalInrMinor)
        )
      : 0;

  const taxableMinor = Math.max(0, subtotalMinor - discountMinor);

  let taxMinor = 0;
  let cgstMinor = 0;
  let sgstMinor = 0;
  let igstMinor = 0;

  const isIndia = shippingCountry.trim().toUpperCase() === 'IN';
  if (isIndia && indiaGstPercent > 0 && taxableMinor > 0) {
    taxMinor = Math.round((taxableMinor * indiaGstPercent) / 100);
    const sameState =
      (shippingState || sellerState).trim().toUpperCase() === sellerState.trim().toUpperCase();
    if (sameState) {
      cgstMinor = Math.floor(taxMinor / 2);
      sgstMinor = taxMinor - cgstMinor;
    } else {
      igstMinor = taxMinor;
    }
  } else if (!isIndia && intlVatPercent > 0 && taxableMinor > 0) {
    taxMinor = Math.round((taxableMinor * intlVatPercent) / 100);
  }

  const totalMinor = taxableMinor + taxMinor;

  return {
    currency,
    subtotalMinor,
    discountMinor,
    taxMinor,
    cgstMinor,
    sgstMinor,
    igstMinor,
    totalMinor,
    couponError,
    items
  };
}

export function calculateCommissionSplit(grossMinor: number, commissionPercent: number): {
  platformFeeMinor: number;
  authorEarningsMinor: number;
} {
  const pct = Math.max(0, Math.min(90, Math.round(commissionPercent)));
  const platformFeeMinor = Math.round((grossMinor * pct) / 100);
  const authorEarningsMinor = grossMinor - platformFeeMinor;
  return { platformFeeMinor, authorEarningsMinor };
}
