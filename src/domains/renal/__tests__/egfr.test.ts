import { describe, it, expect } from 'vitest';
import {
  bedsideSchwartzExact, ckdEpi2021Exact, creatinineMgDl, egfrMissingText, egfrSex, estimateEgfr, resolveEgfr,
} from '../egfr';
import { calculateEGFR } from '../../../services/investigationRequestService';
import { ckdEpi2021 as ckdEpiMdt } from '../../mdt/currentMeds';
import { ckdEpi2021 as ckdEpiRenal } from '../../clinician-assistant/services/engine/modules/renal';
import { calculateGFR } from '../../calculators/engine/calculationEngine';
import { calculateCKDEPI as ckdEpiGfrService } from '../../../services/gfrCalculationService';
import { calculateCKDEPI as ckdEpiDosing } from '../../../services/gfrDosingService';
import { bedsideSchwartz } from '../../surgery/fitness/calculators';

// Reference values worked from the published CKD-EPI 2021 coefficients (Inker
// et al., NEJM 2021) and checked against the NKF calculator, which shows
// whole numbers: 89 and 69 for the first two.
describe('CKD-EPI 2021', () => {
  it('female, creatinine above kappa (0.8 mg/dL, 50 y) = 89.7', () => {
    expect(ckdEpi2021Exact(0.8, 50, 'female')!).toBeCloseTo(89.7, 1);
  });
  it('male, creatinine above kappa (1.2 mg/dL, 60 y) = 69.2', () => {
    expect(ckdEpi2021Exact(1.2, 60, 'male')!).toBeCloseTo(69.2, 1);
  });
  it('male, creatinine below kappa (0.7 mg/dL, 40 y) = 119.5', () => {
    expect(ckdEpi2021Exact(0.7, 40, 'male')!).toBeCloseTo(119.5, 1);
  });
  it('female, creatinine below kappa (0.5 mg/dL, 30 y) = 129.3', () => {
    expect(ckdEpi2021Exact(0.5, 30, 'female')!).toBeCloseTo(129.3, 1);
  });
  it('gives nothing for a missing or zero creatinine or age', () => {
    expect(ckdEpi2021Exact(0, 50, 'male')).toBeNull();
    expect(ckdEpi2021Exact(1, 0, 'male')).toBeNull();
  });
});

describe('bedside Schwartz', () => {
  it('0.413 x 120 cm / 0.5 mg/dL = 99.1', () => {
    expect(bedsideSchwartzExact(120, 0.5)!).toBeCloseTo(99.12, 2);
  });
});

describe('estimateEgfr', () => {
  it('gives the same figure for µmol/L and mg/dL', () => {
    const a = estimateEgfr({ creatinine: 1.2, creatinineUnit: 'mg/dL', ageYears: 60, sex: 'male' });
    const b = estimateEgfr({ creatinine: 1.2 * 88.4, creatinineUnit: 'µmol/L', ageYears: 60, sex: 'male' });
    const c = estimateEgfr({ creatinine: 1.2 * 88.4, creatinineUnit: 'umol/L', ageYears: 60, sex: 'Male' });
    expect(a.value).toBe(69.2);
    expect(b.value).toBe(a.value);
    expect(c.value).toBe(a.value);
    expect(a.method).toBe('CKD-EPI 2021');
  });
  it('uses bedside Schwartz under 18 when height is known', () => {
    const e = estimateEgfr({ creatinine: 44.2, creatinineUnit: 'umol/L', ageYears: 9, sex: 'female', heightCm: 130 });
    expect(e.method).toBe('Bedside Schwartz');
    expect(e.value).toBeCloseTo(107.4, 1);
  });
  it('gives no figure for a child without height, and asks for height', () => {
    const e = estimateEgfr({ creatinine: 0.5, ageYears: 9, sex: 'female' });
    expect(e.value).toBeNull();
    expect(e.missing).toEqual(['height']);
    expect(egfrMissingText(e.missing)).toBe('Needs height (needed under 18)');
  });
  it('never assumes sex or age', () => {
    expect(estimateEgfr({ creatinine: 1, ageYears: 50 }).missing).toEqual(['sex']);
    expect(estimateEgfr({ creatinine: 1, sex: 'female' }).missing).toEqual(['age']);
    expect(estimateEgfr({ ageYears: 50, sex: 'male' }).missing).toEqual(['creatinine']);
    expect(egfrMissingText(['creatinine', 'age', 'sex'])).toBe('Needs creatinine, age and sex');
  });
  it('reads the record spellings of sex', () => {
    expect(egfrSex('F')).toBe('female');
    expect(egfrSex('elderly-female')).toBe('female');
    expect(egfrSex('Male')).toBe('male');
    expect(egfrSex('other')).toBeNull();
    expect(creatinineMgDl(88.4, 'μmol/L')).toBe(1);
  });
});

describe('resolveEgfr: a typed lab value wins', () => {
  const inputs = { creatinine: 1.2, creatinineUnit: 'mg/dL', ageYears: 60, sex: 'male' };
  it('uses the calculated value when no lab value is typed', () => {
    expect(resolveEgfr(undefined, inputs)).toMatchObject({ value: 69.2, source: 'calculated', method: 'CKD-EPI 2021' });
  });
  it('uses the lab value when one is typed', () => {
    expect(resolveEgfr(55, inputs)).toMatchObject({ value: 55, source: 'lab' });
  });
  it('has no value and no source when nothing can be worked out', () => {
    expect(resolveEgfr(null, { ageYears: 60, sex: 'male' })).toMatchObject({ value: null, source: null });
  });
});

describe('the old copies now agree with the shared implementation', () => {
  const exact = ckdEpi2021Exact(1.2, 60, 'male')!;
  it('whole-number wrappers round the shared value', () => {
    expect(calculateEGFR(1.2, 60, 'male')).toBe(Math.round(exact));
    expect(ckdEpiMdt(1.2, 60, 'male')).toBe(Math.round(exact));
    expect(ckdEpiRenal(1.2 * 88.4, 60, 'male')).toBe(Math.round(exact));
  });
  it('one-decimal wrappers keep one decimal', () => {
    const r1 = Math.round(exact * 10) / 10;
    expect(calculateGFR({ creatinine: 1.2, creatinineUnit: 'mg/dL', ageYears: 60, sex: 'male' })!.gfrCKDEPI).toBe(r1);
    expect(ckdEpiGfrService(1.2, 60, 'male')).toBe(r1);
    expect(ckdEpiDosing({ creatinine: 1.2, age: 60, gender: 'male' })).toBe(r1);
  });
  it('calculateEGFR gives no adult equation for a child', () => {
    expect(calculateEGFR(0.5, 10, 'female')).toBeNull();
  });
  it('the fitness Schwartz agrees', () => {
    expect(bedsideSchwartz(120, 0.5 * 88.4)).toBe(99.1);
  });
});
