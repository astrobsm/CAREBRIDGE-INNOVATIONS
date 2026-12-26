/**
 * The family link's arithmetic: when each task is next due, the next side to
 * turn to, the turning chart, what a day should hold, and the payload check
 * (the same rules as the server). Pure; imports only the types, so the public
 * family page can use it.
 */

import {
  DIAPER_OUTPUTS, EATEN_LEVELS, MED_OUTCOMES, EATEN_SHARE, FAMILY_LIMITS, FEED_KINDS, IO_IN, IO_OUT, TURN_SIDES, URINE_ROUTES, VITAL_FIELDS, VITAL_KEYS,
  type EatenLevel, type FamilyLinkDocument, type FamilyTaskDoc, type FamilyTick, type FamilyTickDetails, type FamilyTickPayload, type FeedKind, type IoWhat, type TurnSide,
  type MedOutcome, type UrineRoute, type VitalKey,
} from './familyTypes';

const HOUR = 3_600_000;

/** The same person, as the server decides it: the same phone (last 10 digits), or with no phone on either, the same name. */
export function samePerson(a: { name?: string | null; phone?: string | null }, b: { name?: string | null; phone?: string | null }): boolean {
  const d = (s?: string | null) => (s ?? '').replace(/\D/g, '');
  const pa = d(a.phone), pb = d(b.phone);
  if (pa.length >= 7 && pb.length >= 7) return pa.slice(-10) === pb.slice(-10);
  if (pa.length < 7 && pb.length < 7) return (a.name ?? '').trim().toLowerCase() === (b.name ?? '').trim().toLowerCase();
  return false;
}

export const ticksOf = (ticks: FamilyTick[], taskId: string) =>
  ticks.filter(t => t.task_id === taskId).sort((a, b) => Date.parse(b.done_at) - Date.parse(a.done_at));

export interface DueState {
  lastAt: string | null;
  /** When the next one is due (null when not on the clock). */
  dueAt: string | null;
  overdue: boolean;
  /** Minutes past due (0 when not overdue). */
  lateMinutes: number;
}

/** When the task is next due: the last tick plus its interval; overdue once that has passed. Never done: due now. */
export function dueState(task: Pick<FamilyTaskDoc, 'id' | 'everyHours'>, ticks: FamilyTick[], now: Date): DueState {
  const last = ticksOf(ticks, task.id)[0];
  if (!task.everyHours) return { lastAt: last?.done_at ?? null, dueAt: null, overdue: false, lateMinutes: 0 };
  const due = last ? Date.parse(last.done_at) + task.everyHours * HOUR : now.getTime();
  const late = now.getTime() - due;
  return { lastAt: last?.done_at ?? null, dueAt: new Date(due).toISOString(), overdue: !!last && late > 0, lateMinutes: last && late > 0 ? Math.floor(late / 60_000) : 0 };
}

/** The side to turn to next: left → back → right → left. */
export function nextSide(ticks: FamilyTick[], taskId: string): TurnSide {
  const last = ticksOf(ticks, taskId).find(t => t.details?.position)?.details?.position;
  if (!last) return 'left';
  return TURN_SIDES[(TURN_SIDES.indexOf(last) + 1) % TURN_SIDES.length];
}

/** How many a period should hold at the task's interval. */
export const expectedIn = (task: Pick<FamilyTaskDoc, 'everyHours'>, hours: number) => (task.everyHours ? Math.floor(hours / task.everyHours) : 0);

export interface ChartRow { at: string; position?: TurnSide; skin?: 'ok' | 'red'; by: string; note?: string | null; gapHours: number | null; longGap: boolean }

/**
 * The turning chart: the turns of the last `hours`, oldest first, with the gap
 * since the turn before; a gap longer than the interval (plus 30 minutes) is
 * marked.
 */
export function turningChart(task: Pick<FamilyTaskDoc, 'id' | 'everyHours'>, ticks: FamilyTick[], now: Date, hours = 24): ChartRow[] {
  const since = now.getTime() - hours * HOUR;
  const all = ticksOf(ticks, task.id).reverse();
  const rows: ChartRow[] = [];
  for (let i = 0; i < all.length; i++) {
    const t = all[i];
    const at = Date.parse(t.done_at);
    if (at < since) continue;
    const prev = i > 0 ? Date.parse(all[i - 1].done_at) : null;
    const gap = prev != null ? (at - prev) / HOUR : null;
    rows.push({
      at: t.done_at, position: t.details?.position, skin: t.details?.skin, by: t.done_by_name, note: t.note,
      gapHours: gap != null ? Math.round(gap * 10) / 10 : null,
      longGap: gap != null && !!task.everyHours && gap > task.everyHours + 0.5,
    });
  }
  return rows;
}

export interface FeedRow { at: string; feed: FeedKind; offered?: string; eaten?: EatenLevel; ml?: number; flushMl?: number; by: string; note?: string | null }
export interface FeedingDay {
  rows: FeedRow[];
  meals: number;
  /** Meals where half or less was eaten. */
  poorMeals: number;
  /** Two meals in a row (the latest ones) at half or less: tell the nurse. */
  poorRun: boolean;
  /** Meals eaten, in whole-meal equivalents (all = 1, half = 0.5). */
  mealsEaten: number;
  tubeMl: number;
  flushMl: number;
  drinkMl: number;
  /** Everything by tube or as drinks, ml. */
  fluidMl: number;
}

/** The feeding chart of the last `hours`, oldest first, with the totals. */
export function feedingChart(task: Pick<FamilyTaskDoc, 'id'>, ticks: FamilyTick[], now: Date, hours = 24): FeedingDay {
  const since = now.getTime() - hours * HOUR;
  const rows: FeedRow[] = ticksOf(ticks, task.id).reverse()
    .filter(t => Date.parse(t.done_at) >= since && t.details?.feed)
    .map(t => ({ at: t.done_at, feed: t.details!.feed!, offered: t.details?.offered, eaten: t.details?.eaten, ml: t.details?.ml, flushMl: t.details?.flushMl, by: t.done_by_name, note: t.note }));
  const meals = rows.filter(r => r.feed === 'meal' && r.eaten);
  const poor = (r: FeedRow) => !!r.eaten && EATEN_SHARE[r.eaten] <= 0.5;
  const sum = (xs: (number | undefined)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);
  const tubeMl = sum(rows.filter(r => r.feed === 'tube').map(r => r.ml));
  const flushMl = sum(rows.filter(r => r.feed === 'tube').map(r => r.flushMl));
  const drinkMl = sum(rows.filter(r => r.feed === 'drink').map(r => r.ml));
  return {
    rows,
    meals: meals.length,
    poorMeals: meals.filter(poor).length,
    poorRun: meals.length >= 2 && poor(meals[meals.length - 1]) && poor(meals[meals.length - 2]),
    mealsEaten: Math.round(sum(meals.map(r => EATEN_SHARE[r.eaten!])) * 100) / 100,
    tubeMl, flushMl, drinkMl, fluidMl: tubeMl + flushMl + drinkMl,
  };
}

const wholeMl = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;

/** Red skin reported in the last `hours` (turning or diaper care). */
export const redSkin = (ticks: FamilyTick[], now: Date, hours = 24) =>
  ticks.filter(t => t.details?.skin === 'red' && Date.parse(t.done_at) >= now.getTime() - hours * HOUR);

// ── The payload, checked as the server checks it ────────────────────────────

const ISO_OK = (s: unknown) => typeof s === 'string' && Number.isFinite(Date.parse(s));

/** The readings a caregiver can mark "Not available" (all but weight). */
export const FAMILY_NA_KEYS: VitalKey[] = ['sbp', 'dbp', 'pulse', 'temp', 'spo2', 'rr', 'glucose', 'pain'];

export function familyTickProblem(p: FamilyTickPayload, doc: Pick<FamilyLinkDocument, 'tasks'>): string | null {
  if (!p || p.v !== 1 || p.kind !== 'family_tick') return 'version';
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(p.clientTickId ?? '')) return 'clientTickId';
  const task = doc.tasks.find(t => t.id === p.taskId);
  if (!task) return 'task';
  if (!ISO_OK(p.doneAt) || !ISO_OK(p.deviceSubmittedAt)) return 'time';
  if (Date.parse(p.doneAt) > Date.parse(p.deviceSubmittedAt) + 5 * 60_000) return 'time';
  const name = (p.doneBy ?? '').trim();
  if (!name || name.length > FAMILY_LIMITS.nameMax) return 'doneBy';
  if (p.note != null && (typeof p.note !== 'string' || p.note.length > FAMILY_LIMITS.noteMax)) return 'note';
  const d = p.details;
  if (d) {
    const feed = d.feed;
    for (const [k, v] of Object.entries(d)) {
      if (v == null) return 'details';
      if (k === 'position' && task.kind === 'reposition' && (TURN_SIDES as readonly string[]).includes(v as string)) continue;
      if (k === 'skin' && (task.kind === 'reposition' || task.kind === 'continence') && (v === 'ok' || v === 'red')) continue;
      if (k === 'output' && task.kind === 'continence' && (DIAPER_OUTPUTS as readonly string[]).includes(v as string)) continue;
      if (k === 'med' && task.kind === 'medicine' && (MED_OUTCOMES as readonly string[]).includes(v as string)) continue;
      if (task.kind === 'feeding') {
        if (k === 'feed' && (FEED_KINDS as readonly string[]).includes(v as string)) continue;
        if (k === 'offered' && (feed === 'meal' || feed === 'drink') && typeof v === 'string' && v.length <= FAMILY_LIMITS.offeredMax) continue;
        if (k === 'eaten' && feed === 'meal' && (EATEN_LEVELS as readonly string[]).includes(v as string)) continue;
        if (k === 'ml' && (feed === 'tube' || feed === 'drink') && wholeMl(v, FAMILY_LIMITS.mlMax)) continue;
        if (k === 'flushMl' && feed === 'tube' && wholeMl(v, FAMILY_LIMITS.flushMax)) continue;
      }
      // Readings marked "Not available": as app_home_care_family_problem (20270130100000).
      if (task.kind === 'vitals' && k === 'notAvailable' && Array.isArray(v) && v.length >= 1 && v.length <= FAMILY_NA_KEYS.length
          && new Set(v).size === v.length && v.every(x => (FAMILY_NA_KEYS as unknown[]).includes(x) && !(x in d))) continue;
      if (task.kind === 'vitals' && (VITAL_KEYS as string[]).includes(k) && vitalOk(k as VitalKey, v)) continue;
      if (task.kind === 'fluids') {
        if (k === 'io' && (v === 'in' || v === 'out')) continue;
        if (k === 'what' && ((d.io === 'in' && (IO_IN as readonly unknown[]).includes(v)) || (d.io === 'out' && (IO_OUT as readonly unknown[]).includes(v)))) continue;
        if (k === 'ml' && wholeMl(v, FAMILY_LIMITS.mlMax)) continue;
        if (k === 'estimated' && v === true) continue;
        if (k === 'urineRoute' && d.what === 'urine' && (URINE_ROUTES as readonly unknown[]).includes(v)) continue;
        if (k === 'site' && d.what === 'drain' && typeof v === 'string' && v.trim().length > 0 && v.length <= FAMILY_LIMITS.siteMax) continue;
        if (k === 'offered' && d.what === 'drink' && typeof v === 'string' && v.length <= FAMILY_LIMITS.offeredMax) continue;
      }
      return 'details';
    }
  }
  if (task.kind === 'feeding') {
    if (!d?.feed) return 'details';
    if (d.feed === 'meal' && !d.eaten) return 'details';
    if ((d.feed === 'tube' || d.feed === 'drink') && d.ml === undefined) return 'details';
  }
  // Vital signs: at least one reading or one marked "Not available"; the blood pressure is
  // both numbers (unless the other is marked), the top one higher.
  if (task.kind === 'vitals') {
    const na = d?.notAvailable ?? [];
    if (!d || !(VITAL_KEYS.some(k => d[k] !== undefined) || na.length > 0)) return 'vitals';
    if ((d.sbp === undefined) !== (d.dbp === undefined) && !(na.includes('sbp') || na.includes('dbp'))) return 'vitals';
    if (d.sbp !== undefined && d.dbp !== undefined && d.sbp <= d.dbp) return 'vitals';
  }
  // Intake and output: in or out, what, and how many ml.
  if (task.kind === 'fluids' && (!d?.io || !d.what || d.ml === undefined)) return 'fluids';
  if (new TextEncoder().encode(JSON.stringify(p)).length > FAMILY_LIMITS.payloadMax) return 'too large';
  return null;
}

export const FAMILY_PROBLEM_TEXT: Record<string, string> = {
  version: 'This page is out of date. Reload it.',
  clientTickId: 'Something went wrong with this entry. Try again.',
  task: 'This task is no longer on the plan. Ask the coordinator for a new link.',
  time: 'Check the time it was done (not in the future).',
  doneBy: 'Write your name.',
  note: `The note is too long (${FAMILY_LIMITS.noteMax} characters at most).`,
  details: 'Check the choices for this task (a meal: how much was eaten; a tube feed or drink: the ml).',
  vitals: 'Enter at least one reading. Blood pressure needs both numbers, the top one higher than the bottom one.',
  fluids: 'Choose in or out, what it was, and the amount in ml.',
  'too large': 'This entry is too long. Shorten the note.',
  'too old': 'This was done more than 2 days ago and cannot be added now. Tell the nurse.',
};

// ── Vital signs ─────────────────────────────────────────────────────────────

/** A reading in its range, with no more decimals than it may have (the same test as the server). */
export function vitalOk(k: VitalKey, v: unknown): boolean {
  const f = VITAL_FIELDS.find(x => x.key === k);
  if (!f || typeof v !== 'number' || !Number.isFinite(v) || v < f.min || v > f.max) return false;
  const scaled = v * (f.decimals ? 10 : 1);
  return Math.abs(scaled - Math.round(scaled)) < 1e-9;
}

export interface VitalRow { at: string; by: string; values: Partial<Record<VitalKey, number>>; note?: string | null; concerns: string[] }

/** The vital signs entered on the caregiver links in the last `hours`, newest first, each with its concerns. */
export function vitalRows(ticks: FamilyTick[], now: Date, ageGroup: FamilyLinkDocument['patient']['ageGroup'], hours = 72): VitalRow[] {
  const since = now.getTime() - hours * HOUR;
  return ticks
    .filter(t => t.task_kind === 'vitals' && Date.parse(t.done_at) >= since && t.details && VITAL_KEYS.some(k => t.details![k] !== undefined))
    .sort((a, b) => Date.parse(b.done_at) - Date.parse(a.done_at))
    .map(t => {
      const values: Partial<Record<VitalKey, number>> = {};
      for (const k of VITAL_KEYS) if (typeof t.details![k] === 'number') values[k] = t.details![k] as number;
      return { at: t.done_at, by: t.done_by_name, values, note: t.note, concerns: vitalConcerns(values, ageGroup) };
    });
}

/**
 * When a caregiver should call the nurse or coordinator about a reading. DRAFT
 * until the owner confirms (FAMILY_VITAL_ALERTS_CONFIRMED). Adults only: a
 * child's normal ranges depend on the age, so for a child the page says to
 * follow the plan's warning signs instead.
 */
export const FAMILY_VITAL_ALERTS_CONFIRMED = true; // Owner signed off 20 Dec 2026 (ownerSignoff.test.ts pins the content).
export function vitalConcerns(v: Partial<Record<VitalKey, number>>, ageGroup: FamilyLinkDocument['patient']['ageGroup']): string[] {
  if (ageGroup === 'child') return [];
  const out: string[] = [];
  if (v.sbp !== undefined && v.sbp < 90) out.push('Blood pressure is low (top number under 90).');
  if ((v.sbp !== undefined && v.sbp >= 180) || (v.dbp !== undefined && v.dbp >= 110)) out.push('Blood pressure is very high (180 or more on top, or 110 or more below).');
  if (v.pulse !== undefined && v.pulse < 50) out.push('The pulse is slow (under 50).');
  if (v.pulse !== undefined && v.pulse > 120) out.push('The pulse is fast (over 120).');
  if (v.temp !== undefined && v.temp >= 38) out.push('Fever (38°C or more).');
  if (v.temp !== undefined && v.temp < 35.5) out.push('The temperature is low (under 35.5°C).');
  if (v.spo2 !== undefined && v.spo2 < 92) out.push('The oxygen level is low (under 92%).');
  if (v.rr !== undefined && (v.rr < 10 || v.rr > 24)) out.push(v.rr < 10 ? 'Breathing is slow (under 10 a minute).' : 'Breathing is fast (over 24 a minute).');
  if (v.glucose !== undefined && v.glucose < 4) out.push('Blood sugar is low (under 4): give a sugary drink if the patient can swallow safely.');
  if (v.glucose !== undefined && v.glucose > 15) out.push('Blood sugar is high (over 15).');
  if (v.pain !== undefined && v.pain >= 7) out.push('Severe pain (7 or more out of 10).');
  return out;
}

/** "BP 120/80 · pulse 72 · 36.8 °C". */
export function vitalsText(v: Partial<Record<VitalKey, number>>): string {
  const parts: string[] = [];
  if (v.sbp !== undefined && v.dbp !== undefined) parts.push(`BP ${v.sbp}/${v.dbp}`);
  if (v.pulse !== undefined) parts.push(`pulse ${v.pulse}`);
  if (v.temp !== undefined) parts.push(`${v.temp} °C`);
  if (v.spo2 !== undefined) parts.push(`SpO2 ${v.spo2}%`);
  if (v.rr !== undefined) parts.push(`breathing ${v.rr}/min`);
  if (v.glucose !== undefined) parts.push(`sugar ${v.glucose} mmol/L`);
  if (v.pain !== undefined) parts.push(`pain ${v.pain}/10`);
  if (v.weightKg !== undefined) parts.push(`${v.weightKg} kg`);
  return parts.join(' · ');
}

// ── Intake and output ───────────────────────────────────────────────────────

export interface IoRow { at: string; io: 'in' | 'out'; what: IoWhat; ml: number; estimated?: boolean; urineRoute?: UrineRoute; site?: string; offered?: string; by: string; note?: string | null }
export interface IoDay {
  rows: IoRow[];
  inMl: number;
  outMl: number;
  /** In minus out. */
  balanceMl: number;
  urineMl: number;
  /** Some output was a guess. */
  anyEstimated: boolean;
  /** ml by what, for the totals line. */
  byWhat: Partial<Record<IoWhat, number>>;
}

/** One tick as intake / output rows: the I/O chart's own, and the feeding chart's drinks and tube feeds (with the flush). */
export function ioRowsOf(t: FamilyTick): IoRow[] {
  const d: FamilyTickDetails | null | undefined = t.details;
  if (!d) return [];
  const base = { at: t.done_at, by: t.done_by_name, note: t.note };
  if (t.task_kind === 'fluids' && d.io && d.what && typeof d.ml === 'number') {
    return [{ ...base, io: d.io, what: d.what, ml: d.ml, ...(d.estimated ? { estimated: true } : {}), ...(d.urineRoute ? { urineRoute: d.urineRoute } : {}), ...(d.site ? { site: d.site } : {}), ...(d.offered ? { offered: d.offered } : {}) }];
  }
  if (t.task_kind === 'feeding' && typeof d.ml === 'number' && (d.feed === 'drink' || d.feed === 'tube')) {
    const ml = d.ml + (d.feed === 'tube' ? (d.flushMl ?? 0) : 0);
    return [{ ...base, io: 'in', what: d.feed === 'drink' ? 'drink' : 'tube', ml, ...(d.offered ? { offered: d.offered } : {}) }];
  }
  return [];
}

/** The intake and output of the last `hours`, oldest first, with the totals and the balance. */
export function ioChart(ticks: FamilyTick[], now: Date, hours = 24): IoDay {
  const since = now.getTime() - hours * HOUR;
  const rows = ticks.filter(t => Date.parse(t.done_at) >= since && Date.parse(t.done_at) <= now.getTime() + 5 * 60_000)
    .sort((a, b) => Date.parse(a.done_at) - Date.parse(b.done_at))
    .flatMap(ioRowsOf);
  const byWhat: Partial<Record<IoWhat, number>> = {};
  for (const r of rows) byWhat[r.what] = (byWhat[r.what] ?? 0) + r.ml;
  const inMl = rows.filter(r => r.io === 'in').reduce((a, r) => a + r.ml, 0);
  const outMl = rows.filter(r => r.io === 'out').reduce((a, r) => a + r.ml, 0);
  return { rows, inMl, outMl, balanceMl: inMl - outMl, urineMl: byWhat.urine ?? 0, anyEstimated: rows.some(r => r.io === 'out' && r.estimated), byWhat };
}

/** "+350 ml" / "-200 ml". */
export const signedMl = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)} ml`;

// ── Medicines ───────────────────────────────────────────────────────────────

export interface MedicineRow { at: string; taskId: string; title: string; outcome: MedOutcome; by: string; note?: string }

/** The medicine entries of the last `hours`, newest first; an entry with no outcome (made before 21 Dec 2026) was given. */
export function medicineChart(ticks: FamilyTick[], now: Date, titleOf: (taskId: string) => string | undefined = () => undefined, hours = 24): MedicineRow[] {
  const from = now.getTime() - hours * 3_600_000;
  return ticks
    .filter(t => t.task_kind === 'medicine' && Date.parse(t.done_at) >= from && Date.parse(t.done_at) <= now.getTime() + 5 * 60_000)
    .sort((a, b) => Date.parse(b.done_at) - Date.parse(a.done_at))
    .map(t => ({
      at: t.done_at, taskId: t.task_id,
      title: (titleOf(t.task_id) ?? t.task_title ?? 'Medicine').replace(/^Medicine: /, ''),
      outcome: t.details?.med ?? 'given', by: t.done_by_name,
      ...(t.note ? { note: t.note } : {}),
    }));
}
