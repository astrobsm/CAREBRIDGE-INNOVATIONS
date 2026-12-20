/**
 * Lab tests a home-care plan can schedule: a short list, drafted for the
 * owner to confirm (OWNER_CONFIRMED). Each test is made of the Laboratory
 * page's own test lines (same names, specimens and units), one line per
 * result, so every result can be entered there and plotted on a trend chart.
 *
 * Owner decisions (18 Dec 2026): the short list, not the whole lab list; the
 * request is made one day before the test is due and goes straight to the
 * lab (staff can cancel it there).
 */
import type { LabCategory } from '../../../types';

/** False until the owner confirms the list of tests and how often they can be repeated. */
export const OWNER_CONFIRMED = true; // Owner signed off 20 Dec 2026 (ownerSignoff.test.ts pins the content).

/** Days before the due date that the lab request is made. */
export const LEAD_DAYS = 1;

/** A due date more than this many days past is not requested any more (the next one will be). */
export const STALE_DAYS = 7;

/** The `source` of a lab request made from a home-care plan. */
export const HOME_CARE_LAB_SOURCE = 'home-care';

export interface LabLine { name: string; specimen: string; unit?: string; refRange?: string }

export interface HomeLabTest {
  id: string;
  label: string;
  /** The short name used in lists ("FBC"). */
  short: string;
  category: LabCategory;
  /** The Laboratory page's test lines, in its order. */
  lines: LabLine[];
  /** A wound swab needs the wound site. */
  needsSite?: boolean;
}

export const HOME_LAB_TESTS: HomeLabTest[] = [
  {
    id: 'fbc', label: 'Full blood count (FBC)', short: 'FBC', category: 'haematology',
    lines: [
      { name: 'Haemoglobin', specimen: 'EDTA Blood', unit: 'g/dL', refRange: 'M: 13-17, F: 12-16' },
      { name: 'PCV/Haematocrit', specimen: 'EDTA Blood', unit: '%', refRange: 'M: 40-54, F: 36-48' },
      { name: 'White Blood Cell Count', specimen: 'EDTA Blood', unit: 'x10⁹/L', refRange: '4.0-11.0' },
      { name: 'Platelet Count', specimen: 'EDTA Blood', unit: 'x10⁹/L', refRange: '150-400' },
    ],
  },
  {
    id: 'eucr', label: 'Electrolytes, urea and creatinine (E/U/Cr)', short: 'E/U/Cr', category: 'biochemistry',
    lines: [
      { name: 'Sodium', specimen: 'Serum', unit: 'mmol/L', refRange: '135-145' },
      { name: 'Potassium', specimen: 'Serum', unit: 'mmol/L', refRange: '3.5-5.0' },
      { name: 'Urea', specimen: 'Serum', unit: 'mmol/L', refRange: '2.5-6.7' },
      { name: 'Creatinine', specimen: 'Serum', unit: 'µmol/L', refRange: 'M: 62-106, F: 44-80' },
    ],
  },
  {
    id: 'lft', label: 'Liver function tests (LFT)', short: 'LFT', category: 'biochemistry',
    lines: [
      { name: 'Total Protein', specimen: 'Serum', unit: 'g/L', refRange: '60-80' },
      { name: 'Albumin', specimen: 'Serum', unit: 'g/L', refRange: '35-50' },
      { name: 'Total Bilirubin', specimen: 'Serum', unit: 'µmol/L', refRange: '5-21' },
      { name: 'ALT/SGPT', specimen: 'Serum', unit: 'U/L', refRange: '7-56' },
      { name: 'AST/SGOT', specimen: 'Serum', unit: 'U/L', refRange: '10-40' },
      { name: 'ALP', specimen: 'Serum', unit: 'U/L', refRange: '44-147' },
    ],
  },
  {
    id: 'albumin', label: 'Serum albumin', short: 'Albumin', category: 'biochemistry',
    lines: [{ name: 'Albumin', specimen: 'Serum', unit: 'g/L', refRange: '35-50' }],
  },
  {
    id: 'rbs', label: 'Random blood glucose', short: 'RBS', category: 'biochemistry',
    lines: [{ name: 'Random Blood Glucose', specimen: 'Fluoride Blood', unit: 'mmol/L', refRange: '<7.8' }],
  },
  {
    id: 'fbs', label: 'Fasting blood glucose', short: 'FBS', category: 'biochemistry',
    lines: [{ name: 'Fasting Blood Glucose', specimen: 'Fluoride Blood', unit: 'mmol/L', refRange: '3.9-5.6' }],
  },
  {
    id: 'hba1c', label: 'HbA1c', short: 'HbA1c', category: 'biochemistry',
    lines: [{ name: 'HbA1c', specimen: 'EDTA Blood', unit: '%', refRange: '<5.7' }],
  },
  {
    id: 'crp', label: 'C-reactive protein (CRP)', short: 'CRP', category: 'biochemistry',
    lines: [{ name: 'CRP', specimen: 'Serum', unit: 'mg/L', refRange: '<5' }],
  },
  {
    id: 'wound_swab', label: 'Wound swab M/C/S', short: 'Wound swab', category: 'microbiology', needsSite: true,
    lines: [{ name: 'Wound Swab M/C/S', specimen: 'Wound Swab' }],
  },
  {
    id: 'urine_mcs', label: 'Urine M/C/S', short: 'Urine M/C/S', category: 'microbiology',
    lines: [{ name: 'Urine M/C/S', specimen: 'Mid-stream Urine' }],
  },
];

export type HomeLabTestId = string;

export const labTestOf = (id: string): HomeLabTest | undefined => HOME_LAB_TESTS.find(t => t.id === id);

export const LAB_EVERY = [
  { id: 'once', label: 'once' },
  { id: 'weekly', label: 'every week' },
  { id: 'every_2_weeks', label: 'every 2 weeks' },
  { id: 'monthly', label: 'every month' },
  { id: 'every_3_months', label: 'every 3 months' },
] as const;
export type LabEvery = typeof LAB_EVERY[number]['id'];

export const labEveryLabel = (id: string) => LAB_EVERY.find(x => x.id === id)?.label ?? id;

/** One scheduled test in the plan. */
export interface LabScheduleItem {
  id: string;
  test: HomeLabTestId;
  every: LabEvery;
  /** YYYY-MM-DD: the first time it is due; the rest follow from `every`. */
  firstDue: string;
  /** The team member who takes the sample at home; empty = the lab takes it (or the patient goes to the lab). */
  collectedBy?: string;
  /** Wound swab: the wound site. */
  site?: string;
  note?: string;
}
