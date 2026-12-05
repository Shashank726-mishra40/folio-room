import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createDatabase, DbInstance } from '../server/db.js';
import { createApp } from '../server/app.js';
import { signRazorpayWebhook, signStripeWebhook } from '../server/services/payments.js';

async function getCsrfAndAgent(app: ReturnType<typeof createApp>) {
  const agent = request.agent(app);
  const res = await agent.get('/api/auth/csrf');
  return { agent, csrf: res.body.csrfToken as string };
}

describe('Folio Room Full-Stack API Integration', () => {
  let db: DbInstance;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = createDatabase(':memory:');
    app = createApp(db);
  });

  it('seeds all 12 books with exact INR prices and supports accent-insensitive search', async () => {
    const res = await request(app).get('/api/books');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(12);
    const grid = res.body.items.find((b: any) => b.title === 'GRID');
    expect(grid.defaultPriceMinor).toBe(149900);
    expect(grid.formats.find((f: any) => f.type === 'hardcover').displayPriceMinor).toBe(299900);

    const accentSearch = await request(app).get('/api/books?q=cólòur');
    expect(accentSearch.status).toBe(200);
    expect(accentSearch.body.items[0].title).toBe('Colour Is a Verb');
  });

  it('serves only 3 public preview sample pages with watermark and blocks unpurchased full reading', async () => {
    const sampleRes = await request(app).get('/api/books/book-grid/samples');
    expect(sampleRes.status).toBe(200);
    expect(sampleRes.body.watermark).toBe('Folio Room sample');
    expect(sampleRes.body.pages).toHaveLength(3);

    const { agent } = await getCsrfAndAgent(app);
    const csrfRes = await agent.get('/api/auth/csrf');
    await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrfRes.body.csrfToken)
      .send({ email: 'reader@folioroom.test', password: 'folioroom123' });

    const unpurchasedRead = await agent.get('/api/library/book-type-weather/read');
    expect(unpurchasedRead.status).toBe(403);
  });

  it('enforces CSRF, creates pending order, verifies Razorpay webhook idempotently, grants & revokes entitlement on refund', async () => {
    const { agent, csrf } = await getCsrfAndAgent(app);

    // Rejects missing CSRF
    const badCsrf = await agent.post('/api/auth/login').send({
      email: 'reader@folioroom.test',
      password: 'folioroom123'
    });
    expect(badCsrf.status).toBe(403);

    // Login as reader
    const loginRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: 'reader@folioroom.test', password: 'folioroom123' });
    expect(loginRes.status).toBe(200);

    // Save to shelf, move to cart, apply coupon
    await agent.post('/api/shelf/book-grid').set('x-csrf-token', csrf);
    const moveRes = await agent.post('/api/shelf/book-grid/move-to-cart').set('x-csrf-token', csrf).send({});
    expect(moveRes.status).toBe(200);
    expect(moveRes.body.items).toHaveLength(1);

    const couponRes = await agent
      .post('/api/cart/coupon')
      .set('x-csrf-token', csrf)
      .send({ code: 'CURIOUS15' });
    expect(couponRes.status).toBe(200);
    expect(couponRes.body.discountMinor).toBe(22485); // 15% of 149900

    // Create pending order on server
    const orderRes = await agent
      .post('/api/checkout/create-order')
      .set('x-csrf-token', csrf)
      .send({ gateway: 'razorpay', currency: 'INR', shippingCountry: 'IN', shippingState: 'MH' });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.status).toBe('pending');

    // Forged client verify must fail
    const forgedVerify = await agent
      .post('/api/checkout/verify-razorpay')
      .set('x-csrf-token', csrf)
      .send({
        orderId: orderRes.body.orderId,
        razorpay_order_id: orderRes.body.gateway.gatewayOrderId,
        razorpay_payment_id: 'pay_forged',
        razorpay_signature: 'invalid_sig'
      });
    expect(forgedVerify.status).toBe(400);

    // Invalid webhook signature must fail
    const whPayload = JSON.stringify({
      event: 'payment.captured',
      event_id: 'evt_rzp_1',
      payload: {
        payment: {
          entity: {
            id: 'pay_rzp_real_1',
            order_id: orderRes.body.gateway.gatewayOrderId,
            notes: { orderId: orderRes.body.orderId }
          }
        }
      }
    });
    const badWh = await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'bad_signature')
      .send(whPayload);
    expect(badWh.status).toBe(400);

    // Valid signed webhook transitions pending -> paid
    const validSig = signRazorpayWebhook(whPayload);
    const goodWh = await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .send(whPayload);
    expect(goodWh.status).toBe(200);
    expect(goodWh.body.alreadyProcessed).toBe(false);

    // Repeated webhook is idempotent
    const repeatWh = await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .send(whPayload);
    expect(repeatWh.status).toBe(200);
    expect(repeatWh.body.alreadyProcessed).toBe(true);

    // Purchased ebook now opens in reader and downloads up to 5 times
    const readRes = await agent.get('/api/library/book-grid/read');
    expect(readRes.status).toBe(200);
    expect(readRes.body.pages.length).toBeGreaterThan(3);

    const dlLink = await agent.post('/api/library/book-grid/download-link').set('x-csrf-token', csrf);
    expect(dlLink.status).toBe(200);
    for (let i = 0; i < 5; i++) {
      const pdfRes = await agent.get(dlLink.body.url);
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers['content-type']).toContain('application/pdf');
    }
    const sixth = await agent.get(dlLink.body.url);
    expect(sixth.status).toBe(429);

    // GST Invoice PDF works
    const invRes = await agent.get(`/api/orders/${orderRes.body.orderId}/invoice.pdf`);
    expect(invRes.status).toBe(200);
    expect(invRes.headers['content-type']).toContain('application/pdf');

    // Admin refunds order -> revokes entitlement
    const adminSetup = await getCsrfAndAgent(app);
    await adminSetup.agent
      .post('/api/auth/login')
      .set('x-csrf-token', adminSetup.csrf)
      .send({ email: 'admin@folioroom.test', password: 'folioroom123' });

    const refundRes = await adminSetup.agent
      .post(`/api/admin/orders/${orderRes.body.orderId}/refund`)
      .set('x-csrf-token', adminSetup.csrf)
      .send({ reason: 'Test refund' });
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.entitlementsRevoked).toBe(true);

    const readAfterRefund = await agent.get('/api/library/book-grid/read');
    expect(readAfterRefund.status).toBe(403);
  });

  it('supports author signup -> submit book -> admin approve -> Stripe checkout -> author overview sale', async () => {
    const authClient = await getCsrfAndAgent(app);
    const reg = await authClient.agent
      .post('/api/auth/register')
      .set('x-csrf-token', authClient.csrf)
      .send({
        name: 'Maya Lin',
        email: 'maya@folioroom.test',
        password: 'password123',
        role: 'author'
      });
    expect(reg.status).toBe(201);

    const createBook = await authClient.agent
      .post('/api/author/books')
      .set('x-csrf-token', authClient.csrf)
      .send({
        title: 'Paper Mechanics',
        category: 'Layout',
        year: 2026,
        pages: 180,
        note: 'Folding geometry and Swiss binding systems explained clearly.',
        coverColor: '#ecebe6',
        spineColor: '#cfccc4',
        endpaperColor: '#141414',
        submitForReview: true,
        formats: { ebookPriceMinor: 119900, paperbackPriceMinor: 179900, paperbackStock: 8 },
        samples: ['Page one of Paper Mechanics.', 'Page two of Paper Mechanics.']
      });
    expect(createBook.status).toBe(201);
    expect(createBook.body.status).toBe('pending_review');

    // Admin approves book
    const adminClient = await getCsrfAndAgent(app);
    await adminClient.agent
      .post('/api/auth/login')
      .set('x-csrf-token', adminClient.csrf)
      .send({ email: 'admin@folioroom.test', password: 'folioroom123' });

    const approve = await adminClient.agent
      .patch(`/api/admin/books/${createBook.body.id}/status`)
      .set('x-csrf-token', adminClient.csrf)
      .send({ status: 'published' });
    expect(approve.status).toBe(200);

    // Reader buys via Stripe international card webhook
    const readerClient = await getCsrfAndAgent(app);
    await readerClient.agent
      .post('/api/auth/login')
      .set('x-csrf-token', readerClient.csrf)
      .send({ email: 'reader@folioroom.test', password: 'folioroom123' });

    await readerClient.agent
      .post('/api/cart/items')
      .set('x-csrf-token', readerClient.csrf)
      .send({ bookId: createBook.body.id, formatId: `${createBook.body.id}-ebook`, quantity: 1 });

    const order = await readerClient.agent
      .post('/api/checkout/create-order')
      .set('x-csrf-token', readerClient.csrf)
      .send({ gateway: 'stripe', currency: 'USD', shippingCountry: 'US' });
    expect(order.status).toBe(201);

    const stripePayload = JSON.stringify({
      id: 'evt_stripe_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: order.body.gateway.gatewayOrderId,
          payment_intent: 'pi_test_1',
          metadata: { orderId: order.body.orderId }
        }
      }
    });
    const stripeRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', signStripeWebhook(stripePayload))
      .send(stripePayload);
    expect(stripeRes.status).toBe(200);

    // Author sees sale in overview
    const overview = await authClient.agent.get('/api/author/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.totalSales).toBe(1);
    expect(overview.body.grossRevenueMinor).toBeGreaterThan(0);
  });
});
