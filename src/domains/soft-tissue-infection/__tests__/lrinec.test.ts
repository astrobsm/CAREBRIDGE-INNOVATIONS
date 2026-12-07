/**
 * LRINEC (Wong CH et al. Crit Care Med 2004;32:1535-41) against the published
 * criteria, in each unit: CRP ≥ 150 mg/L → 4; WBC 15–25 → 1, > 25 → 2;
 * Hb 11–13.5 g/dL → 1, < 11 → 2; Na < 135 → 2; creatinine > 141 µmol/L
 * (1.6 mg/dL) → 2; glucose > 10 mmol/L (180 mg/dL) → 1. Fictional patients.
 */
import { describe, expect, it } from 'vitest';
import { calculateLRINEC, lrinecPoints, lrinecCriteria } from '../services/scoringService';
import { lrinecFromText } from '../components/LRINECCalculator';
import { convertUnit } from '../../../utils/units/analytes';

const base = { crp: 100, wbc: 10, hemoglobin: 14, sodium: 138, creatinine: 80, glucose: 6 };

describe('LRINEC engine: published criteria in the default (SI) units', () => {
  it('scores every criterion and its boundary as published', () => {
    expect(lrinecPoints('crp', 149.9)).toBe(0);
    expect(lrinecPoints('crp', 150)).toBe(4);
    expect(lrinecPoints('wbc', 14.9)).toBe(0);
    expect(lrinecPoints('wbc', 15)).toBe(1);
    expect(lrinecPoints('wbc', 25)).toBe(1);
    expect(lrinecPoints('wbc', 25.1)).toBe(2);
    expect(lrinecPoints('hemoglobin', 13.6)).toBe(0);
    expect(lrinecPoints('hemoglobin', 13.5)).toBe(1);
    expect(lrinecPoints('hemoglobin', 11)).toBe(1);
    expect(lrinecPoints('hemoglobin', 10.9)).toBe(2);
    expect(lrinecPoints('sodium', 135)).toBe(0);
    expect(lrinecPoints('sodium', 134)).toBe(2);
    expect(lrinecPoints('creatinine', 141)).toBe(0);
    expect(lrinecPoints('creatinine', 142)).toBe(2);
    expect(lrinecPoints('glucose', 10)).toBe(0);
    expect(lrinecPoints('glucose', 10.1)).toBe(1);
  });

  it('gives exactly the old result when no units are passed (the procedure-review caller)', () => {
    const r = calculateLRINEC({ crp: 200, wbc: 20, hemoglobin: 12, sodium: 130, creatinine: 150, glucose: 12 });
    expect(r.totalScore).toBe(4 + 1 + 1 + 2 + 2 + 1);
    expect(r.riskCategory).toBe('high');
    expect(calculateLRINEC({ crp: 200, wbc: 20, hemoglobin: 12, sodium: 130, creatinine: 150, glucose: 12 }, {
      crp: 'mg/L', hemoglobin: 'g/dL', creatinine: 'µmol/L', glucose: 'mmol/L',
    })).toEqual(r);
    expect(calculateLRINEC(base).totalScore).toBe(0);
  });
});

describe('LRINEC engine: conventional units, boundary in each', () => {
  it('creatinine is judged in µmol/L (owner, 7 Dec 2026): 1.6 mg/dL = 141.4 µmol/L scores 2, 1.59 scores 0 (and µmol/L in either spelling of micro)', () => {
    expect(lrinecPoints('creatinine', 1.6, 'mg/dL')).toBe(2);
    expect(lrinecPoints('creatinine', 1.59, 'mg/dL')).toBe(0);
    expect(lrinecPoints('creatinine', 141, 'µmol/L')).toBe(0);
    expect(lrinecPoints('creatinine', 141.4, 'µmol/L')).toBe(2);
    expect(lrinecPoints('creatinine', 141, 'μmol/L')).toBe(0); // Greek mu
    expect(lrinecPoints('creatinine', 142, 'umol/L')).toBe(2);
  });
  it('glucose mg/dL: 180 scores 0, 181 scores 1', () => {
    expect(lrinecPoints('glucose', 180, 'mg/dL')).toBe(0);
    expect(lrinecPoints('glucose', 181, 'mg/dL')).toBe(1);
  });
  it('Hb g/L: 135 → 1, 136 → 0, 110 → 1, 109 → 2', () => {
    expect(lrinecPoints('hemoglobin', 136, 'g/L')).toBe(0);
    expect(lrinecPoints('hemoglobin', 135, 'g/L')).toBe(1);
    expect(lrinecPoints('hemoglobin', 110, 'g/L')).toBe(1);
    expect(lrinecPoints('hemoglobin', 109, 'g/L')).toBe(2);
  });
  it('CRP mg/dL: 14.9 → 0, 15 → 4', () => {
    expect(lrinecPoints('crp', 14.9, 'mg/dL')).toBe(0);
    expect(lrinecPoints('crp', 15, 'mg/dL')).toBe(4);
  });
  it('refuses a unit the result does not have, rather than misreading it', () => {
    expect(() => lrinecPoints('creatinine', 1.2, 'mmol/L')).toThrow(/not a unit/);
  });
  it('writes the criterion in the chosen unit', () => {
    expect(lrinecCriteria('creatinine', 'mg/dL')).toBe('1.6 mg/dL or over (over 141 µmol/L): 2 points');
    expect(lrinecCriteria('creatinine')).toBe('Over 141 µmol/L: 2 points');
    expect(lrinecCriteria('glucose', 'mg/dL')).toBe('Over 180 mg/dL: 1 point');
  });
});

describe('the same patient scores the same in every unit', () => {
  // Worked example: CRP 160 mg/L, WBC 26, Hb 12 g/dL, Na 138, creatinine 150 µmol/L, glucose 12 mmol/L
  // → 4 + 2 + 1 + 0 + 2 + 1 = 10 (high).
  const si = { crp: '160', wbc: '26', hemoglobin: '12', sodium: '138', creatinine: '150', glucose: '12' };
  const conv = {
    crp: '16', wbc: '26', hemoglobin: '120', sodium: '138',
    creatinine: String(convertUnit('creatinine', 150, 'µmol/L', 'mg/dL')), // 1.70 mg/dL
    glucose: String(convertUnit('glucose', 12, 'mmol/L', 'mg/dL')),         // 216 mg/dL
  };
  it('SI and conventional give 10', () => {
    expect(lrinecFromText(si, {})!.totalScore).toBe(10);
    expect(lrinecFromText(conv, { crp: 'mg/dL', hemoglobin: 'g/L', creatinine: 'mg/dL', glucose: 'mg/dL' })!.totalScore).toBe(10);
  });
  it('the calculator with default units gives exactly calculateLRINEC', () => {
    expect(lrinecFromText(si, {})).toEqual(calculateLRINEC({ crp: 160, wbc: 26, hemoglobin: 12, sodium: 138, creatinine: 150, glucose: 12 }));
  });
  it('null until all six are numbers', () => {
    expect(lrinecFromText({ ...si, glucose: '' }, {})).toBeNull();
    expect(lrinecFromText({ ...si, glucose: 'haemolysed' }, {})).toBeNull();
  });
});

describe('the old mg/dL-only range buttons against an SI slip (the bug this replaces)', () => {
  // Fictional patient, SI slip: CRP 100 mg/L, WBC 26, Hb 12 g/dL, Na 138, creatinine 150 µmol/L, glucose 12 mmol/L.
  // Old screen: glucose "≤ 180 mg/dL" (12 is under 180) → 0, so 0+2+1+0+2+0 = 5, LOW.
  // Correct: glucose 12 mmol/L > 10 → 1, so 6: the threshold for surgical exploration.
  it('scores 6 (moderate), not the old 5 (low)', () => {
    const r = lrinecFromText({ crp: '100', wbc: '26', hemoglobin: '12', sodium: '138', creatinine: '150', glucose: '12' }, {})!;
    expect(r.totalScore).toBe(6);
    expect(r.riskCategory).toBe('moderate');
  });
  it('a normal SI creatinine (110 µmol/L) scores 0, where the old "> 1.6" button scored 2', () => {
    expect(lrinecPoints('creatinine', 110)).toBe(0);
  });
});
