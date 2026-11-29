/**
 * Risk assessments: one history (calculatorResults rows), read and written
 * the same way everywhere. Pure — the Dexie writes are in service.ts.
 *
 *   buildRiskRecord      a row for any capture point
 *   riskRecordId         the stable id of a capture point that can be saved
 *                        again (registration, admission, a clerking, a pre-op
 *                        workflow, a procedure review): saving again updates
 *                        that row instead of adding another
 *   seriesOf / latestOf  the patient's trend, oldest first / the newest
 *   changeOf             the newest against the one before: better / worse
 *   reassessmentDue      what is due for an inpatient, and when (below)
 *   riskTodayTasks       those as Today tasks ("Braden due", "Caprini due — pre-op")
 *   riskTimelineItems    the first assessment of each kind and every band change
 *
 * REASSESSMENT SCHEDULE (inpatients; owner to confirm):
 *   Braden   daily — due the day after the last one (on the day of admission
 *            when there is none since admission). Not under 8 (Braden Q).
 *   Caprini  on admission (none since the admission day);
 *            before surgery — one within the 2 days before an operation that
 *            is booked, due the day before;
 *            after surgery — one after the operation day, due the day after;
 *            and at least weekly — 7 days after the last one.
 *            Not under 16 (outside NICE NG89).
 * Outpatients: re-scored at each clerking / follow-up (the forms prefill the
 * last values); no Today task.
 * "When the condition changes" is a clinical judgement: the ward round's
 * quick re-score is there for it.
 */
import type { CalculatorResult } from '../../types';
import {
  RISK_CONTEXT_LABEL, RISK_NAME, RISK_SHORT, type RiskAssessmentRecord, type RiskBand, type RiskContext, type RiskScoreType,
} from './records';
import { bandLabel, bandOf, bandRank, riskLevelOf } from './scoring';

type DayKey = string;
const pad = (n: number) => String(n).padStart(2, '0');
export const dayKeyOfDate = (d: Date): DayKey => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (v: unknown): Date | null => {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};
const dayOf = (v: unknown): DayKey | null => { const d = dateOf(v); return d ? dayKeyOfDate(d) : null; };
export function addDays(key: DayKey, n: number): DayKey {
  const [y, m, d] = key.split('-').map(Number);
  return dayKeyOfDate(new Date(y, m - 1, d + n));
}
const shortDay = (key: DayKey) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };

// ── Records ────────────────────────────────────────────────────────────────

export interface RiskActor { id: string; name?: string; role?: string }

export interface NewRiskAssessment {
  type: RiskScoreType;
  score: number;
  patientId: string;
  patientName?: string;
  hospitalId?: string;
  context: RiskContext;
  encounterId?: string;
  admissionId?: string;
  surgeryId?: string;
  /** The items ticked / subscale scores. */
  inputs?: Record<string, number | string | boolean>;
  /** Plan lines / recommendations shown with it. */
  recommendations?: string[];
  notes?: string;
  /** When it was assessed (ISO). */
  at: string;
  by: RiskActor;
  /** A stable id (riskRecordId) to update the same row on a repeat save. */
  id?: string;
  /** Kept when the row already existed. */
  createdAt?: string;
}

/** A stable id for a capture point that can be saved more than once. */
export const riskRecordId = (type: RiskScoreType, context: RiskContext, ref: string) => `risk-${type}-${context}-${ref}`;

export function buildRiskRecord(n: NewRiskAssessment, uuid: () => string, nowIso: string): RiskAssessmentRecord {
  const score = Math.round(n.score);
  const band = bandOf(n.type, score);
  return {
    id: n.id ?? uuid(),
    patientId: n.patientId,
    ...(n.patientName ? { patientName: n.patientName } : {}),
    ...(n.hospitalId ? { hospitalId: n.hospitalId } : {}),
    ...(n.encounterId ? { encounterId: n.encounterId } : {}),
    ...(n.admissionId ? { admissionId: n.admissionId } : {}),
    ...(n.surgeryId ? { surgeryId: n.surgeryId } : {}),
    calculatorType: n.type,
    calculatorName: RISK_NAME[n.type],
    inputValues: n.inputs ?? {},
    resultValue: String(score),
    score,
    band,
    resultInterpretation: `${RISK_SHORT[n.type]} ${score} — ${bandLabel(n.type, band)}`,
    riskLevel: riskLevelOf(n.type, band),
    recommendations: n.recommendations ?? [],
    context: n.context,
    calculatedBy: n.by.id,
    ...(n.by.name ? { calculatedByName: n.by.name } : {}),
    ...(n.by.role ? { calculatedByRole: n.by.role } : {}),
    calculatedAt: n.at,
    ...(n.notes ? { notes: n.notes } : {}),
    createdAt: n.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
}

const isRiskType = (t: unknown): t is RiskScoreType => t === 'caprini' || t === 'braden';

/** The score of a calculator row, whether written here (score) or only as resultValue. */
export function scoreOf(r: Pick<CalculatorResult, 'resultValue'> & { score?: number }): number | null {
  const v = typeof r.score === 'number' ? r.score : Number(String(r.resultValue ?? '').trim());
  return Number.isFinite(v) ? v : null;
}

export interface RiskPoint {
  id: string;
  type: RiskScoreType;
  at: string;
  day: DayKey;
  score: number;
  band: RiskBand;
  context?: RiskContext | string;
  by?: string;
  encounterId?: string;
  admissionId?: string;
  surgeryId?: string;
  inputs?: Record<string, number | string | boolean>;
}

export function toPoint(r: CalculatorResult): RiskPoint | null {
  if (!isRiskType(r.calculatorType)) return null;
  const score = scoreOf(r);
  const at = dateOf(r.calculatedAt);
  if (score == null || !at) return null;
  return {
    id: r.id, type: r.calculatorType, at: at.toISOString(), day: dayKeyOfDate(at), score,
    band: (r.band as RiskBand) || bandOf(r.calculatorType, score), context: r.context,
    by: r.calculatedByName, encounterId: r.encounterId, admissionId: r.admissionId, surgeryId: r.surgeryId, inputs: r.inputValues,
  };
}

/** One kind of assessment for a patient, oldest first. */
export function seriesOf(records: CalculatorResult[], type: RiskScoreType): RiskPoint[] {
  return records.filter(r => r.calculatorType === type).map(toPoint).filter((p): p is RiskPoint => !!p)
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

export function latestOf(records: CalculatorResult[], type: RiskScoreType): RiskPoint | null {
  const s = seriesOf(records, type);
  return s[s.length - 1] ?? null;
}

export interface RiskChange {
  from: RiskPoint;
  to: RiskPoint;
  delta: number;
  bandChanged: boolean;
  /** Clinically: Caprini up is worse, Braden down is worse. */
  direction: 'better' | 'worse' | 'same';
  text: string;
}

export function changeBetween(from: RiskPoint, to: RiskPoint): RiskChange {
  const delta = to.score - from.score;
  const worse = to.type === 'caprini' ? delta > 0 : delta < 0;
  const direction = delta === 0 ? 'same' : worse ? 'worse' : 'better';
  const bandChanged = from.band !== to.band;
  const sign = delta > 0 ? `+${delta}` : String(delta);
  const text = delta === 0
    ? `unchanged since ${shortDay(from.day)} (${from.score})`
    : `${sign} since ${shortDay(from.day)} (${from.score} → ${to.score})${bandChanged ? `: ${bandLabel(to.type, from.band)} → ${bandLabel(to.type, to.band)}` : ''}`;
  return { from, to, delta, bandChanged, direction, text };
}

/** The newest against the one before it (null with fewer than two). */
export function changeOf(series: RiskPoint[]): RiskChange | null {
  if (series.length < 2) return null;
  return changeBetween(series[series.length - 2], series[series.length - 1]);
}

/** A new score against the last one stored (for the follow-up's "change" line). */
export function changeFromLast(last: RiskPoint | null | undefined, type: RiskScoreType, score: number, at: string): RiskChange | null {
  if (!last) return null;
  const d = dateOf(at) ?? new Date();
  return changeBetween(last, { ...last, id: 'new', score, band: bandOf(type, score), at: d.toISOString(), day: dayKeyOfDate(d) });
}

// ── Reassessment schedule ──────────────────────────────────────────────────

export type DueReason = 'daily' | 'admission' | 'weekly' | 'pre_op' | 'post_op';

export interface DueItem {
  type: RiskScoreType;
  reason: DueReason;
  dueDay: DayKey;
  title: string;
  why: string;
  surgeryId?: string;
  last?: RiskPoint | null;
}

export interface ScheduleAdmission { id: string; patientId: string; admissionDate: Date | string; status: string }
export interface ScheduleSurgery {
  id: string; patientId?: string; scheduledDate: Date | string; status: string; procedureName?: string;
  actualEndTime?: Date | string; actualStartTime?: Date | string;
}

const DONE_OP = new Set(['completed']);
const DEAD_OP = new Set(['cancelled', 'postponed']);
/** Days before an operation within which a Caprini counts as the pre-op one. */
export const PRE_OP_WINDOW_DAYS = 2;
export const CAPRINI_WEEKLY_DAYS = 7;

const lastLine = (p: RiskPoint | null | undefined) => (p ? `Last ${RISK_SHORT[p.type]} ${p.score} (${bandLabel(p.type, p.band)}) on ${shortDay(p.day)}` : 'Not assessed yet');

/**
 * What is due for an admitted patient (the active admission only). Children:
 * no Caprini under 16 and no Braden under 8 (their validated tools differ).
 */
export function reassessmentDue(i: {
  records: CalculatorResult[]; admission: ScheduleAdmission | null | undefined; surgeries?: ScheduleSurgery[]; today: DayKey; ageYears?: number | null;
}): DueItem[] {
  const a = i.admission;
  if (!a || a.status !== 'active') return [];
  const admDay = dayOf(a.admissionDate);
  if (!admDay) return [];
  const out: DueItem[] = [];
  const age = i.ageYears;

  if (age == null || age >= 8) {
    const braden = seriesOf(i.records, 'braden');
    const sinceAdm = braden.filter(p => p.day >= admDay);
    const last = sinceAdm[sinceAdm.length - 1] ?? null;
    const dueDay = last ? addDays(last.day, 1) : admDay;
    out.push({ type: 'braden', reason: last ? 'daily' : 'admission', dueDay, title: 'Braden due', why: `${last ? 'Daily reassessment' : 'On admission'} · ${lastLine(braden[braden.length - 1])}`, last });
  }

  if (age == null || age >= 16) {
    const cap = seriesOf(i.records, 'caprini');
    const lastAny = cap[cap.length - 1] ?? null;
    const sinceAdm = cap.filter(p => p.day >= admDay);
    if (!sinceAdm.length) {
      out.push({ type: 'caprini', reason: 'admission', dueDay: admDay, title: 'Caprini due — on admission', why: `VTE risk on every admission (NICE NG89) · ${lastLine(lastAny)}`, last: lastAny });
    } else {
      const last = sinceAdm[sinceAdm.length - 1];
      const weekly = addDays(last.day, CAPRINI_WEEKLY_DAYS);
      out.push({ type: 'caprini', reason: 'weekly', dueDay: weekly, title: 'Caprini due — weekly reassessment', why: `At least weekly while admitted · ${lastLine(last)}`, last });
    }
    for (const s of i.surgeries ?? []) {
      if (DEAD_OP.has(s.status)) continue;
      const opDay = dayOf(s.actualEndTime ?? s.actualStartTime ?? s.scheduledDate);
      if (!opDay || opDay < admDay) continue;
      const name = s.procedureName ? ` (${s.procedureName})` : '';
      if (DONE_OP.has(s.status) || s.status === 'in-progress') {
        const end = dateOf(s.actualEndTime)?.toISOString();
        const after = cap.some(p => p.day > opDay || (p.day === opDay && (p.context === 'post_op' || (!!end && p.at >= end))));
        if (!after) out.push({ type: 'caprini', reason: 'post_op', dueDay: addDays(opDay, 1), surgeryId: s.id, title: 'Caprini due — post-op', why: `Reassess after the operation${name} · ${lastLine(lastAny)}`, last: lastAny });
      } else if (opDay >= i.today) {
        const from = addDays(opDay, -PRE_OP_WINDOW_DAYS);
        const before = cap.some(p => p.day >= from && p.day <= opDay && p.context !== 'post_op');
        if (!before) {
          const due = addDays(opDay, -1);
          out.push({ type: 'caprini', reason: 'pre_op', dueDay: due < i.today ? i.today : due, surgeryId: s.id, title: 'Caprini due — pre-op', why: `Before the operation on ${shortDay(opDay)}${name} · ${lastLine(lastAny)}`, last: lastAny });
        }
      }
    }
  }
  return out;
}

export interface RiskTask {
  key: string;
  source: 'risk_reassessment';
  title: string;
  patientId: string;
  why: string;
  dueDay: DayKey;
  href: string;
}

const wardHref = (patientId: string) => `/patients/${encodeURIComponent(patientId)}?tab=ward_round`;

/** Today tasks for every admitted patient's due reassessments. */
export function riskTodayTasks(i: {
  admissions: ScheduleAdmission[]; records: CalculatorResult[]; surgeries?: ScheduleSurgery[]; today: DayKey; ageOf?: (patientId: string) => number | null | undefined;
}): RiskTask[] {
  const byPatient = new Map<string, CalculatorResult[]>();
  for (const r of i.records) if (r.patientId) { const l = byPatient.get(r.patientId) ?? []; l.push(r); byPatient.set(r.patientId, l); }
  const out: RiskTask[] = [];
  const seen = new Set<string>();
  for (const a of i.admissions) {
    if (a.status !== 'active' || !a.patientId || seen.has(a.patientId)) continue;
    seen.add(a.patientId);
    const due = reassessmentDue({
      records: byPatient.get(a.patientId) ?? [], admission: a, today: i.today, ageYears: i.ageOf?.(a.patientId),
      surgeries: (i.surgeries ?? []).filter(s => s.patientId === a.patientId),
    });
    for (const d of due) {
      out.push({
        key: `risk-due:${a.patientId}:${d.type}:${d.reason}${d.surgeryId ? `:${d.surgeryId}` : ''}`, source: 'risk_reassessment',
        title: d.title, patientId: a.patientId, why: d.why, dueDay: d.dueDay, href: wardHref(a.patientId),
      });
    }
  }
  return out;
}

// ── Timeline ───────────────────────────────────────────────────────────────

export interface RiskTimelineItem { id: string; kind: 'risk'; at: Date; title: string; detail?: string; status?: string; href: string }

/** The first assessment of each kind, and every band change after it. */
export function riskTimelineItems(patientId: string, records: CalculatorResult[] = []): RiskTimelineItem[] {
  const out: RiskTimelineItem[] = [];
  for (const type of ['caprini', 'braden'] as const) {
    const s = seriesOf(records, type);
    s.forEach((p, idx) => {
      const prev = idx > 0 ? s[idx - 1] : null;
      if (prev && prev.band === p.band) return;
      const ctx = p.context && (RISK_CONTEXT_LABEL as Record<string, string>)[p.context];
      const worse = prev ? bandRank(type, p.band) > bandRank(type, prev.band) : false;
      out.push({
        id: `risk:${p.id}`, kind: 'risk', at: new Date(p.at),
        title: prev
          ? `${RISK_SHORT[type]} ${worse ? 'worse' : 'better'}: ${bandLabel(type, prev.band)} → ${bandLabel(type, p.band)} (${p.score})`
          : `${RISK_SHORT[type]} ${p.score} — ${bandLabel(type, p.band)}`,
        detail: [ctx && `at ${ctx}`, prev && `was ${prev.score} on ${shortDay(prev.day)}`, p.by && `by ${p.by}`].filter(Boolean).join(' · ') || undefined,
        status: worse ? 'worse' : undefined,
        href: `/patients/${encodeURIComponent(patientId)}?tab=results`,
      });
    });
  }
  return out;
}
