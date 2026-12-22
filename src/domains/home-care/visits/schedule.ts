/**
 * Expected duties and how they stand. Pure.
 *
 * TIME: everything is in Lagos time (Africa/Lagos = UTC+1 all year, no
 * daylight saving), so a fixed offset is exact. A "day" is a Lagos calendar
 * day and a week runs Monday to Sunday.
 *
 * EXPECTED DUTIES: per team member who has not declined, from the plan's
 * schedule (start → end date, or start + duration weeks; the review date does
 * not end care) and the member's visits a week and visit pattern ("Mon, Wed,
 * Fri mornings", "daily", "weekdays 8am", "twice daily"):
 *   - days named in the pattern give FIXED duties on those days, at the time
 *     named (morning 09:00, afternoon 14:00, evening 18:00, night 20:00, or
 *     a clock time; twice daily 09:00 and 17:00);
 *   - visits a week beyond what the named days give, or no days at all, give
 *     FLEXIBLE duties: so many visits in the week, due by Sunday (a part week
 *     at the start or end is pro-rated);
 *   - care counts from the later of the start date and the day it was
 *     started in the app, and stops when it is completed or withdrawn.
 *
 * MATCHING visits to duties, per member: first a visit on the duty's own
 * day; then a make-up visit on another day of the same week fills the
 * earliest unmet duty of that week; anything left over is an extra visit.
 *
 * STATUS of a duty:
 *   done         a visit with every planned service ticked (or no checklist)
 *   partly_done  a visit with some planned services not ticked
 *   in_progress  the member checked in and has not completed the visit yet
 *   outstanding  due today / this week, no visit yet (late once 2 h past a fixed time)
 *   overdue      its day (or week, for a flexible duty) has passed, no visit
 *   upcoming     later this week or beyond
 * and FLAGGED on top when the visit has a location / time anomaly or a red flag.
 */

import { activeMembers, ownWeeks } from '../fees';
import type { HomeCareEnrolment, TeamMember } from '../types';
import { ANOMALY_FLAGS, type HomeCareDutyEvent, type HomeCareVisit, type VisitFlag } from './visitTypes';

export const LAGOS_OFFSET_MIN = 60;
const DAY = 86_400_000;
const OFF = LAGOS_OFFSET_MIN * 60_000;
/** A fixed duty becomes "late" this long after its time on the day. */
export const LATE_AFTER_MS = 2 * 3_600_000;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ── Lagos calendar ─────────────────────────────────────────────────────────

/** The Lagos calendar day of an instant. */
export function lagosDate(t: Date | number | string): string {
  const ms = typeof t === 'number' ? t : new Date(t).getTime();
  return new Date(ms + OFF).toISOString().slice(0, 10);
}

/** The instant of a Lagos wall-clock time on a Lagos day. */
export function lagosInstant(date: string, time = '00:00'): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh || 0, mm || 0) - OFF);
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY).toISOString().slice(0, 10);
}

/** 0 = Monday … 6 = Sunday. */
export function weekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

export const weekStartOf = (date: string) => addDays(date, -weekday(date));
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function dayLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

// ── Reading the visit pattern ──────────────────────────────────────────────

export interface PatternReading {
  /** Fixed days (0 = Monday), or empty when none are named. */
  days: number[];
  /** Visits on each named day. */
  perDay: number;
  /** HH:MM for each of the day's visits, when a time is named. */
  times: string[];
  timeLabel?: string;
  /** Visits a week that are not tied to a named day. */
  flexiblePerWeek: number;
  /** How the app read it, in words (shown to the coordinator). */
  readAs: string;
}

const DAY_WORDS: [RegExp, number][] = [
  [/\bmon(day)?s?\b/, 0], [/\btue(s|sday)?s?\b/, 1], [/\bwed(nesday)?s?\b/, 2], [/\bthu(r|rs|rsday)?s?\b/, 3],
  [/\bfri(day)?s?\b/, 4], [/\bsat(urday)?s?\b/, 5], [/\bsun(day)?s?\b/, 6],
];
const DAY_TOKEN = '(mon|tue|wed|thu|fri|sat|sun)[a-z]*';

function dayOf(token: string): number {
  return ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(token.slice(0, 3));
}

const pad = (n: number) => String(n).padStart(2, '0');

function clockTimes(t: string): string[] {
  const out: string[] = [];
  for (const m of t.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/g)) {
    let h = Number(m[1]) % 12;
    if (m[3] === 'pm') h += 12;
    out.push(`${pad(h)}:${m[2] ?? '00'}`);
  }
  for (const m of t.matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b(?!\s*(am|pm))/g)) out.push(`${pad(Number(m[1]))}:${m[2]}`);
  return [...new Set(out)].sort();
}

/** Read the free-text visit pattern together with the visits a week. */
export function readPattern(pattern: string | undefined, visitsPerWeek: number | undefined): PatternReading {
  const t = ` ${(pattern ?? '').toLowerCase()} `;
  const perWeek = Number.isFinite(visitsPerWeek) && (visitsPerWeek ?? 0) > 0 ? Math.min(Math.round(visitsPerWeek!), 50) : 0;
  const days = new Set<number>();
  if (/\b(daily|every ?day|7 days|seven days|each day)\b/.test(t)) for (let i = 0; i < 7; i++) days.add(i);
  if (/\b(weekdays?|mon(day)?\s*(-|–|to)\s*fri(day)?)\b/.test(t)) for (let i = 0; i < 5; i++) days.add(i);
  if (/\bweekends?\b/.test(t)) { days.add(5); days.add(6); }
  if (/\b(alternate days|every other day)\b/.test(t)) [0, 2, 4, 6].forEach(d => days.add(d));
  for (const m of t.matchAll(new RegExp(`\\b${DAY_TOKEN}\\s*(?:-|–|to|through)\\s*${DAY_TOKEN}`, 'g'))) {
    const a = dayOf(m[1]);
    const b = dayOf(m[2]);
    if (a >= 0 && b >= 0) for (let i = a; ; i = (i + 1) % 7) { days.add(i); if (i === b) break; }
  }
  for (const [re, d] of DAY_WORDS) if (re.test(t)) days.add(d);

  let perDay = 1;
  if (/\b(twice (a |per )?day|twice daily|2x? ?(a |per )?day|2 times (a |per )?day|bd|bid)\b/.test(t)) perDay = 2;
  if (/\b(three times (a |per )?day|thrice daily|3x? ?(a |per )?day|tds|tid)\b/.test(t)) perDay = 3;
  if (perDay > 1 && days.size === 0) for (let i = 0; i < 7; i++) days.add(i);

  let times = clockTimes(t);
  let timeLabel: string | undefined;
  if (!times.length) {
    if (/\bmornings?\b/.test(t)) { times = ['09:00']; timeLabel = 'morning'; }
    else if (/\bafternoons?\b/.test(t)) { times = ['14:00']; timeLabel = 'afternoon'; }
    else if (/\bevenings?\b/.test(t)) { times = ['18:00']; timeLabel = 'evening'; }
    else if (/\bnights?\b/.test(t)) { times = ['20:00']; timeLabel = 'night'; }
  }
  if (perDay > 1 && times.length < perDay) times = perDay === 2 ? ['09:00', '17:00'] : ['08:00', '14:00', '20:00'];
  else if (times.length > perDay) perDay = Math.min(times.length, 3);

  const sorted = [...days].sort((a, b) => a - b);
  const fixed = sorted.length * perDay;
  const flexiblePerWeek = Math.max(0, perWeek - fixed);
  const when = timeLabel ?? (times.length ? times.join(' and ') : '');
  const parts: string[] = [];
  if (sorted.length) parts.push(`${sorted.length === 7 ? 'every day' : sorted.map(d => DAY_SHORT[d]).join(', ')}${perDay > 1 ? `, ${perDay} visits a day` : ''}${when ? ` (${when})` : ''}`);
  if (flexiblePerWeek) parts.push(`${flexiblePerWeek} visit${flexiblePerWeek === 1 ? '' : 's'} a week on any day${sorted.length ? ' as well' : ''}`);
  return {
    days: sorted,
    perDay,
    times,
    timeLabel,
    flexiblePerWeek,
    readAs: parts.length ? parts.join('; ') : 'no visits scheduled (set visits a week or the days in Team)',
  };
}

// ── The care period ────────────────────────────────────────────────────────

/** First and last Lagos day of care (last is null when open-ended), or null when care has no start yet. */
export function carePeriod(e: Pick<HomeCareEnrolment, 'schedule' | 'status' | 'activatedAt' | 'completedAt' | 'withdrawnAt'>): { start: string; end: string | null } | null {
  if (!e.activatedAt && e.status !== 'active') return null;
  const planned = e.schedule?.startDate && DATE_RE.test(e.schedule.startDate) ? e.schedule.startDate : null;
  const activated = e.activatedAt ? lagosDate(e.activatedAt) : null;
  const start = planned && activated ? (planned > activated ? planned : activated) : planned ?? activated;
  if (!start) return null;
  let end: string | null = null;
  if (e.schedule?.endDate && DATE_RE.test(e.schedule.endDate)) end = e.schedule.endDate;
  else if (Number(e.schedule?.durationWeeks) > 0) end = addDays(planned ?? start, Math.ceil(Number(e.schedule!.durationWeeks)) * 7 - 1);
  const stopped = e.completedAt ?? e.withdrawnAt;
  if (stopped) { const s = lagosDate(stopped); if (!end || s < end) end = s; }
  return { start, end };
}

/** The last day the visit link should work: end (or review) date plus the grace days, within the maximum. */
export function visitLinkDays(e: Pick<HomeCareEnrolment, 'schedule' | 'status' | 'activatedAt' | 'completedAt' | 'withdrawnAt'>, now: Date, graceDays: number, maxDays: number): number {
  const today = lagosDate(now);
  const p = carePeriod(e);
  const last = p?.end ?? (e.schedule?.reviewDate && DATE_RE.test(e.schedule.reviewDate) ? e.schedule.reviewDate : null);
  if (!last) return maxDays;
  return Math.max(1, Math.min(maxDays, daysBetween(today, last) + graceDays));
}

// ── Duties ─────────────────────────────────────────────────────────────────

export type DutyStatus = 'done' | 'partly_done' | 'in_progress' | 'outstanding' | 'overdue' | 'upcoming';

export const DUTY_STATUS_LABEL: Record<DutyStatus, string> = {
  done: 'Done',
  partly_done: 'Partly done',
  in_progress: 'In progress',
  outstanding: 'Outstanding',
  overdue: 'Overdue',
  upcoming: 'Upcoming',
};

export interface DutySlot {
  key: string;
  enrolmentId: string;
  patientId: string;
  memberKey: string;
  memberName: string;
  memberPhone?: string;
  role: TeamMember['role'];
  roleDetail?: string;
  /** Fixed: its Lagos day. Flexible: the last day it may be done (end of week or of care). */
  date: string;
  weekStart: string;
  flexible: boolean;
  /** Fixed duties with a time: that instant; otherwise the end of `date`. */
  dueAt: string;
  timeLabel?: string;
  minutes?: number;
}

export interface DutyRow extends DutySlot {
  status: DutyStatus;
  /** The visit that met it. */
  visit?: HomeCareVisit;
  /** Met by a visit on another day of the week. */
  rescheduled?: boolean;
  /** A fixed duty more than 2 h past its time today. */
  late?: boolean;
  /** Anomalies (location, time) and red flags of the visit. */
  flags: VisitFlag[];
  flagged: boolean;
  urgent: boolean;
  chases: number;
  lastChasedAt?: string;
  commended: boolean;
}

/** Expected duties for one enrolment in [from, to] (Lagos days, inclusive). */
export function expectedDuties(e: HomeCareEnrolment, from: string, to: string): DutySlot[] {
  const period = carePeriod(e);
  if (!period) return [];
  const lo = from > period.start ? from : period.start;
  const hi = period.end && period.end < to ? period.end : to;
  if (lo > hi) return [];
  const out: DutySlot[] = [];
  for (const m of activeMembers(e.team)) {
    const r = readPattern(m.visitPattern, m.visitsPerWeek);
    if (!r.days.length && !r.flexiblePerWeek) continue;
    // A member who works fewer weeks: no duties after their last week (counted from the start of care).
    const own = ownWeeks(m);
    const mEnd = own != null ? addDays(period.start, own * 7 - 1) : null;
    const mHi = mEnd && mEnd < hi ? mEnd : hi;
    if (lo > mHi) continue;
    const base = {
      enrolmentId: e.id, patientId: e.patientId, memberKey: m.id, memberName: m.name || 'Team member', memberPhone: m.phone,
      role: m.role, roleDetail: m.roleDetail, minutes: m.visitMinutes,
    };
    for (let ws = weekStartOf(lo); ws <= hi; ws = addDays(ws, 7)) {
      const we = addDays(ws, 6);
      // Fixed duties on the named days.
      for (const d of r.days) {
        const date = addDays(ws, d);
        if (date < lo || date > mHi) continue;
        for (let k = 0; k < r.perDay; k++) {
          const time = r.times[k];
          out.push({
            ...base, key: `${e.id}:${m.id}:${date}:${k}`, date, weekStart: ws, flexible: false,
            dueAt: (time ? lagosInstant(date, time) : lagosInstant(addDays(date, 1))).toISOString(),
            timeLabel: r.timeLabel ?? time,
          });
        }
      }
      // Flexible duties: so many in the week, pro-rated for a part week of care.
      if (r.flexiblePerWeek) {
        const first = ws < period.start ? period.start : ws;
        const pEnd = mEnd && (!period.end || mEnd < period.end) ? mEnd : period.end;
        const last = pEnd && pEnd < we ? pEnd : we;
        const careDays = daysBetween(first, last) + 1;
        if (careDays <= 0) continue;
        const n = careDays >= 7 ? r.flexiblePerWeek : Math.max(1, Math.round((r.flexiblePerWeek * careDays) / 7));
        // Only weeks that overlap the window asked for.
        if (last < from || first > to) continue;
        for (let k = 0; k < n; k++) {
          out.push({
            ...base, key: `${e.id}:${m.id}:w${ws}:${k}`, date: last, weekStart: ws, flexible: true,
            dueAt: lagosInstant(addDays(last, 1)).toISOString(),
          });
        }
      }
    }
  }
  return out.sort((a, b) => (a.dueAt < b.dueAt ? -1 : a.dueAt > b.dueAt ? 1 : a.memberName.localeCompare(b.memberName)));
}

/** When the member actually arrived, on the server's clock where known. */
export function arrivalTime(v: Pick<HomeCareVisit, 'arrive' | 'clockSkewSeconds' | 'createdAt'>): number {
  const server = v.arrive?.serverAt ? Date.parse(v.arrive.serverAt) : NaN;
  if (Number.isFinite(server)) return server;
  const device = v.arrive?.deviceAt ? Date.parse(v.arrive.deviceAt) : NaN;
  if (Number.isFinite(device)) return device + (Number(v.clockSkewSeconds) || 0) * 1000;
  return Date.parse(v.createdAt);
}

export const visitDay = (v: Pick<HomeCareVisit, 'arrive' | 'clockSkewSeconds' | 'createdAt'>) => lagosDate(arrivalTime(v));

/** Services: planned vs ticked. */
export function serviceCounts(v: Pick<HomeCareVisit, 'services'>): { planned: number; done: number; other: boolean } {
  const items = v.services?.items ?? [];
  return { planned: items.length, done: items.filter(i => i.done).length, other: !!v.services?.other?.trim() };
}

export function visitOutcome(v: HomeCareVisit): 'done' | 'partly_done' | 'in_progress' {
  if (v.status === 'in_progress') return 'in_progress';
  const c = serviceCounts(v);
  return c.planned === 0 || c.done === c.planned ? 'done' : 'partly_done';
}

export const anomaliesOf = (v: Pick<HomeCareVisit, 'flags'> | undefined) => (v?.flags ?? []).filter(f => ANOMALY_FLAGS.includes(f));

export interface DutyBoard {
  rows: DutyRow[];
  /** Visits that met no expected duty. */
  extras: HomeCareVisit[];
}

/**
 * Match visits to expected duties and give each its status. `visits` may be
 * for many enrolments; only those of each slot's enrolment and member count.
 */
export function dutyBoard(slots: DutySlot[], visits: HomeCareVisit[], now: Date, events: HomeCareDutyEvent[] = []): DutyBoard {
  const today = lagosDate(now);
  const used = new Set<string>();
  const match = new Map<string, { visit: HomeCareVisit; rescheduled: boolean }>();
  const byMember = new Map<string, HomeCareVisit[]>();
  for (const v of visits) {
    const k = `${v.enrolmentId}:${v.memberKey}`;
    (byMember.get(k) ?? byMember.set(k, []).get(k)!).push(v);
  }
  for (const list of byMember.values()) list.sort((a, b) => arrivalTime(a) - arrivalTime(b));
  const slotsOf = (k: string) => slots.filter(s => `${s.enrolmentId}:${s.memberKey}` === k).sort((a, b) => (a.dueAt < b.dueAt ? -1 : 1));

  for (const [k, list] of byMember) {
    const mine = slotsOf(k);
    // 1. A visit on a fixed duty's own day.
    for (const s of mine.filter(x => !x.flexible)) {
      const v = list.find(x => !used.has(x.id) && visitDay(x) === s.date);
      if (v) { used.add(v.id); match.set(s.key, { visit: v, rescheduled: false }); }
    }
    // 2. A make-up visit elsewhere in the week: the earliest unmet duty on or
    //    before its day, else a flexible duty, else a later one (done early).
    for (const v of list) {
      if (used.has(v.id)) continue;
      const d = visitDay(v);
      const ws = weekStartOf(d);
      const open = mine.filter(s => s.weekStart === ws && !match.has(s.key));
      const pick = open.find(s => !s.flexible && s.date <= d) ?? open.find(s => s.flexible) ?? open.find(s => !s.flexible);
      if (pick) { used.add(v.id); match.set(pick.key, { visit: v, rescheduled: !pick.flexible }); }
    }
  }

  const chases = new Map<string, HomeCareDutyEvent[]>();
  for (const ev of events) (chases.get(ev.dutyKey) ?? chases.set(ev.dutyKey, []).get(ev.dutyKey)!).push(ev);

  const rows: DutyRow[] = slots.map(s => {
    const m = match.get(s.key);
    const evs = chases.get(s.key) ?? [];
    const ch = evs.filter(x => x.kind === 'chase').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const commended = evs.some(x => x.kind === 'commend') || (!!m && events.some(x => x.kind === 'commend' && x.visitId === m.visit.id));
    let status: DutyStatus;
    let late = false;
    if (m) status = visitOutcome(m.visit);
    else if (s.flexible) status = s.date < today ? 'overdue' : s.weekStart <= today ? 'outstanding' : 'upcoming';
    else if (s.date < today) status = 'overdue';
    else if (s.date > today) status = 'upcoming';
    else {
      status = 'outstanding';
      late = !!s.timeLabel && now.getTime() > Date.parse(s.dueAt) + LATE_AFTER_MS && Date.parse(s.dueAt) < lagosInstant(addDays(s.date, 1)).getTime();
    }
    const flags = m ? [...anomaliesOf(m.visit), ...(m.visit.urgent ? ['red_flag' as const] : [])] : [];
    return {
      ...s, status, late, visit: m?.visit, rescheduled: m?.rescheduled || undefined, flags,
      flagged: flags.length > 0, urgent: !!m?.visit.urgent, chases: ch.length, lastChasedAt: ch[0]?.createdAt, commended,
    };
  });
  const extras = visits.filter(v => !used.has(v.id));
  return { rows, extras };
}

// ── Counts ─────────────────────────────────────────────────────────────────

export interface DutyCounts { done: number; partly: number; inProgress: number; outstanding: number; overdue: number; upcoming: number; flagged: number; urgent: number; total: number }

export function countDuties(rows: DutyRow[]): DutyCounts {
  const c: DutyCounts = { done: 0, partly: 0, inProgress: 0, outstanding: 0, overdue: 0, upcoming: 0, flagged: 0, urgent: 0, total: rows.length };
  for (const r of rows) {
    if (r.status === 'done') c.done++;
    else if (r.status === 'partly_done') c.partly++;
    else if (r.status === 'in_progress') c.inProgress++;
    else if (r.status === 'outstanding') c.outstanding++;
    else if (r.status === 'overdue') c.overdue++;
    else c.upcoming++;
    if (r.flagged) c.flagged++;
    if (r.urgent) c.urgent++;
  }
  return c;
}

/** This week (Monday → Sunday) around `now`, in Lagos days. */
export function thisWeek(now: Date): { from: string; to: string; today: string } {
  const today = lagosDate(now);
  const from = weekStartOf(today);
  return { from, to: addDays(from, 6), today };
}

/** Duties that may be chased: due today and not met, or overdue (within the last `days`). */
export const chaseable = (r: DutyRow) => r.status === 'outstanding' || r.status === 'overdue';
export const commendable = (r: DutyRow) => (r.status === 'done' || r.status === 'partly_done') && !!r.visit;

/** Group rows by member (enrolment + member key), keeping their order. */
export function byMemberKey(rows: DutyRow[]): Map<string, DutyRow[]> {
  const out = new Map<string, DutyRow[]>();
  for (const r of rows) { const k = `${r.enrolmentId}:${r.memberKey}`; (out.get(k) ?? out.set(k, []).get(k)!).push(r); }
  return out;
}
