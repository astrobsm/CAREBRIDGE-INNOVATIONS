/**
 * The clerking's "Risk assessments" block: what the forms store, what the
 * note, the summary and the plan say, and the rows written when the clerking
 * is SIGNED. Pure.
 *
 * Stored on the clerking (ClerkingData.riskScores / FollowUpData.riskScores),
 * not as calculatorResults rows, while the clerking is a draft or awaits a
 * doctor's approval: a nurse's clerking writes nothing active until a doctor
 * signs it (clerking/nurseClerking.ts). clerkingService.submitClerking writes
 * the rows (clerkingRiskRows) in the signing transaction, with a stable id per
 * encounter and kind, so a re-sign never duplicates them.
 */
import type { ClerkingData } from '../clinical/clerking/types';
import type { PatientContext } from '../clinical/clerking/engine';
import { patientFacts } from '../clinical/clerkingPlan/facts';
import { BRADEN_FROM_YEARS, pressurePlanLines, vtePlanLines, type RiskPlanLine, type VteContraindications } from './planLines';
import { buildRiskRecord, riskRecordId, type RiskActor, type RiskChange } from './riskAssessments';
import {
  BRADEN_KEYS, bandLabel, scoreBradenScores, scoreCapriniTicks, type BradenKey, type BradenScores, type CapriniFlagKey, type CapriniTicks,
} from './scoring';
import type { ConfirmedReaction, RiskAssessmentRecord } from './records';
import { heparinReaction } from './adverseEvents';

/** The VTE contraindications the clinician ticks (the rest are read from the clerking). */
export interface VteTicks { activeBleeding?: boolean; intracranialBleed?: boolean; thrombocytopenia?: boolean }

export interface ClerkingRiskScores {
  /** Age used for the Caprini age band, when the score was computed. */
  ageYears?: number | null;
  caprini?: {
    ticks: CapriniTicks;
    /** Items the app prefilled (shown as such; the clinician may untick them). */
    prefilled?: CapriniFlagKey[];
    /** The total as last computed in the form (null: no age). */
    score?: number | null;
    notAssessed?: boolean;
  };
  braden?: {
    scores: BradenScores;
    prefilled?: BradenKey[];
    score?: number | null;
    notAssessed?: boolean;
  };
  vte?: VteTicks;
  /** Follow-up: what it was before this visit (for the "change" line). */
  previous?: { caprini?: { score: number; at: string }; braden?: { score: number; at: string } };
}

export interface RiskFactsInput {
  rs: ClerkingRiskScores | undefined;
  ageYears: number | null | undefined;
  /** What the clerking knows besides the ticks. */
  facts?: Pick<VteContraindications, 'bleedingDisorder' | 'anticoagulated' | 'ckd' | 'liverDisease' | 'arterialDisease' | 'uncontrolledHypertension'>;
  allergies?: string[];
  reactions?: ConfirmedReaction[];
  inpatient?: boolean;
}

/** Contraindications from the ticks, the clerking, the allergy list and confirmed reactions. */
export function contraindicationsOf(i: RiskFactsInput): VteContraindications {
  const t = i.rs?.vte ?? {};
  const allergies = (i.allergies ?? []).join(' | ').toLowerCase();
  return {
    ...i.facts,
    activeBleeding: !!t.activeBleeding,
    intracranialBleed: !!t.intracranialBleed,
    thrombocytopenia: !!t.thrombocytopenia,
    heparinBarred: !!i.rs?.caprini?.ticks.heparinThrombocytopenia || /heparin|enoxaparin|dalteparin|tinzaparin|lmwh|clexane/.test(allergies) || heparinReaction(i.reactions ?? []),
  };
}

/** What the clerking itself says about bleeding, anticoagulation, kidneys, liver, arteries and blood pressure. */
export function clerkingVteFacts(data: ClerkingData, ctx: PatientContext): NonNullable<RiskFactsInput['facts']> {
  const f = patientFacts({ data, ctx });
  const pmh = data.history?.pmh || {};
  const sbp = Number(data.vitals?.bp_systolic), dbp = Number(data.vitals?.bp_diastolic);
  return {
    bleedingDisorder: pmh.bleeding_disorder?.status === 'Yes',
    anticoagulated: f.anticoagulated,
    ckd: f.ckd,
    liverDisease: f.liverDisease,
    arterialDisease: pmh.peripheral_arterial?.status === 'Yes',
    uncontrolledHypertension: (Number.isFinite(sbp) && sbp >= 230) || (Number.isFinite(dbp) && dbp >= 120),
  };
}

export interface RiskSummary {
  caprini: { score: number; band: string; items: string[] } | null;
  braden: { score: number; band: string } | null;
  /** "Caprini 4 (moderate VTE risk)". */
  phrases: string[];
  /** The note's RISK ASSESSMENTS block. */
  noteLines: string[];
  plan: RiskPlanLine[];
}

/** Scores, phrases, note lines and plan lines from the block as it stands. */
export function riskSummary(i: RiskFactsInput, change?: { caprini?: RiskChange | null; braden?: RiskChange | null }): RiskSummary {
  const rs = i.rs;
  const cap = rs?.caprini && !rs.caprini.notAssessed ? scoreCapriniTicks(i.ageYears, rs.caprini.ticks) : null;
  const brShown = i.ageYears == null || i.ageYears >= BRADEN_FROM_YEARS;
  const br = brShown && rs?.braden && !rs.braden.notAssessed ? scoreBradenScores(rs.braden.scores) : null;
  const phrases: string[] = [];
  const noteLines: string[] = [];
  const plan: RiskPlanLine[] = [];
  const c = contraindicationsOf(i);
  if (cap) {
    phrases.push(`Caprini ${cap.score} (${bandLabel('caprini', cap.band)} VTE risk)`);
    noteLines.push(`Caprini VTE risk: ${cap.score} — ${bandLabel('caprini', cap.band)}${cap.items.length ? ` (${cap.items.join('; ')})` : ''}${change?.caprini ? `; ${change.caprini.text}` : ''}`);
    plan.push(...vtePlanLines({ score: cap.score, band: cap.band, ageYears: i.ageYears, c }));
  } else if (rs?.caprini?.notAssessed) noteLines.push('Caprini VTE risk: not assessed');
  if (br) {
    phrases.push(`Braden ${br.score} (${bandLabel('braden', br.band)})`);
    noteLines.push(`Braden pressure-injury risk: ${br.score} — ${bandLabel('braden', br.band)}${change?.braden ? `; ${change.braden.text}` : ''}`);
    if (br.score <= 18) plan.push(...pressurePlanLines({ score: br.score, band: br.band, scores: rs!.braden!.scores, ageYears: i.ageYears, inpatient: i.inpatient }));
  } else if (rs?.braden?.notAssessed) noteLines.push('Braden: not assessed');
  else if (!brShown && rs?.braden) noteLines.push(`Braden: not used under ${BRADEN_FROM_YEARS} years (Braden Q / Glamorgan scale)`);
  for (const r of i.reactions ?? []) noteLines.push(`Confirmed adverse reaction: ${r.agent} — ${r.effects.join(', ') || 'reaction'} (${r.severity.replace('_', '-')})`);
  return {
    caprini: cap ? { score: cap.score, band: cap.band, items: cap.items } : null,
    braden: br ? { score: br.score, band: br.band } : null,
    phrases, noteLines, plan,
  };
}

/** The RISK ASSESSMENTS block of the generated note ('' when there is nothing to say). */
export function riskNarrative(s: RiskSummary): string {
  if (!s.noteLines.length && !s.plan.length) return '';
  const L = ['', 'RISK ASSESSMENTS', ...s.noteLines.map(l => `• ${l}`)];
  if (s.plan.length) L.push('Plan from the risk assessments:', ...s.plan.map(p => `  – ${p.text}`));
  return L.join('\n');
}

/** Fill the block from the last stored assessments (a follow-up starts from them). */
export function prefillFromLast(last: { caprini?: { inputs?: Record<string, unknown>; score: number; at: string } | null; braden?: { inputs?: Record<string, unknown>; score: number; at: string } | null }): ClerkingRiskScores {
  const rs: ClerkingRiskScores = { previous: {} };
  if (last.caprini) {
    const ticks: CapriniTicks = {};
    for (const [k, v] of Object.entries(last.caprini.inputs ?? {})) if (v === true) ticks[k as CapriniFlagKey] = true;
    rs.caprini = { ticks, prefilled: Object.keys(ticks) as CapriniFlagKey[] };
    rs.previous!.caprini = { score: last.caprini.score, at: last.caprini.at };
  }
  if (last.braden) {
    const scores: BradenScores = {};
    for (const k of BRADEN_KEYS) { const v = Number(last.braden.inputs?.[k]); if (Number.isInteger(v)) scores[k] = v; }
    rs.braden = { scores, prefilled: Object.keys(scores) as BradenKey[] };
    rs.previous!.braden = { score: last.braden.score, at: last.braden.at };
  }
  return rs;
}

/**
 * The calculatorResults rows for a SIGNED clerking: Caprini and Braden when
 * they were scored. Stable ids per encounter, so signing again updates them.
 */
export function clerkingRiskRows(enc: {
  id: string; patientId: string; hospitalId?: string; kind: 'initial' | 'follow_up'; data: { riskScores?: ClerkingRiskScores; visitAt?: string };
  admissionId?: string;
}, by: RiskActor, ts: string, uuid: () => string): RiskAssessmentRecord[] {
  const rs = enc.data.riskScores;
  if (!rs) return [];
  const context = enc.kind === 'initial' ? 'clerking' : 'follow_up';
  const at = enc.data.visitAt && !Number.isNaN(new Date(enc.data.visitAt).getTime()) ? new Date(enc.data.visitAt).toISOString() : ts;
  const out: RiskAssessmentRecord[] = [];
  const cap = rs.caprini && !rs.caprini.notAssessed ? scoreCapriniTicks(rs.ageYears, rs.caprini.ticks) : null;
  if (cap) {
    const inputs: Record<string, boolean | number> = Object.fromEntries(Object.entries(rs.caprini!.ticks).filter(([, v]) => v).map(([k]) => [k, true]));
    if (rs.ageYears != null) inputs.ageYears = rs.ageYears;
    out.push(buildRiskRecord({
      id: riskRecordId('caprini', context, enc.id), type: 'caprini', score: cap.score, patientId: enc.patientId, hospitalId: enc.hospitalId,
      context, encounterId: enc.id, admissionId: enc.admissionId, inputs, at, by, recommendations: cap.items,
    }, uuid, ts));
  }
  const br = rs.braden && !rs.braden.notAssessed && (rs.ageYears == null || rs.ageYears >= BRADEN_FROM_YEARS) ? scoreBradenScores(rs.braden.scores) : null;
  if (br) {
    out.push(buildRiskRecord({
      id: riskRecordId('braden', context, enc.id), type: 'braden', score: br.score, patientId: enc.patientId, hospitalId: enc.hospitalId,
      context, encounterId: enc.id, admissionId: enc.admissionId, inputs: { ...rs.braden!.scores } as Record<string, number>, at, by,
    }, uuid, ts));
  }
  return out;
}
