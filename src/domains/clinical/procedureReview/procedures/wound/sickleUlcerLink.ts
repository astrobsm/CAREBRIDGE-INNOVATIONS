/**
 * Where "Sickle cell ulcer care" opens: the patient's procedure review with
 * the sickle cell leg ulcer template chosen, so the patient is never typed.
 * Kept apart from the module so the patient page and the calculator do not
 * load the template to draw a link.
 */
export const SICKLE_ULCER_MODULE = 'sickle_cell_ulcer_review';

export const sickleUlcerReviewHref = (patientId: string, phase: 'wound_review' | 'follow_up' = 'wound_review') =>
  `/patients/${encodeURIComponent(patientId)}/procedure-review?module=${SICKLE_ULCER_MODULE}&phase=${phase}`;
