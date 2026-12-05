import type { PaymentGatewayName } from '../../integrations/payments.js';

export interface WebhookProcessResult {
  eventId: string;
  gateway: PaymentGatewayName;
  outcome: 'processed' | 'idempotent_replay' | 'review_required' | 'ignored';
  orderId: string | null;
}
