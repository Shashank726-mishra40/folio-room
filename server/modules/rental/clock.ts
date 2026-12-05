/**
 * Deterministic UTC clock for the Rental module.
 * Defaults to system UTC time; tests (or ALLOW_TEST_CLOCK=true) may override it
 * to test rental windows, 24h notices, expiry, and 30-minute pending timeouts.
 */
let overrideNowMs: number | null = null;

export function nowMs(): number {
  return overrideNowMs !== null ? overrideNowMs : Date.now();
}

export function nowDate(): Date {
  return new Date(nowMs());
}

export function nowIso(): string {
  return new Date(nowMs()).toISOString();
}

export function setTestClock(dateOrMs: Date | string | number | null): void {
  if (dateOrMs === null) {
    overrideNowMs = null;
    return;
  }
  if (typeof dateOrMs === 'number') {
    overrideNowMs = Math.trunc(dateOrMs);
    return;
  }
  const parsed = typeof dateOrMs === 'string' ? Date.parse(dateOrMs) : dateOrMs.getTime();
  if (Number.isNaN(parsed)) {
    throw new Error('Invalid test clock date');
  }
  overrideNowMs = parsed;
}

export function advanceTestClockMs(deltaMs: number): number {
  const base = nowMs();
  overrideNowMs = base + Math.trunc(deltaMs);
  return overrideNowMs;
}
