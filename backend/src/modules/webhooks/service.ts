import { Errors } from '../../core/errors.js';
import { uuidv7 } from '../../core/ids.js';
import type { Logger } from '../../core/logger.js';
import {
  type PaymentGatewayName,
  type PaymentGatewayRegistry,
  type VerifiedWebhookEvent,
} from '../../integrations/payments.js';
import { CacheKeys, type RedisStore } from '../../integrations/redis.js';
import type { JobQueue } from '../../jobs/queue.js';
import type { PaymentsRepository } from '../payments/repository.js';
import type { WebhooksRepository } from './repository.js';
import type { WebhookProcessResult } from './types.js';

export class WebhooksService {
  private simulateFailureForNextEvent: string | null = null;

  constructor(
    private readonly repo: WebhooksRepository,
    private readonly paymentsRepo: PaymentsRepository,
    private readonly gateways: PaymentGatewayRegistry,
    private readonly redis: RedisStore,
    private readonly queue: JobQueue,
    private readonly logger: Logger,
  ) {}

  /** Test/fault-injection hook to simulate transient DB failure inside webhook processing */
  injectTransientFailureOnce(eventId: string): void {
    this.simulateFailureForNextEvent = eventId;
  }

  async handleIncomingWebhook(
    gatewayName: PaymentGatewayName,
    rawBody: Buffer | undefined,
    signatureHeader: string | undefined,
  ): Promise<WebhookProcessResult> {
    if (!rawBody || rawBody.length === 0 || !signatureHeader) {
      this.logger.warn('webhook.signature_missing', { gateway: gatewayName });
      throw Errors.unauthorized('INVALID_WEBHOOK_SIGNATURE', 'Missing webhook payload or signature');
    }

    const gateway = this.gateways.get(gatewayName);
    const verified = gateway.verifyWebhookSignature(rawBody, signatureHeader);
    if (!verified) {
      this.logger.warn('webhook.signature_invalid', { gateway: gatewayName });
      throw Errors.unauthorized('INVALID_WEBHOOK_SIGNATURE', 'Webhook signature verification failed');
    }

    const existing = this.paymentsRepo.findByGatewayEvent(gatewayName, verified.eventId);
    if (existing?.status === 'processed') {
      return {
        eventId: verified.eventId,
        gateway: gatewayName,
        outcome: 'idempotent_replay',
        orderId: existing.order_id,
      };
    }

    const eventRow =
      existing ??
      this.paymentsRepo.insertReceived({
        id: uuidv7(),
        gateway: gatewayName,
        eventId: verified.eventId,
        eventType: verified.eventType,
        orderId: null,
        payloadJson: JSON.stringify(verified.rawPayload),
      });

    return this.executeEventProcessing(eventRow.id, verified);
  }

  async retryFailedEvent(paymentEventId: string): Promise<WebhookProcessResult> {
    const row = this.paymentsRepo.findById(paymentEventId);
    if (!row) throw Errors.notFound('PAYMENT_EVENT_NOT_FOUND', 'Payment event not found');
    if (row.status === 'processed') {
      return {
        eventId: row.event_id,
        gateway: row.gateway,
        outcome: 'idempotent_replay',
        orderId: row.order_id,
      };
    }

    const payload = row.raw_payload ? (JSON.parse(row.raw_payload) as Record<string, unknown>) : {};
    const obj = ((payload.data as Record<string, unknown> | undefined)?.object ??
      ((payload.payload as Record<string, unknown> | undefined)?.payment as Record<string, unknown> | undefined)
        ?.entity ??
      {}) as Record<string, unknown>;
    const notes = (obj.notes as Record<string, unknown> | undefined) ?? {};
    const metadata = (obj.metadata as Record<string, unknown> | undefined) ?? {};

    const reconstructed: VerifiedWebhookEvent = {
      gateway: row.gateway,
      eventId: row.event_id,
      eventType: row.type as VerifiedWebhookEvent['eventType'],
      gatewayOrderId:
        typeof obj.order_id === 'string'
          ? obj.order_id
          : typeof obj.id === 'string' && obj.id.startsWith('cs_')
            ? obj.id
            : undefined,
      gatewayPaymentId:
        typeof obj.payment_intent === 'string'
          ? obj.payment_intent
          : typeof obj.id === 'string'
            ? obj.id
            : undefined,
      amountPaise:
        typeof obj.amount_total === 'number'
          ? obj.amount_total
          : typeof obj.amount === 'number'
            ? obj.amount
            : undefined,
      currency: typeof obj.currency === 'string' ? obj.currency.toUpperCase() : undefined,
      orderIdHint:
        typeof notes.orderId === 'string'
          ? notes.orderId
          : typeof metadata.orderId === 'string'
            ? metadata.orderId
            : row.order_id ?? undefined,
      rawPayload: payload,
    };

    return this.executeEventProcessing(row.id, reconstructed);
  }

  private async executeEventProcessing(
    eventRowId: string,
    event: VerifiedWebhookEvent,
  ): Promise<WebhookProcessResult> {
    const order = this.repo.findOrderForEvent(
      event.gatewayOrderId,
      event.gatewayPaymentId,
      event.orderIdHint,
    );
    if (!order) {
      this.paymentsRepo.markFailed(eventRowId, 'ORDER_NOT_FOUND');
      throw Errors.notFound('ORDER_NOT_FOUND', 'Order referenced by webhook was not found');
    }

    try {
      if (this.simulateFailureForNextEvent === event.eventId) {
        this.simulateFailureForNextEvent = null;
        throw new Error('SIMULATED_TRANSIENT_FAILURE');
      }

      if (event.eventType === 'payment.captured') {
        if (
          (event.amountPaise !== undefined && event.amountPaise !== order.total_paise) ||
          (event.currency !== undefined && event.currency.toUpperCase() !== order.currency)
        ) {
          this.repo.markOrderReviewRequired(order.id);
          this.paymentsRepo.markProcessed(eventRowId, order.id);
          this.logger.warn('webhook.amount_mismatch_review_required', {
            orderId: order.id,
            expectedPaise: order.total_paise,
            receivedPaise: event.amountPaise,
          });
          return {
            eventId: event.eventId,
            gateway: event.gateway,
            outcome: 'review_required',
            orderId: order.id,
          };
        }

        const isDirectRentalOrder = (order.idempotency_key ?? '').startsWith('rental:');
        const result = this.repo.applyCapturedPaymentAtomically({
          order,
          gatewayPaymentId: event.gatewayPaymentId ?? null,
          clearUserCart: !isDirectRentalOrder,
        });

        this.paymentsRepo.markProcessed(eventRowId, order.id);
        await this.redis.delByPrefix(CacheKeys.catalogPrefix);

        const recipientEmail = this.repo.getUserEmail(order.user_id);
        if (recipientEmail) {
          await this.queue.enqueue('emails:send', {
            to: recipientEmail,
            subject: `Folio Room receipt for ${order.number}`,
            template: 'order_receipt',
            text: `Order ${order.number} confirmed (${result.finalStatus}).`,
            html: `<p>Order <strong>${order.number}</strong> confirmed.</p>`,
          });
        }

        for (const bookId of result.ebookBookIds) {
          await this.queue.enqueue('ebooks:watermark', { userId: order.user_id, bookId });
        }

        return {
          eventId: event.eventId,
          gateway: event.gateway,
          outcome: 'processed',
          orderId: order.id,
        };
      }

      if (event.eventType === 'payment.failed') {
        this.repo.markOrderFailed(order.id);
        this.paymentsRepo.markProcessed(eventRowId, order.id);
        return {
          eventId: event.eventId,
          gateway: event.gateway,
          outcome: 'processed',
          orderId: order.id,
        };
      }

      if (event.eventType === 'refund.created') {
        this.repo.markOrderRefundedFromWebhook(order.id);
        this.paymentsRepo.markProcessed(eventRowId, order.id);
        return {
          eventId: event.eventId,
          gateway: event.gateway,
          outcome: 'processed',
          orderId: order.id,
        };
      }

      this.paymentsRepo.markProcessed(eventRowId, order.id);
      return {
        eventId: event.eventId,
        gateway: event.gateway,
        outcome: 'ignored',
        orderId: order.id,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Webhook processing failed';
      this.paymentsRepo.markFailed(eventRowId, msg, order.id);
      await this.queue.enqueue('payments:retry', { paymentEventId: eventRowId }, { delayMs: 60_000 });
      throw err;
    }
  }
}
