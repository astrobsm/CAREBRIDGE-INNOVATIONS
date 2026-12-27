/**
 * eGFR in the question lists and record paths: the box fills from the
 * creatinine, a typed lab value is kept, clearing it returns to the
 * calculated figure, and a child with no height gets no figure.
 * Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import { applyDerived } from '../../clinical/services/templateEngine';
import { EXAM_SECTIONS } from '../../clinical/clerking/examination';
import { patientGFR } from '../../../services/gfrCalculationService';
import { egfrAnswer } from '../egfr';

const adult = { ageYears: 50, sex: 'Female', heightCm: null };

describe('egfrAnswer', () => {
  it('gives the CKD-EPI 2021 figure from µmol/L (0.8 mg/dL, woman of 50 = 89.7)', () => {
    expect(egfrAnswer(70.72, 'umol/L', adult)).toBe(89.7);
  });
  it('a child needs a height; the typed height beats the record', () => {
    const child = { ageYears: 9, sex: 'male', heightCm: null };
    expect(egfrAnswer(44.2, 'umol/L', child)).toBeUndefined();
    expect(egfrAnswer(44.2, 'umol/L', child, 130)).toBe(107.4);
    expect(egfrAnswer(44.2, 'umol/L', { ...child, heightCm: 120 }, 130)).toBe(107.4);
  });
  it('no sex recorded: no figure', () => {
    expect(egfrAnswer(70.72, 'umol/L', { ageYears: 50, sex: null })).toBeUndefined();
  });
});

describe('clerking pre-operative eGFR', () => {
  const qs = EXAM_SECTIONS.periop_med.questions;
  const set = (a: Record<string, unknown>, id: string, v: unknown, ctx = adult) => applyDerived(qs, a, { ...a, [id]: v }, ctx);

  it('asks for the creatinine just before the eGFR', () => {
    const ids = qs.map(q => q.id);
    expect(ids.indexOf('pmx_creatinine')).toBe(ids.indexOf('pmx_egfr') - 1);
  });
  it('fills from the creatinine, keeps a typed lab value, refills when cleared', () => {
    let a: Record<string, unknown> = {};
    a = set(a, 'pmx_creatinine', 70.72);
    expect(a.pmx_egfr).toBe(89.7);
    a = set(a, 'pmx_egfr', 75); // the lab's figure
    a = set(a, 'pmx_creatinine', 100);
    expect(a.pmx_egfr).toBe(75);
    a = set(a, 'pmx_egfr', undefined); // cleared: back to calculated
    expect(a.pmx_egfr).toBe(egfrAnswer(100, 'umol/L', adult));
  });
  it('follows the creatinine while calculated, and clears with it', () => {
    let a: Record<string, unknown> = {};
    a = set(a, 'pmx_creatinine', 70.72);
    a = set(a, 'pmx_creatinine', 100);
    expect(a.pmx_egfr).toBe(egfrAnswer(100, 'umol/L', adult));
    a = set(a, 'pmx_creatinine', undefined);
    expect(a.pmx_egfr).toBeNull();
  });
  it('a child with no height gets no figure', () => {
    const a = set({}, 'pmx_creatinine', 44.2, { ageYears: 9, sex: 'male', heightCm: null });
    expect(a.pmx_egfr).toBeUndefined();
  });
});

describe('patientGFR (record paths: prescribing, pharmacy, encounter context)', () => {
  it('adult: CKD-EPI 2021, same from either unit', () => {
    const mg = patientGFR({ creatinine: 1.2, creatinineUnit: 'mg/dL', ageYears: 60, sex: 'male' });
    const um = patientGFR({ creatinine: 106.08, creatinineUnit: 'µmol/L', ageYears: 60, sex: 'Male' });
    expect(mg?.gfrCKDEPI).toBe(69.2);
    expect(um?.gfrCKDEPI).toBe(69.2);
    expect(mg?.method).toBe('CKD-EPI 2021');
  });
  it('child: bedside Schwartz with a height, nothing without one', () => {
    expect(patientGFR({ creatinine: 0.5, ageYears: 9, sex: 'female' })).toBeNull();
    const r = patientGFR({ creatinine: 0.5, ageYears: 9, sex: 'female', height: 120 });
    expect(r?.gfrCKDEPI).toBe(99.1);
    expect(r?.method).toBe('Bedside Schwartz');
  });
  it('sex not recorded: no figure (never assumed)', () => {
    expect(patientGFR({ creatinine: 1, ageYears: 40, sex: undefined })).toBeNull();
  });
});

describe('sickle cell ulcer review eGFR', () => {
  it('fills from the creatinine with the patient context, keeps a lab value', async () => {
    const { sickleCellUlcerReview } = await import('../../clinical/procedureReview/procedures/wound/sickleCellUlcerReview');
    const fields = sickleCellUlcerReview.sections.wound_review!.flatMap(s => s.fields);
    const cr = fields.find(f => f.id.endsWith('.creatinine'))!.id;
    const eg = fields.find(f => f.id.endsWith('.egfr'))!.id;
    const ctx = { ageYears: 30, sex: 'female', heightCm: null };
    let a: Record<string, any> = {};
    a = applyDerived(fields, a, { ...a, [cr]: 44.2 }, ctx);
    expect(a[eg]).toBe(129.3); // 0.5 mg/dL, woman of 30
    a = applyDerived(fields, a, { ...a, [eg]: 110 }, ctx);
    a = applyDerived(fields, a, { ...a, [cr]: 60 }, ctx);
    expect(a[eg]).toBe(110);
    // A teenager with no height: no figure.
    expect(applyDerived(fields, {}, { [cr]: 44.2 }, { ageYears: 15, sex: 'female', heightCm: null })[eg]).toBeUndefined();
  });
});
