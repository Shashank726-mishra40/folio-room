export class AppError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  validation: (message: string, details: Record<string, unknown> = {}) =>
    new AppError(400, 'VALIDATION_ERROR', message, details),
  unauthorized: (code = 'UNAUTHORIZED', message = 'Authentication required') =>
    new AppError(401, code, message),
  forbidden: (code = 'FORBIDDEN', message = 'You are not allowed to perform this action') =>
    new AppError(403, code, message),
  notFound: (code = 'NOT_FOUND', message = 'Resource not found') =>
    new AppError(404, code, message),
  conflict: (code: string, message: string, details: Record<string, unknown> = {}) =>
    new AppError(409, code, message, details),
  gone: (code: string, message: string) =>
    new AppError(410, code, message),
  business: (code: string, message: string, details: Record<string, unknown> = {}) =>
    new AppError(422, code, message, details),
  rateLimited: (message = 'Too many requests. Please slow down.') =>
    new AppError(429, 'RATE_LIMITED', message)
};
