import { Router } from 'express';
import { z } from 'zod';
import { DbInstance, getPlatformSettings } from '../db.js';
import { CONFIG, SUPPORTED_CURRENCIES, SupportedCurrency } from '../config.js';
import { calculateOrderTotals, PriceableFormat } from '../domain/pricing.js';
import { encryptSensitive, randomId, sha256Hex } from '../crypto.js';
import { requireAuth } from '../middleware/auth.js';
import { loadCouponByCode } from './cart.js';
import {
  createGatewayOrder,
  signRazorpayWebhook,
  signStripeWebhook,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature
} from '../services/payments.js';
import { createSignedDownloadUrl } from '../services/storage.js';
import { sendOrderConfirmationEmail } from '../services/email.js';
import { isRentalEnabled } from '../modules/rental/featureFlag.js';
import { activateRentalsForOrder } from '../modules/rental/service.js';

const createOrderSchema = z.object({
  gateway: z.enum(['razorpay', 'stripe']),
  paymentMethod: z.string().min(2).max(40).optional(),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional(),
  couponCode: z.string().max(40).optional().nullable(),
  shippingCountry: z.string().length(2).optional().default('IN'),
  shippingState: z.string().max(40).optional().nullable(),
  shippingAddress: z
    .object({
      fullName: z.string().min(2).max(100),
      phone: z.string().min(6).max(30),
      line1: z.string().min(3).max(200),
      city: z.string().min(2).max(80),
      state: z.string().min(2).max(60),
      postalCode: z.string().min(3).max(20),
      country: z.string().length(2).default('IN')
    })
    .optional()
    .nullable()
});

function formatMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2
  }).format(minor / 100);
}

/**
 * Idempotently transitions a pending order to paid, decrements physical stock,
 * increments coupon usage, grants ebook entitlements, clears user cart, and sends email.
 */
export async function processVerifiedPayment(
  db: DbInstance,
  params: {
    orderId: string;
    gateway: 'razorpay' | 'stripe';
    gatewayPaymentId: string;
    eventId: string;
    payloadHash: string;
  }
): Promise<{ alreadyProcessed: boolean; order: Record<string, any> }> {
  const existingEvent = db
    .prepare('SELECT id FROM webhook_events WHERE event_id = ?')
    .get(params.eventId) as { id: string } | undefined;

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.orderId) as
    | Record<string, any>
    | undefined;

  if (!order) {
    throw new Error('Order not found');
  }

  if (existingEvent || order.status === 'paid' || order.status === 'fulfilled') {
    return { alreadyProcessed: true, order };
  }

  if (order.status === 'refunded') {
    return { alreadyProcessed: true, order };
  }

  const orderItems = db
    .prepare(
      `SELECT oi.*, b.title, b.ebook_s3_key
       FROM order_items oi
       JOIN books b ON b.id = oi.book_id
       WHERE oi.order_id = ?`
    )
    .all(order.id) as Array<Record<string, any>>;

  const grantedEntitlements: Array<{ entitlementId: string; bookId: string; title: string; s3Key: string }> = [];

  db.transaction(() => {
    db.prepare(
      'INSERT INTO webhook_events (id, gateway, event_id, payload_hash) VALUES (?, ?, ?, ?)'
    ).run(randomId('whe'), params.gateway, params.eventId, params.payloadHash);

    const hasPhysical = orderItems.some((i) => i.format_type !== 'ebook');

    db.prepare(
      `UPDATE orders
       SET status = 'paid',
           gateway_payment_id = ?,
           shipping_status = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(params.gatewayPaymentId, hasPhysical ? 'processing' : null, order.id);

    for (const item of orderItems) {
      if (item.format_type === 'ebook') {
        const entId = randomId('ent');
        db.prepare(
          `INSERT OR IGNORE INTO entitlements (id, user_id, book_id, format_id, order_id, downloads_used, max_downloads)
           VALUES (?, ?, ?, ?, ?, 0, 5)`
        ).run(entId, order.user_id, item.book_id, item.format_id, order.id);
        grantedEntitlements.push({
          entitlementId: entId,
          bookId: item.book_id,
          title: item.title,
          s3Key: item.ebook_s3_key || `ebooks/${item.book_id}.pdf`
        });
      } else {
        db.prepare(
          `UPDATE formats
           SET stock = MAX(0, COALESCE(stock, 0) - ?)
           WHERE id = ? AND stock IS NOT NULL`
        ).run(item.quantity, item.format_id);
      }
    }

    if (order.coupon_code) {
      db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE code = ?').run(order.coupon_code);
    }

    // Clear user's cart items on confirmed payment
    const userCart = db.prepare('SELECT id FROM carts WHERE user_id = ?').get(order.user_id) as
      | { id: string }
      | undefined;
    if (userCart) {
      db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(userCart.id);
      db.prepare('UPDATE carts SET coupon_code = NULL WHERE id = ?').run(userCart.id);
    }

    db.prepare(
      `INSERT INTO payment_logs (id, order_id, gateway, event, status, reference_id)
       VALUES (?, ?, ?, 'payment.captured', 'paid', ?)`
    ).run(randomId('plog'), order.id, params.gateway, params.gatewayPaymentId);
  })();

  if (isRentalEnabled()) {
    activateRentalsForOrder(db, {
      orderId: order.id,
      gateway: params.gateway,
      gatewayPaymentId: params.gatewayPaymentId
    });
  }

  const user = db.prepare('SELECT name, email FROM users WHERE id = ?').get(order.user_id) as
    | { name: string; email: string }
    | undefined;

  if (user) {
    const downloadLinks = grantedEntitlements.map((g) => ({
      title: g.title,
      url: createSignedDownloadUrl({
        entitlementId: g.entitlementId,
        userId: order.user_id,
        bookId: g.bookId,
        s3Key: g.s3Key,
        ttlSeconds: 3600
      }).url
    }));

    await sendOrderConfirmationEmail({
      to: user.email,
      customerName: user.name,
      orderNumber: order.order_number,
      totalFormatted: formatMoney(order.total_minor, order.currency),
      downloadLinks
    });
  }

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id) as Record<string, any>;
  return { alreadyProcessed: false, order: updated };
}

export function createCheckoutRouter(db: DbInstance): Router {
  const router = Router();

  router.post('/checkout/create-order', requireAuth, async (req, res) => {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid checkout input.' });
      return;
    }

    const cart = db.prepare('SELECT * FROM carts WHERE user_id = ?').get(req.user!.id) as
      | Record<string, any>
      | undefined;

    if (!cart) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }

    const rawItems = db
      .prepare(
        `SELECT ci.quantity, ci.book_id, ci.format_id,
                f.type AS format_type, f.price_minor, f.sale_price_minor, f.stock, f.is_active,
                b.status AS book_status, b.title
         FROM cart_items ci
         JOIN formats f ON f.id = ci.format_id
         JOIN books b ON b.id = ci.book_id
         WHERE ci.cart_id = ?`
      )
      .all(cart.id) as Array<Record<string, any>>;

    if (!rawItems.length) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }

    const hasPhysical = rawItems.some((r) => r.format_type !== 'ebook');
    if (hasPhysical && !parsed.data.shippingAddress) {
      res.status(400).json({ error: 'Shipping address is required for physical books.' });
      return;
    }

    for (const r of rawItems) {
      if (r.book_status !== 'published' || !r.is_active) {
        res.status(409).json({ error: `${r.title} is no longer available.` });
        return;
      }
      if (r.stock !== null && r.stock < r.quantity) {
        res.status(409).json({
          error:
            r.stock <= 0
              ? `${r.title} (${r.format_type}) is out of stock.`
              : `Only ${r.stock} copies left of ${r.title} (${r.format_type}).`
        });
        return;
      }
    }

    const currency: SupportedCurrency =
      parsed.data.currency && SUPPORTED_CURRENCIES.includes(parsed.data.currency)
        ? parsed.data.currency
        : (cart.currency as SupportedCurrency) || 'INR';

    const country = (parsed.data.shippingAddress?.country || parsed.data.shippingCountry || 'IN').toUpperCase();
    const state = parsed.data.shippingAddress?.state || parsed.data.shippingState || null;
    const couponCode =
      parsed.data.couponCode !== undefined ? parsed.data.couponCode : cart.coupon_code;
    const coupon = loadCouponByCode(db, couponCode || null);

    const settings = getPlatformSettings(db);
    const pricing = calculateOrderTotals({
      lines: rawItems.map((r) => ({
        bookId: r.book_id,
        quantity: r.quantity,
        format: {
          id: r.format_id,
          bookId: r.book_id,
          type: r.format_type,
          priceMinor: r.price_minor,
          salePriceMinor: r.sale_price_minor,
          stock: r.stock,
          isActive: Boolean(r.is_active)
        } satisfies PriceableFormat
      })),
      coupon,
      currency,
      fxRates: settings.fxRates,
      shippingCountry: country,
      shippingState: state,
      sellerState: CONFIG.sellerState,
      indiaGstPercent: settings.indiaGstPercent,
      intlVatPercent: settings.intlVatPercent
    });

    if (couponCode && pricing.couponError) {
      res.status(400).json({ error: pricing.couponError });
      return;
    }

    const orderId = randomId('ord');
    const orderNumber = `FR-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

    const gatewayOrder = await createGatewayOrder({
      gateway: parsed.data.gateway,
      orderId,
      orderNumber,
      amountMinor: pricing.totalMinor,
      currency: pricing.currency,
      customerEmail: req.user!.email
    });

    const encryptedAddress = parsed.data.shippingAddress
      ? encryptSensitive(JSON.stringify(parsed.data.shippingAddress))
      : null;

    db.transaction(() => {
      db.prepare(
        `INSERT INTO orders (
          id, order_number, user_id, status, subtotal_minor, tax_minor, cgst_minor, sgst_minor,
          igst_minor, discount_minor, total_minor, currency, coupon_code, gateway, gateway_order_id,
          shipping_address_encrypted, shipping_state, shipping_country, shipping_status
        ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        orderId,
        orderNumber,
        req.user!.id,
        pricing.subtotalMinor,
        pricing.taxMinor,
        pricing.cgstMinor,
        pricing.sgstMinor,
        pricing.igstMinor,
        pricing.discountMinor,
        pricing.totalMinor,
        pricing.currency,
        coupon && !pricing.couponError ? coupon.code : null,
        parsed.data.gateway,
        gatewayOrder.gatewayOrderId,
        encryptedAddress,
        state,
        country,
        hasPhysical ? 'processing' : null
      );

      const insItem = db.prepare(
        `INSERT INTO order_items (id, order_id, book_id, format_id, format_type, unit_price_minor, quantity)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const item of pricing.items) {
        insItem.run(
          randomId('oi'),
          orderId,
          item.bookId,
          item.formatId,
          item.formatType,
          item.unitPriceMinor,
          item.quantity
        );
      }

      db.prepare(
        `INSERT INTO payment_logs (id, order_id, gateway, event, status, reference_id)
         VALUES (?, ?, ?, 'order.created', 'pending', ?)`
      ).run(randomId('plog'), orderId, parsed.data.gateway, gatewayOrder.gatewayOrderId);
    })();

    res.status(201).json({
      orderId,
      orderNumber,
      status: 'pending',
      hasPhysical,
      pricing,
      gateway: gatewayOrder
    });
  });

  /**
   * Verifies Razorpay checkout signature server-side (only marks paid if cryptographic signature is valid).
   */
  router.post('/checkout/verify-razorpay', requireAuth, async (req, res) => {
    const orderId = String(req.body?.orderId || '');
    const gatewayOrderId = String(req.body?.razorpay_order_id || '');
    const paymentId = String(req.body?.razorpay_payment_id || '');
    const signature = String(req.body?.razorpay_signature || '');

    const order = db
      .prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
      .get(orderId, req.user!.id) as Record<string, any> | undefined;

    if (!order || order.gateway !== 'razorpay') {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (
      order.gateway_order_id !== gatewayOrderId ||
      !verifyRazorpayPaymentSignature(gatewayOrderId, paymentId, signature)
    ) {
      db.prepare(
        `INSERT INTO payment_logs (id, order_id, gateway, event, status, reference_id)
         VALUES (?, ?, 'razorpay', 'signature.failed', 'failed', ?)`
      ).run(randomId('plog'), order.id, paymentId || null);
      res.status(400).json({ error: 'Payment signature verification failed.' });
      return;
    }

    const result = await processVerifiedPayment(db, {
      orderId: order.id,
      gateway: 'razorpay',
      gatewayPaymentId: paymentId,
      eventId: `rzp_verify_${paymentId}`,
      payloadHash: sha256Hex(`${gatewayOrderId}|${paymentId}`)
    });

    res.json({ ok: true, status: result.order.status, orderNumber: result.order.order_number });
  });

  /**
   * Test-mode gateway simulator: signs a genuine webhook payload on the server using the
   * configured test webhook secret and executes the exact verified webhook handler.
   */
  router.post('/checkout/test-gateway-complete', requireAuth, async (req, res) => {
    const orderId = String(req.body?.orderId || '');
    const outcome = req.body?.outcome === 'failed' ? 'failed' : 'paid';
    const method = String(req.body?.method || 'upi');

    const order = db
      .prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
      .get(orderId, req.user!.id) as Record<string, any> | undefined;

    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const isTestOrder =
      String(order.gateway_order_id || '').includes('_test_') ||
      CONFIG.nodeEnv !== 'production';

    if (!isTestOrder) {
      res.status(403).json({ error: 'Test gateway simulation is disabled in live mode.' });
      return;
    }

    if (outcome === 'failed') {
      db.prepare(`UPDATE orders SET status = 'failed', updated_at = datetime('now') WHERE id = ?`).run(
        order.id
      );
      db.prepare(
        `INSERT INTO payment_logs (id, order_id, gateway, event, status, reference_id)
         VALUES (?, ?, ?, 'payment.failed', 'failed', ?)`
      ).run(randomId('plog'), order.id, order.gateway, method);
      res.json({ ok: false, status: 'failed', message: 'Payment declined in test mode.' });
      return;
    }

    const paymentId = randomId(order.gateway === 'razorpay' ? 'pay_rzp_test' : 'pi_stripe_test');
    const eventId = randomId('evt_test');

    if (order.gateway === 'razorpay') {
      const payload = JSON.stringify({
        event: 'payment.captured',
        event_id: eventId,
        payload: {
          payment: {
            entity: {
              id: paymentId,
              order_id: order.gateway_order_id,
              notes: { orderId: order.id },
              method
            }
          }
        }
      });
      const sig = signRazorpayWebhook(payload);
      if (!verifyRazorpayWebhookSignature(payload, sig)) {
        res.status(500).json({ error: 'Webhook signature check failed.' });
        return;
      }
      const result = await processVerifiedPayment(db, {
        orderId: order.id,
        gateway: 'razorpay',
        gatewayPaymentId: paymentId,
        eventId,
        payloadHash: sha256Hex(payload)
      });
      res.json({ ok: true, status: result.order.status, orderNumber: result.order.order_number });
      return;
    }

    const stripePayload = JSON.stringify({
      id: eventId,
      type: 'checkout.session.completed',
      data: {
        object: {
          id: order.gateway_order_id,
          payment_intent: paymentId,
          metadata: { orderId: order.id }
        }
      }
    });
    const stripeSig = signStripeWebhook(stripePayload);
    if (!verifyStripeWebhookSignature(stripePayload, stripeSig)) {
      res.status(500).json({ error: 'Stripe webhook signature check failed.' });
      return;
    }
    const result = await processVerifiedPayment(db, {
      orderId: order.id,
      gateway: 'stripe',
      gatewayPaymentId: paymentId,
      eventId,
      payloadHash: sha256Hex(stripePayload)
    });
    res.json({ ok: true, status: result.order.status, orderNumber: result.order.order_number });
  });

  // Razorpay Webhook (raw body verified via X-Razorpay-Signature HMAC-SHA256)
  router.post('/webhooks/razorpay', async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
    const sig = req.get('x-razorpay-signature');

    if (!verifyRazorpayWebhookSignature(rawBody, sig)) {
      res.status(400).json({ error: 'Invalid Razorpay webhook signature.' });
      return;
    }

    const payload = JSON.parse(rawBody.toString('utf8')) as Record<string, any>;
    const event = payload.event;
    if (event !== 'payment.captured' && event !== 'order.paid') {
      res.json({ received: true, ignored: true });
      return;
    }

    const paymentEntity = payload.payload?.payment?.entity || {};
    const gatewayOrderId = paymentEntity.order_id;
    const paymentId = paymentEntity.id || randomId('pay');
    const eventId = payload.event_id || `rzp_${paymentId}_${event}`;
    const noteOrderId = paymentEntity.notes?.orderId;

    const order = (noteOrderId
      ? db.prepare('SELECT id FROM orders WHERE id = ?').get(noteOrderId)
      : db.prepare('SELECT id FROM orders WHERE gateway_order_id = ?').get(gatewayOrderId)) as
      | { id: string }
      | undefined;

    if (!order) {
      res.status(404).json({ error: 'Order not found for webhook.' });
      return;
    }

    const result = await processVerifiedPayment(db, {
      orderId: order.id,
      gateway: 'razorpay',
      gatewayPaymentId: paymentId,
      eventId,
      payloadHash: sha256Hex(rawBody)
    });

    res.json({ received: true, alreadyProcessed: result.alreadyProcessed });
  });

  // Stripe Webhook (raw body verified via Stripe-Signature HMAC-SHA256)
  router.post('/webhooks/stripe', async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
    const sig = req.get('stripe-signature');

    if (!verifyStripeWebhookSignature(rawBody, sig)) {
      res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
      return;
    }

    const payload = JSON.parse(rawBody.toString('utf8')) as Record<string, any>;
    if (payload.type !== 'checkout.session.completed' && payload.type !== 'payment_intent.succeeded') {
      res.json({ received: true, ignored: true });
      return;
    }

    const obj = payload.data?.object || {};
    const orderIdMeta = obj.metadata?.orderId;
    const gatewayOrderId = obj.id;
    const paymentId = obj.payment_intent || obj.id || randomId('pi');
    const eventId = payload.id || `stripe_${paymentId}`;

    const order = (orderIdMeta
      ? db.prepare('SELECT id FROM orders WHERE id = ?').get(orderIdMeta)
      : db.prepare('SELECT id FROM orders WHERE gateway_order_id = ?').get(gatewayOrderId)) as
      | { id: string }
      | undefined;

    if (!order) {
      res.status(404).json({ error: 'Order not found for Stripe webhook.' });
      return;
    }

    const result = await processVerifiedPayment(db, {
      orderId: order.id,
      gateway: 'stripe',
      gatewayPaymentId: paymentId,
      eventId,
      payloadHash: sha256Hex(rawBody)
    });

    res.json({ received: true, alreadyProcessed: result.alreadyProcessed });
  });

  return router;
}
