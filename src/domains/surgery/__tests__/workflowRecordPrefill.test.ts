/**
 * The surgical workflow's prefill from the patient's record: never over what
 * the surgeon typed, marked with source and date, and only the surgeon's own
 * results written back. Fictional patients only.
 */
import { describe, expect, it } from 'vitest';
import {
  capriniPrefill, comorbidityPrefill, dateOfField, groupFingerprint, isSeeded, recordGroupsFromResults, seedResultsFromRecord,
} from '../workflow/recordPrefill';
import type { RecordLabs } from '../../patient-record/labs';
import type { RiskPoint } from '../../riskScores/riskAssessments';
import type { Patient } from '../../../types';

const NOW = new Date('2026-12-07T10:00:00');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const EMPTY = {
  haemoglobin: '', platelets: '', wbc: '', pcv: '', fbcDate: '', fastingGlucose: '', randomGlucose: '', glucoseDate: '', glucoseUnit: 'mmol/L',
  bloodGroup: '', bloodGroupDate: '', pt: '', inr: '', aptt: '', coagDate: '', sodium: '', potassium: '', chloride: '', bicarbonate: '', electrolytesDate: '',
  creatinine: '', urea: '', egfr: '', renalDate: '', creatinineUnit: 'mg/dL', alt: '', ast: '', alp: '', albumin: '', tbili: '', lftsDate: '', hba1c: '', hba1cDate: '',
  hiv: '', hivDate: '', hepatitisB: '', hepatitisBDate: '', hepatitisC: '', hepatitisCDate: '',
  urineProtein: '', urineGlucose: '', urineKetones: '', urineBlood: '', urineLeukocytes: '', urineNitrites: '', urinalysisDate: '', ecg: '', ecgDate: '',
};

const LABS: RecordLabs = {
  hb: { value: 10.2, at: daysAgo(3), unit: 'g/dL', source: 'laboratory' },
  plt: { value: 210, at: daysAgo(3), unit: 'x10^9/L', source: 'laboratory' },
  k: { value: 4.6, at: daysAgo(2), unit: 'mmol/L', source: 'results' },
  creatinine: { value: 106.1, at: daysAgo(2), unit: 'umol/L', source: 'results' },
  glucose: { value: 6.1, at: daysAgo(1), unit: 'mmol/L', source: 'results' },
  albumin: { value: 38, at: daysAgo(4), unit: 'g/L', source: 'results' },
  inr: { value: 1.1, at: daysAgo(45), unit: '', source: 'results' },
  hba1c: { value: 7.4, at: daysAgo(60), unit: '%', source: 'results' },
  urea: { value: 6, at: daysAgo(2), unit: 'mmol/L', source: 'results' },
};

describe('seedResultsFromRecord', () => {
  it('fills empty fields, in the form\'s units, with source and date', () => {
    const { next, marks } = seedResultsFromRecord(EMPTY, LABS, { now: NOW, bloodGroup: { value: 'O+', source: 'Patient record' } });
    expect(next.haemoglobin).toBe('10.2');
    expect(next.potassium).toBe('4.6');
    expect(next.creatinine).toBe('1.2'); // 106.1 µmol/L in the form's mg/dL
    expect(next.albumin).toBe('3.8'); // g/L → g/dL
    expect(next.randomGlucose).toBe('6.1');
    expect(next.bloodGroup).toBe('O+');
    expect(next.hba1c).toBe('7.4'); // within 90 days
    expect(next.inr).toBe(''); // 45 days old: not offered for this operation
    expect(next.urea).toBe('17'); // no unit chosen (a draft from before the selector): the old box's BUN mg/dL, 6 mmol/L × 2.8014
    expect(marks.haemoglobin).toEqual({ value: '10.2', at: daysAgo(3), source: 'Laboratory' });
    expect(next.fbcDate).toBe(daysAgo(3).slice(0, 10));
  });

  it('never overwrites what the surgeon typed, and does not date a panel they typed in', () => {
    const typed = { ...EMPTY, haemoglobin: '8.9', potassium: '5.8', creatinineUnit: 'µmol/L', bloodGroup: 'A+' };
    const { next, marks } = seedResultsFromRecord(typed, LABS, { now: NOW, bloodGroup: { value: 'O+', source: 'Patient record' } });
    expect(next.haemoglobin).toBe('8.9');
    expect(next.potassium).toBe('5.8');
    expect(next.bloodGroup).toBe('A+');
    expect(marks.haemoglobin).toBeUndefined();
    expect(marks.bloodGroup).toBeUndefined();
    // Empty fields of the same panel are still offered, but the panel keeps no record date.
    expect(next.platelets).toBe('210');
    expect(next.fbcDate).toBe('');
    // µmol/L chosen on the form: the record's value as is.
    expect(next.creatinine).toBe('106');
  });

  it('isSeeded: a seeded value the surgeon edits is theirs', () => {
    const { next, marks } = seedResultsFromRecord(EMPTY, LABS, { now: NOW });
    expect(isSeeded('haemoglobin', next, marks)).toBe(true);
    expect(isSeeded('haemoglobin', { ...next, haemoglobin: '9.5' }, marks)).toBe(false);
  });
});

describe('recordGroupsFromResults: only the surgeon\'s own results go back to the record', () => {
  it('leaves seeded values out and groups the rest as investigations', () => {
    const { next, marks } = seedResultsFromRecord(EMPTY, LABS, { now: NOW, bloodGroup: { value: 'O+', source: 'Patient record' } });
    const edited = { ...next, wbc: '7.2', potassium: '5.1', hiv: 'Non-Reactive', urineProtein: 'Trace' };
    const groups = recordGroupsFromResults(edited, marks, NOW);
    const byId = Object.fromEntries(groups.map(g => [g.id, g]));
    expect(byId.fbc.rows).toEqual([{ key: 'wbc', name: 'WBC', value: '7.2', unit: 'x10^9/L' }]); // Hb and platelets were the record's
    expect(byId.electrolytes.rows).toEqual([{ key: 'k', name: 'Potassium', value: '5.1', unit: 'mmol/L' }]);
    expect(byId.hiv.rows[0]).toMatchObject({ value: 'Non-Reactive' });
    expect(byId.urinalysis.rows[0]).toMatchObject({ key: 'u_protein', value: 'Trace' });
    expect(byId.bloodgroup).toBeUndefined(); // the record's blood group, unchanged
    expect(byId.renal).toBeUndefined(); // seeded creatinine, unchanged
  });

  it('a group\'s date comes from its date field; same content, same fingerprint', () => {
    const v = { ...EMPTY, haemoglobin: '11', fbcDate: '2026-12-01' };
    const [g] = recordGroupsFromResults(v, {}, NOW);
    expect(g.at.getDate()).toBe(1);
    expect(groupFingerprint(g)).toBe(groupFingerprint(recordGroupsFromResults({ ...v }, {}, NOW)[0]));
    expect(groupFingerprint(g)).not.toBe(groupFingerprint(recordGroupsFromResults({ ...v, haemoglobin: '11.5' }, {}, NOW)[0]));
    expect(dateOfField('', NOW)).toBe(NOW);
    expect(dateOfField('2026-12-07', NOW)).toBe(NOW);
  });
});

const LABELS = [
  'Age 41-60', 'Age 61-74', 'Age 75+', 'Minor surgery planned', 'Major surgery (>45 min)', 'BMI > 25', 'Swollen legs', 'Varicose veins',
  'History of DVT/PE', 'Family history of VTE', 'Oral contraceptives/HRT', 'Pregnancy/postpartum', 'Sepsis (< 1 month)', 'Bed rest > 72 hours',
  'Central venous access', 'Malignancy', 'Stroke (< 1 month)', 'Multiple trauma (< 1 month)', 'Hip/knee arthroplasty',
];
const risk = (at: string, inputs: Record<string, boolean>, surgeryId?: string): RiskPoint => ({
  id: 'r1', type: 'caprini', at, day: at.slice(0, 10) as never, score: 5, band: 'high', inputs, ...(surgeryId ? { surgeryId } : {}),
});
const ticked = (r: { ticks: boolean[] }) => LABELS.filter((_, i) => r.ticks[i]);

describe('capriniPrefill', () => {
  it('maps another module\'s Caprini items by name; time-limited items only when recent', () => {
    const old = capriniPrefill(LABELS, risk(daysAgo(90), { previousDVT: true, familyHistory: true, sepsis: true, bedridden: true, cancer: false }), { now: NOW, ageYears: 52 });
    expect(ticked(old)).toEqual(['Age 41-60', 'History of DVT/PE', 'Family history of VTE']);
    const recent = capriniPrefill(LABELS, risk(daysAgo(5), { previousDVT: true, sepsis: true, 'Confined to bed > 72 hours': true }), { now: NOW, ageYears: 30 });
    expect(ticked(recent)).toEqual(['History of DVT/PE', 'Sepsis (< 1 month)', 'Bed rest > 72 hours']);
    expect(Object.values(recent.reasons)[0]).toMatch(/Caprini assessment/);
  });

  it('restores this operation\'s own saved assessment exactly, and BMI from the latest measurement', () => {
    const r = capriniPrefill(LABELS, risk(daysAgo(60), { 'Major surgery (>45 min)': true, 'Hip/knee arthroplasty': true }, 's1'), {
      now: NOW, ageYears: 66, surgeryId: 's1', bmi: { value: 27.4, source: 'Vital signs', at: daysAgo(2) },
    });
    expect(ticked(r)).toEqual(['Age 61-74', 'Major surgery (>45 min)', 'BMI > 25', 'Hip/knee arthroplasty']);
  });

  it('nothing from the record: nothing ticked', () => {
    expect(capriniPrefill(LABELS, null, { now: NOW }).ticks.some(Boolean)).toBe(false);
  });
});

describe('comorbidityPrefill', () => {
  it('chips from registration, chronic conditions, problem list, safety check and genotype; only offered chips', () => {
    const p = {
      id: 'pt-1', chronicConditions: ['HTN on amlodipine'], comorbidities: [{ condition: 'Type 2 diabetes', currentlyManaged: true }],
      genotype: 'SS', allergies: [],
    } as unknown as Patient;
    const out = comorbidityPrefill(p, [{ label: 'Bronchial asthma', source: 'Problem list' }, { label: 'Chronic kidney disease', source: 'Problem list' }],
      ['none', 'hypertension', 'diabetes', 'severe_sepsis', 'asthma', 'sickle_cell', 'bleeding_disorder']);
    expect(out.map(o => o.category).sort()).toEqual(['asthma', 'diabetes', 'hypertension', 'sickle_cell']);
    expect(out.find(o => o.category === 'sickle_cell')?.evidence).toMatch(/Genotype/);
  });
});
