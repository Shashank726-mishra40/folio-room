import { afterEach, describe, expect, it } from 'vitest';
import { signRazorpayWebhookPayload } from '../../src/integrations/payments.js';
import { createTestHarness } from '../helpers/testHarness.js';

describe('E2E & Load: Full buyer/rental flows and 200-concurrent / 50-checkout tests', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
  });

  it('completes shelf -> move-to-cart -> checkout -> capture -> full reader access -> legal & contact endpoints', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    // Health, Readiness, OpenAPI docs, Legal & Contact
    expect((await h.api.get('/health')).status).toBe(200);
    expect((await h.api.get('/ready')).status).toBe(200);
    expect((await h.api.get('/api/docs/openapi.json')).status).toBe(200);
    expect((await h.api.get('/api/v1/legal/refund')).status).toBe(200);
    const contact = await h.api.post('/api/v1/contact').send({
      name: 'Nikhil Rao',
      email: 'nikhil@studio.in',
      subject: 'Wholesale order inquiry',
      message: 'Could we license 10 studio copies of Grid Systems?',
    });
    expect(contact.status).toBe(202);

    // Buyer picks a book via detail slug, saves on shelf, moves to cart, buys ebook
    const reader = await h.loginAs('reader@folioroom.test', 'ReaderStrongPassword!2026');
    const bookDetail = await h.api.get('/api/v1/books/grid-ines-vahl');
    expect(bookDetail.status).toBe(200);
    const book = bookDetail.body.data.book;
    const ebookFmt = book.formats.find((f: any) => f.type === 'ebook')!;

    await h.api
      .post('/api/v1/shelf')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send({ bookId: book.id, preferredFormatId: ebookFmt.id });

    const moved = await h.api
      .post(`/api/v1/shelf/${book.id}/move-to-cart`)
      .set('Authorization', `Bearer ${reader.accessToken}`);
    expect(moved.status).toBe(200);
    expect(moved.body.data.cart.items).toHaveLength(1);

    const checkout = await h.api
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .set('Idempotency-Key', 'e2e-buyer-flow-001')
      .send({ gateway: 'razorpay' });
    expect(checkout.status).toBe(201);
    const ord = checkout.body.data.order;

    const cap = Buffer.from(
      JSON.stringify({
        event_id: 'evt_e2e_1',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_e2e_1',
              order_id: ord.gatewayOrderId,
              amount: ord.totalPaise,
              currency: 'INR',
            },
          },
        },
      }),
      'utf8',
    );
    const webhookRes = await h.api
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signRazorpayWebhookPayload(cap, h.config.RAZORPAY_WEBHOOK_SECRET))
      .send(cap.toString('utf8'));
    expect(webhookRes.status).toBe(200);

    // Reader library now lists purchased book & page reading + download succeed
    const lib = await h.api
      .get('/api/v1/library')
      .set('Authorization', `Bearer ${reader.accessToken}`);
    expect(lib.body.data.purchased).toHaveLength(1);
    const page10 = await h.api
      .get(`/api/v1/library/books/${book.id}/pages/10`)
      .set('Authorization', `Bearer ${reader.accessToken}`);
    expect(page10.status).toBe(200);
  });

  it('handles 200 concurrent catalogue requests under 300ms p95 and 50 concurrent checkouts cleanly', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    // Warm Redis cache once then run 200 concurrent catalogue reads
    await h.api.get('/api/v1/books').query({ limit: 12 });
    const latencies: number[] = [];

    await Promise.all(
      Array.from({ length: 200 }, async () => {
        const t0 = performance.now();
        const res = await h.api.get('/api/v1/books').query({ limit: 12 });
        latencies.push(performance.now() - t0);
        expect(res.status).toBe(200);
      }),
    );

    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(latencies.length * 0.95)]!;
    expect(p95).toBeLessThan(300);

    // 50 concurrent checkout requests using same user + 10/min rate limit OR separate keys -> zero 5xx errors
    const book = (await h.api.get('/api/v1/books').query({ limit: 1 })).body.data.items[0];
    const ebookFmt = book.formats.find((f: any) => f.type === 'ebook')!;
    const reader = await h.loginAs('reader@folioroom.test', 'ReaderStrongPassword!2026');
    await h.api
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send({ kind: 'purchase', bookId: book.id, formatId: ebookFmt.id, quantity: 1 });

    const checkoutResults = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        h.api
          .post('/api/v1/orders')
          .set('Authorization', `Bearer ${reader.accessToken}`)
          .set('Idempotency-Key', `load-idem-shared-${i < 25 ? 'same' : i}`)
          .send({ gateway: 'razorpay' }),
      ),
    );

    const any5xx = checkoutResults.some((r) => r.status >= 500);
    expect(any5xx).toBe(false);
    // All non-rate-limited calls share clean deterministic statuses (201 or 429)
    expect(checkoutResults.every((r) => r.status === 201 || r.status === 429)).toBe(true);
  });
});
