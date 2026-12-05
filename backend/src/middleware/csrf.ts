import type { NextFunction, Request, Response } from 'express';
import type { BackendConfig } from '../config/env.js';
import { Errors } from '../core/errors.js';
import { randomTokenHex } from '../core/crypto.js';

export const CSRF_COOKIE_NAME = 'folio_csrf';
export const REFRESH_COOKIE_NAME = 'folio_refresh';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function issueCsrfCookie(res: Response, config: BackendConfig): string {
  const token = randomTokenHex(24);
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: config.NODE_ENV === 'production',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  return token;
}

/**
 * Enforces CSRF protection for cookie-authenticated or mutating requests:
 * - Webhooks (/api/v1/webhooks/*) authenticate via gateway HMAC signature instead.
 * - Requests carrying a CSRF cookie MUST provide a matching X-CSRF-Token header on state changes.
 * - Cross-site Origin headers outside the CORS allowlist are rejected.
 */
export function csrfProtectionMiddleware(config: BackendConfig) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!MUTATING_METHODS.has(req.method)) {
      next();
      return;
    }

    if (req.path.startsWith('/webhooks/') || req.originalUrl.includes('/api/v1/webhooks/')) {
      next();
      return;
    }

    const origin = req.header('origin');
    if (origin && !config.frontendOriginsList.includes(origin)) {
      next(Errors.forbidden('CSRF_ORIGIN_MISMATCH', 'Cross-origin mutating request denied'));
      return;
    }

    const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
    const csrfCookie = cookies[CSRF_COOKIE_NAME];
    const hasSessionCookie = Boolean(cookies[REFRESH_COOKIE_NAME]);

    if (hasSessionCookie || csrfCookie) {
      const headerToken = req.header('x-csrf-token');
      if (!csrfCookie || !headerToken || headerToken !== csrfCookie) {
        next(Errors.forbidden('CSRF_TOKEN_INVALID', 'Missing or invalid CSRF token'));
        return;
      }
    }

    next();
  };
}
