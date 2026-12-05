import type { NextFunction, Request, Response } from 'express';
import { Errors } from '../core/errors.js';
import { CacheKeys, type RedisStore } from '../integrations/redis.js';

export interface RateLimitRule {
  bucket: string;
  maxRequests: number;
  windowSeconds: number;
  keyExtractor?: (req: Request) => string;
}

export function createRateLimitMiddleware(redis: RedisStore, rule: RateLimitRule) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const keyPart = rule.keyExtractor ? rule.keyExtractor(req) : req.ip || 'unknown';
    const redisKey = CacheKeys.rateLimit(rule.bucket, keyPart);

    try {
      const { count, ttlSeconds } = await redis.incrWithTtl(redisKey, rule.windowSeconds);
      const remaining = Math.max(0, rule.maxRequests - count);
      res.setHeader('X-RateLimit-Limit', String(rule.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Reset', String(ttlSeconds));

      if (count > rule.maxRequests) {
        res.setHeader('Retry-After', String(ttlSeconds));
        next(Errors.rateLimited('Rate limit exceeded. Please retry shortly.'));
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const RateLimits = {
  login: {
    bucket: 'auth_login',
    maxRequests: 5,
    windowSeconds: 60,
    keyExtractor: (req: Request) => {
      const body = req.body as Record<string, unknown> | undefined;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : 'anon';
      return `${req.ip || 'ip'}:${email}`;
    },
  },
  signup: {
    bucket: 'auth_signup',
    maxRequests: 10,
    windowSeconds: 3600,
    keyExtractor: (req: Request) => req.ip || 'ip',
  },
  samples: {
    bucket: 'book_samples',
    maxRequests: 60,
    windowSeconds: 60,
    keyExtractor: (req: Request) => req.authUser?.id ?? req.ip ?? 'anon',
  },
  search: {
    bucket: 'catalog_search',
    maxRequests: 120,
    windowSeconds: 60,
    keyExtractor: (req: Request) => req.ip || 'ip',
  },
  checkout: {
    bucket: 'orders_checkout',
    maxRequests: 10,
    windowSeconds: 60,
    keyExtractor: (req: Request) => req.authUser?.id ?? req.ip ?? 'anon',
  },
  contact: {
    bucket: 'support_contact',
    maxRequests: 5,
    windowSeconds: 3600,
    keyExtractor: (req: Request) => req.ip || 'ip',
  },
} satisfies Record<string, RateLimitRule>;
