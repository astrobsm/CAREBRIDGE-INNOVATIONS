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
  /**
   * Date the owner confirmed the clinical content (codes, investigations,
   * medicines, VTE, fluids, nutrition, follow-up rules), or null while DRAFT.
   * The patient handout wording is confirmed separately
   * (CONDITION_HANDOUT_WORDING_CONFIRMED). Confirmation never skips the
   * consultant's approval of each plan.
   */
  ownerConfirmed: string | null;
}

export const CONDITION_REVIEWS: readonly ConditionReviewEntry[] = [
  { moduleId: 'diabetic_foot_ulcer_review', label: 'Diabetic foot ulcer', built: true, ownerConfirmed: '2026-12-27' },
  { moduleId: 'pressure_sore_review', label: 'Pressure sore', built: true, ownerConfirmed: '2026-12-27' },
  { moduleId: 'tendon_injury_upper_limb_review', label: 'Tendon injury – upper limb', built: true, ownerConfirmed: '2026-12-27' },
  { moduleId: 'tendon_injury_lower_limb_review', label: 'Tendon injury – lower limb', built: true, ownerConfirmed: '2026-12-27' },
  { moduleId: 'hand_infection_review', label: 'Hand infection', built: true, ownerConfirmed: '2026-12-27' },
  // Stages 4 and 5: owner-confirmed in the sign-off walk of 27 Dec 2026.
  { moduleId: 'venous_leg_ulcer_review', label: 'Venous leg ulcer', built: true, ownerConfirmed: '2026-12-27' },
  { moduleId: 'cellulitis_abscess_review', label: 'Cellulitis / abscess', built: true, ownerConfirmed: '2026-12-27' },
  { moduleId: 'burns_review', label: 'Burns', built: true, ownerConfirmed: '2026-12-27' },
  { moduleId: 'keloid_scar_review', label: 'Keloid / hypertrophic scar', built: true, ownerConfirmed: '2026-12-27' },
  // The owner's 12 reviews, stage 1 (28 Dec 2026): owner-confirmed 29 Dec 2026.
  { moduleId: 'hidradenitis_review', label: 'Hidradenitis suppurativa', built: true, ownerConfirmed: '2026-12-29' },
  { moduleId: 'fournier_gangrene_review', label: 'Fournier\'s gangrene', built: true, ownerConfirmed: '2026-12-29' },
  { moduleId: 'scalp_tumour_review', label: 'Scalp tumour', built: true, ownerConfirmed: '2026-12-29' },
  { moduleId: 'albinism_skin_review', label: 'Skin cancer in albinism', built: true, ownerConfirmed: '2026-12-29' },
  // Stage 2 (29 Dec 2026): owner-confirmed 29 Dec 2026 (all 18 items as built).
  { moduleId: 'sjs_ten_review', label: 'Stevens-Johnson syndrome / TEN', built: true, ownerConfirmed: '2026-12-29' },
  { moduleId: 'drug_reaction_review', label: 'Drug reaction / skin wound care', built: true, ownerConfirmed: '2026-12-29' },
  { moduleId: 'abdominal_wound_review', label: 'Abdominal wound breakdown', built: true, ownerConfirmed: '2026-12-29' },
  { moduleId: 'open_fracture_review', label: 'Open fracture', built: true, ownerConfirmed: '2026-12-29' },
  // Stage 3 (29 Dec 2026): owner-confirmed 29 Dec 2026 (all 14 items as built).
  { moduleId: 'cleft_lip_palate_review', label: 'Cleft lip / palate', built: true, ownerConfirmed: '2026-12-29' },
  { moduleId: 'congenital_hand_review', label: 'Congenital hand difference', built: true, ownerConfirmed: '2026-12-29' },
  { moduleId: 'spina_bifida_review', label: 'Open spina bifida', built: true, ownerConfirmed: '2026-12-29' },
  { moduleId: 'vaginal_atresia_review', label: 'Vaginal atresia', built: true, ownerConfirmed: '2026-12-29' },
  // Owner request 30 Dec 2026: one review for any chronic leg ulcer that finds the cause
  // and hands over to the cause-specific review. Owner sign-off pending.
  { moduleId: 'chronic_leg_ulcer_review', label: 'Chronic leg ulcer', built: true, ownerConfirmed: '2026-12-30' },
];

export const conditionReviewHref = (patientId: string, moduleId: string, phase: 'wound_review' | 'follow_up' = 'wound_review') =>
  `/patients/${encodeURIComponent(patientId)}/procedure-review?module=${moduleId}&phase=${phase}`;

/**
 * The chips for the patient page: built condition reviews only. When the
 * patient already has a review of a condition (`reviewed` holds its module
 * id), its chip opens a follow-up, and a second chip starts a new episode.
 */
export function conditionReviewLinks(patientId: string, reviewed: ReadonlySet<string> = new Set()): { id: string; label: string; href: string }[] {
  return CONDITION_REVIEWS.filter(c => c.built).flatMap(c => reviewed.has(c.moduleId)
    ? [
      { id: `condition:${c.moduleId}`, label: `${c.label}: follow-up`, href: conditionReviewHref(patientId, c.moduleId, 'follow_up') },
      { id: `condition:${c.moduleId}:new`, label: `${c.label}: new episode`, href: conditionReviewHref(patientId, c.moduleId) },
    ]
    : [{ id: `condition:${c.moduleId}`, label: c.label, href: conditionReviewHref(patientId, c.moduleId) }]);
}

/** Module ids of the condition reviews this patient already has (not entered in error). */
export function reviewedConditions(encounters: { procedureReview?: { moduleId: string; status?: string } }[]): Set<string> {
  const ids = new Set(CONDITION_REVIEWS.map(c => c.moduleId));
  return new Set(encounters
    .filter(e => e.procedureReview && e.procedureReview.status !== 'entered_in_error' && ids.has(e.procedureReview.moduleId))
    .map(e => e.procedureReview!.moduleId));
}
