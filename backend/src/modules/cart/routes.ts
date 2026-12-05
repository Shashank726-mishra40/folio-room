import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import type { CartController } from './controller.js';
import {
  addCartItemBodySchema,
  applyCartCouponBodySchema,
  cartItemIdParamSchema,
  updateCartItemBodySchema,
} from './schema.js';

export function createCartRouter(
  controller: CartController,
  optionalAuth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>['optionalAuth'],
  requireCommerce: import('express').RequestHandler,
): Router {
  const router = Router();
  router.use(requireCommerce, optionalAuth);

  router.get('/', controller.getCart);
  router.post('/items', validateRequest({ body: addCartItemBodySchema }), controller.addItem);
  router.patch(
    '/items/:id',
    validateRequest({ params: cartItemIdParamSchema, body: updateCartItemBodySchema }),
    controller.updateItem,
  );
  router.delete('/items/:id', validateRequest({ params: cartItemIdParamSchema }), controller.removeItem);
  router.post('/coupon', validateRequest({ body: applyCartCouponBodySchema }), controller.applyCoupon);
  router.delete('/coupon', controller.removeCoupon);

  return router;
}
