/**
 * The lab schedule of a home-care plan: when each test is due, which are due
 * to be requested now (LEAD_DAYS before the due date), and the lab request
 * each one makes.
 *
 * A request's id is fixed by the enrolment, the scheduled test and the due
 * date, so two devices making it at the same time make one request, and a
 * request staff cancelled is never made again.
 *
 * Pure: no database, no network. Days are Lagos calendar days.
 */
import type { LabRequest, LabTest } from '../../../types';
import { activeMembers } from '../fees';
import { TEAM_ROLE_LABEL, type HomeCareEnrolment } from '../types';
import { addDays, carePeriod, dayLabel, lagosDate } from '../visits/schedule';
import {
  HOME_CARE_LAB_SOURCE, LEAD_DAYS, STALE_DAYS, labEveryLabel, labTestOf,
  type LabEvery, type LabScheduleItem,
} from './labProtocol';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

let seq = 0;
export function newLabItem(test: string, today: string, now = Date.now()): LabScheduleItem {
  seq += 1;
  return { id: `lab-${now.toString(36)}-${seq}`, test, every: 'once', firstDue: addDays(today, LEAD_DAYS + 1) };
}

function addMonths(date: string, n: number, dayOfMonth: number): string {
  const [y, m] = date.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(dayOfMonth, last));
  return first.toISOString().slice(0, 10);
}

/** The k-th due date (k = 0 is the first). Months keep the first date's day, or the month's last day. */
export function dueOn(firstDue: string, every: LabEvery, k: number): string {
  switch (every) {
    case 'once': return firstDue;
    case 'weekly': return addDays(firstDue, 7 * k);
    case 'every_2_weeks': return addDays(firstDue, 14 * k);
    case 'monthly': return addMonths(firstDue, k, Number(firstDue.slice(8, 10)));
    case 'every_3_months': return addMonths(firstDue, 3 * k, Number(firstDue.slice(8, 10)));
    default: return firstDue;
  }
}

/** The due dates from `from` to `to` (inclusive), oldest first. */
export function dueDatesBetween(item: Pick<LabScheduleItem, 'firstDue' | 'every'>, from: string, to: string): string[] {
  if (!DATE_RE.test(item.firstDue)) return [];
  const out: string[] = [];
  for (let k = 0; k < 2000; k += 1) {
    const d = dueOn(item.firstDue, item.every, k);
    if (d > to) break;
    if (d >= from) out.push(d);
    if (item.every === 'once') break;
  }
  return out;
}

/** The next due date on or after `today`, or null (a one-off already past). */
export function nextDue(item: Pick<LabScheduleItem, 'firstDue' | 'every'>, today: string): string | null {
  return dueDatesBetween(item, today, addDays(today, 400))[0] ?? null;
}

/** The fixed id of the lab request for one due date. */
export const autoRequestId = (enrolmentId: string, itemId: string, due: string) => `hclab-${enrolmentId}-${itemId}-${due.replace(/-/g, '')}`;
export const autoRequestPrefix = (enrolmentId: string) => `hclab-${enrolmentId}-`;

/** Scheduled tests whose test no longer exists in the list are ignored. */
export const scheduleOf = (e: Pick<HomeCareEnrolment, 'plan'>) => (e.plan?.labSchedule ?? []).filter(i => !!labTestOf(i.test) && DATE_RE.test(i.firstDue));

export interface DueRequest { item: LabScheduleItem; due: string; id: string }

/**
 * What should be requested today: for each scheduled test, its latest due
 * date that is at most LEAD_DAYS ahead and at most STALE_DAYS past, within
 * the care period, while care is active. One per test at most.
 */
export function requestsDue(e: Pick<HomeCareEnrolment, 'id' | 'plan' | 'schedule' | 'status' | 'activatedAt' | 'completedAt' | 'withdrawnAt'>, today: string): DueRequest[] {
  if (e.status !== 'active') return [];
  const period = carePeriod(e);
  if (!period) return [];
  const out: DueRequest[] = [];
  for (const item of scheduleOf(e)) {
    const dates = dueDatesBetween(item, addDays(today, -STALE_DAYS), addDays(today, LEAD_DAYS));
    const due = dates[dates.length - 1];
    if (!due) continue;
    if (period.end && due > period.end) continue;
    if (due < period.start) continue;
    out.push({ item, due, id: autoRequestId(e.id, item.id, due) });
  }
  return out;
}

/** Who takes the sample, in words. */
export function collectorName(e: Pick<HomeCareEnrolment, 'team'>, item: Pick<LabScheduleItem, 'collectedBy'>): string {
  if (!item.collectedBy) return 'the lab';
  const m = (e.team ?? []).find(x => x.id === item.collectedBy);
  return m ? `${m.name || 'Team member'} (${TEAM_ROLE_LABEL[m.role] ?? m.role})` : 'the lab';
}

/** Scheduled tests whose collector has left the team. */
export const unassignedLabs = (e: Pick<HomeCareEnrolment, 'plan' | 'team'>) => {
  const ids = new Set(activeMembers(e.team ?? []).map(m => m.id));
  return scheduleOf(e).filter(i => !!i.collectedBy && !ids.has(i.collectedBy));
};

/** "FBC every 2 weeks (from Tue 22 Dec), sample taken by Ada (Nurse)". */
export function labLine(e: Pick<HomeCareEnrolment, 'team'>, item: LabScheduleItem): string {
  const t = labTestOf(item.test);
  const name = t ? t.label : item.test;
  const site = t?.needsSite && item.site?.trim() ? ` of the ${item.site.trim()}` : '';
  const when = item.every === 'once' ? `on ${dayLabel(item.firstDue)}` : `${labEveryLabel(item.every)} (from ${dayLabel(item.firstDue)})`;
  return `${name}${site} ${when}, sample taken by ${collectorName(e, item)}${item.note?.trim() ? `. ${item.note.trim()}` : ''}`;
}

export const labPlanLines = (e: Pick<HomeCareEnrolment, 'plan' | 'team'>) => scheduleOf(e).map(i => labLine(e, i));

export interface RequestPatient { firstName?: string; lastName?: string; hospitalNumber?: string; hospitalId?: string }

/** The lab request for one due date. */
export function buildLabRequest(
  e: Pick<HomeCareEnrolment, 'id' | 'patientId' | 'hospitalId' | 'team' | 'plan'>,
  d: DueRequest,
  patient: RequestPatient | null,
  actor: { id: string; hospitalId?: string },
  now: Date,
): LabRequest & { createdAt: Date; updatedAt: Date } {
  const t = labTestOf(d.item.test)!;
  const site = t.needsSite && d.item.site?.trim() ? d.item.site.trim() : '';
  const tests: LabTest[] = t.lines.map((l, i) => ({
    id: `${d.id}-${i + 1}`, name: l.name, category: t.category, specimen: l.specimen,
    ...(l.unit ? { unit: l.unit } : {}), ...(l.refRange ? { referenceRange: l.refRange } : {}),
    ...(site ? { notes: `Site: ${site}` } : {}),
  }));
  const problems = (e.plan?.problems ?? []).map(p => p.trim()).filter(Boolean).slice(0, 3);
  const info = [
    `Home care plan: ${t.label}${d.item.every === 'once' ? '' : ` ${labEveryLabel(d.item.every)}`}, due ${dayLabel(d.due)}.`,
    `Sample taken by ${collectorName(e, d.item)}.`,
    site && `Wound site: ${site}.`,
    problems.length ? `Problems: ${problems.join('; ')}.` : '',
    d.item.note?.trim(),
  ].filter(Boolean).join(' ');
  const name = patient ? [patient.firstName, patient.lastName].filter(Boolean).join(' ') : '';
  return {
    id: d.id,
    patientId: e.patientId,
    ...(name ? { patientName: name } : {}),
    ...(patient?.hospitalNumber ? { hospitalNumber: patient.hospitalNumber } : {}),
    hospitalId: e.hospitalId || patient?.hospitalId || actor.hospitalId || 'hospital-1',
    tests,
    priority: 'routine',
    clinicalInfo: info,
    status: 'pending',
    requestedBy: actor.id,
    requestedAt: now,
    source: HOME_CARE_LAB_SOURCE,
    createdAt: now,
    updatedAt: now,
  };
}

/** The scheduled tests due between two days (for the week's duties), oldest first. */
export function labsDueBetween(e: Pick<HomeCareEnrolment, 'id' | 'plan' | 'schedule' | 'status' | 'activatedAt' | 'completedAt' | 'withdrawnAt'>, from: string, to: string): DueRequest[] {
  const period = carePeriod(e);
  if (!period) return [];
  return scheduleOf(e)
    .flatMap(item => dueDatesBetween(item, from, to).map(due => ({ item, due, id: autoRequestId(e.id, item.id, due) })))
    .filter(d => d.due >= period.start && (!period.end || d.due <= period.end))
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
}

export const todayInLagos = (now: Date = new Date()) => lagosDate(now);

/** "every 2 weeks", or "once (Tue 22 Dec)". */
export const labEveryText = (i: Pick<LabScheduleItem, 'every' | 'firstDue'>) => (i.every === 'once' ? `once (${dayLabel(i.firstDue)})` : labEveryLabel(i.every));
