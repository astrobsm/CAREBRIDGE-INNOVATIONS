import { describe, it, expect } from 'vitest';
import { ANALYTE_BY_KEY } from '../../clinician-assistant/services/engine/referenceRanges';
import {
  LAB_PANELS, buildResultRows, flagOfResult, gradeValue, guessPanel, panelRows, parseLabValue, parseRange, resolveAnalyte, unitFactor, unitsFor,
} from '../labPanels';

const AT = new Date(2026, 10, 29, 8, 0);

describe('parseLabValue', () => {
  it('reads numbers with units, bounds and printed flags', () => {
    expect(parseLabValue('4.5 x10^9/L')).toMatchObject({ value: 4.5, unit: 'x10^9/L' });
    expect(parseLabValue('4.5x10⁹/L')).toMatchObject({ value: 4.5, unit: 'x10^9/L' });
    expect(parseLabValue('<5')).toMatchObject({ value: 5, comparator: '<' });
    expect(parseLabValue('≥ 90')).toMatchObject({ value: 90, comparator: '>=' });
    expect(parseLabValue('12.3 H')).toMatchObject({ value: 12.3, printedFlag: 'H' });
    expect(parseLabValue('2.1 (L)')).toMatchObject({ value: 2.1, printedFlag: 'L' });
    expect(parseLabValue('6.8 LL')).toMatchObject({ value: 6.8, printedFlag: 'LL' });
    expect(parseLabValue('1,250')).toMatchObject({ value: 1250 });
    expect(parseLabValue('4,5')).toMatchObject({ value: 4.5 });
    expect(parseLabValue(7)).toMatchObject({ value: 7 });
  });
  it('leaves words as text', () => {
    expect(parseLabValue('Negative')).toEqual({ text: 'Negative', printedFlag: undefined });
    expect(parseLabValue('')).toEqual({ text: '' });
    expect(parseLabValue('Staph aureus').value).toBeUndefined();
  });
});

describe('parseRange', () => {
  it('reads intervals and bounds', () => {
    expect(parseRange('3.5 - 5.0')).toEqual({ low: 3.5, high: 5 });
    expect(parseRange('135–145 mmol/L')).toEqual({ low: 135, high: 145 });
    expect(parseRange('<5')).toEqual({ high: 5 });
    expect(parseRange('> 60')).toEqual({ low: 60 });
    expect(parseRange('5 - 3')).toBeUndefined();
    expect(parseRange('see report')).toBeUndefined();
  });
});

describe('resolveAnalyte', () => {
  it('maps printed names, old lab-page names and keys to the dictionary', () => {
    expect(resolveAnalyte('Hemoglobin')?.key).toBe('hb');
    expect(resolveAnalyte('Haemoglobin (Hb)')?.key).toBe('hb');
    expect(resolveAnalyte('Potassium')?.key).toBe('k');
    expect(resolveAnalyte('K+')?.key).toBe('k');
    expect(resolveAnalyte('Serum Creatinine')?.key).toBe('creatinine');
    expect(resolveAnalyte('creatinine')?.key).toBe('creatinine');
    expect(resolveAnalyte('WBC')?.key).toBe('wbc');
    expect(resolveAnalyte('Platelets')?.key).toBe('plt');
    expect(resolveAnalyte('crp')?.key).toBe('crp');
  });
  it('never maps a urine test to its blood namesake, nor nonsense to anything', () => {
    expect(resolveAnalyte('Urine glucose')).toBeNull();
    expect(resolveAnalyte('Organism isolated')).toBeNull();
    expect(resolveAnalyte('')).toBeNull();
  });
});

describe('units', () => {
  it('offers the canonical unit first and converts the common alternatives', () => {
    expect(unitsFor('glucose')[0]).toBe('mmol/L');
    expect(unitsFor('glucose')).toContain('mg/dL');
    expect(unitsFor('creatinine')[0]).toBe('µmol/L');
    expect(unitFactor(ANALYTE_BY_KEY.creatinine, 'mg/dL')).toBe(88.4);
    expect(unitFactor(ANALYTE_BY_KEY.hb, 'g/L')).toBe(0.1);
    expect(unitFactor(ANALYTE_BY_KEY.k, 'mEq/L')).toBe(1);
    expect(unitFactor(ANALYTE_BY_KEY.k, 'furlongs')).toBeNull();
    expect(unitFactor(ANALYTE_BY_KEY.k, '')).toBe(1);
  });
});

describe('gradeValue', () => {
  it('grades against the dictionary range, with criticals', () => {
    expect(gradeValue(ANALYTE_BY_KEY.k, 4.2).flag).toBe('normal');
    expect(gradeValue(ANALYTE_BY_KEY.k, 5.4).flag).toBe('high');
    expect(gradeValue(ANALYTE_BY_KEY.k, 6.0).flag).toBe('critical_high');
    expect(gradeValue(ANALYTE_BY_KEY.k, 2.2).flag).toBe('critical_low');
    expect(gradeValue(ANALYTE_BY_KEY.hb, 6.5).flag).toBe('critical_low');
  });
  it('uses sex-specific ranges, widening when sex is unknown', () => {
    expect(gradeValue(ANALYTE_BY_KEY.hb, 12.5, { sex: 'male' }).flag).toBe('low');
    expect(gradeValue(ANALYTE_BY_KEY.hb, 12.5, { sex: 'female' }).flag).toBe('normal');
    expect(gradeValue(ANALYTE_BY_KEY.hb, 12.5).flag).toBe('normal');
  });
  it("prefers the lab's printed range, but criticals stay the dictionary's", () => {
    const g = gradeValue(ANALYTE_BY_KEY.k, 5.2, { printed: { low: 3.5, high: 5.5 } });
    expect(g).toMatchObject({ flag: 'normal', rangeSource: 'printed' });
    expect(gradeValue(ANALYTE_BY_KEY.k, 6.1, { printed: { low: 3.5, high: 7 } }).flag).toBe('critical_high');
  });
  it('treats a reported bound honestly', () => {
    expect(gradeValue(ANALYTE_BY_KEY.crp, 5, { comparator: '<' }).flag).toBe('normal');
    expect(gradeValue(ANALYTE_BY_KEY.crp, 200, { comparator: '>' }).flag).toBe('high');
  });
});

describe('buildResultRows', () => {
  it('saves one InvestigationResult per filled component, graded, with the app range', () => {
    const { results, problems } = buildResultRows([
      { key: 'na', name: 'Sodium', value: '131', unit: 'mmol/L' },
      { key: 'k', name: 'Potassium', value: '6.2' },
      { key: 'urea', name: 'Urea', value: '' },
    ], { at: AT, idOf: i => `r${i}` });
    expect(problems).toEqual([]);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ id: 'r0', parameter: 'Sodium', parameterId: 'na', value: 131, unit: 'mmol/L', flag: 'L', status: 'low', isAbnormal: true, abnormalityType: 'low', referenceRange: '135–145 (app reference)' });
    expect(results[1]).toMatchObject({ value: 6.2, flag: 'HH', status: 'critical', abnormalityType: 'critical_high' });
    expect(results[0].resultDate).toEqual(AT);
  });
  it('converts to the canonical unit and says what was entered', () => {
    const { results } = buildResultRows([{ key: 'creatinine', name: 'Creatinine', value: '1.5', unit: 'mg/dL', referenceRange: '0.6 - 1.2' }], { at: AT, sex: 'male' });
    expect(results[0]).toMatchObject({ value: 132.6, unit: 'µmol/L', flag: 'H', interpretation: 'entered as 1.5 mg/dL' });
    expect(results[0].referenceRange).toBe('53–106'); // the printed range, converted
  });
  it('converts HbA1c from mmol/mol', () => {
    const { results } = buildResultRows([{ key: 'hba1c', name: 'HbA1c', value: '64', unit: 'mmol/mol' }], { at: AT });
    expect(results[0]).toMatchObject({ value: 8, unit: '%', flag: 'H' });
  });
  it('keeps bounds as text, reads "12.3 H" and unit-carrying values', () => {
    const { results } = buildResultRows([
      { key: 'crp', name: 'CRP', value: '<5' },
      { name: 'WBC', value: '12.3 H' },
      { name: 'Platelets', value: '45 x10^9/L' },
    ], { at: AT });
    expect(results[0]).toMatchObject({ value: '<5', flag: 'normal' });
    expect(results[1]).toMatchObject({ parameterId: 'wbc', value: 12.3, flag: 'H' });
    expect(results[2]).toMatchObject({ parameterId: 'plt', value: 45, flag: 'LL' });
  });
  it('refuses impossible values, unknown units and non-numbers instead of saving them', () => {
    const { results, problems } = buildResultRows([
      { key: 'k', name: 'Potassium', value: '45' },
      { key: 'na', name: 'Sodium', value: '140', unit: 'stones' },
      { key: 'hb', name: 'Hb', value: 'clotted' },
    ], { at: AT });
    expect(results).toEqual([]);
    expect(problems.map(p => p.name)).toEqual(['Potassium', 'Sodium', 'Haemoglobin']);
    expect(problems[0].problem).toMatch(/outside what is possible/);
  });
  it('saves qualitative and unknown tests as given, graded only by a printed range or flag', () => {
    const { results } = buildResultRows([
      { key: 'u_protein', name: 'Protein', value: '++' },
      { key: 'u_nitrite', name: 'Nitrite', value: 'Negative' },
      { key: 'mcs_organism', name: 'Organism(s) isolated', value: 'Staphylococcus aureus' },
      { name: 'Serum widget marker', value: '9', unit: 'units', referenceRange: '10 - 20' },
      { name: 'Unknown thing', value: '3.2 H' },
    ], { at: AT });
    expect(results[0]).toMatchObject({ parameter: 'Protein', value: '++', isAbnormal: true, flag: 'A' });
    expect(results[1]).toMatchObject({ value: 'Negative' });
    expect(results[1].isAbnormal).toBeUndefined();
    expect(results[2]).toMatchObject({ value: 'Staphylococcus aureus' });
    expect(results[3]).toMatchObject({ value: 9, unit: 'units', flag: 'L', referenceRange: '10 - 20' });
    expect(results[4]).toMatchObject({ value: 3.2, flag: 'H' });
  });
});

describe('panels', () => {
  it('every numeric component exists in the dictionary, and the common ones have ranges', () => {
    for (const p of LAB_PANELS) for (const k of p.analytes) expect(ANALYTE_BY_KEY[k], `${p.id}:${k}`).toBeTruthy();
    const rows = panelRows('eucr');
    expect(rows.map(r => r.key)).toEqual(['na', 'k', 'cl', 'hco3', 'urea', 'creatinine']);
    expect(rows.every(r => r.hasRange)).toBe(true);
    expect(panelRows('fbc').find(r => r.key === 'hb')?.rangeText).toBe('11.5–17');
    expect(panelRows('urinalysis').find(r => r.key === 'u_protein')?.options).toContain('++');
    expect(panelRows('nope')).toEqual([]);
  });
  it('guesses the panel of a scanned slip', () => {
    expect(guessPanel('FULL BLOOD COUNT', [])?.id).toBe('fbc');
    expect(guessPanel('E/U/Cr', [])?.id).toBe('eucr');
    expect(guessPanel(undefined, ['alt', 'ast', 'albumin'])?.id).toBe('lft');
  });
  it('reads back flags stored by any path', () => {
    expect(flagOfResult({ flag: 'HH' })).toBe('critical_high');
    expect(flagOfResult({ flag: 'L' })).toBe('low');
    expect(flagOfResult({ flag: 'high' })).toBe('high');
    expect(flagOfResult({ abnormalityType: 'critical_low', flag: 'L' })).toBe('critical_low');
    expect(flagOfResult({})).toBeUndefined();
  });
});
