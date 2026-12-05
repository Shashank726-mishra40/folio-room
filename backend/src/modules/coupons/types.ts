export interface CouponRecord {
  id: string;
  code: string;
  type: 'percent' | 'flat';
  value: number; // bps for percent (1500 = 15%), paise for flat
  applies_to_rentals: number;
  min_order_paise: number;
  max_discount_paise: number | null;
  max_uses: number;
  uses_count: number;
  starts_at: string | null;
  ends_at: string | null;
  applicable_book_ids: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface CouponValidationResult {
  coupon: CouponRecord;
  discountPaise: number;
}
