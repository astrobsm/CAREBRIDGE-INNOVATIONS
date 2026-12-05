import { describe, expect, it } from 'vitest';
import { applyOverrides, buildInputsFromRecord, clinicianDatum } from '../inputs';
import { assessFitness } from '../engine';
import type { Investigation, Patient, VitalSigns } from '../../../../types';

const now = new Date('2026-12-05T09:00:00Z');
const inv = (id: string, date: string, results: { parameter: string; value: number | string; unit?: string }[]): Investigation =>
  ({ id, patientId: 'p1', status: 'completed', completedAt: new Date(date), createdAt: new Date(date), results } as unknown as Investigation);
const patient = { id: 'p1', hospitalNumber: 'H1', firstName: 'Ada', lastName: 'Eze', dateOfBirth: new Date('1956-03-01'), gender: 'female', genotype: 'SS', allergies: ['Nil'], chronicConditions: ['Type 2 diabetes', 'Hypertension'], comorbidities: [{ condition: 'HIV on ART', currentlyManaged: true }] } as unknown as Patient;
const vitals = [
  { recordedAt: new Date('2026-12-04T08:00:00Z'), bloodPressureSystolic: 150, bloodPressureDiastolic: 90, pulse: 80, respiratoryRate: 16, oxygenSaturation: 97, temperature: 36.8 },
  { recordedAt: new Date('2026-11-20T08:00:00Z'), bloodPressureSystolic: 140, bloodPressureDiastolic: 85, pulse: 76, respiratoryRate: 16, oxygenSaturation: 98, temperature: 36.6, weight: 68, height: 160 },
] as unknown as VitalSigns[];

describe('record → inputs', () => {
  const investigations = [
    inv('a', '2026-06-01', [{ parameter: 'Creatinine', value: 70, unit: 'µmol/L' }]),
    inv('b', '2026-12-01', [{ parameter: 'Haemoglobin', value: 8.2, unit: 'g/dL' }, { parameter: 'Creatinine', value: 1.4, unit: 'mg/dL' }, { parameter: 'D-dimer', value: 0.4, unit: 'mg/L DDU' }, { parameter: 'Cholesterol/HDL ratio', value: 4.5 }]),
  ];
  const i = buildInputsFromRecord({ patient, now, investigations, vitals, medications: ['Tenofovir/lamivudine/dolutegravir', 'Metformin 500 mg bd'], diagnoses: ['Chronic leg ulcer'], surgery: { procedureName: 'Split skin graft, leg ulcer', category: 'intermediate', type: 'elective', anaesthesiaType: 'spinal' } });
  it('takes the latest value of each analyte with its date, in canonical units', () => {
    expect(i.labs.hb).toMatchObject({ value: 8.2, source: 'record' });
    expect(i.labs.hb?.at?.slice(0, 10)).toBe('2026-12-01');
    expect(i.labs.creatinine?.value).toBeCloseTo(123.8, 0);
    expect(i.labs.ddimer?.value).toBeCloseTo(0.8, 5);
  });
  it('does not read a cholesterol ratio as total cholesterol', () => {
    expect(i.labs.tc).toBeUndefined();
  });
  it('keeps the lowest earlier creatinine as the AKI baseline', () => {
    expect(i.creatinineBaseline?.value).toBe(70);
  });
  it('reads vitals newest first and weight/height from the latest set that has them', () => {
    expect(i.vitals.sbp?.value).toBe(150);
    expect(i.patient.weightKg?.value).toBe(68);
    expect(i.patient.heightCm?.value).toBe(160);
  });
  it('reads conditions, genotype, ART and the planned procedure', () => {
    expect(i.conditions.diabetes?.present).toBe(true);
    expect(i.conditions.hypertension?.present).toBe(true);
    expect(i.conditions.hiv?.present).toBe(true);
    expect(i.conditions.sickleCell?.present).toBe(true);
    expect(i.conditions.lowerLimbWound?.present).toBe(true);
    expect(i.hiv.onArt).toBe(true);
    expect(i.hiv.includeInExport).toBe(false);
    expect(i.allergies).toEqual([]);
    expect(i.procedure.anaesthesia).toBe('neuraxial');
    expect(i.patient.ageDays).toBeGreaterThan(70 * 365);
  });
  it('clinician overrides lie on top and can remove a value', () => {
    const o = applyOverrides(i, { labs: { hb: clinicianDatum(10.4, { at: '2026-12-05T08:00:00Z' }), ddimer: null }, procedure: { anaesthesia: 'general' } });
    expect(o.labs.hb).toMatchObject({ value: 10.4, source: 'clinician' });
    expect(o.labs.ddimer).toBeUndefined();
    expect(o.procedure.anaesthesia).toBe('general');
    expect(() => assessFitness(o)).not.toThrow();
  });
});
