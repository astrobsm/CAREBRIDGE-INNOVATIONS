/**
 * Risk assessments (Caprini VTE, Braden pressure injury) and adverse events:
 * the stored shapes.
 *
 * RISK ASSESSMENTS are rows of the existing `calculatorResults` table (cloud
 * calculator_results), one per assessment, whoever did it and wherever:
 * registration, admission, the clerking, a follow-up, the ward round, the
 * pre-op workflow, a procedure review, or the standalone calculator saved to
 * the patient. One history, so the trend, the reassessment schedule and the
 * Today tasks read one place. The capture points keep writing their own
 * fields too (Patient.dvtRiskAssessment, Admission.riskAssessments, …) for
 * every existing reader.
 *
 * ADVERSE EVENTS (Dexie adverseEvents, cloud adverse_events) are side effects
 * and reactions to a medicine given (linked to the MAR administration) or to
 * an intervention (a dressing, contrast, a graft donor site, a procedure). A
 * reaction becomes part of the patient's allergy / intolerance list only when
 * a doctor confirms it and chooses to add it — never automatically.
 */
import type { CalculatorResult } from '../../types';

// ── Risk assessments ───────────────────────────────────────────────────────

export const RISK_SCORE_TYPES = ['caprini', 'braden'] as const;
export type RiskScoreType = typeof RISK_SCORE_TYPES[number];

export const RISK_CONTEXTS = [
  'registration', 'clerking', 'follow_up', 'admission', 'ward_round', 'pre_op', 'post_op', 'calculator',
] as const;
export type RiskContext = typeof RISK_CONTEXTS[number];

export const RISK_CONTEXT_LABEL: Record<RiskContext, string> = {
  registration: 'registration', clerking: 'clerking', follow_up: 'follow-up', admission: 'admission',
  ward_round: 'ward round', pre_op: 'pre-op', post_op: 'post-op', calculator: 'calculator',
};

export const RISK_NAME: Record<RiskScoreType, string> = { caprini: 'Caprini VTE risk', braden: 'Braden pressure-injury risk' };
export const RISK_SHORT: Record<RiskScoreType, string> = { caprini: 'Caprini', braden: 'Braden' };

/** Band ids, worst last for Caprini (higher = worse) and for Braden (lower score = worse). */
export type CapriniBand = 'very_low' | 'low' | 'moderate' | 'high' | 'very_high';
export type BradenBand = 'no_risk' | 'mild' | 'moderate' | 'high' | 'very_high';
export type RiskBand = CapriniBand | BradenBand;

/**
 * A risk assessment as stored: a CalculatorResult with the fields this domain
 * always sets. `resultValue` is the score as text (the cloud column is TEXT);
 * `score` is the same number.
 */
export type RiskAssessmentRecord = CalculatorResult & {
  calculatorType: RiskScoreType;
  score: number;
  band: RiskBand;
  context: RiskContext;
};

// ── Adverse events ─────────────────────────────────────────────────────────

export const AE_SEVERITIES = ['mild', 'moderate', 'severe', 'life_threatening'] as const;
export type AeSeverity = typeof AE_SEVERITIES[number];
export const AE_SEVERITY_LABEL: Record<AeSeverity, string> = {
  mild: 'Mild', moderate: 'Moderate', severe: 'Severe', life_threatening: 'Life-threatening',
};

export const AE_ACTIONS = ['continued', 'held', 'stopped', 'treated'] as const;
export type AeAction = typeof AE_ACTIONS[number];
export const AE_ACTION_LABEL: Record<AeAction, string> = {
  continued: 'Continued', held: 'Held (dose withheld)', stopped: 'Stopped', treated: 'Treated',
};

export const AE_KINDS = ['medication', 'intervention'] as const;
export type AeKind = typeof AE_KINDS[number];

export const INTERVENTION_TYPES = [
  'dressing', 'contrast', 'graft_donor_site', 'graft_recipient_site', 'flap', 'procedure', 'anaesthesia', 'transfusion', 'device', 'other',
] as const;
export type InterventionType = typeof INTERVENTION_TYPES[number];
export const INTERVENTION_LABEL: Record<InterventionType, string> = {
  dressing: 'Dressing / topical product', contrast: 'Contrast medium', graft_donor_site: 'Graft donor site',
  graft_recipient_site: 'Graft recipient site', flap: 'Flap', procedure: 'Procedure / operation', anaesthesia: 'Anaesthesia',
  transfusion: 'Blood transfusion', device: 'Device (NPWT, splint, catheter, line)', other: 'Other intervention',
};

/**
 * reported   recorded by whoever saw it (a nurse at the MAR, a doctor)
 * confirmed  a doctor confirmed it was a reaction to this medicine / intervention
 * refuted    a doctor judged it was not (kept for the record)
 * entered_in_error
 */
export const AE_STATUSES = ['reported', 'confirmed', 'refuted', 'entered_in_error'] as const;
export type AeStatus = typeof AE_STATUSES[number];

export interface AdverseEvent {
  id: string;
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  kind: AeKind;
  /** Medication: the medicine as written, and its lexicon key when the app knows it. */
  drug?: string;
  drugKey?: string;
  dose?: string;
  route?: string;
  /** The MAR administration this was recorded with (medicationCharts row and administration id). */
  chartId?: string;
  administrationId?: string;
  scheduledMedicationId?: string;
  prescriptionId?: string;
  /** Intervention: what was done, and what it links to. */
  intervention?: string;
  interventionType?: InterventionType;
  surgeryId?: string;
  planItemId?: string;
  progressEntryId?: string;
  /** The effects seen (quick picks from the drug database, or typed). */
  effects: string[];
  /** Free-text description. */
  description?: string;
  severity: AeSeverity;
  action: AeAction;
  /** What was given or done for it (when action is 'treated', or any time). */
  treatment?: string;
  /** When it started. */
  onsetAt: string;
  status: AeStatus;
  reportedBy: string;
  reportedByName?: string;
  reportedByRole?: string;
  /** The doctor's review: confirmed or refuted. */
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewNote?: string;
  /** Added to the patient's allergy / intolerance list at the doctor's choice, with the text added. */
  addedToAllergies?: boolean;
  allergyText?: string;
  errorReason?: string;
  createdAt: string;
  updatedAt: string;
}

/** What the confirmed reactions contribute to prescribing checks. */
export interface ConfirmedReaction {
  eventId: string;
  kind: AeKind;
  /** The medicine (kind 'medication') or the intervention. */
  agent: string;
  drugKey?: string;
  interventionType?: InterventionType;
  effects: string[];
  severity: AeSeverity;
  at: string;
}
