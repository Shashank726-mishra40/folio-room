import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { CONFIG } from '../config.js';
import { DbInstance } from '../db.js';
import { hmacSha256Hex, safeCompareHex } from '../crypto.js';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'reader' | 'author' | 'admin';
  authorId?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser | null;
      guestToken?: string;
    }
  }
}

export const AUTH_COOKIE = 'folio_auth';
export const GUEST_COOKIE = 'folio_guest';
export const CSRF_COOKIE = 'folio_csrf';

export function signAuthToken(user: AuthUser): string {
  return jwt.sign(
    { sub: user.id, role: user.role, email: user.email, name: user.name },
    CONFIG.jwtSecret,
    { expiresIn: '7d' }
  );
}

export function setAuthCookie(res: Response, user: AuthUser): void {
  const token = signAuthToken(user);
  res.cookie(AUTH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: CONFIG.nodeEnv === 'production',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE, { path: '/' });
}

export function issueCsrfToken(res: Response): string {
  const nonce = crypto.randomBytes(16).toString('hex');
  const sig = hmacSha256Hex(CONFIG.csrfSecret, nonce);
  const token = `${nonce}.${sig}`;
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: CONFIG.nodeEnv === 'production',
    path: '/',
    maxAge: 24 * 60 * 60 * 1000
  });
  return token;
}

export function verifyCsrfTokenValue(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [nonce, sig] = parts;
  const expected = hmacSha256Hex(CONFIG.csrfSecret, nonce);
  return safeCompareHex(sig, expected);
}

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  // Webhooks are authenticated via gateway HMAC signature, not browser CSRF cookies
  if (req.path.startsWith('/webhooks/')) {
    next();
    return;
  }

  const headerToken = req.get('x-csrf-token');
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  if (!headerToken || !cookieToken || headerToken !== cookieToken || !verifyCsrfTokenValue(headerToken)) {
    res.status(403).json({ error: 'Invalid or missing CSRF token.' });
    return;
  }
  next();
}

export function attachSession(db: DbInstance) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = req.cookies?.[AUTH_COOKIE];
    if (token) {
      try {
        const decoded = jwt.verify(token, CONFIG.jwtSecret) as { sub: string };
        const row = db
          .prepare(
            `SELECT u.id, u.name, u.email, u.role, a.id AS author_id
             FROM users u
             LEFT JOIN authors a ON a.user_id = u.id
             WHERE u.id = ?`
          )
          .get(decoded.sub) as
          | { id: string; name: string; email: string; role: 'reader' | 'author' | 'admin'; author_id: string | null }
          | undefined;

        if (row) {
          req.user = {
            id: row.id,
            name: row.name,
            email: row.email,
            role: row.role,
            authorId: row.author_id
          };
        }
      } catch {
        req.user = null;
      }
    }

    let guestToken = req.cookies?.[GUEST_COOKIE];
    if (!guestToken) {
      guestToken = `gst_${crypto.randomBytes(12).toString('hex')}`;
      res.cookie(GUEST_COOKIE, guestToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: CONFIG.nodeEnv === 'production',
        path: '/',
        maxAge: 30 * 24 * 60 * 60 * 1000
      });
    }
    req.guestToken = guestToken;
    next();
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  next();
}

export function requireRole(...roles: Array<'reader' | 'author' | 'admin'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission to access this resource.' });
      return;
    }
    next();
  };
}
