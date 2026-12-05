export interface PayoutRecord {
  id: string;
  author_id: string;
  amount_paise: number;
  currency: string;
  status: 'requested' | 'processing' | 'paid' | 'failed';
  reference: string | null;
  requested_at: string;
  paid_at: string | null;
}

export interface PayoutSummaryDto {
  availableBalancePaise: number;
  pendingPayoutPaise: number;
  totalPaidPaise: number;
  minPayoutPaise: number;
  payouts: PayoutRecord[];
}
