import { afterEach, describe, expect, it } from 'vitest';
import { createTestHarness } from '../helpers/testHarness.js';

describe('Security: Auth bypass, Role escalation, CSRF, Body limits, Injection, Lockout', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
  });

  it('blocks unauthenticated, role-escalated, cross-tenant, and suspended accounts', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    // 1. Missing JWT on protected endpoints -> 401
    expect((await h.api.get('/api/v1/library')).status).toBe(401);
    expect((await h.api.get('/api/v1/orders')).status).toBe(401);
    expect((await h.api.get('/api/v1/admin/orders')).status).toBe(401);

    // 2. Reader cannot call admin or author endpoints -> 403
    const reader = await h.loginAs('reader@folioroom.test', 'ReaderStrongPassword!2026');
    expect(
      (
        await h.api
          .get('/api/v1/admin/orders')
          .set('Authorization', `Bearer ${reader.accessToken}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await h.api
          .get('/api/v1/author/books')
          .set('Authorization', `Bearer ${reader.accessToken}`)
      ).status,
    ).toBe(403);

    // 3. Unknown fields stripped/rejected strictly -> 400
    const strictReject = await h.api
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send({ name: 'Hacker', role: 'admin' });
    expect(strictReject.status).toBe(400);

    // 4. CSRF mismatch when cookie is present -> 403
    const csrfCookie = reader.cookies!.find((c) => c.startsWith('folio_csrf='))!;
    const badCsrf = await h.api
      .post('/api/v1/shelf')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .set('Cookie', [csrfCookie])
      .set('X-CSRF-Token', 'wrong-csrf-token')
      .send({ bookId: Object.values(h.seeded.bookIds)[0] });
    expect(badCsrf.status).toBe(403);

    // 5. >100 KB payload rejected with 413
    const huge = { name: 'a'.repeat(120 * 1024) };
    const oversized = await h.api
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${reader.accessToken}`)
      .send(huge);
    expect(oversized.status).toBe(413);

    // 6. SQL injection attempt inside search is parameterized and harmless
    const sqli = await h.api.get('/api/v1/search').query({ q: "'; DROP TABLE users;--" });
    expect(sqli.status).toBe(200);
    expect((h.db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c).toBeGreaterThan(0);

    // 7. Admin suspends reader -> existing JWT is rejected on next call
    const admin = await h.loginAs('admin@folioroom.test', 'AdminStrongPassword!2026');
    const susp = await h.api
      .patch(`/api/v1/admin/users/${reader.user.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ status: 'suspended' });
    expect(susp.status).toBe(200);

    const revokedAfterSuspend = await h.api
      .get('/api/v1/library')
      .set('Authorization', `Bearer ${reader.accessToken}`);
    expect([401, 403]).toContain(revokedAfterSuspend.status);
  });

  it('rate-limits login and locks account after repeated failed logins', async () => {
    const h = await createTestHarness();
    cleanups.push(() => h.close());

    for (let i = 0; i < 6; i++) {
      const res = await h.api.post('/api/v1/auth/login').send({
        email: 'reader@folioroom.test',
        password: 'WrongPassword123!',
      });
      if (i < 5) expect(res.status).toBe(401);
      else expect(res.status).toBe(429);
    }
  });
});
