/**
 * The patient's prescribed medicines, line by line, and which are ACTIVE.
 * Pure: the service and the tab read the tables and pass the rows in.
 *
 * A line (one Medication of a Prescription) is ACTIVE when
 *   - its prescription is not cancelled and not superseded (MDT harmonisation),
 *   - the line itself is not withdrawn (withdrawal.ts), and
 *   - its course has not ended: prescribed + durationDays(duration). A
 *     duration that cannot be read ("as directed", "ongoing") keeps the line
 *     active for CURRENT_WINDOW_DAYS (30), as the MDT's current medicines do;
 *     a stat dose (no readable duration) for one day.
 * Everything else is history: withdrawn, completed (course ended), or
 * stopped with its prescription (cancelled / superseded).
 */
import type { Medication, Prescription } from '../../types';
import { CURRENT_WINDOW_DAYS } from '../mdt/currentMeds';
import { durationDays, frequencyCode } from '../mdt/medParse';

export const DAY_MS = 86_400_000;

export type LineState = 'active' | 'withdrawn' | 'completed' | 'superseded' | 'cancelled' | 'not_started';

export interface RxLine {
  /** prescriptionId|medicationId (or prescriptionId|name:<name> for a line without an id). */
  key: string;
  prescription: Prescription;
  med: Medication;
  state: LineState;
  startedAt: Date;
  /** When the course ends (or ended). */
  courseEndsAt: Date;
  /** The duration could not be read: the course end is the 30-day window (1 day for stat). */
  courseAssumed: boolean;
  /** When the line stopped (withdrawn / superseded / course end / cancelled), for history. */
  endedAt?: Date;
  /** Whole days left in the course (active lines only). */
  daysLeft?: number;
  /** "Once only" dose: charted on the day it was prescribed only. */
  stat: boolean;
  /** Given when needed: no scheduled times. */
  prn: boolean;
  /** On hold after a reaction (still active until a doctor resumes or withdraws it): no doses due. */
  held: boolean;
}

const toDate = (v: unknown): Date | null => {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(v as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const normName = (s?: string) => (s || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** The key of a prescription line. */
export const lineKeyOf = (prescriptionId: string, med: Pick<Medication, 'id' | 'name'>) =>
  med.id ? `${prescriptionId}|${med.id}` : `${prescriptionId}|name:${normName(med.name)}`;

/** The name-based key, for chart rows made before rows carried the line id. */
export const nameKeyOf = (prescriptionId: string, name?: string) => `${prescriptionId}|name:${normName(name)}`;

export const isStat = (frequency?: string) => frequencyCode(frequency) === 'stat';
export const isPrn = (frequency?: string) => frequencyCode(frequency) === 'prn';

/** When a line's course ends: prescribed + duration; 30 days when unreadable (1 day for a stat dose). */
export function courseEnd(prescribedAt: Date, med: Pick<Medication, 'duration' | 'frequency'>): { at: Date; assumed: boolean } {
  const days = durationDays(med.duration);
  if (days != null && days > 0) return { at: new Date(prescribedAt.getTime() + days * DAY_MS), assumed: false };
  const window = isStat(med.frequency) ? 1 : CURRENT_WINDOW_DAYS;
  return { at: new Date(prescribedAt.getTime() + window * DAY_MS), assumed: true };
}

/** One line's state on `now`. */
export function lineOf(p: Prescription, med: Medication, now: Date): RxLine {
  const startedAt = toDate(p.prescribedAt) ?? new Date(0);
  const end = courseEnd(startedAt, med);
  const base = {
    key: lineKeyOf(p.id, med), prescription: p, med, startedAt, courseEndsAt: end.at, courseAssumed: end.assumed,
    stat: isStat(med.frequency), prn: isPrn(med.frequency), held: !!med.heldAt && !med.withdrawnAt,
  };
  const withdrawnAt = toDate(med.withdrawnAt);
  if (withdrawnAt) return { ...base, state: 'withdrawn', endedAt: withdrawnAt };
  // Marked completed by a doctor (before the planned end).
  const completedAt = toDate(med.completedAt);
  if (completedAt && completedAt.getTime() <= end.at.getTime()) return { ...base, state: 'completed', endedAt: completedAt };
  const supersededAt = toDate(p.supersededAt);
  if (supersededAt) return { ...base, state: 'superseded', endedAt: supersededAt };
  if (p.status === 'cancelled') return { ...base, state: 'cancelled', endedAt: toDate((p as { updatedAt?: unknown }).updatedAt) ?? startedAt };
  // Prescribed more than a day in the future (a clock error): not yet running.
  if (startedAt.getTime() > now.getTime() + DAY_MS) return { ...base, state: 'not_started' };
  if (end.at.getTime() <= now.getTime()) return { ...base, state: 'completed', endedAt: end.at };
  return { ...base, state: 'active', daysLeft: Math.max(0, Math.ceil((end.at.getTime() - now.getTime()) / DAY_MS)) };
}

export interface PatientLines {
  /** Running now, newest prescription first. */
  active: RxLine[];
  /** Course ended. */
  completed: RxLine[];
  withdrawn: RxLine[];
  /** Stopped with their prescription (cancelled, or replaced by an MDT harmonised prescription). */
  stopped: RxLine[];
  all: RxLine[];
}

/** Every prescription line of a patient, sorted into active and history. */
export function patientLines(prescriptions: Prescription[] = [], now: Date = new Date()): PatientLines {
  const all = prescriptions.flatMap(p => (p.medications ?? []).filter(m => m && (m.name || m.genericName)).map(m => lineOf(p, m, now)))
    .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime() || a.med.name.localeCompare(b.med.name));
  return {
    active: all.filter(l => l.state === 'active'),
    completed: all.filter(l => l.state === 'completed'),
    withdrawn: all.filter(l => l.state === 'withdrawn'),
    stopped: all.filter(l => l.state === 'superseded' || l.state === 'cancelled'),
    all,
  };
}

/** "Ceftriaxone 1g intravenous 12 hourly". */
export const lineText = (m: Pick<Medication, 'name' | 'dosage' | 'route' | 'frequency'>) =>
  [m.name, m.dosage, m.route, m.frequency].filter(Boolean).join(' ');
