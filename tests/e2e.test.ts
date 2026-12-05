import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { createDatabase } from '../server/db.js';
import { signStripeWebhook } from '../server/services/payments.js';

async function newClient(app: ReturnType<typeof createApp>) {
  const agent = request.agent(app);
  const csrfRes = await agent.get('/api/auth/csrf');
  return { agent, csrf: csrfRes.body.csrfToken as string };
}

describe('End-to-End Folio Room Journeys', () => {
  it('Journey 1-3: Browse 12 books, switch currency, read 3-page watermarked sample, save shelf, move to cart, apply coupon, checkout, and read purchased PDF', async () => {
    const db = createDatabase(':memory:');
    const app = createApp(db);
    const { agent, csrf } = await newClient(app);

    // 1. Browse 12 books + switch currency to USD
    const booksInr = await agent.get('/api/books?currency=INR');
    expect(booksInr.status).toBe(200);
    expect(booksInr.body.items).toHaveLength(12);

    const booksUsd = await agent.get('/api/books?currency=USD');
    expect(booksUsd.status).toBe(200);
    expect(booksUsd.body.currency).toBe('USD');
    expect(booksUsd.body.items[0].defaultPriceMinor).toBeLessThan(booksInr.body.items[0].defaultPriceMinor);

    const gridBook = booksInr.body.items.find((b: any) => b.id === 'book-grid');
    expect(gridBook).toBeTruthy();

    // 2. Read 3 sample pages (pages 1..3), check watermark & pricing CTA metadata
    const sampleRes = await agent.get(`/api/books/${gridBook.id}/samples`);
    expect(sampleRes.status).toBe(200);
    expect(sampleRes.body.pages).toHaveLength(3);
    expect(sampleRes.body.watermark).toContain('Folio Room');

    // 3. Sign in as demo reader, save to shelf, move to cart, apply coupon CURIOUS15
    const loginRes = await agent
      .post('/api/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: 'reader@folioroom.test', password: 'folioroom123' });
    expect(loginRes.status).toBe(200);

    const shelfAdd = await agent
      .post(`/api/shelf/${gridBook.id}`)
      .set('x-csrf-token', csrf);
    expect(shelfAdd.status).toBe(200);
    expect(shelfAdd.body.ok).toBe(true);

    const cartMove = await agent
      .post(`/api/shelf/${gridBook.id}/move-to-cart`)
      .set('x-csrf-token', csrf)
      .send({});
    expect(cartMove.status).toBe(200);
    expect(cartMove.body.items).toHaveLength(1);

    const couponRes = await agent
      .post('/api/cart/coupon')
      .set('x-csrf-token', csrf)
      .send({ code: 'CURIOUS15' });
    expect(couponRes.status).toBe(200);
    expect(couponRes.body.couponCode).toBe('CURIOUS15');
    expect(couponRes.body.discountMinor).toBeGreaterThan(0);

    // 4. Checkout via Stripe (intra-state MH -> CGST + SGST) + signed webhook
    const createOrderRes = await agent
      .post('/api/checkout/create-order')
      .set('x-csrf-token', csrf)
      .send({
        gateway: 'stripe',
        currency: 'INR',
        shippingCountry: 'IN',
        shippingState: 'MH'
      });
    expect(createOrderRes.status).toBe(201);
    expect(createOrderRes.body.pricing.cgstMinor).toBe(createOrderRes.body.pricing.sgstMinor);
    expect(createOrderRes.body.pricing.igstMinor).toBe(0);

    const stripePayload = JSON.stringify({
      id: 'evt_e2e_1',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: createOrderRes.body.gateway.gatewayOrderId,
          payment_intent: 'pi_test_e2e_1',
          metadata: { orderId: createOrderRes.body.orderId }
        }
      }
    });
    const whRes = await request(app)
      .post('/api/webhooks/stripe')
      .set('stripe-signature', signStripeWebhook(stripePayload))
      .set('Content-Type', 'application/json')
      .send(stripePayload);
    expect(whRes.status).toBe(200);
    expect(whRes.body.alreadyProcessed).toBe(false);

    // 5. Verify library entitlement, read full book (>3 pages), and download signed PDF
    const libRes = await agent.get('/api/library');
    expect(libRes.status).toBe(200);
    expect(libRes.body.ebooks.some((e: any) => (e.bookId || e.book_id) === gridBook.id)).toBe(true);

    const fullReader = await agent.get(`/api/library/${gridBook.id}/read`);
    expect(fullReader.status).toBe(200);
    expect(fullReader.body.pages.length).toBeGreaterThan(3);

    const dlLinkRes = await agent
      .post(`/api/library/${gridBook.id}/download-link`)
      .set('x-csrf-token', csrf);
    expect(dlLinkRes.status).toBe(200);
    expect(dlLinkRes.body.url).toContain('/api/downloads/signed?token=');

    const pdfRes = await agent.get(dlLinkRes.body.url);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.toString('utf8', 0, 5)).toBe('%PDF-');
  });

  it('Journey 4: Author publishes a book, Admin approves it, Reader buys in KA (IGST) + reviews it, Admin issues refund & revokes entitlement', async () => {
    const db = createDatabase(':memory:');
    const app = createApp(db);

    const author = await newClient(app);
    const aLogin = await author.agent
      .post('/api/auth/login')
      .set('x-csrf-token', author.csrf)
      .send({ email: 'ines-vahl@folioroom.test', password: 'folioroom123' });
    expect(aLogin.status).toBe(200);

    const createdBook = await author.agent
      .post('/api/author/books')
      .set('x-csrf-token', author.csrf)
      .send({
        title: 'Swiss Ratios',
        category: 'Layout',
        year: 2026,
        pages: 200,
        note: 'Modular grid systems in contemporary editorial design and Swiss posters.',
        coverColor: '#ecebe6',
        spineColor: '#cfccc4',
        endpaperColor: '#1a1a1a',
        submitForReview: false,
        formats: {
          ebookPriceMinor: 119900,
          paperbackPriceMinor: 219900,
          paperbackStock: 10
        },
        samples: [
          'Page 1: Proportions begin with a baseline interval.',
          'Page 2: Rhythm across asymmetric editorial spreads.'
        ]
      });
    expect(createdBook.status).toBe(201);
    expect(createdBook.body.status).toBe('draft');

    // Admin signs in and publishes book
    const admin = await newClient(app);
    await admin.agent
      .post('/api/auth/login')
      .set('x-csrf-token', admin.csrf)
      .send({ email: 'admin@folioroom.test', password: 'folioroom123' });

    const pubRes = await admin.agent
      .patch(`/api/admin/books/${createdBook.body.id}/status`)
      .set('x-csrf-token', admin.csrf)
      .send({ status: 'published' });
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.status).toBe('published');

    // Reader buys LOUD via test gateway in Karnataka (inter-state IGST) and submits verified review
    const reader = await newClient(app);
    await reader.agent
      .post('/api/auth/login')
      .set('x-csrf-token', reader.csrf)
      .send({ email: 'reader@folioroom.test', password: 'folioroom123' });

    const booksList = await reader.agent.get('/api/books');
    const loud = booksList.body.items.find((b: any) => b.id === 'book-loud');
    const loudEbook = loud.formats.find((f: any) => f.type === 'ebook');

    await reader.agent
      .post('/api/cart/items')
      .set('x-csrf-token', reader.csrf)
      .send({ bookId: loud.id, formatId: loudEbook.id, quantity: 1 });

    const orderRes = await reader.agent
      .post('/api/checkout/create-order')
      .set('x-csrf-token', reader.csrf)
      .send({
        gateway: 'razorpay',
        currency: 'INR',
        shippingCountry: 'IN',
        shippingState: 'KA'
      });
    expect(orderRes.status).toBe(201);
    expect(orderRes.body.pricing.igstMinor).toBeGreaterThan(0);

    const completeRes = await reader.agent
      .post('/api/checkout/test-gateway-complete')
      .set('x-csrf-token', reader.csrf)
      .send({ orderId: orderRes.body.orderId, outcome: 'paid', method: 'upi' });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.status).toBe('paid');

    const reviewRes = await reader.agent
      .post(`/api/books/${loud.id}/reviews`)
      .set('x-csrf-token', reader.csrf)
      .send({ rating: 5, text: 'Sharp contrast studies and crystal clear typography.' });
    expect(reviewRes.status).toBe(201);
    expect(reviewRes.body.ok).toBe(true);
    expect(reviewRes.body.status).toBe('pending');

    // Refund order as admin and ensure entitlement is revoked
    const refundRes = await admin.agent
      .post(`/api/admin/orders/${orderRes.body.orderId}/refund`)
      .set('x-csrf-token', admin.csrf)
      .send({ reason: 'E2E test refund' });
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.entitlementsRevoked).toBe(true);

    const deniedRead = await reader.agent.get(`/api/library/${loud.id}/read`);
    expect(deniedRead.status).toBe(403);

    const overviewRes = await author.agent.get('/api/author/overview');
    expect(overviewRes.status).toBe(200);
    expect(Array.isArray(overviewRes.body.chartSeries)).toBe(true);
  });
});
