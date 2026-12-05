import { SupportedCurrency } from '../../config.js';
import { calculateOrderTotals } from '../../domain/pricing.js';

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const PENDING_RENTAL_TIMEOUT_MS = 30 * 60 * 1000;
export const MIN_RENTAL_PRICE_PAISE = 1000; // ₹10.00
export const MIN_RENTAL_DAYS = 1;
export const MAX_RENTAL_DAYS = 365;
export const MAX_RENTAL_PLANS_PER_BOOK = 5;

export interface RentalPlanInput {
  id?: string;
  durationDays: number;
  pricePaise: number;
  isActive: boolean;
}

export interface PlanValidationResult {
  ok: boolean;
  code?: 'INVALID_PLAN_COUNT' | 'INVALID_DURATION' | 'INVALID_PRICE' | 'DUPLICATE_DURATION' | 'INVALID_PRICE_ORDER';
  error?: string;
  sortedPlans: RentalPlanInput[];
}

/**
 * Computes integer per-day cost rounded to nearest paise (never stores floats).
 */
export function calcPerDayPaise(pricePaise: number, durationDays: number): number {
  if (durationDays <= 0) return pricePaise;
  return Math.round(pricePaise / durationDays);
}

/**
 * Computes rounded tenths of a rupee per day (e.g. 19900 paise / 7 days -> 284 = ₹28.4)
 * using pure integer arithmetic.
 */
export function calcPerDayTenthsRupees(pricePaise: number, durationDays: number): number {
  if (durationDays <= 0) return Math.round(pricePaise / 10);
  return Math.round(pricePaise / (durationDays * 10));
}

export function formatPerDayInrLabel(pricePaise: number, durationDays: number): string {
  const tenths = calcPerDayTenthsRupees(pricePaise, durationDays);
  const whole = Math.floor(tenths / 10);
  const rem = tenths % 10;
  return rem === 0 ? `₹${whole} per day` : `₹${whole}.${rem} per day`;
}

/**
 * Validates seller rental plan list:
 * - 1..5 plans
 * - duration integer 1..365 days
 * - pricePaise integer >= 1000 (₹10)
 * - No two active plans with the same durationDays
 * - Sorted shortest to longest; no active longer plan may cost less than a shorter active plan
 */
export function validateRentalPlans(
  plans: RentalPlanInput[],
  requireAtLeastOneActive = false
): PlanValidationResult {
  if (!Array.isArray(plans) || plans.length === 0) {
    return {
      ok: false,
      code: 'INVALID_PLAN_COUNT',
      error: 'Add between 1 and 5 rental plans.',
      sortedPlans: []
    };
  }
  if (plans.length > MAX_RENTAL_PLANS_PER_BOOK) {
    return {
      ok: false,
      code: 'INVALID_PLAN_COUNT',
      error: `A book can have at most ${MAX_RENTAL_PLANS_PER_BOOK} rental plans.`,
      sortedPlans: []
    };
  }

  for (const p of plans) {
    if (!Number.isInteger(p.durationDays) || p.durationDays < MIN_RENTAL_DAYS || p.durationDays > MAX_RENTAL_DAYS) {
      return {
        ok: false,
        code: 'INVALID_DURATION',
        error: `Duration must be a whole number between ${MIN_RENTAL_DAYS} and ${MAX_RENTAL_DAYS} days.`,
        sortedPlans: []
      };
    }
    if (!Number.isInteger(p.pricePaise) || p.pricePaise < MIN_RENTAL_PRICE_PAISE) {
      return {
        ok: false,
        code: 'INVALID_PRICE',
        error: 'Rental price must be at least ₹10 (1000 paise).',
        sortedPlans: []
      };
    }
  }

  const sorted = [...plans].sort((a, b) => a.durationDays - b.durationDays);
  const activeSorted = sorted.filter((p) => p.isActive);

  if (requireAtLeastOneActive && activeSorted.length === 0) {
    return {
      ok: false,
      code: 'INVALID_PLAN_COUNT',
      error: 'Enable at least one rental plan before turning on rentals for this book.',
      sortedPlans: sorted
    };
  }

  const seenActiveDurations = new Set<number>();
  for (let i = 0; i < activeSorted.length; i++) {
    const cur = activeSorted[i];
    if (seenActiveDurations.has(cur.durationDays)) {
      return {
        ok: false,
        code: 'DUPLICATE_DURATION',
        error: `Duplicate active duration (${cur.durationDays} days). Two active plans cannot share the same duration.`,
        sortedPlans: sorted
      };
    }
    seenActiveDurations.add(cur.durationDays);

    if (i > 0 && cur.pricePaise < activeSorted[i - 1].pricePaise) {
      return {
        ok: false,
        code: 'INVALID_PRICE_ORDER',
        error: `A longer plan (${cur.durationDays} days) cannot cost less than a shorter plan (${activeSorted[i - 1].durationDays} days).`,
        sortedPlans: sorted
      };
    }
  }

  return { ok: true, sortedPlans: sorted };
}

/**
 * Computes UTC rental start & end timestamps:
 * - New rental: starts at payment confirmation `confirmedAtMs`, ends `durationDays * 24h` later.
 * - Extension/Renewal while active rental exists (`existingEndsAtMs > confirmedAtMs`):
 *   starts seamlessly at `existingEndsAtMs` with no gap and no overlap.
 */
export function computeRentalWindow(params: {
  confirmedAtMs: number;
  durationDays: number;
  existingEndsAtMs?: number | null;
}): { startsAtMs: number; endsAtMs: number; isExtension: boolean } {
  const { confirmedAtMs, durationDays, existingEndsAtMs } = params;
  const hasFutureEnd = typeof existingEndsAtMs === 'number' && existingEndsAtMs > confirmedAtMs;
  const startsAtMs = hasFutureEnd ? existingEndsAtMs : confirmedAtMs;
  const endsAtMs = startsAtMs + durationDays * MS_PER_DAY;
  return {
    startsAtMs,
    endsAtMs,
    isExtension: hasFutureEnd
  };
}

/**
 * Computes refund amount in paise:
 * - Full refund (`prorated = false`): full `pricePaise`.
 * - Prorated refund (`prorated = true`): unused remaining ratio before `endsAtMs`, rounded down in integer paise.
 */
export function computeRentalRefundPaise(params: {
  pricePaise: number;
  startsAtMs: number | null;
  endsAtMs: number | null;
  nowMs: number;
  prorated: boolean;
}): number {
  const { pricePaise, startsAtMs, endsAtMs, nowMs, prorated } = params;
  if (!prorated || startsAtMs === null || endsAtMs === null) {
    return pricePaise;
  }
  if (nowMs <= startsAtMs) {
    return pricePaise;
  }
  if (nowMs >= endsAtMs || endsAtMs <= startsAtMs) {
    return 0;
  }
  const totalSpan = endsAtMs - startsAtMs;
  const remaining = endsAtMs - nowMs;
  return Math.max(0, Math.min(pricePaise, Math.floor((pricePaise * remaining) / totalSpan)));
}

export interface RentalLinePricing {
  subtotalMinor: number;
  taxMinor: number;
  taxBreakdown: {
    cgstMinor: number;
    sgstMinor: number;
    igstMinor: number;
    totalTaxMinor: number;
  };
  totalMinor: number;
  currency: SupportedCurrency;
}

export function calculateRentalPricing(params: {
  pricesPaise: number[];
  currency: SupportedCurrency;
  fxRates: Record<string, number>;
  shippingCountry: string;
  shippingState?: string | null;
  sellerState: string;
  indiaGstPercent: number;
  intlVatPercent: number;
}): RentalLinePricing {
  const res = calculateOrderTotals({
    lines: params.pricesPaise.map((p, idx) => ({
      bookId: `rental-${idx}`,
      quantity: 1,
      format: {
        id: `rental-plan-${idx}`,
        bookId: `rental-${idx}`,
        type: 'ebook',
        priceMinor: p,
        salePriceMinor: null,
        stock: null,
        isActive: true
      }
    })),
    coupon: null,
    currency: params.currency,
    fxRates: params.fxRates,
    shippingCountry: params.shippingCountry,
    shippingState: params.shippingState,
    sellerState: params.sellerState,
    indiaGstPercent: params.indiaGstPercent,
    intlVatPercent: params.intlVatPercent
  });
  return {
    subtotalMinor: res.subtotalMinor,
    taxMinor: res.taxMinor,
    taxBreakdown: {
      cgstMinor: res.cgstMinor,
      sgstMinor: res.sgstMinor,
      igstMinor: res.igstMinor,
      totalTaxMinor: res.taxMinor
    },
    totalMinor: res.totalMinor,
    currency: res.currency
  };
}
