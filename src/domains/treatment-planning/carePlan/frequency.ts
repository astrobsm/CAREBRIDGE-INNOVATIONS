/**
 * How often a plan line is done, and what is due (owner decision 19 Dec
 * 2026: "show due items"). Worked out from the line's frequency and its first
 * day; staff tick a line done on the plan page. Reminders still come only from
 * the plan's session schedule.
 *
 * Several-times-a-day lines are due every day with a count ("2 of 6 today")
 * and never show as overdue from earlier days (a missed 4-hourly check is for
 * the chart, not this list). Day-or-longer lines show overdue when their last
 * due day before today was not ticked.
 */

export const PLAN_EVERY = [
  { id: 'once', label: 'Once' },
  { id: 'every_2h', label: 'Every 2 hours', perDay: 12 },
  { id: 'every_3h', label: 'Every 3 hours', perDay: 8 },
  { id: 'every_4h', label: 'Every 4 hours', perDay: 6 },
  { id: 'every_6h', label: 'Every 6 hours', perDay: 4 },
  { id: 'every_8h', label: 'Every 8 hours', perDay: 3 },
  { id: 'every_shift', label: 'Every shift', perDay: 3 },
  { id: 'three_daily', label: '3 times a day', perDay: 3 },
  { id: 'twice_daily', label: 'Twice a day', perDay: 2 },
  { id: 'daily', label: 'Daily', step: 1 },
  { id: 'alternate_days', label: 'Alternate days', step: 2 },
  { id: 'twice_weekly', label: 'Twice weekly', week: [0, 3] },
  { id: 'weekly', label: 'Weekly', step: 7 },
  { id: 'every_2_weeks', label: 'Every 2 weeks', step: 14 },
  { id: 'monthly', label: 'Every 4 weeks', step: 28 },
  { id: 'when_needed', label: 'When needed' },
  { id: 'as_directed', label: 'As directed (see note)' },
] as const;

export type PlanEvery = (typeof PLAN_EVERY)[number]['id'];
type EveryDef = { id: PlanEvery; label: string; perDay?: number; step?: number; week?: readonly number[] };
const DEF = new Map<string, EveryDef>(PLAN_EVERY.map(e => [e.id, e as EveryDef]));

export const everyLabel = (e: string): string => DEF.get(e)?.label ?? e;
export const isPlanEvery = (e: unknown): e is PlanEvery => typeof e === 'string' && DEF.has(e);

/** Local calendar day, YYYY-MM-DD (the clinic's day, not UTC). */
export function dayOf(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Whole days from a to b (YYYY-MM-DD), counted on the calendar. */
export function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** How many times a line is due on a due day (1 for day-or-longer lines). */
export const timesPerDay = (every: string): number => DEF.get(every)?.perDay ?? 1;

/** Is `day` a due day for a line starting on `from`? */
export function isDueOn(every: string, from: string, day: string): boolean {
  const def = DEF.get(every);
  if (!def) return false;
  const n = daysBetween(from, day);
  if (n < 0) return false;
  if (def.id === 'once') return n === 0;
  if (def.perDay) return true;
  if (def.step) return n % def.step === 0;
  if (def.week) return def.week.includes(n % 7);
  return false;
}

/** The last due day strictly before `day`, looking back at most 60 days; null when none. */
export function lastDueBefore(every: string, from: string, day: string): string | null {
  for (let i = 1; i <= 60; i++) {
    const d = addDays(day, -i);
    if (daysBetween(from, d) < 0) return null;
    if (isDueOn(every, from, d)) return d;
  }
  return null;
}

/** The next due day on or after `day`, looking ahead at most 60 days; null when none. */
export function nextDueFrom(every: string, from: string, day: string): string | null {
  for (let i = 0; i <= 60; i++) {
    const d = addDays(day, i);
    if (isDueOn(every, from, d)) return d;
  }
  return null;
}

export type DueState =
  | { kind: 'not_scheduled' }
  | { kind: 'due_today'; done: number; target: number }
  | { kind: 'done_today'; done: number; target: number }
  | { kind: 'overdue'; since: string }
  | { kind: 'upcoming'; next: string }
  | { kind: 'finished' };

/**
 * What a line needs today. `doneOn(day)` counts the ticks for that day.
 * Overdue comes first: a day-or-longer line whose last due day was not ticked.
 */
export function dueState(every: string, from: string, today: string, doneOn: (day: string) => number): DueState {
  const def = DEF.get(every);
  if (!def || def.id === 'when_needed' || def.id === 'as_directed') return { kind: 'not_scheduled' };
  const target = timesPerDay(every);
  if (!def.perDay) {
    const last = lastDueBefore(every, from, today);
    // A day-or-longer line is overdue only until the next due day comes round (that day is then simply due).
    if (last && doneOn(last) === 0 && !isDueOn(every, from, today)) return { kind: 'overdue', since: last };
  }
  if (isDueOn(every, from, today)) {
    const done = doneOn(today);
    return done >= target ? { kind: 'done_today', done, target } : { kind: 'due_today', done, target };
  }
  const next = nextDueFrom(every, from, today);
  if (next) return { kind: 'upcoming', next };
  return { kind: 'finished' };
}

/**
 * Best-effort reading of a free-text frequency ("Twice weekly (daily if fluid
 * shifts expected)", "Weekly while an inpatient") into a PlanEvery; anything
 * else is "as directed", and the caller keeps the text as the note.
 */
export function everyFromText(text: string): PlanEvery {
  const t = text.toLowerCase();
  if (/^twice weekly/.test(t)) return 'twice_weekly';
  if (/^weekly/.test(t)) return 'weekly';
  if (/^daily/.test(t)) return 'daily';
  if (/^twice (a )?day/.test(t)) return 'twice_daily';
  if (/^every 4 hours?/.test(t)) return 'every_4h';
  if (/^once/.test(t)) return 'once';
  return 'as_directed';
}
