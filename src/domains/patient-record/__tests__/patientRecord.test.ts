/**
 * The shared patient record: one lab resolver over both result stores, the
 * facts union, the latest risks. Fictional patients only.
 */
import { describe, expect, it } from 'vitest';
import { resolvePatientLabs, sourceOfInvestigationId } from '../labs';
import { buildPatientFacts, comorbiditiesOf } from '../facts';
import { latestAsa, latestRisksFrom } from '../risks';
import { labRows } from '../summary';
import { allergiesOf } from '../../mdt/currentMeds';
import type { CalculatorResult, Investigation, LabRequest, Patient, PreoperativeAssessment, VitalSigns } from '../../../types';

const NOW = new Date('2026-12-07T10:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const inv = (id: string, at: Date, results: Array<{ parameter: string; value: string | number; unit?: string }>): Investigation => ({
  id, patientId: 'pt-1', hospitalId: 'h1', type: 'fbc', category: 'laboratory', priority: 'routine', status: 'completed',
  requestedBy: 'u1', requestedAt: at, completedAt: at,
  results: results.map(r => ({ ...r, resultDate: at })),
  createdAt: at, updatedAt: at,
} as unknown as Investigation);

const labReq = (id: string, tests: Array<{ name: string; result?: string; unit?: string; uploadedAt?: Date }>, completedAt?: Date, requestedAt = daysAgo(20)): LabRequest => ({
  id, patientId: 'pt-1', hospitalId: 'h1', priority: 'routine', status: completedAt ? 'completed' : 'processing', requestedBy: 'u1', requestedAt, completedAt,
  tests: tests.map((t, i) => ({ id: `t${i}`, category: 'haematology', specimen: 'blood', ...t })),
} as unknown as LabRequest);

describe('resolvePatientLabs: investigations AND the Laboratory page', () => {
  it('reads a result typed only on the Laboratory page', () => {
    const labs = resolvePatientLabs([], [labReq('lr1', [{ name: 'Haemoglobin', result: '10.4', unit: 'g/dL' }], daysAgo(2))], { at: NOW, sex: 'female' });
    expect(labs.hb).toMatchObject({ value: 10.4, source: 'laboratory' });
    expect(new Date(labs.hb.at).toISOString()).toBe(daysAgo(2).toISOString());
  });

  it('the newest value wins per analyte, whichever store it is in, and keeps its source and date', () => {
    const invs = [inv('i1', daysAgo(5), [{ parameter: 'Hb', value: 9.1, unit: 'g/dL' }, { parameter: 'Potassium', value: 4.1, unit: 'mmol/L' }])];
    const reqs = [labReq('lr1', [{ name: 'Haemoglobin', result: '11.2', unit: 'g/dL' }, { name: 'Potassium', result: '3.2', unit: 'mmol/L' }], daysAgo(1))];
    const labs = resolvePatientLabs(invs, reqs, { at: NOW, sex: 'male' });
    expect(labs.hb).toMatchObject({ value: 11.2, source: 'laboratory' });
    expect(labs.k).toMatchObject({ value: 3.2, source: 'laboratory' });

    // And the other way round: a newer Results entry beats an older lab request.
    const labs2 = resolvePatientLabs([inv('i2', daysAgo(1), [{ parameter: 'Haemoglobin', value: 12.0, unit: 'g/dL' }])], [labReq('lr2', [{ name: 'Hb', result: '8.0', unit: 'g/dL' }], daysAgo(3))], { at: NOW });
    expect(labs2.hb).toMatchObject({ value: 12, source: 'results', investigationId: 'i2' });
  });

  it('converts units through the one analyte dictionary (creatinine mg/dL → µmol/L)', () => {
    const labs = resolvePatientLabs([], [labReq('lr1', [{ name: 'Creatinine', result: '1.2', unit: 'mg/dL' }], daysAgo(1))], { at: NOW });
    expect(labs.creatinine.value).toBeCloseTo(106.08, 1);
  });

  it('dates a partial lab request by when each result was uploaded', () => {
    const labs = resolvePatientLabs([], [labReq('lr1', [{ name: 'Potassium', result: '5.9', unit: 'mmol/L', uploadedAt: daysAgo(1) }, { name: 'Sodium' }])], { at: NOW });
    expect(new Date(labs.k.at).toISOString()).toBe(daysAgo(1).toISOString());
  });

  it('recency window by default (clerking), any age when asked', () => {
    const reqs = [labReq('lr1', [{ name: 'Potassium', result: '4.4', unit: 'mmol/L' }], daysAgo(10))];
    expect(resolvePatientLabs([], reqs, { at: NOW }).k).toBeUndefined();
    expect(resolvePatientLabs([], reqs, { at: NOW, anyAge: true }).k).toMatchObject({ value: 4.4 });
  });

  it('ignores cancelled lab requests and empty results', () => {
    const cancelled = { ...labReq('lr1', [{ name: 'Hb', result: '7.0' }], daysAgo(1)), status: 'cancelled' } as LabRequest;
    expect(resolvePatientLabs([], [cancelled, labReq('lr2', [{ name: 'Hb', result: '' }], daysAgo(1))], { at: NOW }).hb).toBeUndefined();
  });

  it('knows a lab request id', () => {
    expect(sourceOfInvestigationId('labreq:abc')).toBe('laboratory');
    expect(sourceOfInvestigationId('abc')).toBe('results');
  });
});

describe('labRows', () => {
  it('shows eGFR calculated from the latest creatinine when none was reported', () => {
    const labs = resolvePatientLabs([inv('i1', daysAgo(1), [{ parameter: 'Creatinine', value: 80, unit: 'umol/L' }])], [], { at: NOW, anyAge: true });
    const rows = labRows(labs, ['egfr', 'hb'], { now: NOW, ageYears: 45, sex: 'female' });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: 'egfr', label: 'eGFR (calculated)' });
    expect(rows[0].text).toMatch(/mL\/min/);
  });
});

const patient = (over: Partial<Patient> = {}): Patient => ({
  id: 'pt-1', hospitalNumber: 'TEST-001', firstName: 'Ada', lastName: 'Testpatient', dateOfBirth: new Date('1970-01-01'), gender: 'female',
  maritalStatus: 'single', phone: '', address: '', city: '', state: '', nextOfKin: { name: '', relationship: '', phone: '' },
  allergies: [], chronicConditions: [], registeredHospitalId: 'h1', isActive: true, createdAt: daysAgo(400), updatedAt: daysAgo(1),
  ...over,
} as Patient);

describe('allergiesOf: the one reader', () => {
  it('keeps what existing callers got when the new sources are not passed', () => {
    expect(allergiesOf({ patient: { allergies: ['Penicillin', 'NKDA'] }, admissions: [{ allergies: ['penicillin', 'Sulfa'] }] })).toEqual(['Penicillin', 'Sulfa']);
  });

  it('adds Yes answers of the prescribing safety check and confirmed reactions, without repeating what is listed', () => {
    const answers = {
      allergy_penicillin: { answer: 'yes', at: '', by: 'u1' },
      allergy_latex: { answer: 'yes', at: '', by: 'u1' },
      allergy_nsaid: { answer: 'no', at: '', by: 'u1' },
      allergy_other: { answer: 'yes', detail: 'Tramadol (rash)', at: '', by: 'u1' },
      g6pd: { answer: 'yes', at: '', by: 'u1' },
    };
    const out = allergiesOf({
      patient: { allergies: ['Penicillin'] },
      prescribingSafety: { answers } as never,
      adverseEvents: [
        { kind: 'medication', status: 'confirmed', drug: 'Ceftriaxone' },
        { kind: 'medication', status: 'reported', drug: 'Metronidazole' },
        { kind: 'medication', status: 'confirmed', drug: 'Diclofenac', addedToAllergies: true },
      ],
    });
    expect(out).toEqual(['Penicillin', 'Latex allergy', 'Tramadol (rash)', 'Ceftriaxone (confirmed adverse reaction)']);
  });
});

describe('buildPatientFacts', () => {
  it('unions comorbidities from registration, chronic conditions and the live problem list', () => {
    const p = patient({
      comorbidities: [{ condition: 'Hypertension', currentlyManaged: true }],
      chronicConditions: ['hypertension', 'Sickle cell disease', 'None'],
    });
    const c = comorbiditiesOf(p, [
      { label: 'Type 2 diabetes mellitus', status: 'active', createdAt: daysAgo(3).toISOString(), updatedAt: daysAgo(2).toISOString() },
      { label: 'Wound infection', status: 'resolved', createdAt: daysAgo(30).toISOString(), updatedAt: daysAgo(20).toISOString() },
    ]);
    expect(c.map(x => [x.label, x.source])).toEqual([
      ['Hypertension', 'Registration'], ['Sickle cell disease', 'Chronic conditions'], ['Type 2 diabetes mellitus', 'Problem list'],
    ]);
    expect(c[2].at).toBe(daysAgo(2).toISOString());
  });

  it('latest weight, height, BMI and vitals with their dates; blood group from the record', () => {
    const v = (at: Date, o: Partial<VitalSigns>) => ({ id: at.toISOString(), patientId: 'pt-1', recordedBy: 'n1', recordedAt: at, ...o } as VitalSigns);
    const f = buildPatientFacts({
      patient: patient({ bloodGroup: 'O+', allergies: ['Sulfa'] }),
      vitals: [
        v(daysAgo(30), { weight: 70, height: 165, pulse: 80, bloodPressureSystolic: 120, bloodPressureDiastolic: 80 } as Partial<VitalSigns>),
        v(daysAgo(2), { weight: 74 } as Partial<VitalSigns>),
        v(daysAgo(1), { pulse: 96, bloodPressureSystolic: 150, bloodPressureDiastolic: 95, temperature: 37.2 } as Partial<VitalSigns>),
      ],
    });
    expect(f.allergies).toEqual(['Sulfa']);
    expect(f.bloodGroup).toEqual({ value: 'O+', source: 'Patient record' });
    expect(f.weightKg).toMatchObject({ value: 74, at: daysAgo(2).toISOString() });
    expect(f.heightCm).toMatchObject({ value: 165 });
    expect(f.bmi?.value).toBeCloseTo(27.2, 1);
    expect(f.vitals).toMatchObject({ at: daysAgo(1).toISOString(), pulse: 96, systolic: 150, diastolic: 95, temperature: 37.2 });
  });
});

describe('latest risks', () => {
  const calc = (id: string, type: 'caprini' | 'braden', score: number, at: Date): CalculatorResult => ({
    id, patientId: 'pt-1', calculatorType: type, calculatorName: type, inputValues: {}, resultValue: String(score), score,
    resultInterpretation: '', calculatedBy: 'u1', calculatedAt: at.toISOString(), createdAt: at.toISOString(), updatedAt: at.toISOString(),
  } as CalculatorResult);
  const pre = (id: string, asaClass: number, at: Date, surgeryId?: string): PreoperativeAssessment => ({
    id, patientId: 'pt-1', asaClass, assessedAt: at, createdAt: at, updatedAt: at, surgeryId, surgeryName: 'Test flap',
  } as unknown as PreoperativeAssessment);

  it('latest Caprini and Braden from the risk history, with dates', () => {
    const r = latestRisksFrom({ calculatorResults: [calc('a', 'caprini', 3, daysAgo(10)), calc('b', 'caprini', 6, daysAgo(2)), calc('c', 'braden', 15, daysAgo(4))] });
    expect(r.caprini).toMatchObject({ score: 6, at: daysAgo(2).toISOString() });
    expect(r.braden).toMatchObject({ score: 15 });
    expect(r.asa).toBeNull();
  });

  it('ASA: this surgery\'s assessment first, else the newest', () => {
    const rows = [pre('p1', 2, daysAgo(40), 's-old'), pre('p2', 3, daysAgo(3)), pre('p3', 1, daysAgo(60), 's-now')];
    expect(latestAsa(rows)).toMatchObject({ value: 3, assessmentId: 'p2', at: daysAgo(3).toISOString() });
    expect(latestAsa(rows, 's-now')).toMatchObject({ value: 1, assessmentId: 'p3' });
    expect(latestAsa([])).toBeNull();
  });
});
