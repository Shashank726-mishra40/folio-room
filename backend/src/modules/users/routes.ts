import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import type { UsersController } from './controller.js';
import { updateProfileBodySchema } from './schema.js';

export function createUsersRouter(
  controller: UsersController,
  requireAuth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>['requireAuth'],
): Router {
  const router = Router();
  router.get('/me', requireAuth, controller.getMe);
  router.patch('/me', requireAuth, validateRequest({ body: updateProfileBodySchema }), controller.updateMe);
  return router;
}
