/**
 * Surgical workflow step 2: unit selectors on the result boxes, urea filled
 * from and saved to the record with the right conversion, and the amber note
 * when the surgeon's value differs from the record's. Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import {
  fieldCanonical, fieldUnit, recordDisagreement, recordGroupsFromResults, seedResultsFromRecord, withResultUnits,
} from '../workflow/recordPrefill';
import { buildResultRows } from '../../results/labPanels';
import type { RecordLabs } from '../../patient-record/labs';
import type { AnalyteId } from '../../../utils/units';

const NOW = new Date('2026-12-07T10:00:00');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const SI = (a: AnalyteId) => ({ urea: 'mmol/L', creatinine: 'µmol/L', glucose: 'mmol/L', hb: 'g/dL', albumin: 'g/L', bilirubin: 'µmol/L' } as Record<string, string>)[a];

const BASE: Record<string, string> = {
  haemoglobin: '', platelets: '', fbcDate: '', fastingGlucose: '', randomGlucose: '', glucoseDate: '',
  creatinine: '', urea: '', renalDate: '', albumin: '', tbili: '', lftsDate: '', potassium: '', electrolytesDate: '', hba1c: '', hba1cDate: '',
};

const LABS: RecordLabs = {
  hb: { value: 11.2, at: daysAgo(2), unit: 'g/dL', source: 'laboratory' },
  urea: { value: 6.4, at: daysAgo(2), unit: 'mmol/L', source: 'results' },
  creatinine: { value: 97, at: daysAgo(2), unit: 'umol/L', source: 'results' },
  glucose: { value: 6.1, at: daysAgo(1), unit: 'mmol/L', source: 'results' },
  k: { value: 4.1, at: daysAgo(1), unit: 'mmol/L', source: 'results' },
  albumin: { value: 36, at: daysAgo(40), unit: 'g/L', source: 'results' },
  hba1c: { value: 7.4, at: daysAgo(60), unit: '%', source: 'results' },
};

describe('withResultUnits', () => {
  it('a new form takes the preferred (SI) unit for every box with a selector', () => {
    const v = withResultUnits({ ...BASE }, SI);
    expect(v).toMatchObject({ hbUnit: 'g/dL', glucoseUnit: 'mmol/L', creatinineUnit: 'µmol/L', ureaUnit: 'mmol/L', albuminUnit: 'g/L', bilirubinUnit: 'µmol/L' });
  });

  it('a draft from before the selectors keeps the units its values were typed in', () => {
    const v = withResultUnits({ ...BASE, haemoglobin: '9.8', urea: '18', albumin: '3.2', tbili: '1.1', creatinineUnit: 'mg/dL', glucoseUnit: 'mmol/L' }, SI);
    expect(v).toMatchObject({ hbUnit: 'g/dL', ureaUnit: 'BUN mg/dL', albuminUnit: 'g/dL', bilirubinUnit: 'mg/dL', creatinineUnit: 'mg/dL', glucoseUnit: 'mmol/L' });
    expect(fieldCanonical('urea', v)).toBeCloseTo(18 / 2.8014, 6);
    expect(fieldCanonical('albumin', v)).toBe(32);
  });
});

describe('prefill in the box\'s unit', () => {
  it('urea is now filled, in mmol/L or BUN mg/dL', () => {
    const si = seedResultsFromRecord(withResultUnits({ ...BASE }, SI), LABS, { now: NOW });
    expect(si.next.urea).toBe('6.4');
    expect(si.next.creatinine).toBe('97');
    expect(si.next.haemoglobin).toBe('11.2');
    const bun = seedResultsFromRecord(withResultUnits<Record<string, string>>({ ...BASE, ureaUnit: 'BUN mg/dL', hbUnit: 'g/L' }, SI), LABS, { now: NOW });
    expect(bun.next.urea).toBe('18'); // 6.4 × 2.8014 = 17.9
    expect(bun.next.haemoglobin).toBe('112');
  });
});

describe('write-back: stored in the record\'s canonical unit', () => {
  it('a typed urea in BUN mg/dL is saved as urea mmol/L', () => {
    const v = withResultUnits({ ...BASE, urea: '14', ureaUnit: 'BUN mg/dL', creatinine: '1.1', creatinineUnit: 'mg/dL' }, SI);
    const renal = recordGroupsFromResults(v, {}, NOW).find(g => g.id === 'renal')!;
    expect(renal.rows).toEqual([
      { key: 'creatinine', name: 'Creatinine', value: '1.1', unit: 'mg/dL' },
      { key: 'urea', name: 'Urea', value: '14', unit: 'BUN mg/dL' },
    ]);
    const built = buildResultRows(renal.rows, { at: NOW });
    expect(built.problems).toEqual([]);
    const urea = built.results.find(r => r.parameterId === 'urea')!;
    expect(urea.value).toBeCloseTo(5, 2);
    expect(urea.unit).toBe('mmol/L');
    expect(built.results.find(r => r.parameterId === 'creatinine')!.value).toBeCloseTo(97.24, 2);
  });

  it('urea typed in urea mg/dL and Hb in g/L convert too', () => {
    const v = withResultUnits({ ...BASE, urea: '30', ureaUnit: 'mg/dL', haemoglobin: '112', hbUnit: 'g/L' }, SI);
    const groups = recordGroupsFromResults(v, {}, NOW);
    const built = buildResultRows([...groups.find(g => g.id === 'renal')!.rows, ...groups.find(g => g.id === 'fbc')!.rows], { at: NOW });
    expect(built.results.find(r => r.parameterId === 'urea')!.value).toBeCloseTo(5, 2);
    expect(built.results.find(r => r.parameterId === 'hb')!.value).toBeCloseTo(11.2, 2);
  });
});

describe('recordDisagreement: the amber note beside a box', () => {
  const v = (patch: Record<string, string>) => withResultUnits({ ...BASE, ...patch }, SI);

  it('flags a typed Hb that differs, with the record\'s value and date', () => {
    const d = recordDisagreement('haemoglobin', v({ haemoglobin: '9.6' }), LABS, {}, NOW);
    expect(d?.text).toBe(`record: 11.2 g/dL on ${new Date(daysAgo(2)).getDate()} Dec`);
    expect(d?.source).toBe('Laboratory');
  });

  it('shows the record\'s value in the box\'s chosen unit', () => {
    const d = recordDisagreement('urea', v({ urea: '25', ureaUnit: 'BUN mg/dL' }), LABS, {}, NOW);
    expect(d?.recordValue).toBe('18');
    expect(d?.unit).toBe('BUN mg/dL');
  });

  it('the same value in another unit is not a difference (beyond rounding only)', () => {
    expect(recordDisagreement('urea', v({ urea: '18', ureaUnit: 'BUN mg/dL' }), LABS, {}, NOW)).toBeNull();
    expect(recordDisagreement('creatinine', v({ creatinine: '1.10', creatinineUnit: 'mg/dL' }), LABS, {}, NOW)).toBeNull(); // 97 µmol/L = 1.097
    expect(recordDisagreement('haemoglobin', v({ haemoglobin: '112', hbUnit: 'g/L' }), LABS, {}, NOW)).toBeNull();
    expect(recordDisagreement('potassium', v({ potassium: '4.1' }), LABS, {}, NOW)).toBeNull();
  });

  it('single-unit boxes are compared at their precision', () => {
    expect(recordDisagreement('potassium', v({ potassium: '5.2' }), LABS, {}, NOW)?.text).toMatch(/^record: 4\.1 mmol\/L on /);
  });

  it('nothing outside the window (30 days; HbA1c 90), for a seeded value, or for text', () => {
    expect(recordDisagreement('albumin', v({ albumin: '28' }), LABS, {}, NOW)).toBeNull(); // 40 days old
    expect(recordDisagreement('hba1c', v({ hba1c: '9.1' }), LABS, {}, NOW)?.recordValue).toBe('7.4'); // 60 days: inside 90
    const seeded = seedResultsFromRecord(v({}), LABS, { now: NOW });
    expect(recordDisagreement('haemoglobin', seeded.next, LABS, seeded.marks, NOW)).toBeNull();
    expect(recordDisagreement('haemoglobin', v({ haemoglobin: 'haemolysed' }), LABS, {}, NOW)).toBeNull();
    expect(recordDisagreement('haemoglobin', v({ haemoglobin: '9.6' }), undefined, {}, NOW)).toBeNull();
  });

  it('a calculated or bounded record value is never compared', () => {
    const labs: RecordLabs = { ...LABS, urea: { ...LABS.urea, comparator: '<' } };
    expect(recordDisagreement('urea', v({ urea: '9' }), labs, {}, NOW)).toBeNull();
  });

  it('fieldUnit falls back to the old fixed unit when the form has none', () => {
    expect(fieldUnit('urea', {})).toBe('BUN mg/dL');
    expect(fieldUnit('potassium', {})).toBeUndefined();
  });
});
