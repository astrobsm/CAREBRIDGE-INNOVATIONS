/**
 * Every teleconsultation time is stored as an instant and shown in Nigeria
 * time (Africa/Lagos, UTC+1, no daylight saving). A patient whose device is
 * in another zone is told the times are "Nigeria time, WAT".
 * No EMR imports: the patient's pages use this file.
 */

export const CLINIC_TIME_ZONE = 'Africa/Lagos';
export const CLINIC_ZONE_LABEL = 'Nigeria time, WAT';

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: CLINIC_TIME_ZONE, ...opts });

/** "Tue 29 Dec 2026" */
export function lagosDate(at: string | Date): string {
  return fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(at));
}

/** "Tuesday 29 December" */
export function lagosLongDate(at: string | Date): string {
  return fmt({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(at));
}

/** "14:30" */
export function lagosTime(at: string | Date): string {
  return fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
}

/** "2026-12-29" — the calendar date in Lagos. */
export function lagosDay(at: string | Date): string {
  const parts = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(at));
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** "Tuesday 29 December" for a Lagos calendar date ("2026-12-29"). */
export function lagosDayLong(day: string): string {
  return lagosLongDate(`${day}T12:00:00+01:00`);
}

/** "Tue 29 Dec 2026, 14:30" */
export function lagosDateTime(at: string | Date): string {
  return `${lagosDate(at)}, ${lagosTime(at)}`;
}

/** Is this device's clock in a zone that shows the same time as Lagos right now? */
export function deviceUsesClinicTime(at: Date = new Date(), deviceZone?: string): boolean {
  const zone = deviceZone ?? (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } })();
  if (!zone) return true;
  if (zone === CLINIC_TIME_ZONE) return true;
  try {
    const here = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', day: '2-digit', hourCycle: 'h23' }).format(at);
    const lagos = new Intl.DateTimeFormat('en-GB', { timeZone: CLINIC_TIME_ZONE, hour: '2-digit', minute: '2-digit', day: '2-digit', hourCycle: 'h23' }).format(at);
    return here === lagos;
  } catch {
    return true;
  }
}

/** Add whole days to a Lagos calendar date string ("2026-12-29"). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "5 min 03 s" style countdown text; "0 s" when past. */
export function countdown(ms: number): string {
  if (ms <= 0) return '0 s';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  return `${m} min ${String(sec).padStart(2, '0')} s`;
}

/** Naira with thousands separators: "₦15,000". */
export function nairaAmount(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return `₦${v.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
}
