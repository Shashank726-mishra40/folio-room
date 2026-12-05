import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { createDatabase } from '../server/db.js';
import { advanceTestClockMs, setTestClock } from '../server/modules/rental/clock.js';
import { MS_PER_DAY } from '../server/modules/rental/domain.js';

async function newClient(app: ReturnType<typeof createApp>) {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/auth/csrf');
  return { agent, csrf: csrfRes.body.csrfToken as string };
}

describe('Rental Library End-to-End Flow', () => {
  let origFlag: string | undefined;

  beforeEach(() => {
    origFlag = process.env.RENTAL_ENABLED;
    process.env.RENTAL_ENABLED = 'true';
    setTestClock(Date.UTC(2026, 11, 1, 9, 0, 0));
  });

  afterEach(() => {
    setTestClock(null);
    if (origFlag === undefined) delete process.env.RENTAL_ENABLED;
    else process.env.RENTAL_ENABLED = origFlag;
  });

  it('Author lists book for rent -> Reader rents via rental cart + test payment -> reads book -> sees 24h warning -> loses access on expiry', async () => {
    const db = createDatabase(':memory:');
    const app = createApp(db);

    // 1. Author Elena Marsh configures rental plans for Shaping Identity
    const author = await newClient(app);
    const aLogin = await author.agent
      .post('/api/auth/login')
      .set('x-csrf-token', author.csrf)
      .send({ email: 'elena-marsh@folioroom.test', password: 'folioroom123' });
    expect(aLogin.status).toBe(200);

    const saveOffer = await author.agent
      .put('/api/author/books/book-shaping-identity/rental-offer')
      .set('x-csrf-token', author.csrf)
      .send({
        isEnabled: true,
        plans: [
          { durationDays: 5, pricePaise: 15000, isActive: true },
          { durationDays: 14, pricePaise: 34900, isActive: true }
        ]
      });
    expect(saveOffer.status).toBe(200);
    const plan5 = saveOffer.body.plans.find((p: any) => p.durationDays === 5);

    // 2. Reader adds 5-day rental to separate Rental Cart and pays via test checkout
    const reader = await newClient(app);
    await reader.agent
      .post('/api/auth/login')
      .set('x-csrf-token', reader.csrf)
      .send({ email: 'reader@folioroom.test', password: 'folioroom123' });

    const cartAdd = await reader.agent
      .post('/api/rentals/cart')
      .set('x-csrf-token', reader.csrf)
      .send({ bookId: 'book-shaping-identity', planId: plan5.id });
    expect(cartAdd.status).toBe(200);
    expect(cartAdd.body.mode).toBe('rent');

    const checkoutRes = await reader.agent
      .post('/api/rentals/checkout')
      .set('x-csrf-token', reader.csrf)
      .send({
        gateway: 'razorpay',
        currency: 'INR',
        includeStoreCart: false,
        shippingCountry: 'IN',
        shippingState: 'MH'
      });
    expect(checkoutRes.status).toBe(201);
    expect(checkoutRes.body.pricing.subtotalMinor).toBe(15000);
    expect(checkoutRes.body.pricing.taxMinor).toBe(1800); // 12% GST on eBook/rental
    expect(checkoutRes.body.pricing.totalMinor).toBe(16800);

    await reader.agent
      .post('/api/checkout/test-gateway-complete')
      .set('x-csrf-token', reader.csrf)
      .send({ orderId: checkoutRes.body.orderId, outcome: 'paid', method: 'upi' });

    // 3. Reader views My Rentals & opens rented book inside reader
    const me = await reader.agent.get('/api/rentals/me');
    expect(me.status).toBe(200);
    expect(me.body.active).toHaveLength(1);
    const activeRental = me.body.active[0];
    expect(activeRental.bookId).toBe('book-shaping-identity');

    const readRes = await reader.agent.get(`/api/rentals/${activeRental.id}/read`);
    expect(readRes.status).toBe(200);
    expect(readRes.body.pages.length).toBeGreaterThan(3);
    expect(readRes.body.warnExpiringTomorrow).toBe(false);

    // 4. Advance clock to 12 hours before expiry -> 24h warning triggers while signed content still works
    advanceTestClockMs(4 * MS_PER_DAY + 12 * 3600 * 1000);
    const access24h = await reader.agent.get(`/api/rentals/${activeRental.id}/access`);
    expect(access24h.status).toBe(200);
    expect(access24h.body.warnExpiringTomorrow).toBe(true);

    const contentOk = await reader.agent.get(access24h.body.contentUrl);
    expect(contentOk.status).toBe(200);

    // 5. Advance 13 hours (past 5-day expiry) -> book & previously issued signed URL both blocked!
    advanceTestClockMs(13 * 3600 * 1000);
    const expiredRead = await reader.agent.get(`/api/rentals/${activeRental.id}/read`);
    expect(expiredRead.status).toBe(403);
    expect(expiredRead.body.code).toBe('RENTAL_EXPIRED');

    const expiredContent = await reader.agent.get(access24h.body.contentUrl);
    expect(expiredContent.status).toBe(403);
    expect(expiredContent.body.code).toBe('RENTAL_EXPIRED');

    // 6. Author sees rental earning with net payout & reader name (no email)
    const authorEarnings = await author.agent.get('/api/author/rentals');
    expect(authorEarnings.status).toBe(200);
    expect(authorEarnings.body.totals.allTimeGrossPaise).toBe(15000);
    expect(authorEarnings.body.totals.allTimeNetPaise).toBe(12750);
  });
});
