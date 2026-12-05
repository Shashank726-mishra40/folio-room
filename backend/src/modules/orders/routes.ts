import { Router } from 'express';
import type { RedisStore } from '../../integrations/redis.js';
import { createRateLimitMiddleware, RateLimits } from '../../middleware/rateLimit.js';
import { validateRequest } from '../../middleware/validate.js';
import type { OrdersController } from './controller.js';
import {
  checkoutHeaderSchema,
  createOrderBodySchema,
  listOrdersQuerySchema,
  orderIdParamSchema,
} from './schema.js';

export function createOrdersRouter(
  controller: OrdersController,
  redis: RedisStore,
  auth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>,
  requireCommerce: import('express').RequestHandler,
): Router {
  const router = Router();
  router.use(requireCommerce, auth.requireAuth);

  router.post(
    '/',
    auth.requireVerifiedEmail,
    createRateLimitMiddleware(redis, RateLimits.checkout),
    validateRequest({ headers: checkoutHeaderSchema, body: createOrderBodySchema }),
    controller.checkout,
  );
  router.get('/', validateRequest({ query: listOrdersQuerySchema }), controller.list);
  router.get('/:id', validateRequest({ params: orderIdParamSchema }), controller.getOne);
  router.get('/:id/invoice', validateRequest({ params: orderIdParamSchema }), controller.invoice);

  return router;
}
