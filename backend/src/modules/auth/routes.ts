import { Router } from 'express';
import type { RedisStore } from '../../integrations/redis.js';
import { createRateLimitMiddleware, RateLimits } from '../../middleware/rateLimit.js';
import { validateRequest } from '../../middleware/validate.js';
import type { AuthController } from './controller.js';
import {
  forgotPasswordBodySchema,
  googleCallbackQuerySchema,
  loginBodySchema,
  resetPasswordBodySchema,
  signupBodySchema,
  verifyEmailBodySchema,
} from './schema.js';

export function createAuthRouter(
  controller: AuthController,
  redis: RedisStore,
  requireAuth: ReturnType<typeof import('../../middleware/auth.js').createAuthMiddleware>['requireAuth'],
): Router {
  const router = Router();

  router.post(
    '/signup',
    createRateLimitMiddleware(redis, RateLimits.signup),
    validateRequest({ body: signupBodySchema }),
    controller.signup,
  );
  router.post(
    '/verify-email',
    validateRequest({ body: verifyEmailBodySchema }),
    controller.verifyEmail,
  );
  router.post(
    '/login',
    createRateLimitMiddleware(redis, RateLimits.login),
    validateRequest({ body: loginBodySchema }),
    controller.login,
  );
  router.post('/refresh', controller.refresh);
  router.post('/logout', requireAuth, controller.logout);
  router.post(
    '/forgot-password',
    validateRequest({ body: forgotPasswordBodySchema }),
    controller.forgotPassword,
  );
  router.post(
    '/reset-password',
    validateRequest({ body: resetPasswordBodySchema }),
    controller.resetPassword,
  );
  router.get('/google', controller.googleStart);
  router.get(
    '/google/callback',
    validateRequest({ query: googleCallbackQuerySchema }),
    controller.googleCallback,
  );
  router.get('/me', requireAuth, controller.me);

  return router;
}
