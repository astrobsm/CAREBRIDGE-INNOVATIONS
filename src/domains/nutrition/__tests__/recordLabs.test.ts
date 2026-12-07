/**
 * Nutrition reads the patient's results from the record: the strip (latest
 * value, date, stale marking), suggestions that never apply themselves, the
 * engine's refeeding labs (in-window only, dated), and the BMI prefill.
 * Fictional patient.
 */
import { describe, it, expect } from 'vitest';
import type { RecordLabs } from '../../patient-record/labs';
import { nutritionLabRows, recordSuggestions } from '../mealPlan/recordLabs';
import { engineLabsFromRecord, buildAssessmentInput } from '../services/assessmentService';
import { buildPlannerPrefill } from '../mealPlan/patientPrefill';

const NOW = new Date('2026-12-07T10:00:00Z');
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const labs: RecordLabs = {
  hba1c: { value: 8.4, unit: '%', at: ago(20), flag: 'high', label: 'HbA1c', source: 'laboratory' },
  creatinine: { value: 190, unit: 'µmol/L', at: ago(1), flag: 'high', label: 'Creatinine', source: 'results' },
  k: { value: 5.6, unit: 'mmol/L', at: ago(1), flag: 'high', label: 'K', source: 'results' },
  phosphate: { value: 1.7, unit: 'mmol/L', at: ago(10), flag: 'high', label: 'Phosphate', source: 'results' },
  albumin: { value: 29, unit: 'g/L', at: ago(5), flag: 'low', label: 'Albumin', source: 'laboratory' },
};

describe('nutrition: results from the record', () => {
  const rows = nutritionLabRows(labs, { now: NOW, ageYears: 60, sex: 'female' });

  it('shows each result with its date and source, calculates eGFR from creatinine, marks old values', () => {
    const keys = rows.map(r => r.key);
    expect(keys).toEqual(expect.arrayContaining(['albumin', 'hba1c', 'creatinine', 'egfr', 'k', 'phosphate']));
    const egfr = rows.find(r => r.key === 'egfr')!;
    expect(egfr.label).toBe('eGFR (calculated)');
    expect(parseFloat(egfr.text)).toBeLessThan(60);
    expect(rows.find(r => r.key === 'phosphate')!.stale).toBe(true);
    expect(rows.find(r => r.key === 'k')!.stale).toBe(false);
  });

  it('suggests diabetes and CKD from in-window results, only when not already set', () => {
    const s = recordSuggestions(rows, { dialysis: false }, {});
    expect(s.map(x => x.option)).toEqual(['diabetes', 'ckdNonDialysis']);
    expect(s[0].evidence).toMatch(/HbA1c 8\.4 %/);
    expect(recordSuggestions(rows, { dialysis: false }, { diabetes: true, ckdNonDialysis: true })).toEqual([]);
    expect(recordSuggestions(rows, { dialysis: true }, { diabetes: true })).toEqual([]);
  });

  it('suggests nothing from an old value', () => {
    const old = nutritionLabRows({ hba1c: { ...labs.hba1c, at: ago(200) } }, { now: NOW });
    expect(recordSuggestions(old, {}, {})).toEqual([]);
  });

  it('feeds the engine its refeeding labs with their dates, never a bound', () => {
    const e = engineLabsFromRecord({ ...labs, magnesium: { value: 0.3, unit: 'mmol/L', at: ago(1), comparator: '<' } });
    expect(e.map(l => l.key)).toEqual(['k', 'phosphate', 'albumin']);
    const { input, sources } = buildAssessmentInput({ patient: { id: 'p' }, vitals: [], measurements: [], labs: e }, {}, NOW);
    expect(input.refeeding?.labs).toMatchObject({ potassium: 5.6, phosphate: 1.7, magnesium: null });
    expect(sources.find(s => s.field === 'refeeding.labs.potassium')?.recordedAt).toBe(labs.k.at);
  });

  it('the planner prefill lists the BMI from the prefilled weight and height', () => {
    const p = buildPlannerPrefill({
      patient: { id: 'p', gender: 'female', dateOfBirth: '1966-01-01' },
      vitals: [{ id: 'v', recordedAt: ago(1), weight: 81, height: 165 } as never],
      now: NOW,
    });
    expect(p.sources.find(s => s.field === 'BMI')?.value).toBe('29.8 kg/m²');
  });
});
