import cookieParser from 'cookie-parser';
import express, { type Express, type Request, type Response } from 'express';
import { type BackendConfig, loadConfig } from './config/env.js';
import type { AppContext } from './core/context.js';
import { sendData } from './core/envelope.js';
import { createLogger } from './core/logger.js';
import { buildOpenApiSpec } from './core/openapi.js';
import { createDbConnection, type DbConnection } from './db/client.js';
import { createEmailProvider } from './integrations/email.js';
import { PaymentGatewayRegistry } from './integrations/payments.js';
import { MemoryRedisStore, type RedisStore } from './integrations/redis.js';
import { S3CompatibleStorage, type StorageProvider } from './integrations/storage.js';
import { JobQueue } from './jobs/queue.js';
import { registerWorkers } from './jobs/workers.js';
import { createAuthMiddleware, requireFeature } from './middleware/auth.js';
import { csrfProtectionMiddleware } from './middleware/csrf.js';
import { createErrorHandler, notFoundHandler } from './middleware/errors.js';
import { requestContextMiddleware } from './middleware/requestContext.js';
import { applySecurityMiddleware } from './middleware/security.js';
import { AdminController } from './modules/admin/controller.js';
import { AdminRepository } from './modules/admin/repository.js';
import { createAdminRouter } from './modules/admin/routes.js';
import { AdminService } from './modules/admin/service.js';
import { AuthController } from './modules/auth/controller.js';
import { AuthRepository } from './modules/auth/repository.js';
import { createAuthRouter } from './modules/auth/routes.js';
import { AuthService } from './modules/auth/service.js';
import { AuthorsController } from './modules/authors/controller.js';
import { AuthorsRepository } from './modules/authors/repository.js';
import {
  createAuthorProfileRouter,
  createAuthorsPublicRouter,
} from './modules/authors/routes.js';
import { AuthorsService } from './modules/authors/service.js';
import { BooksController } from './modules/books/controller.js';
import { BooksRepository } from './modules/books/repository.js';
import { createAuthorBooksRouter } from './modules/books/routes.js';
import { BooksService } from './modules/books/service.js';
import { CartController } from './modules/cart/controller.js';
import { CartRepository } from './modules/cart/repository.js';
import { createCartRouter } from './modules/cart/routes.js';
import { CartService } from './modules/cart/service.js';
import { CatalogController } from './modules/catalog/controller.js';
import { CatalogRepository } from './modules/catalog/repository.js';
import {
  createCatalogBooksRouter,
  createCategoriesRouter,
  createSearchRouter,
} from './modules/catalog/routes.js';
import { CatalogService } from './modules/catalog/service.js';
import { CouponsController } from './modules/coupons/controller.js';
import { CouponsRepository } from './modules/coupons/repository.js';
import { createCouponsRouter } from './modules/coupons/routes.js';
import { CouponsService } from './modules/coupons/service.js';
import { DownloadsController } from './modules/downloads/controller.js';
import { DownloadsRepository } from './modules/downloads/repository.js';
import { createDownloadsRouter } from './modules/downloads/routes.js';
import { DownloadsService } from './modules/downloads/service.js';
import { EntitlementsController } from './modules/entitlements/controller.js';
import { EntitlementsRepository } from './modules/entitlements/repository.js';
import { createEntitlementsRouter } from './modules/entitlements/routes.js';
import { EntitlementsService } from './modules/entitlements/service.js';
import { LegalController } from './modules/legal/controller.js';
import { LegalRepository } from './modules/legal/repository.js';
import { createContactRouter, createLegalRouter } from './modules/legal/routes.js';
import { LegalService } from './modules/legal/service.js';
import { LibraryController } from './modules/library/controller.js';
import { LibraryRepository } from './modules/library/repository.js';
import { createLibraryRouter } from './modules/library/routes.js';
import { LibraryService } from './modules/library/service.js';
import { OrdersController } from './modules/orders/controller.js';
import { OrdersRepository } from './modules/orders/repository.js';
import { createOrdersRouter } from './modules/orders/routes.js';
import { OrdersService } from './modules/orders/service.js';
import { PaymentsController } from './modules/payments/controller.js';
import { PaymentsRepository } from './modules/payments/repository.js';
import { createPaymentsRouter } from './modules/payments/routes.js';
import { PaymentsService } from './modules/payments/service.js';
import { PayoutsController } from './modules/payouts/controller.js';
import { PayoutsRepository } from './modules/payouts/repository.js';
import {
  createAuthorAnalyticsRouter,
  createAuthorPayoutsRouter,
} from './modules/payouts/routes.js';
import { PayoutsService } from './modules/payouts/service.js';
import { RentalsController } from './modules/rentals/controller.js';
import { RentalsRepository } from './modules/rentals/repository.js';
import {
  createAuthorRentalsRouter,
  createPublicBookRentalOfferRouter,
  createRentalsRouter,
} from './modules/rentals/routes.js';
import { RentalsService } from './modules/rentals/service.js';
import { ReviewsController } from './modules/reviews/controller.js';
import { ReviewsRepository } from './modules/reviews/repository.js';
import { createReviewsRouter } from './modules/reviews/routes.js';
import { ReviewsService } from './modules/reviews/service.js';
import { SamplesController } from './modules/samples/controller.js';
import { SamplesRepository } from './modules/samples/repository.js';
import { createSamplesRouter } from './modules/samples/routes.js';
import { SamplesService } from './modules/samples/service.js';
import { ShelfController } from './modules/shelf/controller.js';
import { ShelfRepository } from './modules/shelf/repository.js';
import { createShelfRouter } from './modules/shelf/routes.js';
import { ShelfService } from './modules/shelf/service.js';
import { UsersController } from './modules/users/controller.js';
import { UsersRepository } from './modules/users/repository.js';
import { createUsersRouter } from './modules/users/routes.js';
import { UsersService } from './modules/users/service.js';
import { WebhooksController } from './modules/webhooks/controller.js';
import { WebhooksRepository } from './modules/webhooks/repository.js';
import { createWebhooksRouter } from './modules/webhooks/routes.js';
import { WebhooksService } from './modules/webhooks/service.js';

export interface CreateAppOptions {
  config?: BackendConfig;
  db?: DbConnection;
  redis?: RedisStore;
  storage?: StorageProvider;
  logSink?: (line: string) => void;
}

export function createApp(options: CreateAppOptions = {}) {
  const config = options.config ?? loadConfig();
  const db = options.db ?? createDbConnection();
  const redis = options.redis ?? new MemoryRedisStore();
  const logger = createLogger(config.LOG_LEVEL, options.logSink);
  const storage = options.storage ?? new S3CompatibleStorage(config);
  const { provider: email, outbox: emailOutbox } = createEmailProvider(config, logger);
  const gateways = new PaymentGatewayRegistry(config);
  const queue = new JobQueue(config, logger, (deadJob) => {
    logger.error('admin.alert_dead_letter_job', { jobId: deadJob.id, name: deadJob.name });
  });

  const ctx: AppContext = { config, db, redis, logger, storage, email, emailOutbox, gateways, queue };

  // Repositories
  const usersRepo = new UsersRepository(db);
  const authRepo = new AuthRepository(db);
  const authorsRepo = new AuthorsRepository(db);
  const booksRepo = new BooksRepository(db);
  const catalogRepo = new CatalogRepository(db);
  const samplesRepo = new SamplesRepository(db);
  const reviewsRepo = new ReviewsRepository(db);
  const couponsRepo = new CouponsRepository(db);
  const cartRepo = new CartRepository(db);
  const shelfRepo = new ShelfRepository(db);
  const ordersRepo = new OrdersRepository(db);
  const entitlementsRepo = new EntitlementsRepository(db);
  const paymentsRepo = new PaymentsRepository(db);
  const webhooksRepo = new WebhooksRepository(db, entitlementsRepo, couponsRepo);
  const libraryRepo = new LibraryRepository(db);
  const downloadsRepo = new DownloadsRepository(db);
  const rentalsRepo = new RentalsRepository(db);
  const payoutsRepo = new PayoutsRepository(db);
  const legalRepo = new LegalRepository(db);
  const adminRepo = new AdminRepository(db);

  // Services
  const usersService = new UsersService(usersRepo);
  const authorsService = new AuthorsService(authorsRepo, usersRepo, config);
  const couponsService = new CouponsService(couponsRepo);
  const cartService = new CartService(cartRepo, couponsService, config);
  const authService = new AuthService(
    authRepo,
    usersRepo,
    redis,
    email,
    config,
    (guestToken, userId) => cartService.mergeGuestCart(guestToken, userId),
  );
  const booksService = new BooksService(booksRepo, authorsRepo, storage, redis, queue);
  const catalogService = new CatalogService(catalogRepo, redis, config);
  const samplesService = new SamplesService(samplesRepo);
  const reviewsService = new ReviewsService(reviewsRepo, redis);
  const shelfService = new ShelfService(shelfRepo, cartService);
  const paymentsService = new PaymentsService(paymentsRepo, gateways);
  const ordersService = new OrdersService(
    ordersRepo,
    cartRepo,
    cartService,
    couponsService,
    paymentsService,
    redis,
    config,
  );
  const entitlementsService = new EntitlementsService(entitlementsRepo);
  const webhooksService = new WebhooksService(
    webhooksRepo,
    paymentsRepo,
    gateways,
    redis,
    queue,
    logger,
  );
  const libraryService = new LibraryService(libraryRepo, config);
  const downloadsService = new DownloadsService(downloadsRepo, entitlementsRepo, storage);
  const rentalsService = new RentalsService(rentalsRepo, paymentsService, redis, config);
  const payoutsService = new PayoutsService(payoutsRepo, config);
  const legalService = new LegalService(legalRepo, queue, config);
  const adminService = new AdminService(
    db,
    adminRepo,
    booksRepo,
    ordersRepo,
    entitlementsRepo,
    rentalsRepo,
    usersRepo,
    authRepo,
    couponsService,
    paymentsRepo,
    paymentsService,
    webhooksService,
    redis,
    queue,
    config,
  );

  // Workers
  const workers = registerWorkers({
    config,
    db,
    redis,
    email,
    logger,
    queue,
    rentalsRepo,
    authRepo,
    webhooksService,
  });

  // Controllers
  const usersController = new UsersController(usersService);
  const authController = new AuthController(authService, config, (userId) =>
    authorsService.getOptionalAuthorSummary(userId),
  );
  const authorsController = new AuthorsController(authorsService);
  const booksController = new BooksController(booksService);
  const catalogController = new CatalogController(catalogService);
  const samplesController = new SamplesController(samplesService);
  const reviewsController = new ReviewsController(reviewsService);
  const couponsController = new CouponsController(couponsService);
  const cartController = new CartController(cartService);
  const shelfController = new ShelfController(shelfService);
  const ordersController = new OrdersController(ordersService);
  const paymentsController = new PaymentsController(paymentsService);
  const entitlementsController = new EntitlementsController(entitlementsService);
  const webhooksController = new WebhooksController(webhooksService);
  const libraryController = new LibraryController(libraryService);
  const downloadsController = new DownloadsController(downloadsService);
  const rentalsController = new RentalsController(rentalsService);
  const payoutsController = new PayoutsController(payoutsService);
  const legalController = new LegalController(legalService);
  const adminController = new AdminController(adminService);

  const authMiddleware = createAuthMiddleware(db, redis, config);
  const requireCommerce = requireFeature('COMMERCE_ENABLED', config);
  const requireRentals = requireFeature('RENTAL_ENABLED', config);

  const app: Express = express();
  applySecurityMiddleware(app, config);
  app.use(requestContextMiddleware(logger));
  app.use(cookieParser());
  app.use(
    '/api/v1/webhooks',
    express.raw({ type: '*/*', limit: '100kb' }),
    (req, _res, next) => {
      if (Buffer.isBuffer(req.body)) {
        (req as any).rawBody = req.body;
      }
      next();
    },
  );
  app.use(
    express.json({
      limit: '100kb',
      verify: (req, _res, buf) => {
        (req as any).rawBody = buf;
      },
    }),
  );
  app.use(csrfProtectionMiddleware(config));

  // Health & readiness
  app.get('/health', (_req: Request, res: Response) => {
    sendData(res, 200, { status: 'ok', uptimeSeconds: Math.floor(process.uptime()) });
  });

  app.get('/ready', async (_req: Request, res: Response) => {
    db.prepare('SELECT 1').get();
    const pong = await redis.ping();
    sendData(res, 200, { status: 'ready', db: 'up', redis: pong });
  });

  if (config.NODE_ENV !== 'production') {
    const spec = buildOpenApiSpec(config);
    app.get('/api/docs/openapi.json', (_req: Request, res: Response) => {
      res.json(spec);
    });
    app.get('/api/docs', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(
        `<!doctype html><html><head><title>Folio Room API Docs</title></head><body><h1>Folio Room OpenAPI 3.1</h1><p>Spec JSON: <a href="/api/docs/openapi.json">/api/docs/openapi.json</a></p><pre>${JSON.stringify(Object.keys(spec.paths), null, 2)}</pre></body></html>`,
      );
    });
  }

  // Versioned REST API v1
  const v1 = express.Router();
  v1.use('/auth', createAuthRouter(authController, redis, authMiddleware.requireAuth));
  v1.use('/users', createUsersRouter(usersController, authMiddleware.requireAuth));
  v1.use('/authors', createAuthorsPublicRouter(authorsController));
  v1.use('/author/profile', createAuthorProfileRouter(authorsController, authMiddleware));
  v1.use('/author/books', createAuthorBooksRouter(booksController, authMiddleware));
  v1.use('/author', createAuthorRentalsRouter(rentalsController, authMiddleware, requireRentals));
  v1.use('/author/analytics', createAuthorAnalyticsRouter(payoutsController, authMiddleware));
  v1.use('/author/payouts', createAuthorPayoutsRouter(payoutsController, authMiddleware));

  // Book sub-routes mounted before /:slug
  v1.use('/books', createSamplesRouter(samplesController, redis, authMiddleware.optionalAuth));
  v1.use('/books', createReviewsRouter(reviewsController, authMiddleware.requireAuth));
  v1.use('/books', createPublicBookRentalOfferRouter(rentalsController, requireRentals));
  v1.use('/books', createCatalogBooksRouter(catalogController));

  v1.use('/categories', createCategoriesRouter(catalogController));
  v1.use('/search', createSearchRouter(catalogController, redis));

  v1.use('/cart', createCartRouter(cartController, authMiddleware.optionalAuth, requireCommerce));
  v1.use('/shelf', createShelfRouter(shelfController, authMiddleware.requireAuth));
  v1.use(
    '/orders',
    createOrdersRouter(ordersController, redis, authMiddleware, requireCommerce),
  );
  v1.use('/entitlements', createEntitlementsRouter(entitlementsController, authMiddleware.requireAuth));
  v1.use('/payments', createPaymentsRouter(paymentsController, authMiddleware));
  v1.use('/webhooks', createWebhooksRouter(webhooksController));

  v1.use('/library', createDownloadsRouter(downloadsController, authMiddleware.requireAuth));
  v1.use('/library', createLibraryRouter(libraryController, authMiddleware.requireAuth, requireRentals));
  v1.use('/rentals', createRentalsRouter(rentalsController, authMiddleware, requireRentals));

  v1.use('/admin', createAdminRouter(adminController, authMiddleware, requireRentals));
  v1.use('/legal', createLegalRouter(legalController));
  v1.use('/contact', createContactRouter(legalController, redis));

  app.use('/api/v1', v1);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return {
    app,
    ctx,
    workers,
    authService,
    webhooksService,
    storage,
    emailOutbox,
  };
}
