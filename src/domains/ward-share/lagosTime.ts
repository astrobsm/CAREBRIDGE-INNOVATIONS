/**
 * The practice's clock: Africa/Lagos (WAT, UTC+1 all year, no daylight
 * saving). The daily ward round, its 2 pm cut-off and the shared link's
 * "today only" are all reckoned here rather than on the device's own time
 * zone, so a phone set to another zone still agrees with the server (which
 * sets a link's expiry to the next Lagos midnight).
 *
 * No imports: shared by the EMR, the public page and the tests.
 */

const OFFSET_MS = 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** Hour (local, 24 h) after which a ward round not yet done is overdue. */
export const WARD_ROUND_CUTOFF_HOUR = 14;

const shifted = (d: Date | number | string) => new Date(new Date(d).getTime() + OFFSET_MS);
const pad = (n: number) => String(n).padStart(2, '0');

/** "YYYY-MM-DD" of the Lagos calendar day containing this instant ('' for an invalid date). */
export function lagosDayKey(d: Date | number | string): string {
  const s = shifted(d);
  if (Number.isNaN(s.getTime())) return '';
  return `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())}`;
}

/** Minutes since Lagos midnight (0–1439). */
export function lagosMinuteOfDay(d: Date | number | string): number {
  const s = shifted(d);
  return s.getUTCHours() * 60 + s.getUTCMinutes();
}

/** The next Lagos midnight after this instant: when a link made now stops working. */
export function lagosMidnightAfter(d: Date | number | string): Date {
  const s = shifted(d);
  const startOfLagosDay = Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate());
  return new Date(startOfLagosDay + DAY_MS - OFFSET_MS);
}

/** True from 2 pm Lagos time until midnight. */
export const isAfterWardRoundCutoff = (d: Date | number | string) => lagosMinuteOfDay(d) >= WARD_ROUND_CUTOFF_HOUR * 60;

/** "14:05" in Lagos time. */
export function lagosClock(d: Date | number | string): string {
  const s = shifted(d);
  if (Number.isNaN(s.getTime())) return '';
  return `${pad(s.getUTCHours())}:${pad(s.getUTCMinutes())}`;
}
