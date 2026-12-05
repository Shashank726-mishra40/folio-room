export interface CartRecord {
  id: string;
  user_id: string | null;
  guest_token_hash: string | null;
  coupon_code: string | null;
  created_at: string;
  updated_at: string;
}

export interface CartItemRow {
  id: string;
  cart_id: string;
  book_id: string | null;
  book_format_id: string | null;
  rental_plan_id: string | null;
  quantity: number;
  created_at: string;
  updated_at: string;
}

export interface ComputedCartItemDto {
  id: string;
  kind: 'purchase' | 'rental';
  bookId: string;
  bookSlug: string;
  bookTitle: string;
  formatId: string | null;
  formatType: 'hardcover' | 'paperback' | 'ebook' | null;
  rentalPlanId: string | null;
  rentalDurationDays: number | null;
  quantity: number;
  unitPricePaise: number;
  lineSubtotalPaise: number;
  stockAvailable: number | null;
  inStock: boolean;
}

export interface ComputedCartDto {
  id: string;
  couponCode: string | null;
  currency: string;
  items: ComputedCartItemDto[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
  cartDigest: string;
}
