import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import type { BooksController } from './controller.js';
import {
  bookIdParamSchema,
  completeUploadBodySchema,
  createAuthorBookBodySchema,
  createUploadUrlBodySchema,
  fileCompleteParamSchema,
  updateAuthorBookBodySchema,
  updateAuthorFormatsBodySchema,
  updateSamplesBodySchema,
} from './schema.js';

export function createAuthorBooksRouter(
  controller: BooksController,
  auth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>,
): Router {
  const router = Router();
  const guard = [auth.requireAuth, auth.requireRole('author', 'admin')];

  router.get('/', ...guard, controller.listMine);
  router.post('/', ...guard, validateRequest({ body: createAuthorBookBodySchema }), controller.create);
  router.patch(
    '/:id',
    ...guard,
    validateRequest({ params: bookIdParamSchema, body: updateAuthorBookBodySchema }),
    controller.update,
  );
  router.delete('/:id', ...guard, validateRequest({ params: bookIdParamSchema }), controller.remove);
  router.post('/:id/submit', ...guard, validateRequest({ params: bookIdParamSchema }), controller.submit);
  router.put(
    '/:id/formats',
    ...guard,
    validateRequest({ params: bookIdParamSchema, body: updateAuthorFormatsBodySchema }),
    controller.updateFormats,
  );
  router.post(
    '/:id/files/upload-url',
    ...guard,
    validateRequest({ params: bookIdParamSchema, body: createUploadUrlBodySchema }),
    controller.createUploadUrl,
  );
  router.post(
    '/:id/files/:fileId/complete',
    ...guard,
    validateRequest({ params: fileCompleteParamSchema, body: completeUploadBodySchema }),
    controller.completeUpload,
  );
  router.put(
    '/:id/samples',
    ...guard,
    validateRequest({ params: bookIdParamSchema, body: updateSamplesBodySchema }),
    controller.updateSamples,
  );

  return router;
}
