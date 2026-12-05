/**
 * Age bands and the age-specific ranges the fitness engine uses. Pure.
 *
 * The coarse groups (neonate, infant, child, adolescent, adult, older adult)
 * are the admission risk tools' own (admissions/risk/ageGroups); the bands
 * below only split them further where a threshold changes.
 */
import type { AgeGroup } from '../../admissions/risk/ageGroups';
import type { Sex } from './types';

export type AgeBand =
  | 'neonate' | 'infant_lt6m' | 'infant_6_23m' | 'child_2_4' | 'child_5_11' | 'adolescent_12_14' | 'adolescent_15_17'
  | 'adult' | 'older_65_79' | 'older_80' | 'unknown';

export const AGE_BAND_LABEL: Record<AgeBand, string> = {
  neonate: 'Neonate (under 28 days) range',
  infant_lt6m: 'Infant 1–5 months range',
  infant_6_23m: 'Infant/toddler 6–23 months range',
  child_2_4: 'Child 2–4 years range',
  child_5_11: 'Child 5–11 years range',
  adolescent_12_14: 'Adolescent 12–14 years range',
  adolescent_15_17: 'Adolescent 15–17 years range',
  adult: 'Adult range',
  older_65_79: 'Older adult (65–79) range',
  older_80: 'Older adult (80 and over) range',
  unknown: 'Age not recorded: adult range used',
};

export const yearsOf = (ageDays: number | null): number | null => (ageDays == null ? null : ageDays / 365.25);

export function ageBandOf(ageDays: number | null): AgeBand {
  if (ageDays == null || !Number.isFinite(ageDays)) return 'unknown';
  const y = ageDays / 365.25;
  const m = ageDays / 30.44;
  if (ageDays < 28) return 'neonate';
  if (m < 6) return 'infant_lt6m';
  if (m < 24) return 'infant_6_23m';
  if (y < 5) return 'child_2_4';
  if (y < 12) return 'child_5_11';
  if (y < 15) return 'adolescent_12_14';
  if (y < 18) return 'adolescent_15_17';
  if (y < 65) return 'adult';
  if (y < 80) return 'older_65_79';
  return 'older_80';
}

/** The admission tools' coarse group for the same age. */
export function coarseGroup(band: AgeBand): AgeGroup {
  switch (band) {
    case 'neonate': return 'neonate';
    case 'infant_lt6m': return 'infant';
    case 'infant_6_23m': return 'child';
    case 'child_2_4': case 'child_5_11': return 'child';
    case 'adolescent_12_14': case 'adolescent_15_17': return 'adolescent';
    case 'adult': return 'adult';
    case 'older_65_79': case 'older_80': return 'older_adult';
    default: return 'unknown';
  }
}

export const isChild = (b: AgeBand) => b !== 'adult' && b !== 'older_65_79' && b !== 'older_80' && b !== 'unknown';
export const isOlder = (b: AgeBand) => b === 'older_65_79' || b === 'older_80';
export const isInfant = (b: AgeBand) => b === 'neonate' || b === 'infant_lt6m' || (b === 'infant_6_23m');

// ── Anaemia: WHO 2024 (g/dL) ─────────────────────────────────────────────

export interface HbCutoff { anaemiaBelow: number; severeBelow: number; label: string; cite: string; note?: string }

/**
 * WHO 2024 Tables 2–3 (6 months and over). Under 6 months WHO gives no cut-off:
 * typical paediatric reference values are used and said to be so.
 */
export function hbCutoff(band: AgeBand, sex: Sex | null, pregnant?: boolean | null): HbCutoff {
  if (pregnant) return { anaemiaBelow: 11.0, severeBelow: 7.0, label: 'Pregnancy (WHO 2024; 2nd trimester 10.5)', cite: 'who2024hb' };
  switch (band) {
    case 'neonate': return { anaemiaBelow: 13.5, severeBelow: 10.0, label: 'Neonate (reference value, not a WHO cut-off)', cite: 'who2024hb', note: 'WHO 2024 gives no cut-off under 6 months; a term neonate below 13.5 g/dL is anaemic by usual reference ranges.' };
    case 'infant_lt6m': return { anaemiaBelow: 9.5, severeBelow: 7.0, label: 'Infant 1–5 months (reference value, not a WHO cut-off)', cite: 'who2024hb', note: 'WHO 2024 gives no cut-off under 6 months; the physiological nadir (about 9–11 g/dL at 6–12 weeks) is normal.' };
    case 'infant_6_23m': return { anaemiaBelow: 10.5, severeBelow: 7.0, label: '6–23 months (WHO 2024)', cite: 'who2024hb' };
    case 'child_2_4': return { anaemiaBelow: 11.0, severeBelow: 7.0, label: '24–59 months (WHO 2024)', cite: 'who2024hb' };
    case 'child_5_11': return { anaemiaBelow: 11.5, severeBelow: 8.0, label: '5–11 years (WHO 2024)', cite: 'who2024hb' };
    case 'adolescent_12_14': return { anaemiaBelow: 12.0, severeBelow: 8.0, label: '12–14 years (WHO 2024)', cite: 'who2024hb' };
    default:
      return sex === 'male'
        ? { anaemiaBelow: 13.0, severeBelow: 8.0, label: 'Men 15 and over (WHO 2024)', cite: 'who2024hb' }
        : { anaemiaBelow: 12.0, severeBelow: 8.0, label: sex === 'female' ? 'Non-pregnant women 15 and over (WHO 2024)' : 'Adult, sex not recorded (WHO 2024 women\'s cut-off)', cite: 'who2024hb' };
  }
}

// ── Vital signs by age (APLS) ────────────────────────────────────────────

export interface VitalRange { hr: [number, number]; rr: [number, number]; sbp: [number, number]; label: string }

export function vitalRange(band: AgeBand): VitalRange {
  switch (band) {
    case 'neonate': case 'infant_lt6m': return { hr: [110, 160], rr: [30, 40], sbp: [70, 90], label: 'Under 1 year (APLS)' };
    case 'infant_6_23m': return { hr: [100, 150], rr: [25, 35], sbp: [80, 95], label: '1–2 years (APLS; 6–11 months use the under-1 range)' };
    case 'child_2_4': return { hr: [95, 140], rr: [25, 30], sbp: [80, 100], label: '2–5 years (APLS)' };
    case 'child_5_11': return { hr: [80, 120], rr: [20, 25], sbp: [90, 110], label: '5–12 years (APLS)' };
    case 'adolescent_12_14': case 'adolescent_15_17': return { hr: [60, 100], rr: [15, 20], sbp: [100, 120], label: 'Over 12 years (APLS)' };
    default: return { hr: [50, 100], rr: [12, 20], sbp: [100, 140], label: 'Adult' };
  }
}

/** Post-conceptional age in weeks, for ex-premature infants. */
export function postConceptionalWeeks(ageDays: number | null, gestationAtBirthWeeks: number | null | undefined): number | null {
  if (ageDays == null || gestationAtBirthWeeks == null || !Number.isFinite(gestationAtBirthWeeks)) return null;
  return Math.round((gestationAtBirthWeeks + ageDays / 7) * 10) / 10;
}
