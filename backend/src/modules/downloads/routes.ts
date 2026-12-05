import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import type { DownloadsController } from './controller.js';
import { downloadBookParamSchema } from './schema.js';

export function createDownloadsRouter(
  controller: DownloadsController,
  requireAuth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>['requireAuth'],
): Router {
  const router = Router({ mergeParams: true });
  router.post(
    '/books/:bookId/download',
    requireAuth,
    validateRequest({ params: downloadBookParamSchema }),
    controller.createDownloadLink,
  );
  return router;
}
