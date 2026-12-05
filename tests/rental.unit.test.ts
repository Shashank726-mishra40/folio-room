import { describe, expect, it } from 'vitest';
import {
  MS_PER_DAY,
  calcPerDayPaise,
  calcPerDayTenthsRupees,
  calculateRentalPricing,
  computeRentalRefundPaise,
  computeRentalWindow,
  formatPerDayInrLabel,
  validateRentalPlans
} from '../server/modules/rental/domain.js';

describe('Rental Module Unit Math & Validation', () => {
  it('computes UTC expiry windows cleanly without float drift', () => {
    const startMs = Date.UTC(2026, 11, 1, 10, 0, 0);
    const win = computeRentalWindow({
      confirmedAtMs: startMs,
      durationDays: 7,
      existingEndsAtMs: null
    });

    expect(win.isExtension).toBe(false);
    expect(win.startsAtMs).toBe(startMs);
    expect(win.endsAtMs).toBe(startMs + 7 * MS_PER_DAY);
  });

  it('extends active rentals seamlessly from existing ends_at with no gap or overlap', () => {
    const initialEndMs = Date.UTC(2026, 11, 8, 10, 0, 0);
    const paidAtMs = Date.UTC(2026, 11, 5, 14, 30, 0);

    const ext = computeRentalWindow({
      confirmedAtMs: paidAtMs,
      durationDays: 30,
      existingEndsAtMs: initialEndMs
    });

    expect(ext.isExtension).toBe(true);
    expect(ext.startsAtMs).toBe(initialEndMs);
    expect(ext.endsAtMs).toBe(initialEndMs + 30 * MS_PER_DAY);
  });

  it('validates rental plans against duplicate active durations, price inversions, and bounds', () => {
    const dup = validateRentalPlans([
      { durationDays: 7, pricePaise: 19900, isActive: true },
      { durationDays: 7, pricePaise: 24900, isActive: true }
    ]);
    expect(dup.ok).toBe(false);
    expect(dup.code).toBe('DUPLICATE_DURATION');

    const invertedPrice = validateRentalPlans([
      { durationDays: 30, pricePaise: 14900, isActive: true },
      { durationDays: 7, pricePaise: 19900, isActive: true }
    ]);
    expect(invertedPrice.ok).toBe(false);
    expect(invertedPrice.code).toBe('INVALID_PRICE_ORDER');

    const tooCheap = validateRentalPlans([{ durationDays: 7, pricePaise: 900, isActive: true }]);
    expect(tooCheap.ok).toBe(false);
    expect(tooCheap.code).toBe('INVALID_PRICE');

    const valid = validateRentalPlans([
      { durationDays: 30, pricePaise: 49900, isActive: true },
      { durationDays: 7, pricePaise: 19900, isActive: true }
    ]);
    expect(valid.ok).toBe(true);
    expect(valid.sortedPlans.map((p) => p.durationDays)).toEqual([7, 30]);
  });

  it('rounds per-day costs and integer prorated/full refunds accurately to the paisa', () => {
    expect(calcPerDayPaise(19900, 7)).toBe(2843);
    expect(calcPerDayTenthsRupees(19900, 7)).toBe(284);
    expect(formatPerDayInrLabel(19900, 7)).toBe('₹28.4 per day');
    expect(formatPerDayInrLabel(30000, 30)).toBe('₹10 per day');

    const s = Date.UTC(2026, 11, 1, 0, 0, 0);
    const e = s + 10 * MS_PER_DAY;
    const halfway = s + 5 * MS_PER_DAY;

    expect(
      computeRentalRefundPaise({ pricePaise: 20000, startsAtMs: s, endsAtMs: e, nowMs: halfway, prorated: false })
    ).toBe(20000);
    expect(
      computeRentalRefundPaise({ pricePaise: 20000, startsAtMs: s, endsAtMs: e, nowMs: halfway, prorated: true })
    ).toBe(10000);

    const taxMh = calculateRentalPricing({
      pricesPaise: [19900],
      currency: 'INR',
      fxRates: { INR: 1, USD: 0.012 },
      shippingCountry: 'IN',
      shippingState: 'MH',
      sellerState: 'MH',
      indiaGstPercent: 12,
      intlVatPercent: 0
    });
    expect(taxMh.subtotalMinor).toBe(19900);
    expect(taxMh.taxMinor).toBe(2388);
    expect(taxMh.taxBreakdown.cgstMinor).toBe(1194);
    expect(taxMh.taxBreakdown.sgstMinor).toBe(1194);
    expect(taxMh.totalMinor).toBe(22288);
  });
});
