import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { createDatabase, DbInstance } from '../server/db.js';
import { advanceTestClockMs, setTestClock } from '../server/modules/rental/clock.js';
import { MS_PER_DAY } from '../server/modules/rental/domain.js';
import { runRentalExpirySweep } from '../server/modules/rental/service.js';
import { signRazorpayWebhook, signStripeWebhook } from '../server/services/payments.js';

async function newClient(app: ReturnType<typeof createApp>) {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/auth/csrf');
  return { agent, csrf: csrfRes.body.csrfToken as string };
}

describe('Rental Module Integration & Access Control', () => {
  let db: DbInstance;
  let origFlag: string | undefined;

  beforeEach(() => {
    origFlag = process.env.RENTAL_ENABLED;
    process.env.RENTAL_ENABLED = 'true';
    setTestClock(Date.UTC(2026, 11, 1, 10, 0, 0));
    db = createDatabase(':memory:');
  });

  afterEach(() => {
    setTestClock(null);
    if (origFlag === undefined) delete process.env.RENTAL_ENABLED;
    else process.env.RENTAL_ENABLED = origFlag;
  });

  it('respects RENTAL_ENABLED=false by disabling all rental routes, headers, and tables cleanly', async () => {
    process.env.RENTAL_ENABLED = 'false';
    const disabledDb = createDatabase(':memory:');
    const app = createApp(disabledDb);

    const booksRes = await request(app).get('/api/books');
    expect(booksRes.status).toBe(200);
    expect(booksRes.headers['x-rental-enabled']).toBe('0');

    const offerRes = await request(app).get('/api/books/book-grid/rental-offer');
    expect(offerRes.status).toBe(404);
    expect(offerRes.body.code).toBe('RENTAL_DISABLED');

    const meRes = await request(app).get('/api/rentals/me');
    expect(meRes.status).toBe(404);

    // Ensure no rental_offers table was even created while flag is off
    const tbl = disabledDb
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='rental_offers'`)
      .get();
    expect(tbl).toBeUndefined();
  });

  it('enforces seller ownership, price order validation, snapshot pricing, and active-plan deletion block', async () => {
    const app = createApp(db);

    const owner = await newClient(app);
    await owner.agent
      .post('/api/auth/login')
      .set('x-csrf-token', owner.csrf)
      .send({ email: 'ines-vahl@folioroom.test', password: 'folioroom123' });

    const otherAuthor = await newClient(app);
    await otherAuthor.agent
      .post('/api/auth/login')
      .set('x-csrf-token', otherAuthor.csrf)
      .send({ email: 'marco-teller@folioroom.test', password: 'folioroom123' });

    // Other author cannot modify GRID rental offer
    const forbidden = await otherAuthor.agent
      .put('/api/author/books/book-grid/rental-offer')
      .set('x-csrf-token', otherAuthor.csrf)
      .send({
        isEnabled: true,
        plans: [{ durationDays: 7, pricePaise: 19900, isActive: true }]
      });
    expect(forbidden.status).toBe(403);

    // Price inversion rejected
    const badOrder = await owner.agent
      .put('/api/author/books/book-grid/rental-offer')
      .set('x-csrf-token', owner.csrf)
      .send({
        isEnabled: true,
        plans: [
          { durationDays: 7, pricePaise: 39900, isActive: true },
          { durationDays: 30, pricePaise: 29900, isActive: true }
        ]
      });
    expect(badOrder.status).toBe(400);
    expect(badOrder.body.code).toBe('INVALID_PRICE_ORDER');

    // Reader rents GRID existing 7d plan (₹199)
    const reader = await newClient(app);
    await reader.agent
      .post('/api/auth/login')
      .set('x-csrf-token', reader.csrf)
      .send({ email: 'reader@folioroom.test', password: 'folioroom123' });

    const offerBefore = await request(app).get('/api/books/book-grid/rental-offer');
    const plan7 = offerBefore.body.plans.find((p: any) => p.durationDays === 7);

    const createRes = await reader.agent
      .post('/api/rentals')
      .set('x-csrf-token', reader.csrf)
      .send({ bookId: 'book-grid', planId: plan7.id, gateway: 'razorpay' });
    expect(createRes.status).toBe(201);
    expect(createRes.body.pricePaise).toBe(19900);

    // Activate via rental.paid webhook
    const whPayload = JSON.stringify({
      event: 'rental.paid',
      event_id: 'evt_rent_1',
      data: { orderId: createRes.body.orderId, paymentId: 'pay_rent_1' }
    });
    const whRes = await request(app)
      .post('/api/webhooks/payments')
      .set('x-razorpay-signature', signRazorpayWebhook(whPayload))
      .set('Content-Type', 'application/json')
      .send(whPayload);
    expect(whRes.status).toBe(200);
    expect(whRes.body.activatedCount).toBe(1);

    // Author tries deleting the 7d plan with an active rental -> blocked 409
    const delRes = await owner.agent
      .put('/api/author/books/book-grid/rental-offer')
      .set('x-csrf-token', owner.csrf)
      .send({
        isEnabled: true,
        plans: [{ durationDays: 30, pricePaise: 49900, isActive: true }]
      });
    expect(delRes.status).toBe(409);
    expect(delRes.body.code).toBe('PLAN_HAS_ACTIVE_RENTALS');

    // Changing price + keeping plan ID updates future offers without touching active rental snapshot price
    const updPrice = await owner.agent
      .put('/api/author/books/book-grid/rental-offer')
      .set('x-csrf-token', owner.csrf)
      .send({
        isEnabled: true,
        plans: [{ id: plan7.id, durationDays: 7, pricePaise: 24900, isActive: true }]
      });
    expect(updPrice.status).toBe(200);

    const authorEarnings = await owner.agent.get('/api/author/rentals');
    expect(authorEarnings.status).toBe(200);
    expect(authorEarnings.body.items).toHaveLength(1);
    expect(authorEarnings.body.items[0].grossPaise).toBe(19900); // Snapshot preserved!
    expect(authorEarnings.body.items[0].readerName).toBe('Aarav Mehta');
    expect(authorEarnings.body.items[0].email).toBeUndefined(); // Privacy: no email
  });

  it('enforces idempotent webhooks, seamless extension arithmetic, strict expiry (without sweep job), and admin refunds', async () => {
    const app = createApp(db);

    const reader = await newClient(app);
    await reader.agent
      .post('/api/auth/login')
      .set('x-csrf-token', reader.csrf)
      .send({ email: 'reader@folioroom.test', password: 'folioroom123' });

    const offer = await request(app).get('/api/books/book-loud/rental-offer');
    const plan7 = offer.body.plans.find((p: any) => p.durationDays === 7);
    const plan30 = offer.body.plans.find((p: any) => p.durationDays === 30);

    // Pending rental can be cancelled by reader
    const pendingRes = await reader.agent
      .post('/api/rentals')
      .set('x-csrf-token', reader.csrf)
      .send({ bookId: 'book-loud', planId: plan7.id });
    expect(pendingRes.status).toBe(201);

    const cancelPending = await reader.agent
      .post(`/api/rentals/${pendingRes.body.rentalId}/cancel`)
      .set('x-csrf-token', reader.csrf);
    expect(cancelPending.status).toBe(200);

    // Create + pay rental via Stripe webhook
    const rentRes = await reader.agent
      .post('/api/rentals')
      .set('x-csrf-token', reader.csrf)
      .send({ bookId: 'book-loud', planId: plan7.id, gateway: 'stripe' });
    expect(rentRes.status).toBe(201);
    const rentalId = rentRes.body.rentalId;

    const stripeWh = JSON.stringify({
      event: 'rental.paid',
      event_id: 'evt_rent_loud_1',
      data: { orderId: rentRes.body.orderId, paymentId: 'pi_loud_1' }
    });
    const wh1 = await request(app)
      .post('/api/webhooks/payments')
      .set('stripe-signature', signStripeWebhook(stripeWh))
      .set('Content-Type', 'application/json')
      .send(stripeWh);
    expect(wh1.status).toBe(200);
    expect(wh1.body.alreadyProcessed).toBe(false);

    // Active rental cannot be cancelled by reader
    const cancelActive = await reader.agent
      .post(`/api/rentals/${rentalId}/cancel`)
      .set('x-csrf-token', reader.csrf);
    expect(cancelActive.status).toBe(409);
    expect(cancelActive.body.code).toBe('CANNOT_CANCEL_ACTIVE');

    // Starting a duplicate non-extension rental fails with ALREADY_ACTIVE
    const dupRent = await reader.agent
      .post('/api/rentals')
      .set('x-csrf-token', reader.csrf)
      .send({ bookId: 'book-loud', planId: plan7.id });
    expect(dupRent.status).toBe(409);
    expect(dupRent.body.code).toBe('ALREADY_ACTIVE');

    // Extend by 30 days on Day 2 -> adds cleanly onto Day 7 end!
    advanceTestClockMs(2 * MS_PER_DAY);
    const extRes = await reader.agent
      .post(`/api/rentals/${rentalId}/extend`)
      .set('x-csrf-token', reader.csrf)
      .send({ planId: plan30.id, gateway: 'stripe' });
    expect(extRes.status).toBe(201);

    const extWh = JSON.stringify({
      event: 'rental.paid',
      event_id: 'evt_rent_loud_ext',
      data: { orderId: extRes.body.orderId, paymentId: 'pi_loud_ext' }
    });
    await request(app)
      .post('/api/webhooks/payments')
      .set('stripe-signature', signStripeWebhook(extWh))
      .set('Content-Type', 'application/json')
      .send(extWh);

    // Repeat webhook must be idempotent and NOT extend twice
    const repeatExtWh = await request(app)
      .post('/api/webhooks/payments')
      .set('stripe-signature', signStripeWebhook(extWh))
      .set('Content-Type', 'application/json')
      .send(extWh);
    expect(repeatExtWh.status).toBe(200);
    expect(repeatExtWh.body.alreadyProcessed).toBe(true);

    const accessNow = await reader.agent.get(`/api/rentals/${rentalId}/access`);
    expect(accessNow.status).toBe(200);
    expect(accessNow.headers['cache-control']).toContain('no-store');
    // Total window remaining at Day 2 should be 35 days (3024000s)
    expect(accessNow.body.secondsLeft).toBe(35 * 86400);

    // Jump 1 second AFTER the 37-day end with expiry job OFF -> must return 403 RENTAL_EXPIRED
    advanceTestClockMs(35 * MS_PER_DAY + 1000);
    const afterExpiry = await reader.agent.get(`/api/rentals/${rentalId}/access`);
    expect(afterExpiry.status).toBe(403);
    expect(afterExpiry.body.code).toBe('RENTAL_EXPIRED');

    const readAfterExpiry = await reader.agent.get(`/api/rentals/${rentalId}/read`);
    expect(readAfterExpiry.status).toBe(403);
    expect(readAfterExpiry.body.code).toBe('RENTAL_EXPIRED');

    // Expiry job sweeps DB rows to ended & writes RentalEvent
    const swept = runRentalExpirySweep(db);
    expect(swept.expiredCount).toBe(2);

    // Test immediate access revocation via Admin refund on another book
    const offerMarks = await request(app).get('/api/books/book-rules-of-marks/rental-offer');
    const mPlan = offerMarks.body.plans[0];
    const rMarks = await reader.agent
      .post('/api/rentals')
      .set('x-csrf-token', reader.csrf)
      .send({ bookId: 'book-rules-of-marks', planId: mPlan.id });

    await reader.agent
      .post('/api/checkout/test-gateway-complete')
      .set('x-csrf-token', reader.csrf)
      .send({ orderId: rMarks.body.orderId, outcome: 'paid', method: 'upi' });

    const beforeRefund = await reader.agent.get(`/api/rentals/${rMarks.body.rentalId}/access`);
    expect(beforeRefund.status).toBe(200);

    const admin = await newClient(app);
    await admin.agent
      .post('/api/auth/login')
      .set('x-csrf-token', admin.csrf)
      .send({ email: 'admin@folioroom.test', password: 'folioroom123' });

    const refundRes = await admin.agent
      .post(`/api/admin/rentals/${rMarks.body.rentalId}/refund`)
      .set('x-csrf-token', admin.csrf)
      .send({ prorated: false, reason: 'Reader requested refund' });
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.refundPaise).toBe(mPlan.pricePaise);

    const afterRefund = await reader.agent.get(`/api/rentals/${rMarks.body.rentalId}/access`);
    expect(afterRefund.status).toBe(403);
    expect(afterRefund.body.code).toBe('RENTAL_EXPIRED');
  });
});
