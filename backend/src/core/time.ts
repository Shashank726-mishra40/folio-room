/**
 * Deterministic UTC clock for rentals, expiry jobs, tokens, and tests.
 */
let testNowMs: number | null = null;

export function nowMs(): number {
  return testNowMs !== null ? testNowMs : Date.now();
}

export function nowDate(): Date {
  return new Date(nowMs());
}

export function nowIso(): string {
  return new Date(nowMs()).toISOString();
}

export function setClock(dateOrMs: Date | string | number | null): void {
  if (dateOrMs === null) {
    testNowMs = null;
    return;
  }
  const ms =
    typeof dateOrMs === 'number'
      ? Math.trunc(dateOrMs)
      : typeof dateOrMs === 'string'
        ? Date.parse(dateOrMs)
        : dateOrMs.getTime();
  if (Number.isNaN(ms)) {
    throw new Error('Invalid clock timestamp');
  }
  testNowMs = ms;
}

export function advanceClockMs(deltaMs: number): number {
  testNowMs = nowMs() + Math.trunc(deltaMs);
  return testNowMs;
}
