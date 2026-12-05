export interface RentalOfferRecord {
  id: string;
  book_id: string;
  is_enabled: number;
  created_at: string;
  updated_at: string;
}

export interface RentalPlanRecord {
  id: string;
  offer_id: string;
  duration_days: number;
  price_paise: number;
  currency: 'INR' | 'USD' | 'EUR';
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface RentalRecord {
  id: string;
  user_id: string;
  book_id: string;
  plan_id: string;
  order_id: string | null;
  order_item_id: string | null;
  chain_id: string;
  duration_days: number;
  status: 'pending_payment' | 'active' | 'expired' | 'refunded' | 'cancelled';
  price_paise: number;
  currency: 'INR' | 'USD' | 'EUR';
  starts_at: string | null;
  ends_at: string | null;
  reminder_sent: number;
  created_at: string;
  updated_at: string;
}
