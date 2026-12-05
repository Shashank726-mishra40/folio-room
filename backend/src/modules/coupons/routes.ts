import { Router } from 'express';
import type { CouponsController } from './controller.js';

export function createCouponsRouter(
  controller: CouponsController,
  auth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>,
): Router {
  const router = Router();
  router.get('/', auth.requireAuth, auth.requireRole('admin'), controller.list);
  return router;
}
