import type { DbConnection } from '../../db/client.js';
import { sha256Hex } from '../../core/crypto.js';
import { nowIso } from '../../core/time.js';
import type { PaymentGatewayName } from '../../integrations/payments.js';
import type { PaymentEventRecord } from './types.js';

export class PaymentsRepository {
  constructor(private readonly db: DbConnection) {}

  findByGatewayEvent(gateway: PaymentGatewayName, eventId: string): PaymentEventRecord | undefined {
    return this.db
      .prepare('SELECT * FROM payment_events WHERE gateway = ? AND event_id = ?')
      .get(gateway, eventId) as PaymentEventRecord | undefined;
  }

  findById(id: string): PaymentEventRecord | undefined {
    return this.db.prepare('SELECT * FROM payment_events WHERE id = ?').get(id) as
      | PaymentEventRecord
      | undefined;
  }

  insertReceived(data: {
    id: string;
    gateway: PaymentGatewayName;
    eventId: string;
    eventType: string;
    orderId: string | null;
    payloadJson: string;
  }): PaymentEventRecord {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO payment_events (
          id, gateway, event_id, type, order_id, payload_hash, raw_payload,
          received_at, processed_at, status, error_message, retry_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'received', NULL, 0, ?, ?)`,
      )
      .run(
        data.id,
        data.gateway,
        data.eventId,
        data.eventType,
        data.orderId,
        sha256Hex(data.payloadJson),
        data.payloadJson,
        ts,
        ts,
        ts,
      );
    return this.findById(data.id)!;
  }

  markProcessed(id: string, orderId: string | null): void {
    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE payment_events
         SET status = 'processed', order_id = COALESCE(?, order_id), error_message = NULL,
             processed_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(orderId, ts, ts, id);
  }

  markFailed(id: string, errorMessage: string, orderId?: string | null): void {
    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE payment_events
         SET status = 'failed', order_id = COALESCE(?, order_id), error_message = ?,
             retry_count = retry_count + 1, updated_at = ?
         WHERE id = ?`,
      )
      .run(orderId ?? null, errorMessage.slice(0, 500), ts, id);
  }

  listFailed(): PaymentEventRecord[] {
    return this.db
      .prepare("SELECT * FROM payment_events WHERE status = 'failed' ORDER BY received_at DESC")
      .all() as PaymentEventRecord[];
  }
}
