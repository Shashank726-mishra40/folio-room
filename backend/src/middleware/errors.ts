import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../core/errors.js';
import { sendError } from '../core/envelope.js';
import type { Logger } from '../core/logger.js';

export function notFoundHandler(_req: Request, res: Response): void {
  sendError(res, 404, 'NOT_FOUND', 'Route not found');
}

export function createErrorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (res.headersSent) return;

    if (err instanceof AppError) {
      sendError(res, err.status, err.code, err.message, err.details);
      return;
    }

    const maybeBodyErr = err as { type?: string; status?: number; message?: string };
    if (maybeBodyErr?.type === 'entity.too.large' || maybeBodyErr?.status === 413) {
      sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 100 KB limit');
      return;
    }

    if (maybeBodyErr?.type === 'entity.parse.failed') {
      sendError(res, 400, 'INVALID_JSON', 'Malformed JSON request body');
      return;
    }

    if (err instanceof Error && err.message === 'REQUEST_TIMEOUT') {
      sendError(res, 408, 'REQUEST_TIMEOUT', 'Request exceeded the 30s timeout limit');
      return;
    }

    logger.error('http.unhandled_error', {
      method: req.method,
      path: req.originalUrl.split('?')[0],
      errorMessage: err instanceof Error ? err.message : 'Unknown error',
    });

    sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected internal error occurred');
  };
}
