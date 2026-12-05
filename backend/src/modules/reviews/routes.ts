import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import type { ReviewsController } from './controller.js';
import { bookIdReviewsParamSchema, createReviewBodySchema } from './schema.js';

export function createReviewsRouter(
  controller: ReviewsController,
  requireAuth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>['requireAuth'],
): Router {
  const router = Router({ mergeParams: true });
  router.get('/:bookId/reviews', validateRequest({ params: bookIdReviewsParamSchema }), controller.list);
  router.post(
    '/:bookId/reviews',
    requireAuth,
    validateRequest({ params: bookIdReviewsParamSchema, body: createReviewBodySchema }),
    controller.create,
  );
  return router;
}
