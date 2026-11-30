/**
 * The fluid chart's clock and arithmetic. Pure.
 *
 * CHART DAY: 08:00 to 08:00 the next day, the device's local time (the
 * practice is in Enugu, WAT, no daylight saving), matching the 8 am ward
 * round. Shifts: Morning 08–14, Afternoon 14–20, Night 20–08.
 *
 * VOLUMES: an ordinary entry counts in full at its time. An infusion is
 * spread evenly from its start to its end: a running one counts pro rata
 * (rate × time since it started, never more than the bag), a finished or
 * stopped one counts its actual volume over the time it ran. So an infusion
 * that runs across 08:00 is split between the two chart days, and across
 * shifts and hours the same way. Entries marked entered in error count
 * nowhere.
 */
import type { FluidBalanceEntry } from './types';
import { isLive } from './types';
import { ABNORMAL_LOSS_IDS } from './vocab';

export const CHART_DAY_START_HOUR = 8;
export const HOUR_MS = 3_600_000;

export type Shift = 'morning' | 'afternoon' | 'night';
export const SHIFTS: { id: Shift; label: string; fromHour: number; hours: number }[] = [
  { id: 'morning', label: 'Morning (08–14)', fromHour: 8, hours: 6 },
  { id: 'afternoon', label: 'Afternoon (14–20)', fromHour: 14, hours: 6 },
  { id: 'night', label: 'Night (20–08)', fromHour: 20, hours: 12 },
];

const pad = (n: number) => String(n).padStart(2, '0');
const ms = (v: string | Date | number | undefined | null): number => (v == null ? NaN : new Date(v).getTime());

/** 08:00 local on the chart day containing this instant. */
export function chartDayStart(d: Date | string | number): Date {
  const x = new Date(d);
  const s = new Date(x.getFullYear(), x.getMonth(), x.getDate(), CHART_DAY_START_HOUR, 0, 0, 0);
  if (x.getTime() < s.getTime()) s.setDate(s.getDate() - 1);
  return s;
}

/** The next chart day's start (24 h later on the calendar). */
export function addChartDays(start: Date, days: number): Date {
  const s = new Date(start);
  s.setDate(s.getDate() + days);
  return s;
}

/** "2026-11-30": the calendar date the chart day starts on. */
export function chartDayKey(d: Date | string | number): string {
  const s = chartDayStart(d);
  return `${s.getFullYear()}-${pad(s.getMonth() + 1)}-${pad(s.getDate())}`;
}

export function shiftOf(d: Date | string | number): Shift {
  const h = new Date(d).getHours();
  return h >= 8 && h < 14 ? 'morning' : h >= 14 && h < 20 ? 'afternoon' : 'night';
}

/** A shift's window within the chart day starting at `chartStart`. */
export function shiftWindow(chartStart: Date, shift: Shift): { from: Date; to: Date } {
  const def = SHIFTS.find(s => s.id === shift)!;
  const from = new Date(chartStart);
  from.setHours(def.fromHour, 0, 0, 0);
  const to = new Date(from.getTime() + def.hours * HOUR_MS);
  return { from, to };
}

export const isInOut = (e: FluidBalanceEntry) => (e.direction === 'in' || e.direction === 'out') && isLive(e);

/**
 * The time an entry covers and the volume it counts by `now`.
 * Instant entries: from = to = at.
 */
export function entrySpan(e: FluidBalanceEntry, now: Date): { from: number; to: number; ml: number } | null {
  if (!isInOut(e)) return null;
  const nowMs = now.getTime();
  if (e.infusionStatus === 'running') {
    const from = ms(e.startedAt ?? e.at);
    const rate = Number(e.rateMlPerHour) || 0;
    if (!Number.isFinite(from) || rate <= 0) return null;
    const bag = Number(e.bagVolumeMl) > 0 ? Number(e.bagVolumeMl) : Infinity;
    // A full bag ends when it has run through; it counts no more after that.
    const endsAt = Number.isFinite(bag) ? from + (bag / rate) * HOUR_MS : Infinity;
    const to = Math.max(from, Math.min(nowMs, endsAt));
    const ml = Math.min(bag, (rate * (to - from)) / HOUR_MS);
    return { from, to, ml: Math.max(0, ml) };
  }
  const ml = Number(e.volumeMl);
  if (!Number.isFinite(ml) || ml < 0) return null;
  const at = ms(e.at);
  if (!Number.isFinite(at)) return null;
  const started = ms(e.startedAt);
  if (e.infusionStatus && Number.isFinite(started) && started < at) return { from: started, to: at, ml };
  return { from: at, to: at, ml };
}

/** How much of an entry falls in [a, b). */
export function volumeBetween(e: FluidBalanceEntry, a: Date | number, b: Date | number, now: Date): number {
  const s = entrySpan(e, now);
  if (!s) return 0;
  const A = typeof a === 'number' ? a : a.getTime();
  const B = typeof b === 'number' ? b : b.getTime();
  if (s.from === s.to) return s.from >= A && s.from < B ? s.ml : 0;
  const overlap = Math.max(0, Math.min(B, s.to) - Math.max(A, s.from));
  return s.ml * (overlap / (s.to - s.from));
}

/** What a running infusion has delivered so far (pro rata, capped at the bag). */
export const runningVolume = (e: FluidBalanceEntry, now: Date) => entrySpan(e, now)?.ml ?? 0;

export interface Totals {
  inMl: number;
  outMl: number;
  netMl: number;
  urineMl: number;
  /** Ongoing abnormal losses: drains, vomit, NG aspirate, stool, exudate. */
  lossesMl: number;
  byCategory: Record<string, number>;
}

export function totalsBetween(entries: FluidBalanceEntry[], a: Date | number, b: Date | number, now: Date): Totals {
  const t: Totals = { inMl: 0, outMl: 0, netMl: 0, urineMl: 0, lossesMl: 0, byCategory: {} };
  for (const e of entries) {
    const v = volumeBetween(e, a, b, now);
    if (!v) continue;
    if (e.direction === 'in') t.inMl += v; else t.outMl += v;
    if (e.category === 'urine') t.urineMl += v;
    if ((ABNORMAL_LOSS_IDS as string[]).includes(e.category)) t.lossesMl += v;
    t.byCategory[e.category] = (t.byCategory[e.category] ?? 0) + v;
  }
  t.netMl = t.inMl - t.outMl;
  return t;
}

export interface HourRow {
  from: Date;
  inMl: number;
  outMl: number;
  /** Net since the chart day began, to the end of this hour. */
  runningNetMl: number;
  /** Entries timed in this hour (an infusion by its start). */
  entries: FluidBalanceEntry[];
}

export interface ChartDay {
  key: string;
  start: Date;
  end: Date;
  /** True while the chart day is still going. */
  current: boolean;
  totals: Totals;
  shifts: { shift: Shift; label: string; from: Date; to: Date; totals: Totals }[];
  hours: HourRow[];
  entries: FluidBalanceEntry[];
}

/** One chart day: totals, shifts and hour rows. Volumes are counted up to `now`. */
export function buildChartDay(entries: FluidBalanceEntry[], start: Date, now: Date): ChartDay {
  const s = chartDayStart(start);
  const end = addChartDays(s, 1);
  const live = entries.filter(isInOut);
  const inDay = live.filter(e => {
    const sp = entrySpan(e, now);
    return !!sp && sp.to >= s.getTime() && sp.from < end.getTime();
  });
  const hours: HourRow[] = [];
  let net = 0;
  for (let i = 0; i < 24; i++) {
    const from = new Date(s.getTime() + i * HOUR_MS);
    const to = new Date(from.getTime() + HOUR_MS);
    const t = totalsBetween(inDay, from, to, now);
    net += t.netMl;
    hours.push({
      from, inMl: t.inMl, outMl: t.outMl, runningNetMl: net,
      entries: inDay.filter(e => { const at = ms(e.infusionStatus ? (e.startedAt ?? e.at) : e.at); return at >= from.getTime() && at < to.getTime(); })
        .sort((a, b) => ms(a.at) - ms(b.at)),
    });
  }
  return {
    key: chartDayKey(s), start: s, end, current: now.getTime() >= s.getTime() && now.getTime() < end.getTime(),
    totals: totalsBetween(inDay, s, end, now),
    shifts: SHIFTS.map(sh => { const w = shiftWindow(s, sh.id); return { shift: sh.id, label: sh.label, ...w, totals: totalsBetween(inDay, w.from, w.to, now) }; }),
    hours,
    entries: inDay,
  };
}

/** Ongoing abnormal losses in the chart day before the one containing `now`. */
export function previousDayLossesMl(entries: FluidBalanceEntry[], now: Date): number {
  const s = chartDayStart(now);
  return totalsBetween(entries.filter(isInOut), addChartDays(s, -1), s, now).lossesMl;
}

export interface TrendPoint { key: string; label: string; inMl: number; outMl: number; netMl: number; urineMl: number; current: boolean }

/** The last `days` chart days, oldest first (today's is partial). */
export function trend(entries: FluidBalanceEntry[], now: Date, days = 7): TrendPoint[] {
  const live = entries.filter(isInOut);
  const today = chartDayStart(now);
  const out: TrendPoint[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const s = addChartDays(today, -i);
    const t = totalsBetween(live, s, addChartDays(s, 1), now);
    out.push({
      key: chartDayKey(s), label: s.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      inMl: Math.round(t.inMl), outMl: Math.round(t.outMl), netMl: Math.round(t.netMl), urineMl: Math.round(t.urineMl), current: i === 0,
    });
  }
  return out;
}

/** Totals since the admission began (or since the first entry). */
export function cumulativeTotals(entries: FluidBalanceEntry[], now: Date, since?: Date | string | null): Totals {
  const live = entries.filter(isInOut);
  const first = since ? ms(since) : Math.min(...live.map(e => entrySpan(e, now)?.from ?? Infinity));
  return totalsBetween(live, Number.isFinite(first) ? first : now.getTime(), now.getTime() + 1, now);
}

/** Earlier chart days that have entries, newest first (not today). */
export function earlierChartDays(entries: FluidBalanceEntry[], now: Date): Date[] {
  const today = chartDayStart(now).getTime();
  const keys = new Map<string, Date>();
  for (const e of entries.filter(isInOut)) {
    const sp = entrySpan(e, now);
    if (!sp) continue;
    for (let t = chartDayStart(sp.from).getTime(); t <= sp.to && t < today; t = addChartDays(new Date(t), 1).getTime()) {
      const d = new Date(t);
      keys.set(chartDayKey(d), d);
    }
  }
  return [...keys.values()].sort((a, b) => b.getTime() - a.getTime());
}

/** Infusions still running. */
export const runningInfusions = (entries: FluidBalanceEntry[]) => entries.filter(e => isLive(e) && e.infusionStatus === 'running');

/** The doctor's current target / restriction (the latest live 'target' row), or null when cleared or never set. */
export function currentTarget(entries: FluidBalanceEntry[]): FluidBalanceEntry | null {
  const t = entries.filter(e => e.direction === 'target' && isLive(e)).sort((a, b) => ms(b.at) - ms(a.at) || b.createdAt.localeCompare(a.createdAt))[0];
  return t && t.targetKind !== 'cleared' && Number(t.targetMlPerDay) > 0 ? t : null;
}

/** "1,250 mL" / "+2.1 L". */
export const fmtMl = (v: number) => `${Math.round(v).toLocaleString('en-GB')} mL`;
export const fmtNet = (v: number) => {
  const r = Math.round(v);
  const sign = r > 0 ? '+' : r < 0 ? '−' : '';
  return Math.abs(r) >= 1000 ? `${sign}${(Math.abs(r) / 1000).toFixed(1)} L` : `${sign}${Math.abs(r).toLocaleString('en-GB')} mL`;
};
export const clock = (d: Date | string | number) => { const x = new Date(d); return `${pad(x.getHours())}:${pad(x.getMinutes())}`; };
