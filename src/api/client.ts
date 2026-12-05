let cachedCsrf: string | null = null;
let rentalFlagFromServer = false;
const rentalFlagListeners = new Set<(enabled: boolean) => void>();

function syncRentalHeader(res: Response): void {
  const hdr = res.headers.get('X-Rental-Enabled');
  if (hdr === null) return;
  const next = hdr === '1' || hdr === 'true';
  if (next !== rentalFlagFromServer) {
    rentalFlagFromServer = next;
    rentalFlagListeners.forEach((cb) => cb(next));
  }
}

export function getRentalFlagFromHeaders(): boolean {
  return rentalFlagFromServer;
}

export function subscribeRentalFlag(cb: (enabled: boolean) => void): () => void {
  rentalFlagListeners.add(cb);
  return () => {
    rentalFlagListeners.delete(cb);
  };
}

export async function ensureCsrfToken(): Promise<string> {
  if (cachedCsrf) return cachedCsrf;
  const res = await fetch('/api/auth/csrf', { credentials: 'include' });
  syncRentalHeader(res);
  const data = (await res.json()) as { csrfToken: string };
  cachedCsrf = data.csrfToken;
  return cachedCsrf;
}

export async function apiFetch<T = any>(
  url: string,
  options: RequestInit & { json?: unknown } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json');
  }

  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const token = await ensureCsrfToken();
    headers.set('x-csrf-token', token);
  }

  let res = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: 'include',
    body: options.json !== undefined ? JSON.stringify(options.json) : options.body
  });

  if (res.status === 403 && method !== 'GET') {
    // Refresh CSRF token once if expired/rotated
    cachedCsrf = null;
    const freshToken = await ensureCsrfToken();
    headers.set('x-csrf-token', freshToken);
    res = await fetch(url, {
      ...options,
      method,
      headers,
      credentials: 'include',
      body: options.json !== undefined ? JSON.stringify(options.json) : options.body
    });
  }

  const contentType = res.headers.get('content-type') || '';
  syncRentalHeader(res);
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as any).error)
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}
