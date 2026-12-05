import { Router } from 'express';
import type { PaymentsController } from './controller.js';

export function createPaymentsRouter(
  controller: PaymentsController,
  auth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>,
): Router {
  const router = Router();
  router.get('/failed', auth.requireAuth, auth.requireRole('admin'), controller.listFailed);
  return router;
}
