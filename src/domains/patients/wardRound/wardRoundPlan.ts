/**
 * The patient-page ward round: one focused review for the day. Pure.
 *
 *   admissionHeader        hospital, ward/bed, day of admission, post-op day
 *   buildWardRoundPayload  what "Save ward round" writes: one 'review'
 *                          progress entry per problem reviewed, and one general
 *                          note with today's plan, tasks and photos, all
 *                          carrying the same roundId
 *   chooseWardRound        today's wardRounds record at the patient's hospital
 *                          that this review belongs on, if any
 *   mergeWardRoundPatient  that record with this patient's note added/updated
 */
import type { Admission, Surgery, WardRound, WardRoundPatient } from '../../../types';
import type { ClinicalProblem, ProblemProgressEntry, ProblemStatus, ProgressResponse } from '../../clinical/clerking/records';
import { progressEntryProblem, STATUS_FOR_RESPONSE } from '../../clinical/clerking/problemTracking';

const DAY = 24 * 3600_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Whole calendar days from a to b (local time). */
export const calendarDays = (a: Date, b: Date) => Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY);
export const sameDay = (a: Date, b: Date) => calendarDays(a, b) === 0;

const validDate = (v: unknown): Date | null => {
  if (v == null || v === '') return null;
  const d = new Date(v as string);
  return Number.isNaN(d.getTime()) ? null : d;
};

export interface AdmissionHeader {
  admissionId: string;
  hospitalId: string;
  ward?: string;
  bed?: string;
  diagnosis?: string;
  /** Day 1 is the day of admission. */
  dayOfAdmission: number | null;
  /** Days since the most recent operation (0 = the day of surgery), when there is one during this admission. */
  postOpDay: number | null;
  procedure?: string;
}

export function admissionHeader(a: Admission, surgeries: Surgery[], now: Date = new Date()): AdmissionHeader {
  const admitted = validDate(a.admissionDate);
  const done = surgeries
    .filter(s => s.status !== 'cancelled' && s.status !== 'postponed'
      && (s.status === 'completed' || s.status === 'in-progress' || !!validDate(s.actualStartTime)))
    .map(s => ({ s, at: validDate(s.actualStartTime) ?? validDate(s.scheduledDate) }))
    .filter((x): x is { s: Surgery; at: Date } => !!x.at && x.at.getTime() <= now.getTime() && (!admitted || calendarDays(admitted, x.at) >= 0))
    .sort((x, y) => y.at.getTime() - x.at.getTime());
  const op = done[0];
  return {
    admissionId: a.id, hospitalId: a.hospitalId, ward: a.wardName || undefined, bed: a.bedNumber || undefined, diagnosis: a.admissionDiagnosis || undefined,
    dayOfAdmission: admitted ? calendarDays(admitted, now) + 1 : null,
    postOpDay: op ? calendarDays(op.at, now) : null,
    procedure: op?.s.procedureName,
  };
}

/** One problem's line on today's round. */
export interface ProblemReviewInput {
  problemId: string;
  response?: ProgressResponse | '';
  status?: ProblemStatus | '';
  note?: string;
}

export interface WardRoundInput {
  patientId: string;
  hospitalId?: string;
  at: string;
  roundId: string;
  problems: ProblemReviewInput[];
  plan?: string;
  tasks?: string[];
  photoIds?: string[];
}

export type NewEntry = Omit<ProblemProgressEntry, 'id' | 'authorId' | 'authorName' | 'authorRole' | 'createdAt' | 'updatedAt'>;

export interface WardRoundPayload { entries: NewEntry[]; errors: string[] }

/**
 * What a ward round saves. A problem with nothing recorded today is left out;
 * a response with no status chosen suggests the status (as the progress sheet
 * does). The general note carries the plan, tasks and photos; it is written
 * whenever there is a plan, a task or a photo, and also when no problem was
 * reviewed, so a round on a patient without tracked problems still records
 * that the patient was seen.
 */
export function buildWardRoundPayload(input: WardRoundInput, problems: Pick<ClinicalProblem, 'id' | 'label' | 'hospitalId'>[]): WardRoundPayload {
  const entries: NewEntry[] = [];
  const errors: string[] = [];
  const known = new Map(problems.map(p => [p.id, p]));
  for (const r of input.problems) {
    const p = known.get(r.problemId);
    if (!p) continue;
    const note = r.note?.trim() || undefined;
    const response = r.response || undefined;
    const status = r.status || (response ? STATUS_FOR_RESPONSE[response] : undefined) || undefined;
    if (!note && !response && !status) continue;
    const e: NewEntry = {
      patientId: input.patientId, hospitalId: input.hospitalId || p.hospitalId, problemId: p.id, at: input.at,
      kind: 'review', response, status, note, roundId: input.roundId,
    };
    const problem = progressEntryProblem(e);
    if (problem) errors.push(`${p.label}: ${problem}`); else entries.push(e);
  }
  const plan = input.plan?.trim() || undefined;
  const tasks = (input.tasks ?? []).map(t => t.trim()).filter(Boolean);
  const photoIds = input.photoIds?.length ? [...input.photoIds] : undefined;
  if (plan || tasks.length || photoIds || entries.length === 0) {
    const note = [plan ? `Today's plan: ${plan}` : '', tasks.length ? `Tasks: ${tasks.join('; ')}` : '', !plan && !tasks.length && !photoIds ? 'Seen on the ward round.' : '']
      .filter(Boolean).join('\n');
    entries.push({
      patientId: input.patientId, hospitalId: input.hospitalId, at: input.at, kind: 'note',
      note: note || undefined, tasks: tasks.length ? tasks : undefined, photoIds, roundId: input.roundId,
    });
  }
  return { entries, errors };
}

/** The text this review puts on the ward round record. */
export function wardRoundNoteText(entries: NewEntry[], problems: Pick<ClinicalProblem, 'id' | 'label'>[]): string {
  const label = new Map(problems.map(p => [p.id, p.label]));
  return entries.map(e => {
    if (!e.problemId) return e.note || '';
    const bits = [e.response && e.response.replace(/_/g, ' '), e.status && `→ ${e.status.replace(/_/g, ' ')}`, e.note].filter(Boolean);
    return `${label.get(e.problemId) || 'Problem'}: ${bits.join(', ')}`;
  }).filter(Boolean).join('\n');
}

/**
 * Today's ward round this review belongs on: at the patient's hospital, today,
 * not cancelled; the one that already lists the patient, else the one on the
 * patient's ward, else the only one. Null when it is not clear.
 */
export function chooseWardRound(rounds: WardRound[], q: { hospitalId?: string; wardName?: string; patientId: string; now?: Date }): WardRound | null {
  const now = q.now ?? new Date();
  const today = rounds.filter(r => r.status !== 'cancelled' && (!q.hospitalId || r.hospitalId === q.hospitalId)
    && validDate(r.roundDate) && sameDay(validDate(r.roundDate)!, now));
  if (!today.length) return null;
  const listing = today.find(r => (r.patients ?? []).some(p => p.patientId === q.patientId));
  if (listing) return listing;
  const ward = q.wardName ? today.filter(r => (r.wardName || '').trim().toLowerCase() === q.wardName!.trim().toLowerCase()) : [];
  if (ward.length === 1) return ward[0];
  return today.length === 1 ? today[0] : null;
}

export interface WardPatientNote {
  patientId: string;
  patientName: string;
  hospitalNumber: string;
  bedNumber?: string;
  admissionId?: string;
  diagnosis?: string;
  note: string;
  orders: string[];
  by: string;
  at: Date;
}

/** The ward round with this patient's review added, or their existing line updated (notes replaced, orders merged). */
export function mergeWardRoundPatient(round: WardRound, n: WardPatientNote): WardRound {
  const patients = [...(round.patients ?? [])];
  const i = patients.findIndex(p => p.patientId === n.patientId);
  const prev: Partial<WardRoundPatient> = i >= 0 ? patients[i] : {};
  const line: WardRoundPatient = {
    patientId: n.patientId,
    patientName: prev.patientName || n.patientName,
    hospitalNumber: prev.hospitalNumber || n.hospitalNumber,
    bedNumber: prev.bedNumber || n.bedNumber || '',
    admissionId: prev.admissionId || n.admissionId,
    diagnosis: prev.diagnosis || n.diagnosis || '',
    status: 'reviewed',
    notes: n.note,
    orders: [...new Set([...(prev.orders ?? []), ...n.orders])],
    reviewedAt: n.at,
    reviewedBy: n.by,
  };
  if (i >= 0) patients[i] = line; else patients.push(line);
  return { ...round, patients, updatedAt: n.at };
}

/** The most recent ward round time from progress entries, or null. */
export function lastRoundAt(progress: Pick<ProblemProgressEntry, 'roundId' | 'at'>[]): number | null {
  const ts = progress.filter(e => e.roundId).map(e => new Date(e.at).getTime()).filter(Number.isFinite);
  return ts.length ? Math.max(...ts) : null;
}
