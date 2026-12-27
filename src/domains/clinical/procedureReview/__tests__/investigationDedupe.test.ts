/**
 * Each investigation once (owner 27 Dec 2026). Plan lines are free text; the
 * test identity folds the usual aliases together. Fictional plans only.
 */
import { describe, expect, it } from 'vitest';
import type { PlanLine } from '../../scribe/scribePlan';
import { dedupeInvestigationLines, joinTests, singleTestId, splitTests, testIds } from '../testIdentity';

const L = (text: string, priority: 'urgent' | 'routine' = 'routine'): PlanLine => ({ text, why: 'test', priority });

describe('test identity', () => {
  it('folds aliases together', () => {
    expect(singleTestId('HbA1c (if none in the last 3 months)')).toBe('hba1c');
    expect(singleTestId('HbA1c (Glycated Hemoglobin)')).toBe('hba1c');
    expect(singleTestId('Glycated haemoglobin')).toBe('hba1c');
    expect(singleTestId('Full blood count')).toBe('fbc');
    expect(singleTestId('FBC')).toBe('fbc');
    expect(singleTestId('urea and electrolytes')).toBe('ue');
    expect(singleTestId('U&E')).toBe('ue');
    expect(singleTestId('Hemoglobin (Hb)')).toBe('haemoglobin');
    expect(singleTestId('Serum Albumin')).toBe('albumin');
    expect(singleTestId('Prealbumin (Transthyretin)')).toBe('prealbumin');
    expect(singleTestId('C-Reactive Protein (CRP)')).toBe('crp');
  });
  it('gives no identity to text naming no test, or several', () => {
    expect(singleTestId('Plain X-ray of the foot (bone, gas, foreign body, Charcot)')).toBeNull();
    expect(testIds('urea, electrolytes and creatinine').length).toBeGreaterThanOrEqual(1);
    expect(singleTestId('FBC and CRP')).toBeNull();
  });
  it('splits on commas and semicolons outside brackets, and joins back', () => {
    const parts = splitTests('FBC, CRP, HbA1c (if none in the last 3 months), albumin; blood cultures if febrile');
    expect(parts.map(p => p.id)).toEqual(['fbc', 'crp', 'hba1c', 'albumin', 'blood_culture']);
    expect(joinTests(parts)).toBe('FBC, CRP, HbA1c (if none in the last 3 months), albumin; blood cultures if febrile');
  });
});

describe('dedupeInvestigationLines', () => {
  it('takes a test with its own line out of the combined line (the DFU case)', () => {
    const list = [
      L('HbA1c (if none in the last 3 months)'),
      L('FBC, CRP, urea and electrolytes, HbA1c (if none in the last 3 months), albumin'),
      L('Plain X-ray of the foot (bone, gas, foreign body, Charcot)'),
    ];
    dedupeInvestigationLines([list]);
    expect(list.map(l => l.text)).toEqual([
      'HbA1c (if none in the last 3 months)',
      'FBC, CRP, urea and electrolytes, albumin',
      'Plain X-ray of the foot (bone, gas, foreign body, Charcot)',
    ]);
  });
  it('works across problems, keeps the more urgent priority, and drops an emptied line', () => {
    const a = [L('CRP'), L('FBC')];
    const b = [L('FBC, CRP', 'urgent'), L('Wound swab')];
    dedupeInvestigationLines([a, b]);
    expect(b.map(l => l.text)).toEqual(['Wound swab']);
    expect(a.every(l => l.priority === 'urgent')).toBe(true);
  });
  it('leaves lines alone when nothing repeats, and never touches unidentified parts', () => {
    const list = [L('FBC, CRP, U&E, glucose; blood cultures if febrile'), L('Complete the WIfI grading: Wound area, Toe pressure')];
    const before = list.map(l => l.text);
    dedupeInvestigationLines([list]);
    expect(list.map(l => l.text)).toEqual(before);
  });
});
