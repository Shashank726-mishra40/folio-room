export type OrderStatus =
  | 'pending'
  | 'paid'
  | 'review_required'
  | 'fulfilled'
  | 'cancelled'
  | 'refunded'
  | 'partially_refunded'
  | 'failed';

export interface OrderRecord {
  id: string;
  user_id: string;
  number: string;
  status: OrderStatus;
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  total_paise: number;
  currency: 'INR' | 'USD' | 'EUR';
  coupon_code: string | null;
  gateway: 'razorpay' | 'stripe';
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  idempotency_key: string | null;
  shipping_address: string | null;
  shipping_state: string | null;
  shipping_country: string;
  shipping_status: string | null;
  tracking_number: string | null;
  carrier: string | null;
  shipped_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderItemRecord {
  id: string;
  order_id: string;
  book_id: string;
  author_id: string | null;
  book_format_id: string | null;
  rental_plan_id: string | null;
  item_kind: 'purchase' | 'rental';
  title_snapshot: string;
  unit_price_paise: number;
  discount_paise: number;
  quantity: number;
  line_tax_paise: number;
  line_total_paise: number;
  commission_paise: number;
  author_net_paise: number;
  created_at: string;
  updated_at: string;
}
