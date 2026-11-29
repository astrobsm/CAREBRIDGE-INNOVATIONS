/**
 * What approving a shared ward-round review writes. Pure.
 *
 * The submission is a set of SUGGESTIONS. On approval (after the owner's
 * edits) it is applied exactly like the owner's own ward-round save:
 *
 *   problem trends     -> one 'review' progress entry per problem (the ward
 *                         round builder, so improving/same/worse/resolved move
 *                         the problem's status the same way)
 *   general note       -> the round's general note, with the provenance line,
 *                         wounds that are not monitored, and every plan
 *                         suggestion the owner did NOT accept (recorded, not
 *                         actioned)
 *   plan suggestions   -> only the ones the owner ticks become the round's
 *                         tasks; nothing is auto-actioned
 *   vitals             -> one vitalSigns record
 *   wounds             -> one woundAssessments row per monitored wound
 *   results            -> one completed investigation per result
 *   photos             -> patientPhotos rows linked to the round's note
 *
 * Every record carries the provenance "Reviewed by <name> (<role>, <phone>)
 * via shared link; approved by Dr …". Ids are derived from the submission id
 * (idFor), so applying twice writes the same rows again rather than new ones.
 */

import type { Investigation, InvestigationResult, VitalSigns } from '../../types';
import type { ProgressResponse } from '../clinical/clerking/records';
import type { ExudateAmount, TissueType, WoundAssessment } from '../wounds/monitorTypes';
import type { ProblemReviewInput } from '../patients/wardRound/wardRoundPlan';
import {
  REVIEWER_ROLE_LABEL, type ProblemTrend, type ReviewerRole, type WardReviewPayload, type WardReviewWound,
} from './types';

export interface WardSubmissionRow {
  id: string;
  share_id: string;
  patient_id: string;
  hospital_id: string | null;
  admission_id: string | null;
  round_day: string | null;
  reviewer_name: string;
  reviewer_role: ReviewerRole | string;
  reviewer_phone: string;
  reviewer_device: string | null;
  ip: string | null;
  user_agent: string | null;
  submitted_at: string;
  payload: WardReviewPayload;
  photo_count: number;
  status: 'pending' | 'approved' | 'rejected';
  decided_at: string | null;
  decided_by: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  applied_round_id: string | null;
}

export const RESPONSE_FOR_TREND: Record<ProblemTrend, ProgressResponse> = {
  improving: 'improved', same: 'unchanged', worse: 'worse', resolved: 'resolved',
};

const TISSUES = new Set<TissueType>(['epithelial', 'granulation', 'slough', 'necrotic', 'eschar']);

export const roleLabel = (r: string) => REVIEWER_ROLE_LABEL[r as ReviewerRole] ?? 'Clinician';

/** "Dr Ada Obi" for the approver line. */
export function approverName(user: { firstName?: string; lastName?: string } | null | undefined): string {
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim();
  if (!name) return 'the doctor';
  return /^(dr|prof)\.?\s/i.test(name) ? name : `Dr ${name}`;
}

export function provenanceLine(sub: Pick<WardSubmissionRow, 'reviewer_name' | 'reviewer_role' | 'reviewer_phone'>, approver: string): string {
  return `Reviewed by ${sub.reviewer_name} (${roleLabel(sub.reviewer_role)}, ${sub.reviewer_phone}) via shared link; approved by ${approver}`;
}

const shortProvenance = (sub: Pick<WardSubmissionRow, 'reviewer_name' | 'reviewer_role'>) =>
  `via shared link: ${sub.reviewer_name}, ${roleLabel(sub.reviewer_role).toLowerCase()}`;

export interface ApprovalContext {
  approver: { id: string; name: string };
  hospitalId?: string;
  admissionId?: string;
  /** Problems on this device (only these are reviewed; others are noted). */
  problems: { id: string; label: string }[];
  /** Monitored wounds on this device. */
  wounds: { id: string; label?: string }[];
  /** Deterministic id for each written row: idFor('vitals'), idFor('result', 2) … */
  idFor: (kind: string, i?: number) => string;
  /** Ids of the patientPhotos rows written for this submission's photos. */
  photoIds?: string[];
  now?: Date;
}

export interface ApprovalPlan {
  provenance: string;
  roundId: string;
  /** For saveWardRound (with this roundId). */
  wardRound: { patientId: string; hospitalId?: string; at: string; problems: ProblemReviewInput[]; plan: string; tasks: string[]; photoIds: string[] };
  vitals: VitalSigns | null;
  woundAssessments: WoundAssessment[];
  investigations: Investigation[];
  /** Plan suggestions not accepted (recorded in the note only). */
  notAccepted: string[];
  /** What is stored on the submission as applied (no photos). */
  approvedPayload: Record<string, unknown>;
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const fmt = (v?: number) => (v == null ? '' : String(Math.round(v * 10) / 10));

function woundText(w: WardReviewWound, label: string): string {
  const size = [w.lengthCm, w.widthCm, w.depthCm].some(x => x != null)
    ? `${fmt(w.lengthCm) || '?'} × ${fmt(w.widthCm) || '?'}${w.depthCm != null ? ` × ${fmt(w.depthCm)}` : ''} cm` : '';
  return [
    label,
    size,
    w.woundBed?.length ? `bed: ${w.woundBed.join(', ')}` : '',
    w.exudateAmount ? `exudate ${w.exudateAmount}` : '',
    w.infectionSigns?.length ? `signs of infection: ${w.infectionSigns.join(', ')}` : 'no signs of infection recorded',
    w.note?.trim() || '',
  ].filter(Boolean).join('; ');
}

const RESULT_FLAG: Record<string, Pick<InvestigationResult, 'flag' | 'isAbnormal' | 'status'>> = {
  normal: { flag: 'normal', isAbnormal: false, status: 'normal' },
  high: { flag: 'H', isAbnormal: true, status: 'high' },
  low: { flag: 'L', isAbnormal: true, status: 'low' },
  critical: { flag: 'critical', isAbnormal: true, status: 'critical' },
};

/**
 * Build what to write. `edited` is the owner's (possibly edited) copy of the
 * payload; `accepted` the indexes of the plan suggestions they accepted.
 */
export function buildApproval(sub: WardSubmissionRow, edited: WardReviewPayload, accepted: ReadonlySet<number>, ctx: ApprovalContext): ApprovalPlan {
  const provenance = provenanceLine(sub, ctx.approver.name);
  const short = shortProvenance(sub);
  const at = new Date(edited.seenAt && !Number.isNaN(new Date(edited.seenAt).getTime()) ? edited.seenAt : sub.submitted_at).toISOString();
  const roundId = ctx.idFor('round');
  const known = new Map(ctx.problems.map(p => [p.id, p]));
  const woundIds = new Map(ctx.wounds.map(w => [w.id, w]));
  const noteLines: string[] = [`Shared ward round review. ${provenance}.`];

  // Problems
  const problems: ProblemReviewInput[] = [];
  for (const r of edited.problems ?? []) {
    const p = known.get(r.problemId);
    if (!p) { noteLines.push(`Problem no longer on this record: ${r.status}${r.note ? ` — ${r.note}` : ''}`); continue; }
    problems.push({ problemId: p.id, response: RESPONSE_FOR_TREND[r.status], note: [r.note?.trim(), `(${short})`].filter(Boolean).join(' ') });
  }

  // Vitals
  const v = edited.vitals ?? {};
  const hasVitals = ['temperature', 'pulse', 'systolic', 'diastolic', 'respiratoryRate', 'spo2', 'pain', 'urineOutputMl'].some(k => n((v as Record<string, unknown>)[k]) != null);
  const urine = n(v.urineOutputMl) != null ? `Urine output ${fmt(v.urineOutputMl)} mL${n(v.urinePeriodHours) != null ? ` over ${fmt(v.urinePeriodHours)} h` : ''}` : '';
  const vitals: VitalSigns | null = hasVitals ? {
    id: ctx.idFor('vitals'),
    patientId: sub.patient_id,
    temperature: n(v.temperature) ?? 0,
    pulse: n(v.pulse) ?? 0,
    respiratoryRate: n(v.respiratoryRate) ?? 0,
    bloodPressureSystolic: n(v.systolic) ?? 0,
    bloodPressureDiastolic: n(v.diastolic) ?? 0,
    oxygenSaturation: n(v.spo2) ?? 0,
    painScore: n(v.pain),
    notes: [urine, v.note?.trim(), provenance].filter(Boolean).join(' · '),
    recordedBy: ctx.approver.id,
    recordedAt: new Date(at),
  } : null;
  if (!hasVitals && v.note?.trim()) noteLines.push(`Vitals note: ${v.note.trim()}`);

  // Wounds
  const ts = (ctx.now ?? new Date()).toISOString();
  const woundAssessments: WoundAssessment[] = [];
  (edited.wounds ?? []).forEach((w, i) => {
    const monitored = w.woundId ? woundIds.get(w.woundId) : undefined;
    const label = monitored?.label || w.label?.trim() || 'Wound';
    if (!monitored) { noteLines.push(`Wound: ${woundText(w, label)}`); return; }
    const l = n(w.lengthCm), wd = n(w.widthCm);
    const tissues = (w.woundBed ?? []).map(t => t.toLowerCase()).filter((t): t is TissueType => TISSUES.has(t as TissueType));
    woundAssessments.push({
      id: ctx.idFor('wound', i),
      woundId: monitored.id,
      patientId: sub.patient_id,
      assessedBy: ctx.approver.id,
      assessedAt: at,
      lengthCm: l ?? null,
      widthCm: wd ?? null,
      depthCm: n(w.depthCm) ?? null,
      areaCm2: l != null && wd != null ? Math.round(l * wd * 100) / 100 : null,
      tissueTypes: tissues.length ? tissues : undefined,
      exudateAmount: w.exudateAmount as ExudateAmount | undefined,
      infectionSigns: w.infectionSigns?.length ? [...w.infectionSigns] : undefined,
      clinicalDescription: [w.note?.trim(), provenance].filter(Boolean).join(' — '),
      // Measured by eye or ruler on a phone: never a calibrated measurement.
      scaleReliable: false,
      calibrationType: 'manual',
      createdAt: ts,
      updatedAt: ts,
    });
    noteLines.push(`Wound: ${woundText(w, label)}`);
  });

  // Results
  const investigations: Investigation[] = (edited.results ?? []).map((r, i) => {
    const flag = r.flag ? RESULT_FLAG[r.flag] : {};
    return {
      id: ctx.idFor('result', i),
      patientId: sub.patient_id,
      hospitalId: ctx.hospitalId || sub.hospital_id || '',
      admissionId: ctx.admissionId || sub.admission_id || undefined,
      type: 'other',
      typeName: r.name,
      name: r.name,
      category: 'other',
      priority: 'routine',
      status: 'completed',
      requestedBy: ctx.approver.id,
      requestedByName: ctx.approver.name,
      requestedAt: new Date(at),
      completedAt: new Date(at),
      completedByName: sub.reviewer_name,
      results: [{ parameter: r.name, parameterName: r.name, value: r.value, unit: r.unit, ...flag, resultDate: new Date(at) }],
      notes: [r.note?.trim(), `Result seen on the ward round. ${provenance}.`].filter(Boolean).join(' — '),
      entryMode: 'typed',
      createdAt: new Date(ts),
      updatedAt: new Date(ts),
    };
  });
  if (investigations.length) noteLines.push(`New results: ${(edited.results ?? []).map(r => `${r.name} ${r.value}${r.unit ? ` ${r.unit}` : ''}${r.flag && r.flag !== 'normal' ? ` (${r.flag})` : ''}`).join('; ')}`);

  // Plan suggestions: accepted ones become tasks, the rest are only recorded.
  const suggestions = (edited.planSuggestions ?? []).map(s => s.trim()).filter(Boolean);
  const tasks = suggestions.filter((_, i) => accepted.has(i));
  const notAccepted = suggestions.filter((_, i) => !accepted.has(i));
  if (notAccepted.length) noteLines.push(`Suggested, not accepted: ${notAccepted.join('; ')}`);
  if (edited.generalNote?.trim()) noteLines.push(`Reviewer's note: ${edited.generalNote.trim()}`);

  const { photos: _photos, ...withoutPhotos } = edited;
  return {
    provenance,
    roundId,
    wardRound: {
      patientId: sub.patient_id,
      hospitalId: ctx.hospitalId || sub.hospital_id || undefined,
      at,
      problems,
      plan: noteLines.join('\n'),
      tasks,
      photoIds: ctx.photoIds ?? [],
    },
    vitals,
    woundAssessments,
    investigations,
    notAccepted,
    approvedPayload: { ...withoutPhotos, acceptedPlan: [...accepted].sort((a, b) => a - b), approvedBy: ctx.approver.name },
  };
}

/** The reason a rejection needs, or null when it is fine. */
export function rejectionProblem(reason: string): string | null {
  return reason.trim().length >= 3 ? null : 'Give a reason for rejecting this review (the reviewer is not told; it stays on the audit trail).';
}
