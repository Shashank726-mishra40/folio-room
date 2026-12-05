import { Router } from 'express';
import type { RedisStore } from '../../integrations/redis.js';
import { createRateLimitMiddleware, RateLimits } from '../../middleware/rateLimit.js';
import { validateRequest } from '../../middleware/validate.js';
import type { SamplesController } from './controller.js';
import { samplePageParamSchema } from './schema.js';

export function createSamplesRouter(
  controller: SamplesController,
  redis: RedisStore,
  optionalAuth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>['optionalAuth'],
): Router {
  const router = Router({ mergeParams: true });
  router.get(
    '/:bookId/samples/:n',
    optionalAuth,
    createRateLimitMiddleware(redis, RateLimits.samples),
    validateRequest({ params: samplePageParamSchema }),
    controller.getSamplePage,
  );
  return router;
}
