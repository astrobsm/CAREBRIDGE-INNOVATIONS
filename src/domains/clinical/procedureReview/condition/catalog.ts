/**
 * The condition reviews offered in "Open with this patient" on the patient
 * page. Kept apart from the modules so the patient page does not load the
 * templates to draw a chip. `built` turns a chip on; a test checks that a
 * built entry is a registered condition module and an unbuilt one is not,
 * so a chip never opens a review that does not exist.
 */
export interface ConditionReviewEntry {
  /** The procedure-review module id. */
  moduleId: string;
  label: string;
  built: boolean;
}

export const CONDITION_REVIEWS: readonly ConditionReviewEntry[] = [
  { moduleId: 'diabetic_foot_ulcer_review', label: 'Diabetic foot ulcer', built: true },
  { moduleId: 'pressure_sore_review', label: 'Pressure sore', built: false },
  { moduleId: 'tendon_injury_upper_limb_review', label: 'Tendon injury – upper limb', built: false },
  { moduleId: 'tendon_injury_lower_limb_review', label: 'Tendon injury – lower limb', built: false },
  { moduleId: 'hand_infection_review', label: 'Hand infection', built: false },
];

export const conditionReviewHref = (patientId: string, moduleId: string, phase: 'wound_review' | 'follow_up' = 'wound_review') =>
  `/patients/${encodeURIComponent(patientId)}/procedure-review?module=${moduleId}&phase=${phase}`;

/** The chips for the patient page: built condition reviews only. */
export function conditionReviewLinks(patientId: string): { id: string; label: string; href: string }[] {
  return CONDITION_REVIEWS.filter(c => c.built).map(c => ({ id: `condition:${c.moduleId}`, label: c.label, href: conditionReviewHref(patientId, c.moduleId) }));
}
