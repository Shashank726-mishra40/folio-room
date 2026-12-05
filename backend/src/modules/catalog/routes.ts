import { Router } from 'express';
import type { RedisStore } from '../../integrations/redis.js';
import { createRateLimitMiddleware, RateLimits } from '../../middleware/rateLimit.js';
import { validateRequest } from '../../middleware/validate.js';
import type { CatalogController } from './controller.js';
import { bookSlugParamSchema, listBooksQuerySchema, searchQuerySchema } from './schema.js';

export function createCatalogBooksRouter(controller: CatalogController): Router {
  const router = Router();
  router.get('/', validateRequest({ query: listBooksQuerySchema }), controller.listBooks);
  router.get('/:slug', validateRequest({ params: bookSlugParamSchema }), controller.getBookBySlug);
  return router;
}

export function createCategoriesRouter(controller: CatalogController): Router {
  const router = Router();
  router.get('/', controller.listCategories);
  return router;
}

export function createSearchRouter(controller: CatalogController, redis: RedisStore): Router {
  const router = Router();
  router.get(
    '/',
    createRateLimitMiddleware(redis, RateLimits.search),
    validateRequest({ query: searchQuerySchema }),
    controller.search,
  );
  return router;
}
