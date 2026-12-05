import { AsyncLocalStorage } from 'node:async_hooks';
import { Response } from 'express';

const requestContextStore = new AsyncLocalStorage<{ requestId: string }>();

export function runWithRequestId<T>(requestId: string, fn: () => T): T {
  return requestContextStore.run({ requestId }, fn);
}

export function getRequestId(): string {
  return requestContextStore.getStore()?.requestId || 'system';
}

export function sendData<T>(res: Response, status: number, data: T): void {
  if (status === 204) {
    res.status(204).end();
    return;
  }
  res.status(status).json({
    data,
    meta: { requestId: getRequestId() }
  });
}

export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details: Record<string, unknown> = {}
): void {
  res.status(status).json({
    error: {
      code,
      message,
      details,
      requestId: getRequestId()
    }
  });
}
