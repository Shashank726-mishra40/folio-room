import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import { createCouponBodySchema } from '../coupons/schema.js';
import type { AdminController } from './controller.js';
import {
  adminBooksQuerySchema,
  adminIdParamSchema,
  adminUpdateSettingBodySchema,
  adminUpdateUserBodySchema,
  approveBookBodySchema,
  markPayoutPaidBodySchema,
  refundOrderBodySchema,
  refundRentalBodySchema,
  rejectBookBodySchema,
  updateShippingBodySchema,
} from './schema.js';

export function createAdminRouter(
  controller: AdminController,
  auth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>,
  requireRentals: import('express').RequestHandler,
): Router {
  const router = Router();
  router.use(auth.requireAuth, auth.requireRole('admin'));

  router.get('/books', validateRequest({ query: adminBooksQuerySchema }), controller.listBooks);
  router.post(
    '/books/:id/approve',
    validateRequest({ params: adminIdParamSchema, body: approveBookBodySchema }),
    controller.approveBook,
  );
  router.post(
    '/books/:id/reject',
    validateRequest({ params: adminIdParamSchema, body: rejectBookBodySchema }),
    controller.rejectBook,
  );

  router.get('/orders', controller.listOrders);
  router.post(
    '/orders/:id/refund',
    validateRequest({ params: adminIdParamSchema, body: refundOrderBodySchema }),
    controller.refundOrder,
  );
  router.patch(
    '/orders/:id/shipping',
    validateRequest({ params: adminIdParamSchema, body: updateShippingBodySchema }),
    controller.updateShipping,
  );

  router.post('/coupons', validateRequest({ body: createCouponBodySchema }), controller.createCoupon);

  router.get('/rentals', requireRentals, controller.listRentals);
  router.post(
    '/rentals/:id/refund',
    requireRentals,
    validateRequest({ params: adminIdParamSchema, body: refundRentalBodySchema }),
    controller.refundRental,
  );

  router.patch(
    '/users/:id',
    validateRequest({ params: adminIdParamSchema, body: adminUpdateUserBodySchema }),
    controller.updateUser,
  );
  router.patch(
    '/settings',
    validateRequest({ body: adminUpdateSettingBodySchema }),
    controller.updateSetting,
  );

  router.get('/payment-events/failed', controller.listFailedEvents);
  router.post(
    '/payment-events/:id/retry',
    validateRequest({ params: adminIdParamSchema }),
    controller.retryFailedEvent,
  );
  router.post(
    '/payouts/:id/mark-paid',
    validateRequest({ params: adminIdParamSchema, body: markPayoutPaidBodySchema }),
    controller.markPayoutPaid,
  );
  router.get('/audit-logs', controller.listAuditLogs);

  return router;
}
