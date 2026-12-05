import { Router } from 'express';
import type { EntitlementsController } from './controller.js';

export function createEntitlementsRouter(
  controller: EntitlementsController,
  requireAuth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>['requireAuth'],
): Router {
  const router = Router();
  router.get('/', requireAuth, controller.listMine);
  return router;
}
