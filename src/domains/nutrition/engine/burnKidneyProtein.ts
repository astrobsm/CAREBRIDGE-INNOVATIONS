/**
 * Protein for a burn (or other catabolic wound) in a patient with chronic
 * kidney disease stage 4–5 who is NOT on dialysis.
 *
 * The two usual rules pull in opposite directions: burns want 1.5–2.0 g/kg/day
 * (ESPEN 2013) and metabolically stable CKD wants 0.55–0.8 g/kg/day (KDOQI
 * 2020). KDOQI's restriction is for metabolically STABLE patients only. For a
 * hospitalised, catabolic patient with kidney disease not on kidney replacement
 * therapy, ESPEN (AKI/CKD in hospital) starts at 1.0 g/kg/day and raises it
 * gradually to 1.3 g/kg/day as tolerated (urea watched). That range is used
 * here, with a prompt for the renal team and dietitian; once dialysis starts,
 * the burn range applies again.
 *
 * DRAFT (27 Dec 2026): proposed for the owner's sign-off. Until
 * BURN_CKD_PROTEIN_CONFIRMED is true every line carries "(DRAFT)".
 */

export const BURN_CKD_PROTEIN_CONFIRMED = false;

/** g/kg/day, actual (or adjusted, if obese) body weight. */
export const BURN_CKD_PROTEIN_G_PER_KG = { low: 1.0, high: 1.3 } as const;

/**
 * The evidence, kept here rather than in the nutrition config: released config
 * versions are frozen (stored assessments name them). If the owner confirms the
 * rule, the next config version should carry it as a range with this source.
 */
export const BURN_CKD_REFERENCE =
  'Fiaccadori E, Sabatino A, Barazzoni R, et al. ESPEN guideline on clinical nutrition in hospitalized patients with acute or chronic kidney disease. '
  + 'Clin Nutr. 2021;40(4):1644-1668. Practical version: Sabatino A, et al. Clin Nutr. 2024;43(9):2238-2254.';

/** eGFR below this (mL/min/1.73 m²) is CKD stage 4–5. */
export const CKD_STAGE_4_FROM_EGFR_BELOW = 30;

const draft = (s: string) => (BURN_CKD_PROTEIN_CONFIRMED ? s : `${s} (DRAFT)`);

/** The method label for the estimate. */
export const BURN_CKD_METHOD = draft('Burn with CKD stage 4–5, not on dialysis');

/** Travels with the figure wherever it is shown. */
export const BURN_CKD_WARNING = draft(
  'Burn with kidney disease stage 4–5 not on dialysis: protein starts at 1.0 g/kg a day and rises towards 1.3 g/kg as the urea allows. '
  + 'Not the burn range (1.5–2.0 g/kg) and not the kidney restriction. Renal team and dietitian to confirm; urea and potassium daily; '
  + 'if dialysis starts, the burn range applies',
);

/** When CKD is ticked but its stage is not known. */
export const CKD_STAGE_UNKNOWN_WARNING = draft(
  'Kidney disease not on dialysis, stage not recorded: the burn protein range is shown. If the eGFR is under 30, protein is 1.0–1.3 g/kg a day instead; '
  + 'physician to confirm',
);

/** CKD stage 3 (eGFR 30 and over) with a burn: the burn range stands, with a watch. */
export const CKD_STAGE_3_WARNING = draft(
  'Kidney disease (eGFR 30 or more) with a burn: the burn protein range is kept, as the catabolic state comes first. Urea daily; physician to confirm',
);
