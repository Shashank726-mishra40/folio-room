/**
 * Checks the RENTAL_ENABLED runtime feature flag.
 * Checked dynamically on each request so tests and environment toggles
 * switch cleanly without side effects.
 */
export function isRentalEnabled(): boolean {
  const raw = process.env.RENTAL_ENABLED;
  if (!raw) return false;
  return raw.toLowerCase() === 'true' || raw === '1';
}
