import cors from 'cors';
import helmet from 'helmet';
import type { Express, NextFunction, Request, Response } from 'express';
import type { BackendConfig } from '../config/env.js';
import { Errors } from '../core/errors.js';

export function applySecurityMiddleware(app: Express, config: BackendConfig): void {
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", ...config.frontendOriginsList],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts:
        config.NODE_ENV === 'production'
          ? { maxAge: 31536000, includeSubDomains: true, preload: true }
          : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      xContentTypeOptions: true,
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (config.frontendOriginsList.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(Errors.forbidden('CORS_ORIGIN_DENIED', 'Origin is not allowed by CORS policy'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Token',
        'X-Request-Id',
        'Idempotency-Key',
        'X-Cart-Token',
      ],
    }),
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        next(new Error('REQUEST_TIMEOUT'));
      }
    }, 30_000);
    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  });
}
