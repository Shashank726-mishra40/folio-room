import { Router } from 'express';
import type { WebhooksController } from './controller.js';

export function createWebhooksRouter(controller: WebhooksController): Router {
  const router = Router();
  router.post('/razorpay', controller.razorpay);
  router.post('/stripe', controller.stripe);
  return router;
}
