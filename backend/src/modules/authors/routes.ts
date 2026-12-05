import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import type { AuthorsController } from './controller.js';
import {
  authorIdParamSchema,
  createAuthorProfileBodySchema,
  updateAuthorProfileBodySchema,
} from './schema.js';

export function createAuthorsPublicRouter(controller: AuthorsController): Router {
  const router = Router();
  router.get('/:id', validateRequest({ params: authorIdParamSchema }), controller.getPublic);
  return router;
}

export function createAuthorProfileRouter(
  controller: AuthorsController,
  auth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>,
): Router {
  const router = Router();
  router.get('/', auth.requireAuth, controller.getMine);
  router.post(
    '/',
    auth.requireAuth,
    validateRequest({ body: createAuthorProfileBodySchema }),
    controller.create,
  );
  router.patch(
    '/',
    auth.requireAuth,
    auth.requireRole('author', 'admin'),
    validateRequest({ body: updateAuthorProfileBodySchema }),
    controller.update,
  );
  return router;
}
