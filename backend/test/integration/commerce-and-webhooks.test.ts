import { afterEach, describe, expect, it } from 'vitest';
import {
  signRazorpayWebhookPayload,
  signStripeWebhookPayload,
} from '../../src/integrations/payments.js';
import { createTestHarness } from '../helpers/testHarness.js';

describe('Integration: Cart, Shelf, Checkout Idempotency, Webhooks & Concurrency', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
  });

  it('merges guest cart on login, enforces checkout idempotency, verifies webhooks, and downloads within limit', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    const catalog = await h.api.get('/api/v1/books').query({ limit: 2 });
    const book1 = catalog.body.data.items[0];
    const ebookFormat = book1.formats.find((f: any) => f.type === 'ebook')!;
    const hardcoverFormat = book1.formats.find((f: any) => f.type === 'hardcover')!;

    // Guest cart token
    const guestToken = 'guest-folio-token-123456';
    const guestAdd = await h.api
      .post('/api/v1/cart/items')
      .set('X-Cart-Token', guestToken)
      .send({ kind: 'purchase', bookId: book1.id, formatId: ebookFormat.id, quantity: 1 });
    expect(guestAdd.status).toBe(201);

    // Login merges guest cart automatically into reader cart
    const readerAuth = await h.api
      .post('/api/v1/auth/login')
      .set('X-Cart-Token', guestToken)
      .send({ email: 'reader@folioroom.test', password: 'ReaderStrongPassword!2026' });
    expect(readerAuth.status).toBe(200);
    const readerToken = readerAuth.body.data.accessToken as string;

    // Reader cart contains merged ebook + add hardcover + CURIOUS15 coupon (15%)
    await h.api
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ kind: 'purchase', bookId: book1.id, formatId: hardcoverFormat.id, quantity: 1 });

    const withCoupon = await h.api
      .post('/api/v1/cart/coupon')
      .set('Authorization', `Bearer ${readerToken}`)
      .send({ code: 'CURIOUS15' });
    expect(withCoupon.status).toBe(200);
    expect(withCoupon.body.data.cart.couponCode).toBe('CURIOUS15');
    expect(withCoupon.body.data.cart.discountPaise).toBeGreaterThan(0);

    // Physical item requires shippingAddress
    const missingShip = await h.api
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${readerToken}`)
      .set('Idempotency-Key', 'idem-checkout-0001')
      .send({ gateway: 'razorpay' });
    expect(missingShip.status).toBe(400);

    const shippingAddress = {
      recipientName: 'Aarav Reader',
      line1: '42 Fountain Press Street',
      city: 'Mumbai',
      state: 'MH',
      postalCode: '400001',
      countryCode: 'IN',
      phone: '9876543210',
    };

    const checkout1 = await h.api
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${readerToken}`)
      .set('Idempotency-Key', 'idem-checkout-0001')
      .send({ gateway: 'razorpay', shippingAddress, sameStateTax: true });
    expect(checkout1.status).toBe(201);
    const order = checkout1.body.data.order;

    // Duplicate Idempotency-Key returns same order without creating a second order
    const checkoutDup = await h.api
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${readerToken}`)
      .set('Idempotency-Key', 'idem-checkout-0001')
      .send({ gateway: 'razorpay', shippingAddress, sameStateTax: true });
    expect(checkoutDup.status).toBe(201);
    expect(checkoutDup.body.data.order.id).toBe(order.id);

    // Invalid webhook signature is rejected with 401
    const rawEvent = Buffer.from(
      JSON.stringify({
        event_id: 'evt_rzp_capture_1',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_rzp_1001',
              order_id: order.gatewayOrderId,
              amount: order.totalPaise,
              currency: 'INR',
              notes: { orderId: order.id },
            },
          },
        },
      }),
      'utf8',
    );

    const badSig = await h.api
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', '0'.repeat(64))
      .send(rawEvent.toString('utf8'));
    expect(badSig.status).toBe(401);

    // Valid signature grants entitlement, decrements stock, increments coupon, writes payout ledger
    const stockBefore = (
      h.db.prepare('SELECT stock FROM book_formats WHERE id = ?').get(hardcoverFormat.id) as {
        stock: number;
      }
    ).stock;

    const validSig = signRazorpayWebhookPayload(rawEvent, h.config.RAZORPAY_WEBHOOK_SECRET);
    const webhookOk = await h.api
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .send(rawEvent.toString('utf8'));
    expect(webhookOk.status).toBe(200);
    expect(webhookOk.body.data.outcome).toBe('processed');

    const stockAfter = (
      h.db.prepare('SELECT stock FROM book_formats WHERE id = ?').get(hardcoverFormat.id) as {
        stock: number;
      }
    ).stock;
    expect(stockAfter).toBe(stockBefore - 1);

    // Replay webhook -> idempotent_replay, stock does NOT decrement a second time!
    const replayOk = await h.api
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .send(rawEvent.toString('utf8'));
    expect(replayOk.status).toBe(200);
    expect(replayOk.body.data.outcome).toBe('idempotent_replay');
    expect(
      (
        h.db.prepare('SELECT stock FROM book_formats WHERE id = ?').get(hardcoverFormat.id) as {
          stock: number;
        }
      ).stock,
    ).toBe(stockBefore - 1);

    // Order invoice PDF download works
    const invoiceRes = await h.api
      .get(`/api/v1/orders/${order.id}/invoice`)
      .set('Authorization', `Bearer ${readerToken}`);
    expect(invoiceRes.status).toBe(200);
    expect(invoiceRes.headers['content-type']).toContain('application/pdf');
    expect(invoiceRes.body.toString('utf8')).toContain('%PDF-1.4');

    // Ebook library & 15 concurrent downloads enforce atomic download_limit=10 cleanly
    const downloads = await Promise.all(
      Array.from({ length: 15 }, () =>
        h.api
          .post(`/api/v1/library/books/${book1.id}/download`)
          .set('Authorization', `Bearer ${readerToken}`),
      ),
    );
    const succeeded = downloads.filter((d) => d.status === 200);
    const blocked = downloads.filter((d) => d.status === 429);
    expect(succeeded).toHaveLength(10);
    expect(blocked).toHaveLength(5);
    expect(succeeded[0]!.body.data.downloadUrl).toContain('X-Amz-Signature=');
  });

  it('handles Stripe amount mismatch -> review_required (no entitlement) and transient failure retry recovery', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    const catalog = await h.api.get('/api/v1/books').query({ limit: 3 });
    const bookA = catalog.body.data.items[0];
    const bookB = catalog.body.data.items[1];
    const ebookA = bookA.formats.find((f: any) => f.type === 'ebook')!;
    const ebookB = bookB.formats.find((f: any) => f.type === 'ebook')!;

    const reader = await h.loginAs('reader@folioroom.test', 'ReaderStrongPassword!2026');

    // Case 1: Amount mismatch in Stripe webhook -> review_required
    await h.api
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send({ kind: 'purchase', bookId: bookA.id, formatId: ebookA.id, quantity: 1 });
    const ord1Res = await h.api
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .set('Idempotency-Key', 'idem-mismatch-1001')
      .send({ gateway: 'stripe' });
    const ord1 = ord1Res.body.data.order;

    const mismatchRaw = Buffer.from(
      JSON.stringify({
        id: 'evt_stripe_mismatch_1',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: ord1.gatewayOrderId,
            payment_intent: 'pi_mismatch_1',
            amount_total: ord1.totalPaise - 500,
            currency: 'inr',
            metadata: { orderId: ord1.id },
          },
        },
      }),
      'utf8',
    );
    const stripeSig1 = signStripeWebhookPayload(mismatchRaw, h.config.STRIPE_WEBHOOK_SECRET);
    const mismatchRes = await h.api
      .post('/api/v1/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', stripeSig1)
      .send(mismatchRaw.toString('utf8'));
    expect(mismatchRes.status).toBe(200);
    expect(mismatchRes.body.data.outcome).toBe('review_required');

    const libCheck = await h.api
      .get('/api/v1/library')
      .set('Authorization', `Bearer ${reader.accessToken}`);
    expect(libCheck.body.data.purchased).toHaveLength(0);

    // Case 2: Transient webhook failure -> failed payment_event -> admin retry succeeds cleanly
    await h.api
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send({ kind: 'purchase', bookId: bookB.id, formatId: ebookB.id, quantity: 1 });
    const ord2Res = await h.api
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .set('Idempotency-Key', 'idem-retry-1002')
      .send({ gateway: 'stripe' });
    const ord2 = ord2Res.body.data.order;

    h.webhooksService.injectTransientFailureOnce('evt_stripe_transient_2');
    const okRaw = Buffer.from(
      JSON.stringify({
        id: 'evt_stripe_transient_2',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: ord2.gatewayOrderId,
            payment_intent: 'pi_ok_2',
            amount_total: ord2.totalPaise,
            currency: 'inr',
            metadata: { orderId: ord2.id },
          },
        },
      }),
      'utf8',
    );
    const stripeSig2 = signStripeWebhookPayload(okRaw, h.config.STRIPE_WEBHOOK_SECRET);
    const failRes = await h.api
      .post('/api/v1/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', stripeSig2)
      .send(okRaw.toString('utf8'));
    expect(failRes.status).toBe(500);

    const admin = await h.loginAs('admin@folioroom.test', 'AdminStrongPassword!2026');
    const failedQueue = await h.api
      .get('/api/v1/admin/payment-events/failed')
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(failedQueue.body.data.events).toHaveLength(1);
    const eventRowId = failedQueue.body.data.events[0].id as string;

    const retryRes = await h.api
      .post(`/api/v1/admin/payment-events/${eventRowId}/retry`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.data.outcome).toBe('processed');
  });

  it('prevents negative stock when concurrent webhook captures race for limited inventory', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    const catalog = await h.api.get('/api/v1/books').query({ limit: 1 });
    const book = catalog.body.data.items[0];
    const hc = book.formats.find((f: any) => f.type === 'hardcover')!;
    h.db.prepare('UPDATE book_formats SET stock = 2 WHERE id = ?').run(hc.id);

    // Create 5 separate reader users & orders each ordering quantity 1 before capture
    const ordersCreated: Array<{ id: string; gatewayOrderId: string; totalPaise: number }> = [];
    for (let i = 0; i < 5; i++) {
      const email = `racer${i}@folio.test`;
      await h.api.post('/api/v1/auth/signup').send({
        name: `Racer ${i}`,
        email,
        password: 'RacerStrongPassword!2026',
      });
      const vMsg = h.emailOutbox.find((m) => m.to === email && m.template === 'verify_email')!;
      const tok = vMsg.text.match(/token:\s*([a-f0-9]+)/i)![1]!;
      await h.api.post('/api/v1/auth/verify-email').send({ token: tok });
      const auth = await h.loginAs(email, 'RacerStrongPassword!2026');

      await h.api
        .post('/api/v1/cart/items')
        .set('Authorization', `Bearer ${auth.accessToken}`)
        .send({ kind: 'purchase', bookId: book.id, formatId: hc.id, quantity: 1 });
      const res = await h.api
        .post('/api/v1/orders')
        .set('Authorization', `Bearer ${auth.accessToken}`)
        .set('Idempotency-Key', `idem-race-${i}-0001`)
        .send({
          gateway: 'razorpay',
          shippingAddress: {
            recipientName: `Racer ${i}`,
            line1: '10 Grid Lane',
            city: 'Pune',
            state: 'MH',
            postalCode: '411001',
            countryCode: 'IN',
            phone: '9876543210',
          },
        });
      expect(res.status).toBe(201);
      ordersCreated.push(res.body.data.order);
    }

    const captureResults = await Promise.all(
      ordersCreated.map((ord, i) => {
        const payload = Buffer.from(
          JSON.stringify({
            event_id: `evt_race_cap_${i}`,
            event: 'payment.captured',
            payload: {
              payment: {
                entity: {
                  id: `pay_race_${i}`,
                  order_id: ord.gatewayOrderId,
                  amount: ord.totalPaise,
                  currency: 'INR',
                },
              },
            },
          }),
          'utf8',
        );
        const sig = signRazorpayWebhookPayload(payload, h.config.RAZORPAY_WEBHOOK_SECRET);
        return h.api
          .post('/api/v1/webhooks/razorpay')
          .set('Content-Type', 'application/json')
          .set('x-razorpay-signature', sig)
          .send(payload.toString('utf8'));
      }),
    );

    const successes = captureResults.filter((r) => r.status === 200);
    expect(successes).toHaveLength(2);
    const remainingStock = (
      h.db.prepare('SELECT stock FROM book_formats WHERE id = ?').get(hc.id) as { stock: number }
    ).stock;
    expect(remainingStock).toBe(0);
  });
});
