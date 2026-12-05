import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import type { LibraryController } from './controller.js';
import { libraryBookPageParamSchema, libraryRentalIdParamSchema } from './schema.js';

export function createLibraryRouter(
  controller: LibraryController,
  requireAuth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>['requireAuth'],
  requireRentals: import('express').RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', controller.getLibrary);
  router.get(
    '/books/:bookId/pages/:n',
    validateRequest({ params: libraryBookPageParamSchema }),
    controller.readPage,
  );
  router.get('/rentals', requireRentals, controller.listRentals);
  router.get(
    '/rentals/:id/access',
    requireRentals,
    validateRequest({ params: libraryRentalIdParamSchema }),
    controller.checkRentalAccess,
  );

  return router;
}
