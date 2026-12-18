/**
 * The family link's arithmetic: when each task is next due, the next side to
 * turn to, the turning chart, what a day should hold, and the payload check
 * (the same rules as the server). Pure; imports only the types, so the public
 * family page can use it.
 */

import {
  DIAPER_OUTPUTS, FAMILY_LIMITS, TURN_SIDES,
  type FamilyLinkDocument, type FamilyTaskDoc, type FamilyTick, type FamilyTickPayload, type TurnSide,
} from './familyTypes';

const HOUR = 3_600_000;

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

/** Red skin reported in the last `hours` (turning or diaper care). */
export const redSkin = (ticks: FamilyTick[], now: Date, hours = 24) =>
  ticks.filter(t => t.details?.skin === 'red' && Date.parse(t.done_at) >= now.getTime() - hours * HOUR);

// ── The payload, checked as the server checks it ────────────────────────────

const ISO_OK = (s: unknown) => typeof s === 'string' && Number.isFinite(Date.parse(s));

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
    for (const [k, v] of Object.entries(d)) {
      if (v == null) return 'details';
      if (k === 'position' && task.kind === 'reposition' && (TURN_SIDES as readonly string[]).includes(v)) continue;
      if (k === 'skin' && (task.kind === 'reposition' || task.kind === 'continence') && (v === 'ok' || v === 'red')) continue;
      if (k === 'output' && task.kind === 'continence' && (DIAPER_OUTPUTS as readonly string[]).includes(v)) continue;
      return 'details';
    }
  }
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
  details: 'Check the choices for this task.',
  'too large': 'This entry is too long. Shorten the note.',
  'too old': 'This was done more than 2 days ago and cannot be added now. Tell the nurse.',
};
