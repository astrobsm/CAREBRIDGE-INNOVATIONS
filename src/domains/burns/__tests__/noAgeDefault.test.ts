/**
 * Neither burns page assumes an age (owner, 30 Dec 2026): it starts blank and
 * is taken from the date of birth or typed; the scores wait for it.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = (f: string) => readFileSync(`src/domains/burns/pages/${f}`, 'utf8');

describe('burns pages: no assumed age', () => {
  it.each(['BurnsAssessmentPage.tsx', 'EnhancedBurnsAssessmentPage.tsx'])('%s has no age-30 default', (f) => {
    const src = page(f);
    expect(src).not.toMatch(/useState\(30\)/);
    expect(src).not.toMatch(/patientAge:\s*30/);
    expect(src).not.toMatch(/\|\|\s*30\)/);
  });

  it('the enhanced page waits for the age before Lund-Browder, Baux, ABSI and nutrition', () => {
    const src = page('EnhancedBurnsAssessmentPage.tsx');
    expect(src).toMatch(/useState<number \| null>\(null\)/);
    expect(src).toMatch(/lundBrowderEntries\.length === 0 \|\| patientAge == null/);
    expect(src).toMatch(/!tbsaCalculation \|\| !patientGender \|\| patientAge == null/);
    expect(src).toMatch(/!hasWeight \|\| patientAge == null/);
    // A missing date of birth leaves the age blank (it used to set 0).
    expect(src).toMatch(/const age = ageInYears\(patient\.dateOfBirth\)/);
    // The register onChange is kept (a replaced onChange left the form value unset).
    expect(src).toMatch(/register\('patientAge', \{ valueAsNumber: true, onChange:/);
  });
});
