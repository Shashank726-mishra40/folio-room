import { describe, it, expect } from 'vitest';
import {
  calculateCommissionSplit,
  calculateOrderTotals,
  convertInrMinor,
  validateCouponForLines,
  CouponRecord,
  PriceableFormat
} from '../server/domain/pricing.js';

const GRID_EBOOK: PriceableFormat = {
  id: 'grid-ebook',
  bookId: 'book-grid',
  type: 'ebook',
  priceMinor: 149900,
  salePriceMinor: null,
  stock: null,
  isActive: true
};

const LOUD_EBOOK_SALE: PriceableFormat = {
  id: 'loud-ebook',
  bookId: 'book-loud',
  type: 'ebook',
  priceMinor: 129900,
  salePriceMinor: 109900,
  stock: null,
  isActive: true
};

describe('Pricing & Money Engine (integer paise/cents)', () => {
  it('computes INR intra-state CGST + SGST accurately to the paisa', () => {
    const res = calculateOrderTotals({
      lines: [{ bookId: 'book-grid', format: GRID_EBOOK, quantity: 1 }],
      currency: 'INR',
      fxRates: { INR: 1, USD: 0.012 },
      shippingCountry: 'IN',
      shippingState: 'MH',
      sellerState: 'MH',
      indiaGstPercent: 12,
      intlVatPercent: 0
    });

    expect(res.subtotalMinor).toBe(149900);
    expect(res.discountMinor).toBe(0);
    expect(res.taxMinor).toBe(17988); // 12% of 149900
    expect(res.cgstMinor).toBe(8994);
    expect(res.sgstMinor).toBe(8994);
    expect(res.igstMinor).toBe(0);
    expect(res.totalMinor).toBe(167888);
  });

  it('computes INR inter-state IGST when state differs from seller state', () => {
    const res = calculateOrderTotals({
      lines: [{ bookId: 'book-loud', format: LOUD_EBOOK_SALE, quantity: 1 }],
      currency: 'INR',
      fxRates: { INR: 1 },
      shippingCountry: 'IN',
      shippingState: 'KA',
      sellerState: 'MH',
      indiaGstPercent: 12,
      intlVatPercent: 0
    });

    // Uses salePriceMinor (109900)
    expect(res.subtotalMinor).toBe(109900);
    expect(res.taxMinor).toBe(13188);
    expect(res.cgstMinor).toBe(0);
    expect(res.sgstMinor).toBe(0);
    expect(res.igstMinor).toBe(13188);
    expect(res.totalMinor).toBe(123088);
  });

  it('validates coupon expiry, usage limit, minimum order, and book scope', () => {
    const baseCoupon: CouponRecord = {
      id: 'c1',
      code: 'SAVE15',
      discountType: 'percent',
      discountValue: 15,
      minOrderMinor: 100000,
      maxUses: 5,
      usedCount: 0,
      expiresAt: '2030-01-01T00:00:00Z',
      applicableBookIds: ['book-grid'],
      isActive: true
    };

    const expired = validateCouponForLines(
      { ...baseCoupon, expiresAt: '2020-01-01T00:00:00Z' },
      [{ bookId: 'book-grid', lineTotalInrMinor: 149900 }],
      149900,
      new Date('2026-01-01T00:00:00Z')
    );
    expect(expired.valid).toBe(false);

    const maxUsed = validateCouponForLines(
      { ...baseCoupon, usedCount: 5 },
      [{ bookId: 'book-grid', lineTotalInrMinor: 149900 }],
      149900
    );
    expect(maxUsed.valid).toBe(false);

    const belowMin = validateCouponForLines(
      { ...baseCoupon, minOrderMinor: 200000 },
      [{ bookId: 'book-grid', lineTotalInrMinor: 149900 }],
      149900
    );
    expect(belowMin.valid).toBe(false);

    const wrongBook = validateCouponForLines(
      baseCoupon,
      [{ bookId: 'book-loud', lineTotalInrMinor: 109900 }],
      109900
    );
    expect(wrongBook.valid).toBe(false);

    const valid = validateCouponForLines(
      baseCoupon,
      [
        { bookId: 'book-grid', lineTotalInrMinor: 149900 },
        { bookId: 'book-loud', lineTotalInrMinor: 109900 }
      ],
      259800
    );
    expect(valid.valid).toBe(true);
    expect(valid.discountInrMinor).toBe(22485); // 15% of book-grid only
  });

  it('converts currency using integer arithmetic and splits commission cleanly', () => {
    const usd = convertInrMinor(149900, 'USD', { INR: 1, USD: 0.012 });
    expect(Number.isInteger(usd)).toBe(true);
    expect(usd).toBe(1799); // $17.99

    const split = calculateCommissionSplit(149900, 15);
    expect(split.platformFeeMinor + split.authorEarningsMinor).toBe(149900);
    expect(split.platformFeeMinor).toBe(22485);
    expect(split.authorEarningsMinor).toBe(127415);
  });
});
