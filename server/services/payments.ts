import { CONFIG } from '../config.js';
import { hmacSha256Hex, randomId, safeCompareHex } from '../crypto.js';

export type PaymentGateway = 'razorpay' | 'stripe';

export interface GatewayOrderResult {
  gateway: PaymentGateway;
  gatewayOrderId: string;
  keyId?: string;
  checkoutUrl?: string;
  testMode: boolean;
}

export async function createGatewayOrder(params: {
  gateway: PaymentGateway;
  orderId: string;
  orderNumber: string;
  amountMinor: number;
  currency: string;
  customerEmail: string;
}): Promise<GatewayOrderResult> {
  if (params.gateway === 'razorpay') {
    const isSimulated =
      !CONFIG.razorpayKeyId ||
      !CONFIG.razorpayKeySecret ||
      CONFIG.razorpayKeyId.includes('folio_demo') ||
      CONFIG.razorpayKeyId.includes('replace_me');

    if (!isSimulated) {
      const auth = Buffer.from(`${CONFIG.razorpayKeyId}:${CONFIG.razorpayKeySecret}`).toString('base64');
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: params.amountMinor,
          currency: params.currency,
          receipt: params.orderNumber,
          notes: { orderId: params.orderId }
        })
      });
      if (res.ok) {
        const data = (await res.json()) as { id: string };
        return {
          gateway: 'razorpay',
          gatewayOrderId: data.id,
          keyId: CONFIG.razorpayKeyId,
          testMode: false
        };
      }
    }

    return {
      gateway: 'razorpay',
      gatewayOrderId: randomId('order_rzp_test'),
      keyId: CONFIG.razorpayKeyId,
      testMode: true
    };
  }

  // Stripe Checkout Session (international cards)
  const isSimulatedStripe =
    !CONFIG.stripeSecretKey ||
    CONFIG.stripeSecretKey.includes('folio_demo') ||
    CONFIG.stripeSecretKey.includes('replace_me');

  if (!isSimulatedStripe) {
    const body = new URLSearchParams({
      mode: 'payment',
      customer_email: params.customerEmail,
      success_url: `${CONFIG.appUrl}/library?paid=${encodeURIComponent(params.orderNumber)}`,
      cancel_url: `${CONFIG.appUrl}/?checkout=cancelled`,
      'line_items[0][price_data][currency]': params.currency.toLowerCase(),
      'line_items[0][price_data][product_data][name]': `Folio Room Order ${params.orderNumber}`,
      'line_items[0][price_data][unit_amount]': String(params.amountMinor),
      'line_items[0][quantity]': '1',
      'metadata[orderId]': params.orderId
    });
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CONFIG.stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });
    if (res.ok) {
      const data = (await res.json()) as { id: string; url?: string };
      return {
        gateway: 'stripe',
        gatewayOrderId: data.id,
        checkoutUrl: data.url,
        testMode: false
      };
    }
  }

  return {
    gateway: 'stripe',
    gatewayOrderId: randomId('cs_test'),
    testMode: true
  };
}

export function signRazorpayPayment(gatewayOrderId: string, paymentId: string): string {
  return hmacSha256Hex(CONFIG.razorpayKeySecret, `${gatewayOrderId}|${paymentId}`);
}

export function verifyRazorpayPaymentSignature(
  gatewayOrderId: string,
  paymentId: string,
  signature: string
): boolean {
  const expected = signRazorpayPayment(gatewayOrderId, paymentId);
  return safeCompareHex(expected, signature);
}

export function signRazorpayWebhook(rawBody: string | Buffer): string {
  return hmacSha256Hex(CONFIG.razorpayWebhookSecret, rawBody);
}

export function verifyRazorpayWebhookSignature(
  rawBody: string | Buffer,
  signature: string | undefined
): boolean {
  if (!signature) return false;
  const expected = signRazorpayWebhook(rawBody);
  return safeCompareHex(expected, signature);
}

export function signStripeWebhook(rawBody: string | Buffer, timestampSec?: number): string {
  const ts = timestampSec ?? Math.floor(Date.now() / 1000);
  const v1 = hmacSha256Hex(CONFIG.stripeWebhookSecret, `${ts}.${rawBody.toString('utf8')}`);
  return `t=${ts},v1=${v1}`;
}

export function verifyStripeWebhookSignature(
  rawBody: string | Buffer,
  sigHeader: string | undefined,
  toleranceSec = 300
): boolean {
  if (!sigHeader) return false;
  const parts = sigHeader.split(',').reduce<Record<string, string>>((acc, part) => {
    const [k, v] = part.split('=');
    if (k && v) acc[k.trim()] = v.trim();
    return acc;
  }, {});

  const ts = Number(parts.t);
  const v1 = parts.v1;
  if (!ts || !v1) return false;

  const age = Math.abs(Math.floor(Date.now() / 1000) - ts);
  if (age > toleranceSec) return false;

  const expected = hmacSha256Hex(CONFIG.stripeWebhookSecret, `${ts}.${rawBody.toString('utf8')}`);
  return safeCompareHex(expected, v1);
}
