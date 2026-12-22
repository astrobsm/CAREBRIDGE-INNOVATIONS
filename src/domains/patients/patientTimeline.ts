/**
 * One patient's whole story, newest first, from every table that records
 * something about them. Pure: the hub reads the tables and passes them in.
 * Every item carries the href of the existing page that shows it.
 */

import type {
  Admission, Appointment, ClinicalEncounter, DetoxMonitoringRecord, DischargeSummary, Investigation, LabRequest,
  PatientEducationRecord, PostOperativeNote, Prescription, ScannedDocument, SubstanceUseAssessment, Surgery, TreatmentPlan,
} from '../../types';
import type { WoundAssessment } from '../wounds/monitorTypes';
import { toValidDate } from '../../utils/safeDate';
import { appointmentStart } from '../dashboard/today';
import { REVIEW_PHASES } from '../clinical/procedureReview/phases';
import type { ClerkingPlanRecord } from '../clinical/clerkingPlan/records';
import type { ClinicalProblem, ProblemProgressEntry } from '../clinical/clerking/records';
import { isNurseClerking, NURSE_LABEL, provenanceLine } from '../clinical/clerking/nurseClerking';
import type { DetoxEpisode } from '../substance-use/episodeTypes';
import { substanceTimelineItems } from '../substance-use/services/timeline';
import type { PatientPhoto } from '../photos/records';
import { PHOTO_KIND_LABEL } from '../photos/records';
import { flagOfResult, gradeValue, parseLabValue, parseRange, resolveAnalyte, unitFactor, type Flag } from '../results/labPanels';

/**
 * A result's flag: the one stored with it, or else graded now — against the
 * range printed on the slip (same units as the value), or the analyte
 * dictionary when the unit converts. A CRP of 86 mg/L with no stored flag
 * must not read "all within range".
 */
function resultFlag(x: Parameters<typeof flagOfResult>[0] & { value?: unknown; unit?: string; referenceRange?: string; parameter?: string; parameterName?: string; parameterId?: string }): Flag | undefined {
  const stored = flagOfResult(x);
  if (stored) return stored;
  const parsed = parseLabValue(x.value);
  if (parsed.value == null) return undefined;
  const printed = parseRange(x.referenceRange);
  if (printed && (printed.low != null || printed.high != null)) {
    if (printed.high != null && parsed.value > printed.high) return 'high';
    if (printed.low != null && parsed.value < printed.low) return 'low';
    return 'normal';
  }
  const def = resolveAnalyte(x.parameterId || x.parameter || x.parameterName || '');
  const factor = def ? unitFactor(def, x.unit || parsed.unit, x.parameter || x.parameterName) : null;
  return def && factor != null ? gradeValue(def, parsed.value * factor, { comparator: parsed.comparator }).flag : undefined;
}
import type { MdtEntry } from '../mdt/records';
import { mdtTimelineItems } from '../mdt/summary';
import type { CalculatorResult } from '../../types';
import type { AdverseEvent } from '../riskScores/records';
import { riskTimelineItems } from '../riskScores/riskAssessments';
import { adverseTimelineItems } from '../riskScores/adverseEvents';
import type { ConsumableRequest } from '../consumables/types';
import { consumableTimelineItems } from '../consumables/timeline';

export type TimelineKind =
  | 'visit' | 'clerking' | 'procedure_review' | 'surgery' | 'post_op_note' | 'investigation'
  | 'lab_request' | 'wound_assessment' | 'treatment_plan' | 'appointment' | 'admission'
  | 'discharge' | 'prescription' | 'document' | 'education' | 'problem' | 'progress'
  | 'result' | 'photo' | 'ward_round' | 'mdt' | 'risk' | 'adverse_event' | 'consumables';

/** Which hub tab each kind belongs to (besides Timeline, which shows all). */
export type HubTab = 'timeline' | 'visits' | 'ward_round' | 'medications' | 'surgery' | 'wounds' | 'results' | 'plans' | 'appointments' | 'documents'
  | 'fluids';

export const TAB_OF_KIND: Record<TimelineKind, Exclude<HubTab, 'timeline'>> = {
  visit: 'visits', clerking: 'visits', procedure_review: 'visits', prescription: 'visits',
  admission: 'visits', discharge: 'visits', problem: 'visits', progress: 'visits', mdt: 'visits', adverse_event: 'visits',
  consumables: 'visits',
  surgery: 'surgery', post_op_note: 'surgery',
  wound_assessment: 'wounds', photo: 'wounds',
  investigation: 'results', lab_request: 'results', result: 'results', risk: 'results',
  ward_round: 'ward_round',
  treatment_plan: 'plans',
  appointment: 'appointments',
  document: 'documents', education: 'documents',
};

export interface TimelineItem {
  id: string;
  kind: TimelineKind;
  at: Date;
  title: string;
  detail?: string;
  /** A few lines of prose shown under the title (a clerking's summary). */
  summary?: string;
  status?: string;
  href: string;
  /** Scheduled in the future (appointments, operations). */
  upcoming?: boolean;
  /** Small images shown with the item (photos, a progress entry's photos, a result's lab slip). */
  thumbs?: string[];
}

export interface PatientRecords {
  patientId: string;
  encounters?: ClinicalEncounter[];
  surgeries?: Surgery[];
  postOpNotes?: PostOperativeNote[];
  investigations?: Investigation[];
  labRequests?: LabRequest[];
  woundAssessments?: WoundAssessment[];
  treatmentPlans?: TreatmentPlan[];
  /** Clerking treatment plans (stage 5). */
  clerkingPlans?: ClerkingPlanRecord[];
  appointments?: Appointment[];
  admissions?: Admission[];
  dischargeSummaries?: DischargeSummary[];
  prescriptions?: Prescription[];
  scannedDocuments?: ScannedDocument[];
  educationRecords?: PatientEducationRecord[];
  /** Tracked problems (identified, and resolved / ruled out). */
  problems?: ClinicalProblem[];
  /** Per-problem progress entries and general progress notes. */
  progress?: ProblemProgressEntry[];
  /** Substance-use assessments, withdrawal monitoring episodes and their observations / doses. */
  substanceAssessments?: SubstanceUseAssessment[];
  detoxEpisodes?: DetoxEpisode[];
  detoxRecords?: DetoxMonitoringRecord[];
  /** Nutrition (meal) plans, shown with the treatment plans. */
  nutritionPlans?: NutritionPlanLike[];
  /** Patient photos (the hub passes them without the full image). */
  photos?: TimelinePhoto[];
  /** MDT entries (an invited specialist's review). */
  mdtEntries?: MdtEntry[];
  /** Caprini / Braden assessments (calculatorResults): the first of each and every band change. */
  riskAssessments?: CalculatorResult[];
  /** Side effects and reactions to medicines and interventions. */
  adverseEvents?: AdverseEvent[];
  /** Consumable requests (cannulas, giving sets, dressings...). */
  consumableRequests?: ConsumableRequest[];
}

/** The fields of a nutrition plan the timeline shows. */
export interface NutritionPlanLike {
  id: string;
  createdAt?: DateLike;
  startDate?: DateLike;
  calorieTarget?: number;
  proteinTarget?: number;
  status?: string;
  approvalStatus?: string;
  version?: number;
  optimiser?: unknown;
}

/** What the timeline needs of a photo: never the full image. */
export type TimelinePhoto = Pick<PatientPhoto, 'id' | 'takenAt' | 'kind' | 'thumbDataUrl' | 'progressEntryId' | 'investigationId' | 'problemId' | 'caption'>;

const MAX_THUMBS = 4;

type DateLike = Date | string | number | null | undefined;
const words = (s?: string) => (s || '').replace(/[_-]+/g, ' ').trim();
const cap = (s?: string) => { const w = words(s); return w ? w[0].toUpperCase() + w.slice(1) : ''; };
const first = (...vals: DateLike[]): Date | null => {
  for (const v of vals) { const d = toValidDate(v); if (d) return d; }
  return null;
};
const join = (...parts: (string | undefined | null | false)[]) => parts.filter(Boolean).join(' · ') || undefined;

/** Where the patient hub itself shows a tab. */
export const hubHref = (patientId: string, tab: HubTab) => `/patients/${encodeURIComponent(patientId)}?tab=${tab}`;

export function buildPatientTimeline(r: PatientRecords, now: Date = new Date()): TimelineItem[] {
  const pid = r.patientId;
  const out: TimelineItem[] = [];
  const push = (item: Omit<TimelineItem, 'at'> & { at: Date | null }) => {
    if (item.at) out.push(item as TimelineItem);
  };

  for (const e of r.encounters ?? []) {
    if (e.procedureReview) {
      const pr = e.procedureReview;
      const phase = REVIEW_PHASES.find(p => p.id === pr.phase)?.label || cap(pr.phase) || 'Review';
      push({
        id: e.id, kind: 'procedure_review', at: first(e.createdAt),
        title: phase,
        detail: join(cap(pr.moduleId), e.chiefComplaint), status: pr.status || e.status,
        href: `/patients/${pid}/procedure-review?encounter=${encodeURIComponent(e.id)}`,
      });
    } else if (e.clerking) {
      const c = e.clerking;
      if (c.status === 'entered_in_error') continue;
      const nurse = isNurseClerking(c);
      push({
        id: e.id, kind: 'clerking', at: first(e.createdAt),
        title: nurse ? `${NURSE_LABEL} (${c.kind === 'initial' ? 'initial' : 'follow-up'})` : c.kind === 'initial' ? 'Initial clerking' : 'Follow-up visit',
        // A nurse's clerking: who wrote it and whether a doctor has approved it (nothing is actioned before).
        detail: (nurse ? join(c.status === 'pending_review' ? 'awaiting a doctor\'s approval' : provenanceLine(c)?.replace(/^[^·]*· /, ''), e.chiefComplaint) : e.chiefComplaint) || undefined,
        status: c.status,
        summary: c.proseSummary?.text?.trim() || undefined,
        href: hubHref(pid, 'visits'),
      });
    } else {
      push({
        id: e.id, kind: 'visit', at: first(e.createdAt),
        title: `${cap(e.type) || 'Clinic'} visit`,
        detail: e.chiefComplaint || undefined, status: e.status,
        href: `/patients/${pid}/clinical-summary`,
      });
    }
  }

  for (const s of r.surgeries ?? []) {
    const at = first(s.actualStartTime, s.scheduledDate, (s as { createdAt?: DateLike }).createdAt);
    push({
      id: s.id, kind: 'surgery', at,
      title: s.procedureName || 'Operation',
      detail: join(cap(s.type), cap(s.category), s.surgeon && `Surgeon ${s.surgeon}`), status: s.status,
      href: `/surgery/workflow/${pid}/${s.id}`,
      upcoming: !!at && at > now && s.status !== 'completed' && s.status !== 'cancelled',
    });
    // The pre-op package and its consent versions (surgery/preop).
    const pkg = s.preopPackage;
    if (pkg) {
      const href = `/surgery/workflow/${pid}/${s.id}?tab=documents`;
      push({
        id: `${s.id}:preop`, kind: 'surgery', at: first(pkg.builtAt), title: `Pre-op package built: ${s.procedureName || 'operation'}`,
        detail: join(pkg.moduleName ?? undefined, pkg.builtByName && `by ${pkg.builtByName}`), href,
      });
      for (const c of pkg.consents) {
        push({
          id: `${s.id}:consent:${c.id}`, kind: 'surgery', at: first(c.signedAt), title: `Consent signed (version ${c.version}): ${s.procedureName || 'operation'}`,
          detail: join(c.content.signer === 'representative' ? `By ${c.content.representative?.name ?? 'representative'}` : 'By the patient', c.content.clinician.name && `with ${c.content.clinician.name}`),
          status: c.status, href,
        });
        if (c.withdrawal) {
          push({
            id: `${s.id}:consent-withdrawn:${c.id}`, kind: 'surgery', at: first(c.withdrawal.at), title: `Consent withdrawn: ${s.procedureName || 'operation'}`,
            detail: c.withdrawal.reason, href,
          });
        }
      }
    }
  }

  for (const n of r.postOpNotes ?? []) {
    push({
      id: n.id, kind: 'post_op_note', at: first(n.procedureDate, (n as { createdAt?: DateLike }).createdAt),
      title: `Post-op note: ${n.procedureName || 'operation'}`,
      status: (n as { status?: string }).status,
      href: `/surgery/post-op-note/${n.surgeryId}`,
    });
  }

  const photosByInvestigation = new Map<string, string[]>();
  for (const p of r.photos ?? []) {
    if (p.investigationId && p.thumbDataUrl) photosByInvestigation.set(p.investigationId, [...(photosByInvestigation.get(p.investigationId) ?? []), p.thumbDataUrl]);
  }

  for (const i of r.investigations ?? []) {
    const done = i.status === 'completed';
    const results = (i.results ?? []).filter(x => x && x.value !== undefined && x.value !== '');
    // A written report (ultrasound, Doppler, X-ray, echo...): its conclusion, not a count of values.
    const reportLine = (p: string) => results.find(x => (x.parameter || x.parameterName || '').toLowerCase() === p);
    const report = reportLine('impression') ?? reportLine('findings') ?? reportLine('report');
    if (report && i.status !== 'cancelled') {
      const text = String(report.value).replace(/\s+/g, ' ').trim();
      push({
        id: i.id, kind: 'result', at: first(i.completedAt, results[0]?.resultDate, i.updatedAt, i.requestedAt),
        title: `Report: ${i.typeName || i.name || cap(String(i.type || 'investigation'))}`,
        detail: join(text.length > 160 ? `${text.slice(0, 157)}…` : text, i.entryMode === 'scan' && 'read from the report'),
        href: hubHref(pid, 'results'),
        thumbs: photosByInvestigation.get(i.id)?.slice(0, 1),
      });
      continue;
    }
    if (results.length && i.status !== 'cancelled') {
      // One entry per investigation, however many components it has.
      const abnormal = results.filter(x => { const f = resultFlag(x); return (f && f !== 'normal') || x.isAbnormal; });
      const critical = abnormal.some(x => resultFlag(x)?.startsWith('critical'));
      const name = (x: typeof results[number]) => x.parameter || x.parameterName || 'result';
      const shown = abnormal.slice(0, 3).map(x => `${name(x)} ${x.value}${x.unit ? ` ${x.unit}` : ''}${flagTag(x)}`);
      push({
        id: i.id, kind: 'result', at: first(i.completedAt, results[0]?.resultDate, i.updatedAt, i.requestedAt),
        title: `Result: ${i.typeName || i.name || cap(String(i.type || 'investigation'))}`,
        detail: join(
          abnormal.length ? `${shown.join(', ')}${abnormal.length > 3 ? ` +${abnormal.length - 3} more abnormal` : ''}` : `${results.length} component${results.length === 1 ? '' : 's'}, all within range`,
          i.entryMode === 'scan' && 'read from slip',
          i.entryMode === 'paste' && 'pasted as text',
        ),
        status: critical ? 'critical' : abnormal.length ? 'abnormal' : undefined,
        href: hubHref(pid, 'results'),
        thumbs: photosByInvestigation.get(i.id)?.slice(0, 1),
      });
      continue;
    }
    push({
      id: i.id, kind: 'investigation', at: first(done ? i.completedAt : null, i.requestedAt),
      title: `${done ? 'Result' : 'Requested'}: ${i.typeName || i.name || cap(String(i.type || 'investigation'))}`,
      detail: join(cap(i.category), i.priority !== 'routine' && i.priority?.toUpperCase()), status: i.status,
      href: '/investigations',
    });
  }

  for (const l of r.labRequests ?? []) {
    const tests = (l.tests || []).map(t => t.name).filter(Boolean);
    const done = l.status === 'completed';
    push({
      id: l.id, kind: 'lab_request', at: first(done ? l.completedAt : null, l.requestedAt),
      title: `${done ? 'Lab results' : 'Lab request'}: ${tests.slice(0, 3).join(', ') || 'tests'}${tests.length > 3 ? ` +${tests.length - 3}` : ''}`,
      status: l.status,
      href: '/laboratory',
    });
  }

  for (const w of r.woundAssessments ?? []) {
    const area = typeof w.areaCm2 === 'number' ? `${w.areaCm2.toFixed(1)} cm²` : undefined;
    push({
      id: w.id, kind: 'wound_assessment', at: first(w.assessedAt, (w as { createdAt?: DateLike }).createdAt),
      title: 'Wound assessment',
      detail: join(area, cap(w.healingStage)),
      href: `/wound-monitor?patientId=${encodeURIComponent(pid)}`,
    });
  }

  for (const t of r.treatmentPlans ?? []) {
    push({
      id: t.id, kind: 'treatment_plan', at: first(t.startDate, (t as { createdAt?: DateLike }).createdAt),
      title: `Treatment plan: ${t.title || 'plan'}`, status: t.status,
      href: `/treatment-planning/${t.id}`,
    });
  }

  for (const n of r.nutritionPlans ?? []) {
    push({
      id: n.id, kind: 'treatment_plan', at: first(n.createdAt, n.startDate),
      title: n.optimiser ? 'Nutrition plan: 7-day meal plan' : 'Nutrition plan',
      detail: join(n.calorieTarget ? `${n.calorieTarget} kcal/day` : null, n.proteinTarget ? `protein ${n.proteinTarget} g` : null,
        n.version ? `v${n.version}` : null, n.approvalStatus === 'draft' ? 'draft, not approved' : null),
      status: n.status, href: `/nutrition?patientId=${encodeURIComponent(pid)}`,
    });
  }

  for (const p of r.clerkingPlans ?? []) {
    const approved = p.approvals[p.approvals.length - 1];
    push({
      id: p.id, kind: 'treatment_plan', at: first(approved?.at, p.updatedAt, p.createdAt),
      title: `Treatment plan: ${p.conditions.map(c => c.label).join(', ') || 'clerking plan'}`,
      detail: join(approved ? `v${approved.version} approved by ${approved.byName || 'clinician'}` : 'draft, not approved',
        p.shares.length ? `shared ${p.shares.length}×` : null, p.appointments.length ? `${p.appointments.length} visit(s) booked` : null),
      status: p.status, href: `/patients/${encodeURIComponent(pid)}/plan/${encodeURIComponent(p.id)}`,
    });
  }

  for (const a of r.appointments ?? []) {
    const at = appointmentStart(a);
    push({
      id: a.id, kind: 'appointment', at,
      title: `Appointment: ${cap(a.type) || 'clinic'}`,
      detail: a.reasonForVisit || undefined, status: a.status,
      href: `/appointments?view=${encodeURIComponent(a.id)}`,
      upcoming: !!at && at > now && !['cancelled', 'rescheduled', 'completed', 'no_show'].includes(a.status),
    });
  }

  for (const a of r.admissions ?? []) {
    push({
      id: a.id, kind: 'admission', at: first(a.admissionDate),
      title: `Admitted${a.wardName ? ` to ${a.wardName}` : ''}`,
      detail: a.admissionDiagnosis || undefined, status: a.status,
      href: '/admissions',
    });
  }

  for (const d of r.dischargeSummaries ?? []) {
    push({
      id: d.id, kind: 'discharge', at: first(d.dischargeDate),
      title: 'Discharged',
      detail: (d.finalDiagnosis || []).slice(0, 2).join(', ') || undefined,
      href: '/discharge',
    });
  }

  for (const p of r.prescriptions ?? []) {
    // A withdrawn medicine is not listed as current on the prescription; its withdrawal is an item of its own.
    const meds = (p.medications || []).filter(m => !m.withdrawnAt).map(m => m.name).filter(Boolean);
    const withdrawn = (p.medications || []).filter(m => m.withdrawnAt && m.name);
    push({
      id: p.id, kind: 'prescription', at: first(p.prescribedAt),
      title: `Prescription: ${meds.slice(0, 3).join(', ') || (withdrawn.length ? 'all withdrawn' : 'medications')}${meds.length > 3 ? ` +${meds.length - 3}` : ''}`,
      // A warning prescribed through (an allergy, a reaction…) is shown with its reason.
      detail: join(
        withdrawn.length ? `Withdrawn: ${withdrawn.map(m => m.name).join(', ')}` : undefined,
        ...(p.medications || []).flatMap(m => (m.safetyOverrides ?? []).map(o => `${m.name} prescribed despite: ${o.message} Reason: ${o.reason}${o.byName ? ` (${o.byName})` : ''}`)),
      ),
      status: p.status,
      href: '/pharmacy',
    });
    for (const m of withdrawn) {
      push({
        id: `${p.id}:withdrawn:${m.id || m.name}`, kind: 'prescription', at: first(m.withdrawnAt),
        title: `Withdrew ${[m.name, m.dosage, m.route].filter(Boolean).join(' ')}${m.withdrawnReason ? ` — ${m.withdrawnReason}` : ''}`,
        detail: m.withdrawnByName ? `By ${m.withdrawnByName}` : undefined,
        status: 'withdrawn',
        href: hubHref(pid, 'medications'),
      });
    }
  }

  for (const d of r.scannedDocuments ?? []) {
    push({
      id: d.id, kind: 'document', at: first(d.createdAt),
      title: `Document: ${d.title || cap(d.documentType) || 'scan'}`,
      href: hubHref(pid, 'documents'),
    });
  }

  for (const e of r.educationRecords ?? []) {
    const rec = e as PatientEducationRecord & { deliveredAt?: DateLike; createdAt?: DateLike };
    push({
      id: e.id, kind: 'education', at: first(rec.deliveredAt, rec.createdAt),
      title: `Education given: ${e.topicTitle || 'topic'}`,
      detail: cap(e.category),
      href: `/patient-education?patientId=${encodeURIComponent(pid)}`,
    });
  }

  const problemLabel = new Map<string, string>();
  for (const p of r.problems ?? []) {
    problemLabel.set(p.id, p.label);
    if (p.status === 'withdrawn') continue;
    push({
      id: p.id, kind: 'problem', at: first(p.createdAt),
      title: `Problem identified: ${p.label}`,
      detail: p.dangerous ? "Can't-miss diagnosis" : undefined, status: p.status === 'resolved' || p.status === 'ruled_out' ? undefined : p.status,
      href: hubHref(pid, 'visits'),
    });
    if (p.status === 'resolved' || p.status === 'ruled_out') {
      push({
        id: `${p.id}:closed`, kind: 'problem', at: first(p.lastReview?.at, p.updatedAt),
        title: `Problem ${p.status === 'resolved' ? 'resolved' : 'ruled out'}: ${p.label}`,
        detail: p.lastReview?.note || undefined, status: p.status,
        href: hubHref(pid, 'visits'),
      });
    }
  }

  const thumbsOf = new Map<string, string>();
  for (const p of r.photos ?? []) if (p.thumbDataUrl) thumbsOf.set(p.id, p.thumbDataUrl);
  const entryThumbs = (ids?: string[]) => {
    const t = (ids ?? []).map(id => thumbsOf.get(id)).filter((x): x is string => !!x).slice(0, MAX_THUMBS);
    return t.length ? t : undefined;
  };

  // A ward round's entries (one save, one roundId) are one timeline item.
  const rounds = new Map<string, ProblemProgressEntry[]>();
  for (const e of r.progress ?? []) {
    if (!e.roundId) continue;
    rounds.set(e.roundId, [...(rounds.get(e.roundId) ?? []), e]);
  }
  for (const [roundId, list] of rounds) {
    const reviewed = list.filter(e => e.problemId);
    const general = list.find(e => !e.problemId);
    const changes = reviewed.filter(e => e.status).map(e => `${problemLabel.get(e.problemId!) || 'problem'} → ${words(e.status)}`);
    push({
      id: roundId, kind: 'ward_round', at: first(list[0].at, list[0].createdAt),
      title: 'Ward round',
      detail: join(
        reviewed.length ? `${reviewed.length} problem${reviewed.length === 1 ? '' : 's'} reviewed` : null,
        changes.slice(0, 2).join(', '),
        general?.tasks?.length ? `${general.tasks.length} task${general.tasks.length === 1 ? '' : 's'}` : null,
        list[0].authorName && `by ${list[0].authorName}`,
      ),
      summary: general?.note?.trim() || undefined,
      href: hubHref(pid, 'ward_round'),
      thumbs: entryThumbs(list.flatMap(e => e.photoIds ?? [])),
    });
  }

  for (const e of r.progress ?? []) {
    if (e.roundId) continue;
    const about = e.problemId ? problemLabel.get(e.problemId) || 'problem' : 'General progress note';
    const comp = e.complication?.name
      ? `${e.complication.anticipated ? 'anticipated' : 'unexpected'} ${e.complication.severity} complication: ${e.complication.name}`
      : null;
    push({
      id: e.id, kind: 'progress', at: first(e.at, e.createdAt),
      title: `${PROGRESS_TITLE[e.kind] || 'Progress'}: ${about}`,
      detail: join(e.intervention, e.response && `response ${words(e.response)}`, comp, e.note, e.authorName && `by ${e.authorName}`),
      status: e.status,
      href: hubHref(pid, 'visits'),
      thumbs: entryThumbs(e.photoIds),
    });
  }

  // Photos not already shown with a progress entry or a result: one item per day.
  const shownWithEntry = new Set((r.progress ?? []).flatMap(e => e.photoIds ?? []));
  const days = new Map<string, TimelinePhoto[]>();
  for (const p of r.photos ?? []) {
    if (shownWithEntry.has(p.id) || p.investigationId) continue;
    const at = first(p.takenAt);
    if (!at) continue;
    const k = `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`;
    days.set(k, [...(days.get(k) ?? []), p]);
  }
  for (const [k, list] of days) {
    const kinds = new Map<string, number>();
    for (const p of list) kinds.set(p.kind, (kinds.get(p.kind) ?? 0) + 1);
    const latest = list.reduce((a, b) => (new Date(b.takenAt) > new Date(a.takenAt) ? b : a));
    push({
      id: `photos:${k}`, kind: 'photo', at: first(latest.takenAt),
      title: list.length === 1 ? `Photo: ${PHOTO_KIND_LABEL[list[0].kind] || 'clinical'}` : `${list.length} photos`,
      detail: join(list.length > 1 ? [...kinds].map(([kind, n]) => `${n} ${(PHOTO_KIND_LABEL[kind as PatientPhoto['kind']] || kind).toLowerCase()}`).join(', ') : null, list.length === 1 ? list[0].caption : null),
      href: hubHref(pid, 'wounds'),
      thumbs: list.map(p => p.thumbDataUrl).filter(Boolean).slice(0, MAX_THUMBS),
    });
  }

  for (const item of substanceTimelineItems(pid, r.substanceAssessments, r.detoxEpisodes, r.detoxRecords)) push(item);
  for (const item of mdtTimelineItems(pid, r.mdtEntries)) push(item);
  for (const item of riskTimelineItems(pid, r.riskAssessments)) push(item);
  for (const item of adverseTimelineItems(pid, r.adverseEvents)) push(item);
  for (const item of consumableTimelineItems(pid, r.consumableRequests)) push(item);

  return out.sort((a, b) => b.at.getTime() - a.at.getTime() || a.kind.localeCompare(b.kind));
}

const flagTag = (x: Parameters<typeof resultFlag>[0]) => {
  const f = resultFlag(x);
  return f === 'critical_high' ? ' (HH)' : f === 'critical_low' ? ' (LL)' : f === 'high' ? ' (H)' : f === 'low' ? ' (L)' : '';
};

const PROGRESS_TITLE: Record<string, string> = {
  intervention: 'Intervention', response: 'Response', complication: 'Complication', review: 'Review', note: 'Progress note',
};

/** Address parts joined without empty commas ("5 Ogui Road, Enugu"). */
export function joinAddress(...parts: (string | null | undefined)[]): string {
  return parts.map(p => (p || '').trim().replace(/^,+|,+$/g, '').trim()).filter(Boolean).join(', ');
}

/**
 * A phone number as wa.me wants it: digits only, international. Nigerian
 * local numbers (0803…) become 234803…. Null if it is not a usable number.
 */
export function whatsappNumber(phone?: string | null): string | null {
  const raw = (phone || '').trim();
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('00')) digits = digits.slice(2);
  else if (!raw.startsWith('+') && digits.length === 11 && digits.startsWith('0')) digits = `234${digits.slice(1)}`;
  return digits.length >= 8 ? digits : null;
}
