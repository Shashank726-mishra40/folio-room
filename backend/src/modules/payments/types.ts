export interface PaymentEventRecord {
  id: string;
  gateway: 'razorpay' | 'stripe';
  event_id: string;
  type: string;
  order_id: string | null;
  status: 'received' | 'processed' | 'failed';
  payload_hash: string;
  raw_payload: string | null;
  error_message: string | null;
  retry_count: number;
  received_at: string;
  processed_at: string | null;
}
