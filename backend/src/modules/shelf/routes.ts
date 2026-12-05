import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import type { ShelfController } from './controller.js';
import { addShelfItemBodySchema, shelfBookParamSchema } from './schema.js';

export function createShelfRouter(
  controller: ShelfController,
  requireAuth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>['requireAuth'],
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', controller.list);
  router.post('/', validateRequest({ body: addShelfItemBodySchema }), controller.add);
  router.delete('/:bookId', validateRequest({ params: shelfBookParamSchema }), controller.remove);
  router.post(
    '/:bookId/move-to-cart',
    validateRequest({ params: shelfBookParamSchema }),
    controller.moveToCart,
  );

  return router;
}
