/**
 * Age-based energy needs for children aged 1 to 17 years (owner 31 Dec 2026:
 * children with a recorded weight and age get a 7-day plan). The figures are
 * the WHO/FAO/UNU 2004 energy requirements (kcal per kg a day, moderate
 * physical activity from 6 years), averaged across four age bands and given
 * by sex. They feed the wound engine's child path (woundNutritionTargets:
 * age-based needs plus 10–20%, protein 1.5–2.5 g/kg), so there is still one
 * engine.
 *
 * DRAFT until the owner confirms the bands. Under 1 year is not covered:
 * the paediatric dietitian plans infant feeds. Actual weight is used, so a
 * child far from the expected weight for age needs the dietitian's check.
 *
 * Pure: no database, no UI.
 */

export const CHILD_BANDS_CONFIRMED = false;

export const CHILD_BANDS_DRAFT_NOTE =
  "DRAFT: the child energy bands (WHO/FAO/UNU 2004, by age and sex) are awaiting the owner's confirmation. Check the plan with the paediatric dietitian.";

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
