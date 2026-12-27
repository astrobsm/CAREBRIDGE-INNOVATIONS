/**
 * Facts in the patient record (registration comorbidities, medicines,
 * allergies) that the plan must respect when this review has not asked them
 * and no earlier review recorded them — e.g. a follow-up of a patient on
 * warfarin whose pre-op review was done elsewhere.
 *
 * Kept in its own file so a procedure module can read it without importing
 * coreRules (coreRules re-exports it).
 */
import type { PlanContext } from '../types';

export function recordFacts(ctx: Pick<PlanContext, 'patient'>) {
  const conds = ctx.patient.comorbidities.join(' | ');
  const meds = ctx.patient.medications.join(' | ');
  return {
    diabetes: /diabet|\bdm\b|t[12]dm/.test(conds) || /insulin|metformin|gliclazide|glibenclamide|glimepiride|sitagliptin|empagliflozin|dapagliflozin/.test(meds),
    advancedRenal: /dialysis|end.?stage (renal|kidney)|\besrd\b|\bckd\s*(stage\s*)?[45]\b|kidney failure|renal failure/.test(conds),
    anticoagulant: /warfarin|rivaroxaban|apixaban|edoxaban|dabigatran|enoxaparin|heparin|clopidogrel|ticagrelor|prasugrel/.test(meds),
    pregnant: /pregnan/.test(conds),
  };
}
