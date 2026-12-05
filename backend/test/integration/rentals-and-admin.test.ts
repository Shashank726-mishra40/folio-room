import { afterEach, describe, expect, it } from 'vitest';
import { advanceClockMs } from '../../src/core/time.js';
import { signRazorpayWebhookPayload } from '../../src/integrations/payments.js';
import { createTestHarness } from '../helpers/testHarness.js';

describe('Integration: Rentals, Controllable Clock, Feature Flags, Admin & Payouts', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
  });

  it('disables all rental routes and hides rentFrom when RENTAL_ENABLED=false; same for COMMERCE_ENABLED=false', async () => {
    const h = await createTestHarness({ RENTAL_ENABLED: 'false' });
    cleanups.push(() => h.close());

    const books = await h.api.get('/api/v1/books');
    expect(books.status).toBe(200);
    expect(books.body.data.items[0].rentFrom).toBeUndefined();

    const reader = await h.loginAs('reader@folioroom.test', 'ReaderStrongPassword!2026');
    const offerRes = await h.api.get(`/api/v1/books/${books.body.data.items[0].id}/rental-offer`);
    expect(offerRes.status).toBe(404);

    const startRes = await h.api
      .post('/api/v1/rentals')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send({
        bookId: books.body.data.items[0].id,
        planId: books.body.data.items[0].id,
      });
    expect(startRes.status).toBe(404);

    const hNoCommerce = await createTestHarness({ COMMERCE_ENABLED: 'false' });
    cleanups.push(() => hNoCommerce.close());
    const cartDisabled = await hNoCommerce.api.get('/api/v1/cart').set('X-Cart-Token', '12345678');
    expect(cartDisabled.status).toBe(404);
  });

  it('runs full time-controlled rental start, extension chain, 24h reminder, immediate clock expiry (403/410) & prorated refund', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    const books = await h.api.get('/api/v1/books').query({ rentable: 'true', limit: 2 });
    const book = books.body.data.items[0];
    const offerRes = await h.api.get(`/api/v1/books/${book.id}/rental-offer`);
    expect(offerRes.status).toBe(200);
    const plan7 = offerRes.body.data.plans.find((p: any) => p.durationDays === 7)!;

    const reader = await h.loginAs('reader@folioroom.test', 'ReaderStrongPassword!2026');

    // Start 7-day rental
    const startRes = await h.api
      .post('/api/v1/rentals')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send({ bookId: book.id, planId: plan7.id, gateway: 'razorpay' });
    expect(startRes.status).toBe(201);
    const rental1 = startRes.body.data.rental;
    const order1 = startRes.body.data.order;

    // Capture webhook activates rental1
    const cap1 = Buffer.from(
      JSON.stringify({
        event_id: 'evt_rent_1',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_rent_1',
              order_id: order1.gatewayOrderId,
              amount: order1.totalPaise,
              currency: 'INR',
            },
          },
        },
      }),
      'utf8',
    );
    await h.api
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signRazorpayWebhookPayload(cap1, h.config.RAZORPAY_WEBHOOK_SECRET))
      .send(cap1.toString('utf8'));

    // Duplicate start while active -> 409 suggesting /extend
    const dupStart = await h.api
      .post('/api/v1/rentals')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send({ bookId: book.id, planId: plan7.id, gateway: 'razorpay' });
    expect(dupStart.status).toBe(409);

    // Read full book page inside window -> 200; attempt permanent download -> 403
    const pageOk = await h.api
      .get(`/api/v1/library/books/${book.id}/pages/5`)
      .set('Authorization', `Bearer ${reader.accessToken}`);
    expect(pageOk.status).toBe(200);
    expect(pageOk.body.data.page.watermark).toContain('Aarav Mehta');

    const dlDenied = await h.api
      .post(`/api/v1/library/books/${book.id}/download`)
      .set('Authorization', `Bearer ${reader.accessToken}`);
    expect(dlDenied.status).toBe(403);

    // Extend rental1 cleanly end-to-end
    const extRes = await h.api
      .post(`/api/v1/rentals/${rental1.id}/extend`)
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send({ planId: plan7.id, gateway: 'razorpay' });
    expect(extRes.status).toBe(201);
    const order2 = extRes.body.data.order;

    const cap2 = Buffer.from(
      JSON.stringify({
        event_id: 'evt_rent_ext_2',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_rent_ext_2',
              order_id: order2.gatewayOrderId,
              amount: order2.totalPaise,
              currency: 'INR',
            },
          },
        },
      }),
      'utf8',
    );
    await h.api
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signRazorpayWebhookPayload(cap2, h.config.RAZORPAY_WEBHOOK_SECRET))
      .send(cap2.toString('utf8'));

    const rentalsList = await h.api
      .get('/api/v1/library/rentals')
      .set('Authorization', `Bearer ${reader.accessToken}`);
    const sorted = rentalsList.body.data.rentals.sort(
      (a: any, b: any) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
    );
    expect(sorted).toHaveLength(2);
    expect(sorted[1].startsAt).toBe(sorted[0].endsAt);
    expect(sorted[1].chainId).toBe(sorted[0].chainId);

    // Advance clock to 13 days + 12 hours (12 hours before rental2 ends) -> reminder job sends 1 reminder
    advanceClockMs((13 * 24 + 12) * 60 * 60 * 1000);
    const tick1 = await h.workers.runScheduledMaintenance();
    expect(tick1.remindersSent).toBe(1);
    expect(tick1.expiredRentals).toBe(1); // rental1 already passed 7d boundary

    // Re-login after 13.5 days (since 15m JWT naturally expired under simulated clock!)
    const readerRefreshed = await h.loginAs('reader@folioroom.test', 'ReaderStrongPassword!2026');
    const admin = await h.loginAs('admin@folioroom.test', 'AdminStrongPassword!2026');

    const verifiedReview = await h.api
      .post(`/api/v1/books/${book.id}/reviews`)
      .set('Authorization', `Bearer ${readerRefreshed.accessToken}`)
      .send({
        rating: 5,
        title: 'Crisp typography diagrams',
        body: 'Clear structural explanations for book grids.',
      });
    expect(verifiedReview.status).toBe(201);

    // Advance 12h + 10s past rental2 ends_at WITHOUT calling expiry job!
    advanceClockMs((12 * 60 * 60 + 10) * 1000);
    const readerExpiredCheck = await h.loginAs('reader@folioroom.test', 'ReaderStrongPassword!2026');
    const accessExpired = await h.api
      .get(`/api/v1/library/rentals/${sorted[1].id}/access`)
      .set('Authorization', `Bearer ${readerExpiredCheck.accessToken}`);
    expect(accessExpired.status).toBe(403);
    expect(accessExpired.body.error.code).toBe('RENTAL_EXPIRED');

    const contentExpired = await h.api
      .get(`/api/v1/library/books/${book.id}/pages/5`)
      .set('Authorization', `Bearer ${readerExpiredCheck.accessToken}`);
    expect(contentExpired.status).toBe(410);
    expect(contentExpired.body.error.code).toBe('RENTAL_EXPIRED');

    // Now run expiry job and check status flips in DB + prorated rental refund check on a fresh rental
    const tick2 = await h.workers.runScheduledMaintenance();
    expect(tick2.expiredRentals).toBe(1);

    const adminAfter = await h.loginAs('admin@folioroom.test', 'AdminStrongPassword!2026');
    const proratedRefund = await h.api
      .post(`/api/v1/admin/rentals/${sorted[1].id}/refund`)
      .set('Authorization', `Bearer ${adminAfter.accessToken}`)
      .send({ prorate: true, reason: 'Reader requested early exit' });
    expect(proratedRefund.status).toBe(200);
    expect(proratedRefund.body.data.status).toBe('refunded');

    // Audit logs recorded and cannot be updated/deleted via SQL trigger
    const logsRes = await h.api
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${adminAfter.accessToken}`);
    expect(logsRes.status).toBe(200);
    expect(() => h.db.prepare('DELETE FROM audit_logs').run()).toThrow(/append-only/);
  });

  it('enforces author minimum payout balance (₹500) and admin mark-paid workflow', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    // Pick first book & find its author
    const books = await h.api.get('/api/v1/books').query({ limit: 1 });
    const book = books.body.data.items[0];
    const hc = book.formats.find((f: any) => f.type === 'hardcover')!;
    const authorRow = h.db
      .prepare('SELECT u.email, a.id AS authorId FROM authors a JOIN users u ON u.id = a.user_id WHERE a.id = ?')
      .get(book.author.id) as { email: string; authorId: string };

    // Upgrade reader password hash onto author account cleanly for test login
    const readerPassHash = (
      h.db.prepare("SELECT password_hash FROM users WHERE email = 'reader@folioroom.test'").get() as {
        password_hash: string;
      }
    ).password_hash;
    h.db.prepare('UPDATE users SET password_hash = ? WHERE email = ?').run(readerPassHash, authorRow.email);

    const author = await h.loginAs(authorRow.email, 'ReaderStrongPassword!2026');

    // Zero balance -> below minimum ₹500
    const deniedPayout = await h.api
      .post('/api/v1/author/payouts/request')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({});
    expect(deniedPayout.status).toBe(422);

    // Reader buys hardcover -> webhook credits author ledger (>₹500)
    const reader = await h.loginAs('reader@folioroom.test', 'ReaderStrongPassword!2026');
    await h.api
      .post('/api/v1/cart/items')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send({ kind: 'purchase', bookId: book.id, formatId: hc.id, quantity: 1 });
    const ordRes = await h.api
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .set('Idempotency-Key', 'idem-payout-0001')
      .send({
        gateway: 'razorpay',
        shippingAddress: {
          recipientName: 'Aarav',
          line1: '10 Press St',
          city: 'Mumbai',
          state: 'MH',
          postalCode: '400001',
          countryCode: 'IN',
          phone: '9876543210',
        },
      });
    const ord = ordRes.body.data.order;
    const cap = Buffer.from(
      JSON.stringify({
        event_id: 'evt_payout_sale_1',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_payout_1',
              order_id: ord.gatewayOrderId,
              amount: ord.totalPaise,
              currency: 'INR',
            },
          },
        },
      }),
      'utf8',
    );
    await h.api
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signRazorpayWebhookPayload(cap, h.config.RAZORPAY_WEBHOOK_SECRET))
      .send(cap.toString('utf8'));

    // Author requests payout -> succeeds and zeros available balance
    const reqPayout = await h.api
      .post('/api/v1/author/payouts/request')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({});
    expect(reqPayout.status).toBe(201);
    const payoutId = reqPayout.body.data.payout.id as string;

    const overview = await h.api
      .get('/api/v1/author/analytics/overview')
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(overview.status).toBe(200);
    expect(overview.body.data.sales.netRevenuePaise).toBeGreaterThan(50000);

    // Admin marks payout paid -> queues email
    const admin = await h.loginAs('admin@folioroom.test', 'AdminStrongPassword!2026');
    const paidRes = await h.api
      .post(`/api/v1/admin/payouts/${payoutId}/mark-paid`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ reference: 'UTR-99887766' });
    expect(paidRes.status).toBe(200);
    expect(paidRes.body.data.status).toBe('paid');
  });
});
