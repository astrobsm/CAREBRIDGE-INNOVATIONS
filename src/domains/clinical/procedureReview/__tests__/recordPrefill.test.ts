/**
 * The procedure review's prefill from the patient's record (recordPrefill.ts).
 * Fictional patients only.
 */
import { describe, expect, it } from 'vitest';
import type { EncounterAnswers, EncounterField } from '../../data/encounterModel';
import { CORE_SECTIONS } from '../core';
import {
  applyRecordPrefill, buildReviewPrefill, isPrefilled, prefillLabel, recordDisagreement, PREFILL_LAB_DAYS,
  type ReviewRecordRows,
} from '../recordPrefill';
import { resolveAnalyte } from '../../../results/labPanels';
import { matchAnalyte } from '../../../clinician-assistant/services/analyteMapping';
import { parseLabValues } from '../../../clinician-assistant/services/parse/labParser';
import { resolvePatientLabs } from '../../../patient-record/labs';
import type { CalculatorResult, ClinicalEncounter, Investigation, LabRequest, Patient, PreoperativeAssessment } from '../../../../types';

const DAY = 86_400_000;
const NOW = new Date('2026-12-07T10:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const PATIENT_ID = 'pt-fictional-1';
const patient = (over: Partial<Patient> = {}): Patient => ({
  id: PATIENT_ID, hospitalNumber: 'TEST-0001', firstName: 'Ada', lastName: 'Testcase',
  dateOfBirth: new Date('1970-03-01'), gender: 'female', maritalStatus: 'single', phone: '', address: '', city: '', state: '',
  nextOfKin: {} as Patient['nextOfKin'], allergies: [], chronicConditions: [], registeredHospitalId: 'h-test', isActive: true,
  createdAt: NOW, updatedAt: NOW, ...over,
});

let seq = 0;
/** One investigation with result rows [name, value, unit]. */
const inv = (at: string, rows: Array<[string, string, string?]>, name = 'Results'): Investigation => ({
  id: `inv-${++seq}`, patientId: PATIENT_ID, name, status: 'completed', createdAt: at, completedAt: at,
  results: rows.map(([parameter, value, unit]) => ({ parameter, value, ...(unit ? { unit } : {}), resultDate: at })),
} as unknown as Investigation);

const clerkingEncounter = (at: string, history: Record<string, unknown>, extra: Record<string, unknown> = {}): ClinicalEncounter => ({
  id: `enc-${++seq}`, patientId: PATIENT_ID, createdAt: at, updatedAt: at,
  clerking: {
    kind: 'initial', status: 'signed', version: 1, suggestions: [], summary: {}, narrative: '', createdBy: 'u-test',
    data: { version: 1, source: { informant: 'Patient', reliability: 'Reliable' }, complaints: [], medications: [], allergies: [], exam: {}, vitals: {}, history, ...extra },
  },
} as unknown as ClinicalEncounter);

/** Every core field, as a full pre-operative template would show them. */
const FIELDS: EncounterField[] = CORE_SECTIONS.flatMap(c => c.section.fields);
const field = (id: string) => FIELDS.find(f => f.id === id)!;

const build = (rows: Partial<ReviewRecordRows> = {}) => buildReviewPrefill({ patient: patient(), ...rows }, NOW);

describe('procedure review prefill: results', () => {
  it('fills empty result boxes from the record, converted to the box unit, with the source and date', () => {
    const p = build({
      investigations: [inv(ago(3), [
        ['Haemoglobin', '105', 'g/L'], ['Albumin', '3.2', 'g/dL'], ['Random blood glucose', '180', 'mg/dL'],
        ['Platelets', '250', 'x10^9/L'], ['INR', '1.1'],
      ])],
    });
    expect(p.values['core.hb']).toMatchObject({ value: 10.5, source: 'Results' });
    expect(p.values['core.albumin']?.value).toBe(32);
    expect(p.values['core.glucose']?.value).toBe(10);
    expect(p.values['core.platelets']?.value).toBe(250);
    expect(p.values['core.inr']?.value).toBe(1.1);

    const { next, marks } = applyRecordPrefill({}, p, FIELDS);
    expect(next['core.hb']).toBe(10.5);
    expect(isPrefilled('core.hb', next, marks)).toBe(true);
    expect(prefillLabel(marks['core.hb'], NOW)).toBe('From Results, 4 Dec');
  });

  it('reads the Laboratory page results too, and names it as the source', () => {
    const lr = { id: 'lr-1', patientId: PATIENT_ID, status: 'completed', requestedAt: ago(2), completedAt: ago(2), tests: [{ name: 'Albumin', result: '30', unit: 'g/L' }] } as unknown as LabRequest;
    const p = build({ labRequests: [lr] });
    expect(p.values['core.albumin']).toMatchObject({ value: 30, source: 'Laboratory' });
  });

  it(`does not fill a result older than ${PREFILL_LAB_DAYS} days (HbA1c: 90); it is shown as a hint instead`, () => {
    const p = build({ investigations: [inv(ago(40), [['Haemoglobin', '9.8', 'g/dL']]), inv(ago(60), [['HbA1c', '8.1', '%']])] });
    expect(p.values['core.hb']).toBeUndefined();
    expect(p.hints['core.hb']).toMatch(/Last result 40 days ago: 9.8 g\/dL .* not filled/);
    expect(p.values['core.hba1c']?.value).toBe(8.1);

    const old = build({ investigations: [inv(ago(100), [['HbA1c', '8.1', '%']])] });
    expect(old.values['core.hba1c']).toBeUndefined();
  });

  it('fills a field shown only after another answer once that answer is filled (HbA1c after diabetes)', () => {
    const p = build({
      patient: patient({ chronicConditions: ['Type 2 diabetes mellitus'] }),
      medicines: ['Metformin 500 mg'],
      investigations: [inv(ago(20), [['HbA1c', '7.4', '%']])],
    });
    const { next } = applyRecordPrefill({}, p, FIELDS);
    expect(next['core.diabetes']).toBe('oral');
    expect(next['core.hba1c']).toBe(7.4);
  });
});

describe('procedure review prefill: never overwrites', () => {
  const p = build({ investigations: [inv(ago(3), [['Haemoglobin', '10.5', 'g/dL'], ['Albumin', '30', 'g/L']])] });

  it('leaves a typed value and a carried-forward value as they are', () => {
    const answers: EncounterAnswers = { 'core.hb': 9, 'core.albumin': 28 };
    const { next, marks } = applyRecordPrefill(answers, p, FIELDS);
    expect(next['core.hb']).toBe(9);
    expect(next['core.albumin']).toBe(28);
    expect(marks['core.hb']).toBeUndefined();
  });

  it('does not refill a field the clinician cleared after it was filled', () => {
    const first = applyRecordPrefill({}, p, FIELDS);
    const cleared = { ...first.next, 'core.hb': null };
    const again = applyRecordPrefill(cleared, p, FIELDS, new Set(Object.keys(first.marks)));
    expect(again.next['core.hb']).toBeNull();
  });

  it('does not fill a field the form does not show', () => {
    const { next } = applyRecordPrefill({}, p, [field('core.albumin')]);
    expect(next['core.hb']).toBeUndefined();
    expect(next['core.albumin']).toBe(30);
  });
});

describe('procedure review prefill: disagreement with the record', () => {
  const p = build({ investigations: [inv(ago(3), [['Haemoglobin', '10.5', 'g/dL']])], patient: patient({ chronicConditions: ['Hypertension'] }) });

  it('flags a typed value that differs from the recent record value', () => {
    const text = recordDisagreement(field('core.hb'), { 'core.hb': 12 }, p, {}, NOW);
    expect(text).toBe('Record: 10.5 g/dL on 4 Dec (Results)');
  });

  it('does not flag an equal value, a prefilled value, or an empty box', () => {
    expect(recordDisagreement(field('core.hb'), { 'core.hb': 10.5 }, p, {}, NOW)).toBeNull();
    const { next, marks } = applyRecordPrefill({}, p, FIELDS);
    expect(recordDisagreement(field('core.hb'), next, p, marks, NOW)).toBeNull();
    expect(recordDisagreement(field('core.hb'), {}, p, {}, NOW)).toBeNull();
  });

  it('flags a condition the clinician left out', () => {
    const text = recordDisagreement(field('core.cardiac'), { 'core.cardiac': ['none'] }, p, {}, NOW);
    expect(text).toMatch(/Record also lists: Hypertension/);
  });
});

describe('procedure review prefill: albumin 63 / INR 6.5 (owner report, 7 Dec 2026)', () => {
  it('does not fill an albumin above what the box accepts; says it may be total protein', () => {
    const p = build({ investigations: [inv(ago(2), [['Albumin', '63', 'g/L']])] });
    expect(p.values['core.albumin']).toBeUndefined();
    expect(p.hints['core.albumin']).toMatch(/total protein/);
  });

  it('never reads total protein as albumin', () => {
    expect(resolveAnalyte('Total protein')?.key).toBe('totalProtein');
    expect(resolveAnalyte('Total Serum Protein')?.key).toBe('totalProtein');
    // A combined name holding one value is neither (it resolved to albumin before).
    expect(resolveAnalyte('Serum albumin / total protein')).toBeNull();
    expect(matchAnalyte('Serum albumin / total protein')).toBeNull();
    expect(matchAnalyte('Albumin/Globulin ratio')).toBeNull();
    const p = build({ investigations: [inv(ago(2), [['Total protein', '63', 'g/L'], ['Serum albumin / total protein', '63', 'g/L']])] });
    expect(p.values['core.albumin']).toBeUndefined();
  });

  it('a scanned protein-electrophoresis "Albumin 63 %" is not a serum albumin of 63 g/L', () => {
    const scan = parseLabValues('Albumin 63 %\nTotal protein 6.3 g/dL', {} as never, 'scan-test', 1);
    expect(scan.analytes.find(a => a.key === 'albumin')).toBeUndefined();
    expect(scan.analytes.find(a => a.key === 'totalProtein')?.value).toBe(63);
  });

  it('an electrophoresis albumin saved without a unit is not the serum albumin', () => {
    const labs = resolvePatientLabs([inv(ago(2), [['Albumin', '63']], 'Serum Protein Electrophoresis (SPEP)')], [], { at: NOW });
    expect(labs.albumin).toBeUndefined();
    const serum = resolvePatientLabs([inv(ago(2), [['Albumin', '38', 'g/L']], 'Liver function tests')], [], { at: NOW });
    expect(serum.albumin?.value).toBe(38);
  });

  it('"Pre albumin" is prealbumin, not albumin', () => {
    expect(resolveAnalyte('Pre albumin')?.key).toBe('prealbumin');
  });

  it('prothrombin time in seconds never fills the INR box', () => {
    expect(resolveAnalyte('Prothrombin time')?.key).toBe('pt');
    expect(resolveAnalyte('PT seconds')?.key).toBe('pt');
    const p = build({ investigations: [inv(ago(2), [['Prothrombin time', '14.5', 's'], ['PT seconds', '15', 's']])] });
    expect(p.values['core.inr']).toBeUndefined();
  });

  it('an INR recorded as an INR is filled as it is (6.5 is a real, high INR; the box flags it)', () => {
    const p = build({ investigations: [inv(ago(2), [['INR', '6.5']])] });
    expect(p.values['core.inr']?.value).toBe(6.5);
  });
});

describe('procedure review prefill: conditions, medicines, clerking, scores', () => {
  it('diabetes from insulin, anticoagulants from current medicines', () => {
    const p = build({ patient: patient({ chronicConditions: ['Diabetes mellitus'] }), medicines: ['Mixtard 20 units', 'Warfarin 5 mg', 'Aspirin 75 mg'] });
    expect(p.values['core.diabetes']?.value).toBe('insulin');
    expect(p.values['core.anticoagulant']?.value).toEqual(['warfarin', 'aspirin']);
  });

  it('a low eGFR is a hint, not a CKD stage; a CKD stage in the record is filled', () => {
    const low = build({ investigations: [inv(ago(2), [['Creatinine', '160', 'umol/L']])] });
    expect(low.values['core.renal']).toBeUndefined();
    expect(low.hints['core.renal']).toMatch(/does not stage CKD/);

    const staged = build({ encounters: [clerkingEncounter(ago(20), { pmh: { ckd: { status: 'Yes', stage: 'G4 (15–29)' } }, social: {} })] });
    expect(staged.values['core.renal']?.value).toBe('ckd_4_5');
  });

  it('social history and interpreter need from the latest clerking', () => {
    const enc = clerkingEncounter(ago(10), {
      pmh: { hypertension: { status: 'No' }, heart_disease: { status: 'No' } },
      social: { smoking: 'Current smoker', alcohol: 'None', occupation: 'Trader', payment: 'Out of pocket', mobility: 'Independent', support: 'Yes', herbal_use: 'None' },
    }, { source: { informant: 'Interpreter', reliability: 'Reliable' } });
    const p = build({ encounters: [enc] });
    expect(p.values['core.smoking']?.value).toBe('current');
    expect(p.values['core.alcohol']?.value).toBe('none');
    expect(p.values['core.occupation']?.value).toBe('Trader');
    expect(p.values['core.funding']?.value).toBe('out_of_pocket');
    expect(p.values['core.mobility']?.value).toBe('independent');
    expect(p.values['core.carer']?.value).toBe('available');
    expect(p.values['core.traditional_remedies']?.value).toBe('none');
    expect(p.values['core.interpreter_needed']?.value).toBe(true);
    expect(p.values['core.cardiac']?.value).toEqual(['none']);
  });

  it('genotype from the patient record, else from an Hb electrophoresis result', () => {
    expect(build({ patient: patient({ genotype: 'AS' }) }).values['core.haemoglobinopathy']?.value).toBe('as');
    const p = build({ investigations: [inv(ago(200), [['Haemoglobin electrophoresis', 'HbSS']])] });
    expect(p.values['core.haemoglobinopathy']?.value).toBe('ss_sc');
  });

  it('weight, height and MUAC from vital signs and nutrition measurements', () => {
    const p = build({
      vitals: [{ id: 'v1', patientId: PATIENT_ID, recordedAt: new Date(ago(5)), weight: 61.2, height: 164 } as never],
      measurements: [{ id: 'm1', patientId: PATIENT_ID, kind: 'muac', value: 22.5, unit: 'cm', method: 'measured', measuredAt: ago(4), createdAt: ago(4), updatedAt: ago(4) } as never],
    });
    expect(p.values['core.weight_kg']?.value).toBe(61.2);
    expect(p.values['core.height_cm']?.value).toBe(164);
    expect(p.values['core.muac_cm']?.value).toBe(22.5);
  });

  it('ASA and airway from a recent pre-anaesthetic assessment; Braden and Caprini from stored assessments', () => {
    const assessment = {
      id: 'pa-1', patientId: PATIENT_ID, surgeryName: 'Split-skin graft', asaClass: 3, asaEmergency: false, assessedAt: new Date(ago(5)),
      airwayAssessment: { mallampatiScore: 2, mouthOpening: 4, thyromentalDistance: 7, neckMobility: 'normal', previousDifficultIntubation: false },
      cardiacRisk: { functionalCapacity: 5 },
    } as unknown as PreoperativeAssessment;
    const braden = { id: 'b1', patientId: PATIENT_ID, calculatorType: 'braden', resultValue: '15', calculatedAt: ago(3), inputValues: { sensoryPerception: 3, moisture: 3, activity: 2, mobility: 3, nutrition: 2, frictionShear: 2 } } as unknown as CalculatorResult;
    const caprini = { id: 'c1', patientId: PATIENT_ID, calculatorType: 'caprini', resultValue: '6', calculatedAt: ago(3), inputValues: { varicoseVeins: true, previousDVT: true, sepsis: true } } as unknown as CalculatorResult;
    const p = build({ assessments: [assessment], calculatorResults: [braden, caprini] });
    expect(p.values['core.asa']?.value).toBe('3');
    expect(p.values['core.mallampati']?.value).toBe('2');
    expect(p.values['core.mets']?.value).toBe('5');
    expect(p.values['core.braden_activity']?.value).toBe('2');
    expect(p.values['core.braden_friction_shear']?.value).toBe('2');
    expect(p.values['core.caprini']?.value).toEqual(['varicose_veins', 'sepsis_1month', 'personal_history_vte']);
  });

  it('a time-limited Caprini item (sepsis) is not carried from an old assessment; a lasting one is', () => {
    const old = { id: 'c2', patientId: PATIENT_ID, calculatorType: 'caprini', resultValue: '4', calculatedAt: ago(120), inputValues: { varicoseVeins: true, sepsis: true } } as unknown as CalculatorResult;
    expect(build({ calculatorResults: [old] }).values['core.caprini']?.value).toEqual(['varicose_veins']);
  });

  it('a wound culture report fills the microbiology fields', () => {
    const p = build({ investigations: [inv(ago(6), [['Organism(s) isolated', 'Staphylococcus aureus'], ['Sensitive to', 'Clindamycin']], 'Wound swab MCS')] });
    expect(p.values['core.culture']?.value).toBe('result');
    expect(p.values['core.culture_result']?.value).toBe('Staphylococcus aureus; sensitive to Clindamycin');
  });
});
