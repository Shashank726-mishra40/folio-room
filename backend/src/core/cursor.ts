import { AppError } from './errors.js';

export interface PageCursor {
  sortVal: string | number;
  id: string;
}

export function encodeCursor(cursor: PageCursor): string {
  return Buffer.from(JSON.stringify({ k: cursor.sortVal, i: cursor.id }), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string | undefined | null): PageCursor | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
      k?: unknown;
      i?: unknown;
    };
    if (
      (typeof parsed.k !== 'string' && typeof parsed.k !== 'number') ||
      typeof parsed.i !== 'string' ||
      !parsed.i
    ) {
      throw new Error('Malformed');
    }
    return { sortVal: parsed.k, id: parsed.i };
  } catch {
    throw new AppError(400, 'INVALID_CURSOR', 'Pagination cursor is invalid');
  }
}
