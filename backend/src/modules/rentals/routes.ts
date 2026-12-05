import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import type { RentalsController } from './controller.js';
import {
  authorRentalsQuerySchema,
  extendRentalBodySchema,
  rentalBookIdParamSchema,
  rentalIdParamSchema,
  startRentalBodySchema,
  upsertRentalOfferBodySchema,
} from './schema.js';

export function createPublicBookRentalOfferRouter(
  controller: RentalsController,
  requireRentals: import('express').RequestHandler,
): Router {
  const router = Router({ mergeParams: true });
  router.get(
    '/:bookId/rental-offer',
    requireRentals,
    validateRequest({ params: rentalBookIdParamSchema }),
    controller.getPublicOffer,
  );
  return router;
}

export function createRentalsRouter(
  controller: RentalsController,
  auth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>,
  requireRentals: import('express').RequestHandler,
): Router {
  const router = Router();
  router.use(requireRentals, auth.requireAuth);

  router.post(
    '/',
    auth.requireVerifiedEmail,
    validateRequest({ body: startRentalBodySchema }),
    controller.startRental,
  );
  router.post(
    '/:id/extend',
    auth.requireVerifiedEmail,
    validateRequest({ params: rentalIdParamSchema, body: extendRentalBodySchema }),
    controller.extendRental,
  );
  router.post('/:id/cancel', validateRequest({ params: rentalIdParamSchema }), controller.cancelRental);

  return router;
}

export function createAuthorRentalsRouter(
  controller: RentalsController,
  auth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>,
  requireRentals: import('express').RequestHandler,
): Router {
  const router = Router();
  router.use(requireRentals, auth.requireAuth, auth.requireRole('author', 'admin'));

  router.put(
    '/books/:bookId/rental-offer',
    validateRequest({ params: rentalBookIdParamSchema, body: upsertRentalOfferBodySchema }),
    controller.upsertAuthorOffer,
  );
  router.get('/rentals', validateRequest({ query: authorRentalsQuerySchema }), controller.listAuthorRentals);

  return router;
}
