import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import type { PayoutsController } from './controller.js';
import { requestPayoutBodySchema } from './schema.js';

export function createAuthorAnalyticsRouter(
  controller: PayoutsController,
  auth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>,
): Router {
  const router = Router();
  router.use(auth.requireAuth, auth.requireRole('author', 'admin'));
  router.get('/overview', controller.overview);
  router.get('/inventory', controller.inventory);
  router.get('/reviews', controller.reviews);
  return router;
}

export function createAuthorPayoutsRouter(
  controller: PayoutsController,
  auth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>,
): Router {
  const router = Router();
  router.use(auth.requireAuth, auth.requireRole('author', 'admin'));
  router.get('/', controller.getPayouts);
  router.post('/request', validateRequest({ body: requestPayoutBodySchema }), controller.requestPayout);
  return router;
}
