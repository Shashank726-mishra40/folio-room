import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { advanceClockMs } from '../../src/core/time.js';
import { createTestHarness } from '../helpers/testHarness.js';

describe('Integration: Auth, Authors, Book Management, Catalog, Samples', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
  });

  it('runs complete signup, verify email, login, refresh rotation, reuse detection, logout & password reset', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    // 1. Signup
    const signup = await h.api.post('/api/v1/auth/signup').send({
      name: 'Maya Designer',
      email: 'Maya@Studio.Design ',
      password: 'UniqueDesignPassword!2026',
    });
    expect(signup.status).toBe(201);
    expect(signup.body.data.user.email).toBe('maya@studio.design');
    expect(signup.body.data.verificationRequired).toBe(true);
    expect(signup.body.meta.requestId).toBeTruthy();

    // Unverified token extract from test outbox
    const verifyEmail = h.emailOutbox.find((m) => m.template === 'verify_email');
    const tokenMatch = verifyEmail?.text.match(/token:\s*([a-f0-9]+)/i);
    expect(tokenMatch?.[1]).toBeTruthy();

    // Verify email
    const verified = await h.api
      .post('/api/v1/auth/verify-email')
      .send({ token: tokenMatch![1] });
    expect(verified.status).toBe(200);
    expect(verified.body.data.verified).toBe(true);

    // Login
    const loginRes = await h.api.post('/api/v1/auth/login').send({
      email: 'maya@studio.design',
      password: 'UniqueDesignPassword!2026',
    });
    expect(loginRes.status).toBe(200);
    const accessToken = loginRes.body.data.accessToken as string;
    const csrfToken = loginRes.body.data.csrfToken as string;
    const cookies = loginRes.headers['set-cookie'] as string[];
    const refreshCookie1 = cookies.find((c) => c.startsWith('folio_refresh='))!;
    const csrfCookie = cookies.find((c) => c.startsWith('folio_csrf='))!;
    expect(refreshCookie1).toContain('HttpOnly');

    // /me works
    const me = await h.api.get('/api/v1/auth/me').set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('maya@studio.design');

    // Refresh rotation
    const refreshRes = await h.api
      .post('/api/v1/auth/refresh')
      .set('Cookie', [refreshCookie1, csrfCookie])
      .set('X-CSRF-Token', csrfToken);
    expect(refreshRes.status).toBe(200);
    const refreshCookie2 = (refreshRes.headers['set-cookie'] as string[]).find((c) =>
      c.startsWith('folio_refresh='),
    )!;
    const access2 = refreshRes.body.data.accessToken as string;
    const csrf2 = refreshRes.body.data.csrfToken as string;
    const csrfCookie2 = (refreshRes.headers['set-cookie'] as string[]).find((c) =>
      c.startsWith('folio_csrf='),
    )!;

    // Replay old refreshCookie1 -> family revoked!
    const replay = await h.api
      .post('/api/v1/auth/refresh')
      .set('Cookie', [refreshCookie1, csrfCookie2])
      .set('X-CSRF-Token', csrf2);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // Even refreshCookie2 in the revoked family is now invalid
    const afterRevoke = await h.api
      .post('/api/v1/auth/refresh')
      .set('Cookie', [refreshCookie2, csrfCookie2])
      .set('X-CSRF-Token', csrf2);
    expect(afterRevoke.status).toBe(401);

    // Re-login & logout blacklists JWT immediately
    const login2 = await h.loginAs('maya@studio.design', 'UniqueDesignPassword!2026');
    const logoutRes = await h.api
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${login2.accessToken}`);
    expect(logoutRes.status).toBe(200);

    const afterLogout = await h.api
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login2.accessToken}`);
    expect(afterLogout.status).toBe(401);

    // Password reset revokes active sessions
    const login3 = await h.loginAs('maya@studio.design', 'UniqueDesignPassword!2026');
    await h.api.post('/api/v1/auth/forgot-password').send({ email: 'maya@studio.design' });
    const resetMsg = h.emailOutbox.find((m) => m.template === 'password_reset')!;
    const resetToken = resetMsg.text.match(/hour\):\s*([a-f0-9]+)/i)![1]!;
    const resetRes = await h.api.post('/api/v1/auth/reset-password').send({
      token: resetToken,
      newPassword: 'BrandNewPassword!2026',
    });
    expect(resetRes.status).toBe(200);

    const staleAfterReset = await h.api
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${login3.accessToken}`);
    expect(staleAfterReset.status).toBe(401);

    // Google OAuth PKCE flow with injected stub
    h.authService.setGoogleExchanger(async () => ({
      sub: 'google-sub-maya-1',
      email: 'maya@studio.design',
      emailVerified: true,
      name: 'Maya Designer',
    }));
    const oauthStart = await h.api.get('/api/v1/auth/google');
    expect(oauthStart.status).toBe(200);
    const oauthCb = await h.api
      .get('/api/v1/auth/google/callback')
      .query({ code: 'auth-code-123', state: oauthStart.body.data.state });
    expect(oauthCb.status).toBe(200);
    expect(oauthCb.body.data.accessToken).toBeTruthy();

    // Suppress unused variable warning for access2
    expect(access2.length).toBeGreaterThan(20);
  });

  it('runs author onboarding, encrypted payouts, book publishing workflow, catalog filtering, search, and samples', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    // Author creates account & profile
    await h.api.post('/api/v1/auth/signup').send({
      name: 'Dieter Rams Jr',
      email: 'author@folio.test',
      password: 'AuthorPasswordStrong!2026',
    });
    const verifyMsg = h.emailOutbox.find((m) => m.to === 'author@folio.test')!;
    const token = verifyMsg.text.match(/token:\s*([a-f0-9]+)/i)![1]!;
    await h.api.post('/api/v1/auth/verify-email').send({ token });
    const authorAuth = await h.loginAs('author@folio.test', 'AuthorPasswordStrong!2026');

    const profileRes = await h.api
      .post('/api/v1/author/profile')
      .set('Authorization', `Bearer ${authorAuth.accessToken}`)
      .send({
        displayName: 'Müller-Brockmann Studio',
        bio: 'Swiss typographic studies.',
        payoutDetails: {
          method: 'upi',
          accountHolderName: 'Studio Account',
          upiId: 'studio@okicici',
        },
      });
    expect(profileRes.status).toBe(201);
    expect(profileRes.body.data.author.payoutDetailsMasked.upiId).toContain('cici');
    expect(profileRes.body.data.author.payoutDetailsMasked.upiId).not.toBe('studio@okicici');

    // Re-login so JWT gets updated 'author' role
    const authorSession = await h.loginAs('author@folio.test', 'AuthorPasswordStrong!2026');
    const categoriesRes = await h.api.get('/api/v1/categories');
    const catId = categoriesRes.body.data.categories[0].id as string;

    // Create draft book
    const createBook = await h.api
      .post('/api/v1/author/books')
      .set('Authorization', `Bearer ${authorSession.accessToken}`)
      .send({
        title: 'Müller Grids & Type Systems',
        slug: 'muller-grids-type-systems',
        categoryId: catId,
        year: 2026,
        pages: 220,
        note: 'Detailed exploration of asymmetric poster grids.',
        spineColour: '#8F3B2B',
        endpaperColour: '#EDE7DB',
      });
    expect(createBook.status).toBe(201);
    const bookId = createBook.body.data.book.id as string;

    // Set formats twice -> records price_history
    await h.api
      .put(`/api/v1/author/books/${bookId}/formats`)
      .set('Authorization', `Bearer ${authorSession.accessToken}`)
      .send({
        formats: [
          { type: 'ebook', pricePaise: 59900, currency: 'INR', stock: null, isActive: true },
          { type: 'hardcover', pricePaise: 199900, currency: 'INR', stock: 10, isActive: true },
        ],
      });
    await h.api
      .put(`/api/v1/author/books/${bookId}/formats`)
      .set('Authorization', `Bearer ${authorSession.accessToken}`)
      .send({
        formats: [
          { type: 'ebook', pricePaise: 69900, currency: 'INR', stock: null, isActive: true },
        ],
      });
    const historyCount = (
      h.db.prepare('SELECT COUNT(*) AS c FROM price_history').get() as { c: number }
    ).c;
    expect(historyCount).toBe(1);

    // Upload URL + SHA-256 verification
    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF', 'utf8');
    const sha = crypto.createHash('sha256').update(pdfBytes).digest('hex');
    const upUrl = await h.api
      .post(`/api/v1/author/books/${bookId}/files/upload-url`)
      .set('Authorization', `Bearer ${authorSession.accessToken}`)
      .send({ kind: 'ebook_pdf', mimeType: 'application/pdf', sizeBytes: pdfBytes.length });
    expect(upUrl.status).toBe(201);
    await h.storage.putObject(upUrl.body.data.storageKey, 'application/pdf', pdfBytes);

    const badComplete = await h.api
      .post(`/api/v1/author/books/${bookId}/files/${upUrl.body.data.fileId}/complete`)
      .set('Authorization', `Bearer ${authorSession.accessToken}`)
      .send({ sha256: '0'.repeat(64), sizeBytes: pdfBytes.length });
    expect(badComplete.status).toBe(400);

    const goodComplete = await h.api
      .post(`/api/v1/author/books/${bookId}/files/${upUrl.body.data.fileId}/complete`)
      .set('Authorization', `Bearer ${authorSession.accessToken}`)
      .send({ sha256: sha, sizeBytes: pdfBytes.length });
    expect(goodComplete.status).toBe(200);

    // Upsert sample pages 1..3
    const samplesRes = await h.api
      .put(`/api/v1/author/books/${bookId}/samples`)
      .set('Authorization', `Bearer ${authorSession.accessToken}`)
      .send({
        pages: [
          { pageNumber: 1, heading: 'Prologue', bodyText: 'Swiss grid architecture starts from proportion.' },
          { pageNumber: 2, heading: 'Module', bodyText: 'Columns govern rhythm across every folio page.' },
        ],
      });
    expect(samplesRes.status).toBe(200);

    // Submit for review -> admin approves
    const submitRes = await h.api
      .post(`/api/v1/author/books/${bookId}/submit`)
      .set('Authorization', `Bearer ${authorSession.accessToken}`);
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.book.status).toBe('in_review');

    // Unpublished book sample is hidden
    const hiddenSample = await h.api.get(`/api/v1/books/${bookId}/samples/1`);
    expect(hiddenSample.status).toBe(404);

    // Admin approves
    const adminAuth = await h.loginAs('admin@folioroom.test', 'AdminStrongPassword!2026');
    const approveRes = await h.api
      .post(`/api/v1/admin/books/${bookId}/approve`)
      .set('Authorization', `Bearer ${adminAuth.accessToken}`)
      .send({ curatorScore: 95 });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.book.status).toBe('published');

    // Sample pages 1..2 accessible & watermarked, page 4 rejected
    const sample1 = await h.api.get(`/api/v1/books/${bookId}/samples/1`);
    expect(sample1.status).toBe(200);
    expect(sample1.body.data.sample.watermark).toContain('Folio Room');
    const sample4 = await h.api.get(`/api/v1/books/${bookId}/samples/4`);
    expect(sample4.status).toBe(400);

    // Accent-insensitive search finds "Müller" using ASCII "muller"
    const searchRes = await h.api.get('/api/v1/search').query({ q: 'muller' });
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.results.length).toBeGreaterThan(0);
    expect(searchRes.body.data.results[0].slug).toBe('muller-grids-type-systems');
    expect(searchRes.body.data.results[0].highlights.titleRanges.length).toBeGreaterThan(0);

    // Cursor pagination across published books
    const page1 = await h.api.get('/api/v1/books').query({ limit: 5 });
    expect(page1.status).toBe(200);
    expect(page1.body.data.items).toHaveLength(5);
    expect(page1.body.data.nextCursor).toBeTruthy();

    const page2 = await h.api
      .get('/api/v1/books')
      .query({ limit: 5, cursor: page1.body.data.nextCursor });
    expect(page2.status).toBe(200);
    expect(page2.body.data.items).toHaveLength(5);
    expect(page2.body.data.items[0].id).not.toBe(page1.body.data.items[0].id);

    // Advance time beyond refresh reuse / cleanup smoke check
    advanceClockMs(1000);
  });
});
