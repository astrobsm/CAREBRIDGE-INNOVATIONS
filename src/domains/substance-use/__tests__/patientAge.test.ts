/**
 * Substance-use assessment age is never assumed (owner, 30 Dec 2026): no date
 * of birth gives no age (not 0), and an unknown age is never classed as a child.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ageText, assessmentAgeFromDob, isUnder18, knownAge } from '../services/patientAge';

describe('substance-use assessment age', () => {
  it('no or unreadable date of birth gives no age', () => {
    expect(assessmentAgeFromDob(undefined)).toBeNull();
    expect(assessmentAgeFromDob(null)).toBeNull();
    expect(assessmentAgeFromDob('not a date')).toBeNull();
  });

  it('a date of birth gives whole years', () => {
    const dob = new Date();
    dob.setFullYear(dob.getFullYear() - 40);
    dob.setDate(dob.getDate() - 1);
    expect(assessmentAgeFromDob(dob)).toBe(40);
  });

  it('only a known age under 18 counts as a child', () => {
    expect(isUnder18(null)).toBe(false);
    expect(isUnder18(undefined)).toBe(false);
    expect(isUnder18(NaN)).toBe(false);
    expect(isUnder18(16)).toBe(true);
    expect(isUnder18(0)).toBe(true);
    expect(isUnder18(18)).toBe(false);
  });

  it('an unknown age (and the 0 older saves stored) is shown and printed as not recorded', () => {
    expect(knownAge(null)).toBeUndefined();
    expect(knownAge(0)).toBeUndefined();
    expect(knownAge(52)).toBe(52);
    expect(ageText(null)).toBe('Age not recorded');
    expect(ageText(0)).toBe('Age not recorded');
    expect(ageText(52)).toBe('52 years');
  });

  it('the assessment page no longer falls back to age 0', () => {
    const src = readFileSync('src/domains/substance-use/pages/SubstanceUseAssessmentPage.tsx', 'utf8');
    expect(src).not.toMatch(/dateOfBirth\)\)\s*:\s*0/);
    expect(src).not.toMatch(/age:\s*0,/);
    expect(src).not.toMatch(/isPediatric:\s*age\s*<\s*18/);
  });
});
