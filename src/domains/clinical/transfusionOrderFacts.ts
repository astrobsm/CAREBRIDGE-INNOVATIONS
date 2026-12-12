/**
 * Facts a transfusion order states about the patient and the product.
 *
 * Every one of these is taken from the record or entered by the clinician.
 * None is assumed: an unknown blood group is not "O+", an unreported
 * screening test is "not done" rather than "negative", the ward comes from
 * the patient's admission or is typed in, and consent is whatever the
 * request recorded. The rate is prescribed by the clinician (no default), and
 * the volume of a unit is known only once the blood bank issues it, so it may
 * stay blank.
 */
import type { ScreeningTestResult, TransfusionScreeningTests } from '../../types';

export const BLOOD_GROUPS = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export const SCREENING_TESTS: { key: keyof TransfusionScreeningTests; label: string }[] = [
  { key: 'hiv', label: 'HIV' },
  { key: 'hbsAg', label: 'HBsAg' },
  { key: 'hcv', label: 'HCV' },
  { key: 'vdrl', label: 'VDRL' },
  { key: 'malaria', label: 'Malaria' },
];

export interface OrderFactsDraft {
  bloodGroup: BloodGroup | '';
  screening: Required<TransfusionScreeningTests>;
  wardBed: string;
  consentObtained: boolean;
  /** Rate of transfusion in mL/hour, as typed. Required. */
  rate: string;
  /** Volume per unit in mL, as typed. Optional: blank until a unit is issued. */
  volumePerUnit: string;
}

/** A positive number typed into a box, or undefined when blank or not a positive number. */
export function readPositiveNumber(raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** The patient's recorded blood group, or '' when none (or not a valid group) is recorded. */
export function recordedBloodGroup(raw: string | undefined | null): BloodGroup | '' {
  const v = (raw ?? '').replace(/\s+/g, '').toUpperCase();
  return (BLOOD_GROUPS as readonly string[]).includes(v) ? (v as BloodGroup) : '';
}

/** "Ward 3, Bed 12" from an admission, or '' when there is no admission with a ward. */
export function wardBedFromAdmission(admission?: { wardName?: string; bedNumber?: string } | null): string {
  const ward = admission?.wardName?.trim();
  if (!ward) return '';
  const bed = admission?.bedNumber?.trim();
  return bed ? `${ward}, Bed ${bed}` : ward;
}

/** Screening results start as "not done": no result is reported until someone enters it. */
export function unreportedScreening(): Required<TransfusionScreeningTests> {
  return { hiv: 'not_done', hbsAg: 'not_done', hcv: 'not_done', vdrl: 'not_done', malaria: 'not_done' };
}

/** What still has to be entered before the order can be created. */
export function orderFactsProblems(d: OrderFactsDraft): string[] {
  const problems: string[] = [];
  if (!d.bloodGroup) problems.push("Select the patient's blood group.");
  if (!d.wardBed.trim()) problems.push('Enter the ward and bed.');
  if (!d.rate.trim()) problems.push('Enter the rate of transfusion (mL/hour).');
  else if (readPositiveNumber(d.rate) === undefined) problems.push('The rate must be a positive number of mL/hour.');
  if (d.volumePerUnit.trim() && readPositiveNumber(d.volumePerUnit) === undefined) {
    problems.push('The volume per unit must be a positive number of mL, or left blank.');
  }
  return problems;
}

/**
 * The order's estimated duration, worked out from what was entered: total
 * volume (units x volume per unit) at the prescribed rate. When the volume
 * per unit is not known yet, it says so instead of guessing.
 */
export function estimatedDurationText(units: number, volumePerUnit: number | undefined, rate: number | undefined): string {
  if (!rate || rate <= 0) return 'Not calculated (rate not entered)';
  if (!volumePerUnit || volumePerUnit <= 0) return 'Not calculated (volume per unit not recorded)';
  if (!units || units <= 0) return 'Not calculated (number of units not recorded)';
  const total = units * volumePerUnit;
  const minutes = Math.round((total / rate) * 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const time = h > 0 ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
  return `About ${time} (${units} unit${units === 1 ? '' : 's'} x ${volumePerUnit} mL at ${rate} mL/hour)`;
}

/** Split "A+" into the order's group and Rh fields. */
export function splitBloodGroup(g: BloodGroup): { group: string; rh: 'positive' | 'negative' } {
  return { group: g.replace(/[+-]$/, ''), rh: g.endsWith('+') ? 'positive' : 'negative' };
}

/** How a screening result is printed: NEGATIVE, POSITIVE or NOT DONE. */
export function screeningLabel(v: ScreeningTestResult | undefined): string {
  return v ? v.replace(/_/g, ' ').toUpperCase() : 'NOT DONE';
}
