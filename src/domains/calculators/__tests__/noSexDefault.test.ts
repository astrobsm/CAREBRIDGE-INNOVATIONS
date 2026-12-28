/**
 * Owner, 27 Dec 2026: a missing sex is never read as male. Blank stays blank
 * and the calculation asks for it. Fictional values only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SEX_NEEDED, sexOrBlank, sexOrNull } from '../engine/calculationEngine';
import { patientInfoToReportPatient } from '../report/hubPatient';
import { nutritionHubInputFromPatient } from '../engine/hub/nutrition';
import type { PatientCalculatorInfo } from '../types';

const info = (over: Partial<PatientCalculatorInfo> = {}): PatientCalculatorInfo =>
  ({ name: 'Test Patient', age: '40', gender: '', weight: '70', height: '170', comorbidities: [], ...over });

describe('no assumed sex', () => {
  it('sexOrNull / sexOrBlank read only what is recorded', () => {
    expect(sexOrNull('elderly-female')).toBe('female');
    expect(sexOrNull('elderly-male')).toBe('male');
    expect(sexOrNull('')).toBeNull();
    expect(sexOrNull(undefined)).toBeNull();
    expect(sexOrNull('unknown')).toBeNull();
    expect(sexOrBlank(undefined)).toBe('');
  });
  it('the report and nutrition hub leave an unrecorded sex blank', () => {
    expect(patientInfoToReportPatient(info())?.sex).toBeUndefined();
    expect(patientInfoToReportPatient(info({ gender: 'female' }))?.sex).toBe('female');
    expect(nutritionHubInputFromPatient(info()).sex).toBe('');
  });
  it('the calculator pages start blank and ask for the sex before calculating', () => {
    const dir = resolve(__dirname, '../pages');
    const page = readFileSync(resolve(dir, 'ClinicalCalculatorsPage.tsx'), 'utf8');
    expect(page).toMatch(/gender: '',/);
    for (const f of ['BurnsCalculator', 'NutritionCalculator', 'WeightGainCalculator', 'WeightLossCalculator', 'WoundMealPlanCalculator', 'GFRCalculator', 'SodiumCalculator']) {
      const src = readFileSync(resolve(dir, 'calculators', `${f}.tsx`), 'utf8');
      expect(src, f).toMatch(/setErrors\(\[SEX_NEEDED\]\)/);
      expect(src, f).toMatch(/<option value="">Select/);
      expect(src, f).not.toMatch(/\|\| 'male'|toSex\(patientInfo/);
    }
    expect(SEX_NEEDED).toMatch(/sex/);
  });
  it('the substance-use and family children forms start blank', () => {
    const root = resolve(__dirname, '../..');
    const su = readFileSync(resolve(root, 'substance-use/pages/SubstanceUseAssessmentPage.tsx'), 'utf8');
    expect(su).not.toMatch(/sex: 'male'/);
    expect(su).not.toMatch(/=== 'male' \? 'Male' : 'Female'/);
    const fam = readFileSync(resolve(root, 'family/pages/FamilyChildren.tsx'), 'utf8');
    expect(fam).not.toMatch(/gender: 'male'/);
    const burns = readFileSync(resolve(root, 'burns/pages/BurnsAssessmentPage.tsx'), 'utf8');
    expect(burns).not.toMatch(/useState\(30\)/);
  });
});
