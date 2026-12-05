import { Router } from 'express';
import { z } from 'zod';
import { DbInstance } from '../db.js';
import { hashPassword, randomId, verifyPassword } from '../crypto.js';
import {
  AuthUser,
  clearAuthCookie,
  issueCsrfToken,
  setAuthCookie
} from '../middleware/auth.js';
import { CONFIG } from '../config.js';

const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email().max(120),
  password: z.string().min(6).max(120),
  role: z.enum(['reader', 'author']).optional().default('reader'),
  bio: z.string().max(400).optional()
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

function mergeGuestCartIntoUser(db: DbInstance, guestToken: string | undefined, userId: string): void {
  if (!guestToken) return;
  const guestCart = db
    .prepare('SELECT id FROM carts WHERE guest_token = ?')
    .get(guestToken) as { id: string } | undefined;
  if (!guestCart) return;

  let userCart = db
    .prepare('SELECT id FROM carts WHERE user_id = ?')
    .get(userId) as { id: string } | undefined;

  if (!userCart) {
    db.prepare('UPDATE carts SET user_id = ?, guest_token = NULL WHERE id = ?').run(
      userId,
      guestCart.id
    );
    return;
  }

  const guestItems = db
    .prepare('SELECT book_id, format_id, quantity FROM cart_items WHERE cart_id = ?')
    .all(guestCart.id) as Array<{ book_id: string; format_id: string; quantity: number }>;

  for (const item of guestItems) {
    const existing = db
      .prepare('SELECT id, quantity FROM cart_items WHERE cart_id = ? AND format_id = ?')
      .get(userCart.id, item.format_id) as { id: string; quantity: number } | undefined;
    if (existing) {
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(
        existing.quantity + item.quantity,
        existing.id
      );
    } else {
      db.prepare(
        'INSERT INTO cart_items (id, cart_id, book_id, format_id, quantity) VALUES (?, ?, ?, ?, ?)'
      ).run(randomId('ci'), userCart.id, item.book_id, item.format_id, item.quantity);
    }
  }
  db.prepare('DELETE FROM carts WHERE id = ?').run(guestCart.id);
}

export function createAuthRouter(db: DbInstance): Router {
  const router = Router();

  router.get('/csrf', (_req, res) => {
    const csrfToken = issueCsrfToken(res);
    res.json({ csrfToken });
  });

  router.get('/me', (req, res) => {
    res.json({ user: req.user || null });
  });

  router.post('/register', async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const userId = randomId('usr');
    let authorId: string | null = null;

    db.transaction(() => {
      db.prepare('INSERT INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)').run(
        userId,
        parsed.data.name.trim(),
        email,
        passwordHash,
        parsed.data.role
      );

      if (parsed.data.role === 'author') {
        authorId = randomId('auth');
        const baseSlug = parsed.data.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');
        const slug = `${baseSlug || 'author'}-${userId.slice(-4)}`;
        db.prepare(
          'INSERT INTO authors (id, user_id, display_name, slug, bio, verified) VALUES (?, ?, ?, ?, ?, 0)'
        ).run(
          authorId,
          userId,
          parsed.data.name.trim(),
          slug,
          parsed.data.bio?.trim() || 'Independent design author on Folio Room.'
        );
      }
      mergeGuestCartIntoUser(db, req.guestToken, userId);
    })();

    const user: AuthUser = {
      id: userId,
      name: parsed.data.name.trim(),
      email,
      role: parsed.data.role,
      authorId
    };
    setAuthCookie(res, user);
    res.status(201).json({ user });
  });

  router.post('/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email and password.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const row = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.password_hash, u.role, a.id AS author_id
         FROM users u
         LEFT JOIN authors a ON a.user_id = u.id
         WHERE u.email = ?`
      )
      .get(email) as
      | {
          id: string;
          name: string;
          email: string;
          password_hash: string | null;
          role: 'reader' | 'author' | 'admin';
          author_id: string | null;
        }
      | undefined;

    if (!row || !row.password_hash) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const ok = await verifyPassword(parsed.data.password, row.password_hash);
    if (!ok) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    mergeGuestCartIntoUser(db, req.guestToken, row.id);
    const user: AuthUser = {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      authorId: row.author_id
    };
    setAuthCookie(res, user);
    res.json({ user });
  });

  router.post('/google', async (req, res) => {
    const idToken = String(req.body?.idToken || '');
    const demoEmail = req.body?.email ? String(req.body.email).trim().toLowerCase() : '';
    const demoName = req.body?.name ? String(req.body.name).trim() : 'Google Reader';

    let googleSub = '';
    let email = '';
    let name = '';

    if (idToken && CONFIG.googleClientId && !CONFIG.googleClientId.includes('your-google')) {
      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
      );
      if (!verifyRes.ok) {
        res.status(401).json({ error: 'Google token verification failed.' });
        return;
      }
      const data = (await verifyRes.json()) as {
        aud: string;
        sub: string;
        email: string;
        name?: string;
        email_verified?: string;
      };
      if (data.aud !== CONFIG.googleClientId || data.email_verified !== 'true') {
        res.status(401).json({ error: 'Google account could not be verified.' });
        return;
      }
      googleSub = data.sub;
      email = data.email.toLowerCase();
      name = data.name || data.email.split('@')[0];
    } else if (demoEmail) {
      // Local dev/test Google sign-in flow when OAuth client ID is not configured
      googleSub = `google_test_${demoEmail}`;
      email = demoEmail;
      name = demoName;
    } else {
      res.status(400).json({ error: 'Google credentials missing.' });
      return;
    }

    let row = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.role, a.id AS author_id
         FROM users u
         LEFT JOIN authors a ON a.user_id = u.id
         WHERE u.google_id = ? OR u.email = ?`
      )
      .get(googleSub, email) as
      | {
          id: string;
          name: string;
          email: string;
          role: 'reader' | 'author' | 'admin';
          author_id: string | null;
        }
      | undefined;

    if (!row) {
      const userId = randomId('usr');
      db.prepare(
        'INSERT INTO users (id, name, email, google_id, role) VALUES (?, ?, ?, ?, ?)'
      ).run(userId, name, email, googleSub, 'reader');
      row = { id: userId, name, email, role: 'reader', author_id: null };
    } else {
      db.prepare('UPDATE users SET google_id = COALESCE(google_id, ?) WHERE id = ?').run(
        googleSub,
        row.id
      );
    }

    mergeGuestCartIntoUser(db, req.guestToken, row.id);
    const user: AuthUser = {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      authorId: row.author_id
    };
    setAuthCookie(res, user);
    res.json({ user });
  });

  router.post('/logout', (_req, res) => {
    clearAuthCookie(res);
    res.json({ ok: true });
  });

  return router;
}
