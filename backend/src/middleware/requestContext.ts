import type { NextFunction, Request, Response } from 'express';
import { uuidv7 } from '../core/ids.js';
import { runWithRequestId } from '../core/envelope.js';
import type { Logger } from '../core/logger.js';

export function requestContextMiddleware(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incomingId = req.header('x-request-id');
    const requestId =
      incomingId && /^[A-Za-z0-9_-]{8,64}$/.test(incomingId) ? incomingId : uuidv7();
    const startNs = process.hrtime.bigint();
    res.setHeader('X-Request-Id', requestId);

    runWithRequestId(requestId, () => {
      res.on('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
        const status = res.statusCode;
        const meta = {
          method: req.method,
          path: req.originalUrl.split('?')[0],
          status,
          durationMs: Math.round(durationMs * 100) / 100,
          userId: req.authUser?.id ?? null,
        };
        if (status >= 500) {
          logger.error('http.request.completed', meta);
        } else if (status >= 400) {
          logger.warn('http.request.completed', meta);
        } else {
          logger.info('http.request.completed', meta);
        }
      });
      next();
    });
  };
}
