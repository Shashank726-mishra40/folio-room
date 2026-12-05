import type { NextFunction, Request, Response } from 'express';
import type { BackendConfig } from '../config/env.js';
import type { DbConnection } from '../db/client.js';
import { Errors } from '../core/errors.js';
import { verifyAccessJwt } from '../core/jwt.js';
import { CacheKeys, type RedisStore } from '../integrations/redis.js';

export type UserRole = 'reader' | 'author' | 'admin';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: 'active' | 'suspended';
  emailVerified: boolean;
  sessionId: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
      rawBody?: Buffer;
      validated?: {
        body?: unknown;
        query?: unknown;
        params?: unknown;
        headers?: unknown;
      };
    }
  }
}

export function createAuthMiddleware(
  db: DbConnection,
  redis: RedisStore,
  config: BackendConfig,
) {
  async function resolveUser(req: Request, required: boolean): Promise<AuthenticatedUser | undefined> {
    const header = req.header('authorization');
    if (!header || !header.startsWith('Bearer ')) {
      if (required) throw Errors.unauthorized('UNAUTHORIZED', 'Authentication token is required');
      return undefined;
    }

    const token = header.slice('Bearer '.length).trim();
    const payload = verifyAccessJwt(token, config.jwtPublicKeyPem);
    if (!payload) {
      if (required) throw Errors.unauthorized('INVALID_TOKEN', 'Invalid or expired access token');
      return undefined;
    }

    const blacklisted = await redis.get(CacheKeys.blacklistSession(payload.sid));
    if (blacklisted) {
      if (required) throw Errors.unauthorized('SESSION_REVOKED', 'Session has been logged out');
      return undefined;
    }

    const userRow = db
      .prepare(
        `SELECT id, name, email, role, status, email_verified_at
         FROM users WHERE id = ?`,
      )
      .get(payload.sub) as
      | {
          id: string;
          name: string;
          email: string;
          role: UserRole;
          status: 'active' | 'suspended';
          email_verified_at: string | null;
        }
      | undefined;

    if (!userRow) {
      if (required) throw Errors.unauthorized('USER_NOT_FOUND', 'User account does not exist');
      return undefined;
    }

    if (userRow.status !== 'active') {
      throw Errors.forbidden('ACCOUNT_SUSPENDED', 'Account has been suspended');
    }

    return {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      role: userRow.role,
      status: userRow.status,
      emailVerified: Boolean(userRow.email_verified_at),
      sessionId: payload.sid,
    };
  }

  function requireAuth(req: Request, _res: Response, next: NextFunction): void {
    resolveUser(req, true)
      .then((user) => {
        req.authUser = user;
        next();
      })
      .catch(next);
  }

  function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
    resolveUser(req, false)
      .then((user) => {
        req.authUser = user;
        next();
      })
      .catch(next);
  }

  function requireRole(...roles: UserRole[]) {
    return (req: Request, _res: Response, next: NextFunction): void => {
      if (!req.authUser) {
        next(Errors.unauthorized('UNAUTHORIZED', 'Authentication is required'));
        return;
      }
      if (!roles.includes(req.authUser.role)) {
        next(Errors.forbidden('INSUFFICIENT_ROLE', 'You do not have permission to perform this action'));
        return;
      }
      next();
    };
  }

  function requireVerifiedEmail(req: Request, _res: Response, next: NextFunction): void {
    if (!req.authUser) {
      next(Errors.unauthorized('UNAUTHORIZED', 'Authentication is required'));
      return;
    }
    if (!req.authUser.emailVerified) {
      next(Errors.forbidden('EMAIL_NOT_VERIFIED', 'Please verify your email address first'));
      return;
    }
    next();
  }

  return { requireAuth, optionalAuth, requireRole, requireVerifiedEmail };
}

export function requireFeature(flagName: 'COMMERCE_ENABLED' | 'RENTAL_ENABLED', config: BackendConfig) {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    if (!config[flagName]) {
      next(Errors.notFound('FEATURE_DISABLED', 'Endpoint not available'));
      return;
    }
    next();
  };
}
