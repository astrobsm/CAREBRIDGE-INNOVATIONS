/**
 * The owner's day on the Today screen: one chronological agenda (timetable
 * sessions, diary appointments and online bookings) and one task list
 * (everything due today or overdue, from the stores that already exist).
 *
 * Pure: no database or DOM. It builds on the diary's own helpers
 * (appointments/timetable.ts: mergeDiaryEntries, isAwaitingConfirmation,
 * findNeedsRescheduling), the ward-round helpers (ward-rounds/timetableRounds)
 * and the surgical recall selector (surgery/journey/recall), so a visit is
 * counted the same way here as in the diary.
 */

import type {
  Appointment, AppointmentReminder, PublicClinicBooking, Surgery, TreatmentSession, WardRound,
} from '../../types';
import type { ClinicalPlanItem, ClinicalProblem, ProblemProgressEntry, StructuredClerking } from '../clinical/clerking/records';
import type { NPWTSession } from '../npwt/types';
import { isNurseClerking, NURSE_LABEL, openReturn } from '../clinical/clerking/nurseClerking';
import { WEEKLY_SESSIONS, type WeeklySession } from '../../data/clinicLocations';
import {
  addDaysToKey, dateFromDayKey, dayKeyOf, hospitalMatchesSession, weekdayOfKey, isAwaitingConfirmation, mergeDiaryEntries,
  type DayKey,
} from '../appointments/timetable';
import {
  admittedPatientsAt, findExistingRound, findSessionHospital, timetableRoundId,
  type AdmissionLike, type HospitalLike,
} from '../ward-rounds/timetableRounds';
import { reminderStillDue } from '../../services/appointmentReminderRules';
import type { RecallEntry } from '../surgery/journey/recall';
import { mdtTodayTasks } from '../mdt/summary';
import type { MdtEntry } from '../mdt/records';
import { riskTodayTasks, type ScheduleAdmission, type ScheduleSurgery } from '../riskScores/riskAssessments';
import { adverseEventTasks } from '../riskScores/adverseEvents';
import type { AdverseEvent } from '../riskScores/records';
import type { CalculatorResult } from '../../types';

const pad = (n: number) => String(n).padStart(2, '0');

/** "HH:mm" of a Date in local time, or '' when it carries no time (local midnight). */
export function clockOf(value: Date | string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  if (d.getHours() === 0 && d.getMinutes() === 0) return '';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------------------------------------------------------------------------
// Timetable sessions for a day
// ---------------------------------------------------------------------------

/** Active timetable sessions (clinics, ward rounds, theatre lists) on a day, earliest first. */
export function sessionsOnDay(day: DayKey, sessions: WeeklySession[] = WEEKLY_SESSIONS): WeeklySession[] {
  const wd = weekdayOfKey(day);
  return sessions
    .filter(s => s.isActive && s.dayOfWeek === wd)
    .slice()
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

// ---------------------------------------------------------------------------
// The agenda
// ---------------------------------------------------------------------------

const DEAD_APPOINTMENT = new Set(['cancelled', 'rescheduled']);
const DEAD_BOOKING = new Set(['cancelled', 'rescheduled']);
const THEATRE_LIVE = new Set(['incomplete_preparation', 'ready_for_preanaesthetic_review', 'scheduled', 'in-progress', 'completed']);

type AppointmentInput = Pick<Appointment, 'id' | 'patientId' | 'hospitalId' | 'appointmentDate' | 'appointmentTime' | 'status'>
  & Partial<Pick<Appointment, 'patientWhatsApp' | 'patientPhone' | 'notes' | 'reasonForVisit' | 'location' | 'type' | 'duration'>>;
type SurgeryInput = Pick<Surgery, 'id' | 'patientId' | 'hospitalId' | 'procedureName' | 'scheduledDate' | 'status'>;
type RoundInput = Pick<WardRound, 'id' | 'hospitalId' | 'roundDate' | 'status'> & { patients?: unknown[] };

export type AgendaItem<A extends AppointmentInput = AppointmentInput, S extends SurgeryInput = SurgeryInput> =
  | { kind: 'clinic'; key: string; time: string; endTime: string; session: WeeklySession; booked: number }
  | {
      kind: 'ward_round'; key: string; time: string; endTime: string; session: WeeklySession;
      hospitalId?: string; admitted: number; round?: RoundInput;
    }
  | { kind: 'theatre'; key: string; time: string; endTime: string; session: WeeklySession; surgeries: S[] }
  | { kind: 'surgery'; key: string; time: string; surgery: S }
  | { kind: 'appointment'; key: string; time: string; appointment: A }
  | { kind: 'online'; key: string; time: string; booking: PublicClinicBooking; awaiting: boolean };

export interface AgendaInput<A extends AppointmentInput, S extends SurgeryInput> {
  day: DayKey;
  /** The real today, for "awaiting confirmation" (defaults to `day`). */
  today?: DayKey;
  appointments: A[];
  bookings: PublicClinicBooking[];
  surgeries: S[];
  hospitals: HospitalLike[];
  admissions: AdmissionLike[];
  wardRounds: RoundInput[];
  sessions?: WeeklySession[];
}

const SESSION_KINDS = new Set(['clinic', 'ward_round', 'theatre']);

/** The hospital name of a diary appointment (its hospital record, else its location). */
function appointmentHospitalName(a: AppointmentInput, byId: Map<string, HospitalLike>): string | undefined {
  return byId.get(a.hospitalId)?.name || a.location?.hospitalName;
}

/**
 * Everything on a day in time order: timetable sessions (clinics with their
 * booked count, ward rounds with the admitted count, theatre lists with the
 * operations on them), diary appointments and online bookings not already
 * entered in the diary. At the same time a session comes before the patients
 * in it; untimed items go last.
 */
export function buildAgenda<A extends AppointmentInput, S extends SurgeryInput>(input: AgendaInput<A, S>): AgendaItem<A, S>[] {
  const { day } = input;
  const today = input.today ?? day;
  const sessions = sessionsOnDay(day, input.sessions);
  const hospitalsById = new Map(input.hospitals.map(h => [h.id, h]));

  // The diary's own merge, against every appointment (a booking entered as an
  // appointment that was later cancelled must not come back as a booking).
  const entries = mergeDiaryEntries(input.appointments, input.bookings).filter(e => e.date === day);
  const appointments = entries.flatMap(e => (e.kind === 'appointment' && !DEAD_APPOINTMENT.has(String(e.appointment.status)) ? [e.appointment] : []));
  const bookings = entries.flatMap(e => (e.kind === 'online' && !DEAD_BOOKING.has(e.booking.status) ? [e.booking] : []));

  const surgeries = input.surgeries.filter(s => THEATRE_LIVE.has(s.status) && dayKeyOf(s.scheduledDate as Date | string) === day);
  const claimed = new Set<string>();

  const items: AgendaItem<A, S>[] = [];
  for (const s of sessions) {
    const key = `${s.id}@${day}`;
    if (s.type === 'clinic') {
      const booked =
        appointments.filter(a => {
          if (a.location?.type && a.location.type !== 'hospital') return false;
          return hospitalMatchesSession(appointmentHospitalName(a, hospitalsById), s);
        }).length +
        bookings.filter(b => b.hospitalCode === s.hospitalCode || hospitalMatchesSession(b.hospitalName, s)).length;
      items.push({ kind: 'clinic', key, time: s.startTime, endTime: s.endTime, session: s, booked });
    } else if (s.type === 'ward_round') {
      const hospital = findSessionHospital(input.hospitals, s);
      const admitted = hospital ? admittedPatientsAt(hospital.id, input.admissions, []).length : 0;
      const round = hospital
        ? findExistingRound(input.wardRounds, { id: timetableRoundId(s.hospitalCode, day), hospitalId: hospital.id, date: day })
        : undefined;
      items.push({ kind: 'ward_round', key, time: s.startTime, endTime: s.endTime, session: s, hospitalId: hospital?.id, admitted, round });
    } else {
      const onList = surgeries.filter(op => !claimed.has(op.id) && hospitalMatchesSession(hospitalsById.get(op.hospitalId)?.name, s));
      onList.forEach(op => claimed.add(op.id));
      items.push({ kind: 'theatre', key, time: s.startTime, endTime: s.endTime, session: s, surgeries: onList });
    }
  }
  for (const op of surgeries) {
    if (claimed.has(op.id)) continue;
    items.push({ kind: 'surgery', key: `surgery:${op.id}`, time: clockOf(op.scheduledDate as Date), surgery: op });
  }
  for (const a of appointments) {
    items.push({ kind: 'appointment', key: `apt:${a.id}`, time: (a.appointmentTime || '').slice(0, 5), appointment: a });
  }
  for (const b of bookings) {
    items.push({ kind: 'online', key: `online:${b.id}`, time: (b.timeSlot || '').slice(0, 5), booking: b, awaiting: isAwaitingConfirmation(b, today) });
  }

  const rank = (i: AgendaItem<A, S>) => (SESSION_KINDS.has(i.kind) ? 0 : 1);
  return items.sort((x, y) => {
    if (!x.time !== !y.time) return x.time ? -1 : 1;
    return x.time.localeCompare(y.time) || rank(x) - rank(y);
  });
}

export interface AgendaCounts {
  appointments: number;
  onlineAwaiting: number;
  wardRounds: number;
  operations: number;
}

/** Header counts. Appointments include online bookings (each visit once). */
export function agendaCounts(items: AgendaItem[]): AgendaCounts {
  let appointments = 0, onlineAwaiting = 0, wardRounds = 0, operations = 0;
  for (const i of items) {
    if (i.kind === 'appointment') appointments++;
    else if (i.kind === 'online') { appointments++; if (i.awaiting) onlineAwaiting++; }
    else if (i.kind === 'ward_round') wardRounds++;
    else if (i.kind === 'theatre') operations += i.surgeries.length;
    else if (i.kind === 'surgery') operations++;
  }
  return { appointments, onlineAwaiting, wardRounds, operations };
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export type TaskSource =
  | 'plan_item' | 'clerking_review' | 'clerking_returned' | 'whatsapp_reminder' | 'reschedule' | 'online_confirm'
  | 'post_op_follow_up' | 'treatment_session' | 'npwt_change' | 'complication_flag' | 'follow_up_due'
  | 'mdt_recommendations' | 'mdt_harmonisation'
  | 'risk_reassessment' | 'adverse_event'
  | 'ward_round_due' | 'ward_round_shared'
  | 'medication_overdue' | 'medication_review' | 'fluid_alert' | 'staged_care'
  | 'admission_plan_review';

export type TaskDone =
  | { kind: 'plan_item'; id: string }
  | { kind: 'whatsapp_reminder'; id: string; appointmentId: string };

export interface TodayTask {
  key: string;
  source: TaskSource;
  /** What to do. */
  title: string;
  patientId?: string;
  /** Name for rows without a registered patient (online bookings, recall entries). */
  patientName?: string;
  /** Why it is due. */
  why: string;
  dueDay: DayKey;
  href: string;
  /** Set only where the record already has a done action. */
  done?: TaskDone;
  /** Overdue although due today (the daily ward round after 2 pm). */
  overdue?: boolean;
  /** The daily ward round: which admission, for "Share link". */
  wardRound?: { admissionId: string; hospitalId?: string };
}

export type TaskGroup = 'overdue' | 'today' | 'later';

/** Overdue (due before today), today, or later. */
export function classifyDue(dueDay: DayKey, today: DayKey): TaskGroup {
  return dueDay < today ? 'overdue' : dueDay === today ? 'today' : 'later';
}

/** Whole days between a due day and today (0 when due today or later). */
export function daysOverdue(dueDay: DayKey, today: DayKey): number {
  return Math.max(0, Math.round((dateFromDayKey(today).getTime() - dateFromDayKey(dueDay).getTime()) / 86_400_000));
}

const patientHref = (patientId: string, tab?: string) =>
  `/patients/${encodeURIComponent(patientId)}${tab ? `?tab=${tab}` : ''}`;

const OPEN_PLAN = new Set(['pending', 'in_progress']);
const CLOSED_PROBLEM = new Set(['resolved', 'ruled_out', 'withdrawn']);
const LIVE_SESSION = new Set(['scheduled', 'in_progress']);
const POST_OP_RECALL = new Set<RecallEntry['kind']>(['template_recall', 'next_due', 'awaiting_booking']);

type EncounterInput = {
  id: string; patientId: string; updatedAt?: Date | string;
  clerking?: Pick<StructuredClerking, 'status' | 'kind' | 'submittedAt' | 'createdByName'> & Partial<Pick<StructuredClerking, 'createdByRole' | 'review'>>;
};

export interface TaskInput {
  /** The real today. */
  today: DayKey;
  /** Include tasks due up to and including this day (defaults to today). */
  horizon?: DayKey;
  planItems?: Pick<ClinicalPlanItem, 'id' | 'patientId' | 'kind' | 'text' | 'status' | 'problemId' | 'createdAt' | 'reason'>[];
  problems?: Pick<ClinicalProblem, 'id' | 'status' | 'label'>[];
  /**
   * For someone who may sign: clerkings awaiting review (the "Awaiting your
   * review" list). For an author who cannot sign: their own clerkings
   * returned with comments.
   */
  encounters?: EncounterInput[];
  reminders?: Pick<AppointmentReminder, 'id' | 'appointmentId' | 'patientId' | 'channel' | 'status' | 'scheduledFor'>[];
  appointments?: (Pick<Appointment, 'id' | 'patientId' | 'appointmentTime' | 'status'> & { appointmentDate: Date | string })[];
  /** findNeedsRescheduling(...).length */
  needsRescheduling?: number;
  /** Online bookings today or later not yet confirmed with the patient (the diary's count). */
  onlineAwaiting?: number;
  /** selectRecallList(...) */
  recall?: RecallEntry[];
  treatmentSessions?: Pick<TreatmentSession, 'id' | 'treatmentPlanId' | 'patientId' | 'title' | 'category' | 'status' | 'scheduledAt'>[];
  npwtSessions?: Pick<NPWTSession, 'id' | 'patientId' | 'woundLocation' | 'sessionDate' | 'nextChangeDate'>[];
  /** The daily ward round and shared ward-round reviews (ward-share/wardRoundDue.ts), already built. */
  wardRoundTasks?: TodayTask[];
  /** Progress entries: red-flag complications from a signed follow-up's complication screen. */
  complications?: ComplicationEntryInput[];
  /** Signed follow-ups with a next review date (FollowUpData.nextReview). */
  followUps?: FollowUpInput[];
  /** MDT entries (doctors only): recommendations to action, medicines awaiting approval. */
  mdtEntries?: MdtEntry[];
  /** Risk assessments (calculatorResults) and admissions: Braden / Caprini reassessments due for inpatients. */
  riskAssessments?: CalculatorResult[];
  riskAdmissions?: ScheduleAdmission[];
  riskSurgeries?: ScheduleSurgery[];
  /** Age in years, for the age limits (no Caprini under 16, no Braden under 8). */
  ageOf?: (patientId: string) => number | null | undefined;
  /** Adverse events (doctors): severe reactions awaiting confirmation. */
  adverseEvents?: AdverseEvent[];
  /**
   * Medicines (src/domains/medications/tasks.ts), already built: doses more than an hour
   * late for admitted patients, and (doctors) medicines held for senior review after a reaction.
   */
  medicationTasks?: TodayTask[];
  /** Fluid chart alerts for admitted patients (fluids/summary.ts fluidAlertTasks), already built. */
  fluidTasks?: TodayTask[];
  /** Staged care (doctors): "Ready for definitive surgery?" and stage reviews due (stagedCare/pathwayEngine.ts), already built. */
  stagedCareTasks?: TodayTask[];
  /** Admission plans awaiting the admitting doctor's review (admissions/plan/admissionPlan.ts admissionReviewTasks), already built. */
  admissionPlanTasks?: TodayTask[];
}

type ComplicationEntryInput = Pick<ProblemProgressEntry, 'id' | 'patientId' | 'problemId' | 'at' | 'kind' | 'complication'>;
type FollowUpInput = {
  id: string; patientId: string; createdAt?: Date | string;
  clerking?: { kind?: string; status?: string; signedAt?: string; data?: unknown };
};

/**
 * Red-flag complications (urgent / emergency from the complication screen,
 * or a new severe one) recorded today or yesterday, on problems still open.
 */
export function recentComplicationFlags<E extends ComplicationEntryInput>(
  entries: E[], problems: Pick<ClinicalProblem, 'id' | 'status'>[], today: DayKey,
): E[] {
  const closed = new Set(problems.filter(p => CLOSED_PROBLEM.has(p.status)).map(p => p.id));
  const from = addDaysToKey(today, -1);
  return entries.filter(e => {
    if (e.kind !== 'complication' || !(e.complication?.redFlag || e.complication?.severity === 'severe')) return false;
    const day = dayKeyOf(e.at);
    return !!day && day >= from && day <= today && !(e.problemId && closed.has(e.problemId));
  });
}

const DEAD_VISIT = new Set(['cancelled', 'rescheduled', 'no_show', 'no-show']);

const shortDay = (key: DayKey) => {
  return dateFromDayKey(key).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

/**
 * Every task due on or before `horizon`, from the existing stores, earliest
 * due first. Group them with classifyDue.
 */
export function gatherTasks(input: TaskInput): TodayTask[] {
  const { today } = input;
  const horizon = input.horizon ?? today;
  const out: TodayTask[] = [];
  const push = (t: TodayTask) => { if (t.dueDay <= horizon) out.push(t); };

  // Accepted investigations / treatments still open, for problems still active.
  const problems = new Map((input.problems ?? []).map(p => [p.id, p]));
  for (const i of input.planItems ?? []) {
    if (!OPEN_PLAN.has(i.status)) continue;
    const problem = i.problemId ? problems.get(i.problemId) : undefined;
    if (problem && CLOSED_PROBLEM.has(problem.status)) continue;
    const day = dayKeyOf(i.createdAt);
    if (!day) continue;
    const investigation = i.kind === 'investigation';
    push({
      key: `plan:${i.id}`, source: 'plan_item', title: i.text, patientId: i.patientId,
      why: `${investigation ? 'Investigation awaiting result' : i.status === 'in_progress' ? 'Treatment in progress' : 'Treatment pending'}${problem ? ` · ${problem.label}` : ''} · since ${shortDay(day)}`,
      dueDay: day, href: patientHref(i.patientId, 'visits'), done: { kind: 'plan_item', id: i.id },
    });
  }

  // Clerkings submitted for review and not yet signed.
  // A nurse's clerking says so: the doctor approves the clerking and its plan.
  for (const e of input.encounters ?? []) {
    const c = e.clerking;
    const kind = c?.kind === 'follow_up' ? 'follow-up' : 'initial clerking';
    const returned = c?.status === 'draft' ? openReturn(c) : null;
    if (returned) {
      const day = dayKeyOf(returned.at);
      if (!day) continue;
      push({
        key: `clerking-returned:${e.id}`, source: 'clerking_returned',
        title: `Returned to you: ${isNurseClerking(c) ? `${NURSE_LABEL} (${kind})` : kind}`,
        patientId: e.patientId, why: `${returned.byName || 'The doctor'}: ${returned.comment.slice(0, 120)} · ${shortDay(day)}`,
        dueDay: day, href: patientHref(e.patientId, 'visits'),
      });
      continue;
    }
    if (c?.status !== 'pending_review') continue;
    const day = dayKeyOf(c.submittedAt || e.updatedAt || null);
    if (!day) continue;
    const nurse = isNurseClerking(c);
    push({
      key: `clerking:${e.id}`, source: 'clerking_review',
      title: nurse ? `Approve ${NURSE_LABEL.toLowerCase()} (${kind}) and plan` : `Review & sign ${kind}`,
      patientId: e.patientId,
      why: nurse
        ? `${NURSE_LABEL} by ${c.createdByName || 'a nurse'} · sent for approval ${shortDay(day)} · nothing is actioned until you approve`
        : `Submitted by ${c.createdByName || 'a colleague'} · ${shortDay(day)}`,
      dueDay: day, href: patientHref(e.patientId, 'visits'),
    });
  }

  // WhatsApp reminders the app cannot send by itself: one row per visit.
  const appts = new Map((input.appointments ?? []).map(a => [a.id, a]));
  const latest = new Map<string, NonNullable<TaskInput['reminders']>[number]>();
  for (const r of input.reminders ?? []) {
    if (r.channel !== 'whatsapp' || r.status !== 'pending') continue;
    const at = new Date(r.scheduledFor);
    const day = dayKeyOf(at);
    if (!day || day > horizon) continue;
    if (!reminderStillDue(at, appts.get(r.appointmentId) as Appointment | undefined)) continue;
    const prev = latest.get(r.appointmentId);
    if (!prev || new Date(prev.scheduledFor).getTime() < at.getTime()) latest.set(r.appointmentId, r);
  }
  for (const r of latest.values()) {
    const a = appts.get(r.appointmentId)!;
    const visit = dayKeyOf(a.appointmentDate);
    push({
      key: `reminder:${r.appointmentId}`, source: 'whatsapp_reminder', title: 'Send WhatsApp reminder',
      patientId: r.patientId || a.patientId,
      why: `Visit ${visit === today ? 'today' : visit ? shortDay(visit) : ''}${a.appointmentTime ? ` at ${a.appointmentTime}` : ''}`,
      dueDay: dayKeyOf(new Date(r.scheduledFor))!, href: `/appointments?view=${encodeURIComponent(r.appointmentId)}`,
      done: { kind: 'whatsapp_reminder', id: r.id, appointmentId: r.appointmentId },
    });
  }

  if (input.needsRescheduling) {
    const n = input.needsRescheduling;
    push({
      key: 'reschedule', source: 'reschedule', title: `${n} visit${n === 1 ? ' needs' : 's need'} rescheduling`,
      why: 'Still on a Thursday at a clinic that moved to Tuesday', dueDay: today, href: '/appointments',
    });
  }
  if (input.onlineAwaiting) {
    const n = input.onlineAwaiting;
    push({
      key: 'online-confirm', source: 'online_confirm', title: `Confirm ${n} online booking${n === 1 ? '' : 's'}`,
      why: 'Booked on the public page, not yet confirmed with the patient', dueDay: today, href: '/appointments?filter=online',
    });
  }

  // Post-operative follow-up from the operation's follow-up plan.
  for (const e of input.recall ?? []) {
    if (!POST_OP_RECALL.has(e.kind)) continue;
    const day = e.dueDate || today; // untimed recall: needs a date set now
    push({
      key: `recall:${e.id}`, source: 'post_op_follow_up', title: e.title || 'Post-op review',
      patientId: e.patientId, patientName: e.patientName,
      why: `${e.kind === 'template_recall' ? 'Post-op visit to confirm' : e.kind === 'next_due' ? 'Next visit in the series' : 'After discharge'}${e.procedureName ? ` · ${e.procedureName}` : ''}${e.dueDate ? '' : ' · date to be set'}`,
      dueDay: day, href: e.surgeryId ? `/surgery/follow-ups/${encodeURIComponent(e.surgeryId)}?next=/` : '/follow-ups/recall',
    });
  }

  // Scheduled treatment sessions (dressings, procedures, reviews).
  for (const s of input.treatmentSessions ?? []) {
    if (!LIVE_SESSION.has(s.status)) continue;
    const day = dayKeyOf(s.scheduledAt);
    if (!day) continue;
    const time = clockOf(s.scheduledAt);
    push({
      key: `treatment:${s.id}`, source: 'treatment_session', title: s.title || 'Treatment session', patientId: s.patientId,
      why: `${s.category === 'dressing' ? 'Dressing change' : 'Treatment plan session'}${time ? ` at ${time}` : ''}`,
      dueDay: day, href: `/treatment-planning/${encodeURIComponent(s.treatmentPlanId)}?session=${encodeURIComponent(s.id)}`,
    });
  }

  // NPWT dressing changes: the latest session of each wound says when the next change is due.
  const lastNpwt = new Map<string, NonNullable<TaskInput['npwtSessions']>[number]>();
  for (const s of input.npwtSessions ?? []) {
    const k = `${s.patientId}|${(s.woundLocation || '').trim().toLowerCase()}`;
    const prev = lastNpwt.get(k);
    if (!prev || new Date(prev.sessionDate).getTime() < new Date(s.sessionDate).getTime()) lastNpwt.set(k, s);
  }
  for (const s of lastNpwt.values()) {
    const day = dayKeyOf(s.nextChangeDate);
    if (!day) continue;
    push({
      key: `npwt:${s.id}`, source: 'npwt_change', title: `NPWT dressing change${s.woundLocation ? ` · ${s.woundLocation}` : ''}`,
      patientId: s.patientId, why: `Due ${day === today ? 'today' : shortDay(day)}`,
      dueDay: day, href: `/npwt?patientId=${encodeURIComponent(s.patientId)}`,
    });
  }

  for (const t of input.wardRoundTasks ?? []) push(t);

  // Anticipated-complication red flags recorded at a follow-up today or yesterday: act on them today.
  const problemLabel = new Map((input.problems ?? []).map(p => [p.id, p.label]));
  for (const e of recentComplicationFlags(input.complications ?? [], input.problems ?? [], today)) {
    const c = e.complication!;
    const day = dayKeyOf(e.at)!;
    push({
      key: `complication:${e.id}`, source: 'complication_flag', title: `⚠ ${c.name}`, patientId: e.patientId,
      why: `${c.action ? `${c.action} · ` : ''}${e.problemId && problemLabel.get(e.problemId) ? `${problemLabel.get(e.problemId)} · ` : ''}recorded ${day === today ? 'today' : shortDay(day)}`,
      dueDay: today, href: patientHref(e.patientId, 'visits'),
    });
  }

  // Next follow-up due (from the conditions' review interval) with no appointment booked since that follow-up.
  const latestFu = new Map<string, { at: string; date: string; basis?: string; days?: number; id: string }>();
  for (const f of input.followUps ?? []) {
    const c = f.clerking;
    const next = (c?.data as { nextReview?: { date?: string; basis?: string; days?: number } } | undefined)?.nextReview;
    if (c?.kind !== 'follow_up' || c.status !== 'signed' || !next?.date || !/^\d{4}-\d{2}-\d{2}$/.test(next.date)) continue;
    const at = c.signedAt || (f.createdAt ? new Date(f.createdAt).toISOString() : '');
    const prev = latestFu.get(f.patientId);
    if (!prev || prev.at < at) latestFu.set(f.patientId, { at, date: next.date, basis: next.basis, days: next.days, id: f.id });
  }
  for (const [patientId, n] of latestFu) {
    const since = dayKeyOf(n.at) ?? n.date;
    const booked = (input.appointments ?? []).some(a => a.patientId === patientId && !DEAD_VISIT.has(String(a.status)) && (dayKeyOf(a.appointmentDate) ?? '') >= since);
    if (booked) continue;
    push({
      key: `follow-up-due:${n.id}`, source: 'follow_up_due', title: 'Follow-up review due — no appointment booked', patientId,
      why: `${n.days ? `${n.days}-day ` : ''}review interval${n.basis ? ` · ${n.basis}` : ''} · due ${n.date === today ? 'today' : shortDay(n.date)}`,
      dueDay: n.date, href: patientHref(patientId, 'visits'),
    });
  }

  // MDT reviews: recommendations to accept into the plan, and medicines awaiting approval.
  for (const t of mdtTodayTasks(input.mdtEntries)) push(t);

  // Overdue / due risk reassessments for admitted patients ("Braden due", "Caprini due — pre-op").
  if (input.riskAdmissions?.length) {
    for (const t of riskTodayTasks({ admissions: input.riskAdmissions, records: input.riskAssessments ?? [], surgeries: input.riskSurgeries, today, ageOf: input.ageOf })) push(t);
  }
  // Severe and life-threatening reactions awaiting a doctor's confirmation.
  for (const t of adverseEventTasks(input.adverseEvents)) push(t);
  // Overdue doses and medicines held for senior review.
  for (const t of input.medicationTasks ?? []) push(t);
  // Fluids: low / no urine, intake well behind, a big positive balance.
  for (const t of input.fluidTasks ?? []) push(t);
  // Staged care pathways: gates met, or a stage review due.
  for (const t of input.stagedCareTasks ?? []) push(t);
  // Admission plans drafted on admission, awaiting the admitting doctor.
  for (const t of input.admissionPlanTasks ?? []) push(t);

  return out.sort((a, b) => a.dueDay.localeCompare(b.dueDay) || a.title.localeCompare(b.title));
}

/** Tasks split into Overdue / Today / later (later is the Tomorrow preview). */
export function groupTasks(tasks: TodayTask[], today: DayKey): Record<TaskGroup, TodayTask[]> {
  const groups: Record<TaskGroup, TodayTask[]> = { overdue: [], today: [], later: [] };
  for (const t of tasks) {
    const g = classifyDue(t.dueDay, today);
    groups[t.overdue && g === 'today' ? 'overdue' : g].push(t);
  }
  return groups;
}

export const tomorrowOf = (today: DayKey) => addDaysToKey(today, 1);
