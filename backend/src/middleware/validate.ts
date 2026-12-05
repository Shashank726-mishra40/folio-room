import type { NextFunction, Request, Response } from 'express';
import { type ZodTypeAny, z } from 'zod';
import { Errors } from '../core/errors.js';

export interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
  headers?: ZodTypeAny;
}

export function validateRequest(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const details: Record<string, unknown> = {};
    const validated: NonNullable<Request['validated']> = {};

    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        details.params = parsed.error.flatten().fieldErrors;
      } else {
        validated.params = parsed.data;
      }
    }

    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) {
        details.query = parsed.error.flatten().fieldErrors;
      } else {
        validated.query = parsed.data;
      }
    }

    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body);
      if (!parsed.success) {
        details.body = parsed.error.flatten().fieldErrors;
      } else {
        validated.body = parsed.data;
      }
    }

    if (schemas.headers) {
      const parsed = schemas.headers.safeParse(req.headers);
      if (!parsed.success) {
        details.headers = parsed.error.flatten().fieldErrors;
      } else {
        validated.headers = parsed.data;
      }
    }

    if (Object.keys(details).length > 0) {
      next(Errors.validation('Request validation failed', details));
      return;
    }

    req.validated = validated;
    next();
  };
}

export const uuidParamSchema = z.object({ id: z.string().uuid() }).strict();
