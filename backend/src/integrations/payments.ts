import crypto from 'node:crypto';
import type { BackendConfig } from '../config/env.js';
import { hmacSha256Hex, timingSafeEqualHex } from '../core/crypto.js';

export type PaymentGatewayName = 'razorpay' | 'stripe';

export interface CreateGatewayOrderInput {
  orderId: string;
  orderNumber: string;
  amountPaise: number;
  currency: 'INR' | 'USD' | 'EUR';
  receiptEmail: string;
}

export interface CreateGatewayOrderResult {
  gateway: PaymentGatewayName;
  gatewayOrderId: string;
  clientPayload: Record<string, unknown>;
}

export interface RefundGatewayInput {
  gatewayPaymentId: string;
  amountPaise: number;
  reason?: string;
}

export interface RefundGatewayResult {
  gatewayRefundId: string;
  status: 'processed' | 'pending';
}

export interface VerifiedWebhookEvent {
  gateway: PaymentGatewayName;
  eventId: string;
  eventType:
    | 'payment.captured'
    | 'payment.failed'
    | 'refund.created'
    | 'refund.failed'
    | 'dispute.created'
    | 'unknown';
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  amountPaise?: number;
  currency?: string;
  orderIdHint?: string;
  rawPayload: Record<string, unknown>;
}

export interface PaymentGateway {
  readonly name: PaymentGatewayName;
  createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult>;
  refundPayment(input: RefundGatewayInput): Promise<RefundGatewayResult>;
  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): VerifiedWebhookEvent | null;
}

export class RazorpayGateway implements PaymentGateway {
  readonly name = 'razorpay' as const;

  constructor(private readonly config: BackendConfig) {}

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    const gatewayOrderId = `order_rzp_${input.orderId.replace(/-/g, '').slice(0, 16)}`;
    return {
      gateway: 'razorpay',
      gatewayOrderId,
      clientPayload: {
        keyId: this.config.RAZORPAY_KEY_ID,
        orderId: gatewayOrderId,
        amountPaise: input.amountPaise,
        currency: input.currency,
        receipt: input.orderNumber,
      },
    };
  }

  async refundPayment(input: RefundGatewayInput): Promise<RefundGatewayResult> {
    return {
      gatewayRefundId: `rfnd_rzp_${crypto.randomBytes(8).toString('hex')}`,
      status: input.amountPaise > 0 ? 'processed' : 'pending',
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): VerifiedWebhookEvent | null {
    if (!signatureHeader) return null;
    const expected = hmacSha256Hex(rawBody, this.config.RAZORPAY_WEBHOOK_SECRET);
    if (!timingSafeEqualHex(expected, signatureHeader.trim())) return null;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    } catch {
      return null;
    }

    const eventName = typeof payload.event === 'string' ? payload.event : 'unknown';
    const paymentEntity = ((payload.payload as Record<string, unknown> | undefined)?.payment as
      | Record<string, unknown>
      | undefined)?.entity as Record<string, unknown> | undefined;
    const refundEntity = ((payload.payload as Record<string, unknown> | undefined)?.refund as
      | Record<string, unknown>
      | undefined)?.entity as Record<string, unknown> | undefined;
    const entity = paymentEntity ?? refundEntity ?? {};
    const notes = (entity.notes as Record<string, unknown> | undefined) ?? {};

    let eventType: VerifiedWebhookEvent['eventType'] = 'unknown';
    if (eventName === 'payment.captured' || eventName === 'order.paid') eventType = 'payment.captured';
    else if (eventName === 'payment.failed') eventType = 'payment.failed';
    else if (eventName === 'refund.created' || eventName === 'refund.processed') eventType = 'refund.created';
    else if (eventName === 'refund.failed') eventType = 'refund.failed';
    else if (eventName === 'payment.dispute.created') eventType = 'dispute.created';

    const eventId =
      (typeof payload.event_id === 'string' && payload.event_id) ||
      `${eventName}:${String(entity.id ?? '')}`;

    return {
      gateway: 'razorpay',
      eventId,
      eventType,
      gatewayOrderId: typeof entity.order_id === 'string' ? entity.order_id : undefined,
      gatewayPaymentId:
        typeof entity.payment_id === 'string'
          ? entity.payment_id
          : typeof entity.id === 'string'
            ? entity.id
            : undefined,
      amountPaise: typeof entity.amount === 'number' ? entity.amount : undefined,
      currency: typeof entity.currency === 'string' ? entity.currency : undefined,
      orderIdHint: typeof notes.orderId === 'string' ? notes.orderId : undefined,
      rawPayload: payload,
    };
  }
}

export class StripeGateway implements PaymentGateway {
  readonly name = 'stripe' as const;

  constructor(private readonly config: BackendConfig) {}

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    const gatewayOrderId = `cs_test_${input.orderId.replace(/-/g, '').slice(0, 18)}`;
    return {
      gateway: 'stripe',
      gatewayOrderId,
      clientPayload: {
        sessionId: gatewayOrderId,
        checkoutUrl: `${this.config.APP_BASE_URL}/checkout/stripe/${gatewayOrderId}`,
        amountPaise: input.amountPaise,
        currency: input.currency.toLowerCase(),
      },
    };
  }

  async refundPayment(input: RefundGatewayInput): Promise<RefundGatewayResult> {
    return {
      gatewayRefundId: `re_stripe_${crypto.randomBytes(8).toString('hex')}`,
      status: input.amountPaise > 0 ? 'processed' : 'pending',
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): VerifiedWebhookEvent | null {
    if (!signatureHeader) return null;
    const parts = Object.fromEntries(
      signatureHeader.split(',').map((segment) => {
        const idx = segment.indexOf('=');
        return idx === -1 ? [segment.trim(), ''] : [segment.slice(0, idx).trim(), segment.slice(idx + 1).trim()];
      }),
    );
    const timestamp = parts.t;
    const v1 = parts.v1;
    if (!timestamp || !v1) return null;

    const signedPayload = Buffer.concat([
      Buffer.from(`${timestamp}.`, 'utf8'),
      rawBody,
    ]);
    const expected = hmacSha256Hex(signedPayload, this.config.STRIPE_WEBHOOK_SECRET);
    if (!timingSafeEqualHex(expected, v1)) return null;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    } catch {
      return null;
    }

    const type = typeof payload.type === 'string' ? payload.type : 'unknown';
    const obj = ((payload.data as Record<string, unknown> | undefined)?.object ?? {}) as Record<
      string,
      unknown
    >;
    const metadata = (obj.metadata as Record<string, unknown> | undefined) ?? {};

    let eventType: VerifiedWebhookEvent['eventType'] = 'unknown';
    if (type === 'checkout.session.completed' || type === 'payment_intent.succeeded') {
      eventType = 'payment.captured';
    } else if (type === 'payment_intent.payment_failed') {
      eventType = 'payment.failed';
    } else if (type === 'charge.refunded') {
      eventType = 'refund.created';
    } else if (type === 'charge.refund.updated' && obj.status === 'failed') {
      eventType = 'refund.failed';
    } else if (type === 'charge.dispute.created') {
      eventType = 'dispute.created';
    }

    return {
      gateway: 'stripe',
      eventId: typeof payload.id === 'string' ? payload.id : `${type}:${String(obj.id ?? '')}`,
      eventType,
      gatewayOrderId:
        typeof obj.id === 'string' && obj.id.startsWith('cs_')
          ? obj.id
          : typeof metadata.gatewayOrderId === 'string'
            ? metadata.gatewayOrderId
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
      orderIdHint: typeof metadata.orderId === 'string' ? metadata.orderId : undefined,
      rawPayload: payload,
    };
  }
}

export class PaymentGatewayRegistry {
  private readonly gateways: Record<PaymentGatewayName, PaymentGateway>;

  constructor(config: BackendConfig) {
    this.gateways = {
      razorpay: new RazorpayGateway(config),
      stripe: new StripeGateway(config),
    };
  }

  get(name: PaymentGatewayName): PaymentGateway {
    return this.gateways[name];
  }
}

export function signRazorpayWebhookPayload(rawBody: Buffer, secret: string): string {
  return hmacSha256Hex(rawBody, secret);
}

export function signStripeWebhookPayload(
  rawBody: Buffer,
  secret: string,
  timestamp = Math.floor(Date.now() / 1000),
): string {
  const sig = hmacSha256Hex(Buffer.concat([Buffer.from(`${timestamp}.`, 'utf8'), rawBody]), secret);
  return `t=${timestamp},v1=${sig}`;
}
