import { Router } from 'express';
import type { RedisStore } from '../../integrations/redis.js';
import { createRateLimitMiddleware, RateLimits } from '../../middleware/rateLimit.js';
import { validateRequest } from '../../middleware/validate.js';
import type { LegalController } from './controller.js';
import { contactBodySchema, legalSlugParamSchema } from './schema.js';

export function createLegalRouter(controller: LegalController): Router {
  const router = Router();
  router.get('/:slug', validateRequest({ params: legalSlugParamSchema }), controller.getDocument);
  return router;
}

export function createContactRouter(controller: LegalController, redis: RedisStore): Router {
  const router = Router();
  router.post(
    '/',
    createRateLimitMiddleware(redis, RateLimits.contact),
    validateRequest({ body: contactBodySchema }),
    controller.submitContact,
  );
  return router;
}
