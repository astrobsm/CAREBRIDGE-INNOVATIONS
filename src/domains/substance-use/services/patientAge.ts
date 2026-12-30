/**
 * Age on the substance-use assessment. Never assumed (owner, 30 Dec 2026):
 * a record with no date of birth gives no age (not 0), the clinician types
 * it, and an unknown age is never classed as a child or an adult.
 */
import { ageInYears } from '../../../utils/safeDate';

/** Whole years from the record's date of birth; null when it is missing or unreadable. */
export const assessmentAgeFromDob = (dob: Date | string | number | null | undefined): number | null => ageInYears(dob);

/** Under 18 only when the age is known. An unknown age is not classified. */
export const isUnder18 = (age: number | null | undefined): boolean => age != null && Number.isFinite(age) && age >= 0 && age < 18;

/**
 * The age to print or show: undefined when unknown. Assessments saved before
 * this change stored 0 for a missing date of birth, so 0 is read as unknown.
 */
export const knownAge = (age: number | null | undefined): number | undefined =>
  age != null && Number.isFinite(age) && age > 0 ? age : undefined;

/** "34 years", or "Age not recorded". */
export const ageText = (age: number | null | undefined): string => {
  const a = knownAge(age);
  return a != null ? `${a} years` : 'Age not recorded';
};
