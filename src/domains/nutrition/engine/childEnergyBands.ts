/**
 * Age-based energy needs for children aged 1 to 17 years (owner 31 Dec 2026:
 * children with a recorded weight and age get a 7-day plan). The figures are
 * the WHO/FAO/UNU 2004 energy requirements (kcal per kg a day, moderate
 * physical activity from 6 years), averaged across four age bands and given
 * by sex. They feed the wound engine's child path (woundNutritionTargets:
 * age-based needs plus 10–20%, protein 1.5–2.5 g/kg), so there is still one
 * engine.
 *
 * Owner-confirmed 31 Dec 2026. Under 1 year is not covered:
 * the paediatric dietitian plans infant feeds. Actual weight is used, so a
 * child far from the expected weight for age needs the dietitian's check.
 *
 * Pure: no database, no UI.
 */

export const CHILD_BANDS_CONFIRMED = true;

/** Shown with every child's plan (owner-confirmed 31 Dec 2026). */
export const CHILD_BANDS_NOTE =
  'Child energy bands: WHO/FAO/UNU 2004, by age and sex. Protein is capped at the adult wound range. Check the plan with the paediatric dietitian.';

/**
 * Under 5 years (owner 31 Dec 2026): the choking rule. The meal plan leaves
 * out whole nuts and hard raw pieces, and the plan, handout and PDF carry
 * this note.
 */
export const CHOKING_AGE_YEARS = 5;
export const CHOKING_NOTE =
  'Under 5 years, choking risk: no whole groundnuts, no whole grapes and no hard chunks. Chop food small or serve it soft, and stay with the child while they eat.';

/** Foods the planner leaves out for a child under 5 (planner catalogue ids): whole nuts, hard snacks, hard raw vegetables, tough meat. */
export const CHOKING_AVOID_IDS: readonly string[] = [
  'groundnut', 'cashew', 'tiger-nut', 'coconut', 'chin-chin', 'carrot-raw', 'cabbage-raw', 'coleslaw', 'cucumber', 'suya',
];

export interface ChildEnergyBand {
  /** Ages from (inclusive) to (exclusive), years. */
  fromYears: number;
  toYears: number;
  label: string;
  kcalPerKg: { male: number; female: number };
}

/** WHO/FAO/UNU 2004 (Human energy requirements, tables 4.5 and 4.6), averaged per band and rounded. */
export const CHILD_ENERGY_BANDS: readonly ChildEnergyBand[] = [
  { fromYears: 1, toYears: 4, label: '1–3 years', kcalPerKg: { male: 82, female: 79 } },
  { fromYears: 4, toYears: 9, label: '4–8 years', kcalPerKg: { male: 73, female: 69 } },
  { fromYears: 9, toYears: 14, label: '9–13 years', kcalPerKg: { male: 62, female: 55 } },
  { fromYears: 14, toYears: 18, label: '14–17 years', kcalPerKg: { male: 53, female: 45 } },
];

export const CHILD_BANDS_SOURCE = 'WHO/FAO/UNU 2004 human energy requirements';

/** The band for an age; null under 1 year or from 18. */
export function childEnergyBand(ageYears: number | null | undefined): ChildEnergyBand | null {
  if (typeof ageYears !== 'number' || !Number.isFinite(ageYears)) return null;
  return CHILD_ENERGY_BANDS.find(b => ageYears >= b.fromYears && ageYears < b.toYears) ?? null;
}

/** The child's age-based energy need, kcal a day; null when the age, sex or weight is missing or out of the bands. */
export function childAgeBasedKcal(ageYears: number | null | undefined, sex: 'male' | 'female' | null | undefined, weightKg: number | null | undefined): number | null {
  const band = childEnergyBand(ageYears);
  if (!band || (sex !== 'male' && sex !== 'female')) return null;
  if (typeof weightKg !== 'number' || !Number.isFinite(weightKg) || weightKg <= 0) return null;
  return Math.round(band.kcalPerKg[sex] * weightKg);
}
