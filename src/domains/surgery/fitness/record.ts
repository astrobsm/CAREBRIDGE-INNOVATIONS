/**
 * The saved assessment: a row of the existing calculatorResults table (cloud
 * calculator_results), calculatorType 'surgical_fitness', context 'pre_op',
 * tied to the surgery. No schema change: the inputs, the clinician's overrides,
 * the assessment summary, the edited note and any assisted analysis live in
 * input_values (JSONB). Pure; store.ts writes it.
 *
 * Note: review-share links include calculatorResults, so an external reviewer
 * of this patient sees the saved assessment (they are part of the care team).
 */
import type { CalculatorResult } from '../../../types';
import { contentKey, type SignOff } from '../../../utils/clinicianSignOff';
import type { AssistedResult } from './assisted';
import type { FitnessOverrides } from './inputs';
import { VERDICT_LABEL, type FitnessAssessment, type FitnessInputs } from './types';

export const FITNESS_CALCULATOR_TYPE = 'surgical_fitness' as const;

export interface FitnessRecordPayload {
  version: 1;
  engineVersion: string;
  inputs: FitnessInputs;
  overrides: FitnessOverrides;
  summary: { verdict: FitnessAssessment['verdict']; reasons: FitnessAssessment['reasons']; numbers: FitnessAssessment['numbers']; ageBand: string; mealPlan: FitnessAssessment['mealPlan'] };
  note: string;
  assisted?: AssistedResult | null;
  /** The meal plan opened from this assessment, if any. */
  mealPlanLink?: { url: string; at: string } | null;
  /** The clinician's sign-off; valid only while the verdict and note match its key (fitnessSignKey). */
  signOff?: SignOff | null;
}

export interface FitnessSaveInput {
  id?: string;
  patientId: string;
  patientName?: string;
  hospitalId?: string;
  surgeryId?: string | null;
  inputs: FitnessInputs;
  overrides: FitnessOverrides;
  assessment: FitnessAssessment;
  note: string;
  assisted?: AssistedResult | null;
  mealPlanLink?: { url: string; at: string } | null;
  signOff?: SignOff | null;
  by: { id: string; name?: string; role?: string };
  now: string;
}

const RISK: Record<FitnessAssessment['verdict'], CalculatorResult['riskLevel']> = { proceed: 'low', proceed_with_precautions: 'moderate', optimise: 'high', postpone: 'very_high' };

/** The row. Images in the inputs are kept (already downscaled and redacted). */
export function buildFitnessRecord(s: FitnessSaveInput, newId: () => string): CalculatorResult {
  const a = s.assessment;
  const payload: FitnessRecordPayload = {
    version: 1, engineVersion: a.engineVersion, inputs: s.inputs, overrides: s.overrides,
    summary: { verdict: a.verdict, reasons: a.reasons, numbers: a.numbers, ageBand: a.ageBand, mealPlan: a.mealPlan },
    note: s.note, assisted: s.assisted ?? null, mealPlanLink: s.mealPlanLink ?? null, signOff: s.signOff ?? null,
  };
  return {
    id: s.id ?? newId(),
    patientId: s.patientId,
    patientName: s.patientName,
    hospitalId: s.hospitalId,
    calculatorType: FITNESS_CALCULATOR_TYPE,
    calculatorName: 'Surgical fitness assessment',
    inputValues: payload as unknown as CalculatorResult['inputValues'],
    resultValue: VERDICT_LABEL[a.verdict],
    resultInterpretation: a.reasons.slice(0, 6).map(r => r.text).join(' | ').slice(0, 2000) || VERDICT_LABEL[a.verdict],
    riskLevel: RISK[a.verdict],
    recommendations: a.reasons.filter(r => r.level !== 'precaution').map(r => r.text).slice(0, 20),
    calculatedBy: s.by.id,
    calculatedByName: s.by.name,
    calculatedByRole: s.by.role,
    calculatedAt: s.now,
    notes: s.note,
    context: 'pre_op',
    surgeryId: s.surgeryId ?? undefined,
    band: a.verdict,
    createdAt: s.now,
    updatedAt: s.now,
  };
}

export function readFitnessPayload(r: CalculatorResult | null | undefined): FitnessRecordPayload | null {
  if (!r || r.calculatorType !== FITNESS_CALCULATOR_TYPE) return null;
  const p = r.inputValues as unknown as FitnessRecordPayload;
  return p && p.version === 1 && p.inputs ? p : null;
}

/** What a fitness sign-off covers: the verdict, the note and whether HIV is in the export. */
export const fitnessSignKey = (verdict: FitnessAssessment['verdict'], note: string, includeHiv: boolean): string =>
  contentKey('fitness', verdict, note.trim(), includeHiv);
