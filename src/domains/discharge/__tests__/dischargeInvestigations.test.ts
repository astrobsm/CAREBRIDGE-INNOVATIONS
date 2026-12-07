/**
 * Investigations on the discharge summary: this admission's results (Results
 * tab and Laboratory page), flagged as the record marks them, picked by the
 * clinician, kept in the hospital course under their own heading and read
 * back apart by the view and the PDF. Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Investigation, LabRequest } from '../../../types';
import {
  admissionInvestigations,
  defaultPickedIds,
  flagForResult,
  INVESTIGATIONS_HEADING,
  investigationsBlock,
  splitHospitalCourse,
  summaryInvestigations,
  toStoredInvestigations,
  withInvestigations,
} from '../utils/dischargeInvestigations';
import { LAB_REQUEST_ID_PREFIX } from '../../clinician-assistant/services/recordExtraction';

const inv = (id: string, name: string, at: string, results: Investigation['results'], extra: Partial<Investigation> = {}): Investigation => ({
  id, patientId: 'p-test', hospitalId: 'h1', type: 'full_blood_count', category: 'haematology', name, priority: 'routine', status: 'completed',
  requestedBy: 'u1', requestedAt: new Date(at), completedAt: new Date(at), results, createdAt: new Date(at), updatedAt: new Date(at), ...extra,
} as Investigation);

const investigations: Investigation[] = [
  inv('before', 'Full blood count', '2026-11-20T09:00:00Z', [{ parameterName: 'Haemoglobin', value: '12.5', unit: 'g/dL' }]),
  inv('fbc', 'Full blood count', '2026-12-02T09:00:00Z', [
    { parameterName: 'Haemoglobin', value: '8.1', unit: 'g/dL', flag: 'L' },
    { parameterName: 'WBC', value: '6.2', unit: 'x10^9/L' },
  ]),
  inv('eu', 'Electrolytes', '2026-12-04T09:00:00Z', [{ parameterName: 'Potassium', value: '6.4', unit: 'mmol/L' }]),
  inv('cancelled', 'CRP', '2026-12-03T09:00:00Z', [{ parameterName: 'CRP', value: '90', unit: 'mg/L' }], { status: 'cancelled' }),
];
const labRequests = [{
  id: 'lr1', patientId: 'p-test', hospitalId: 'h1', status: 'completed', priority: 'routine', requestedBy: 'u1',
  requestedAt: new Date('2026-12-03T07:00:00Z'), completedAt: new Date('2026-12-03T12:00:00Z'),
  tests: [{ id: 't1', name: 'Wound swab culture', category: 'microbiology', specimen: 'swab', result: 'Staph aureus isolated', isAbnormal: true }],
}] as unknown as LabRequest[];

const window = { from: '2026-12-01T08:00:00Z', to: '2026-12-06T18:00:00Z', sex: 'female' };

describe('the results of this admission', () => {
  const list = admissionInvestigations(investigations, labRequests, window);

  it('only results taken between admission and discharge, newest first, both stores', () => {
    expect(list.map(i => i.id)).toEqual(['eu', `${LAB_REQUEST_ID_PREFIX}lr1`, 'fbc']);
    expect(list.map(i => i.id)).not.toContain('before');
    expect(list.map(i => i.id)).not.toContain('cancelled');
    expect(list[1].source).toBe('laboratory');
    expect(list[1].id).toMatch(/lr1$/);
  });

  it('flags what the record marks abnormal: the lab flag, the abnormal tick, the dictionary range', () => {
    const fbc = list.find(i => i.id === 'fbc')!;
    expect(fbc.results.find(r => r.name === 'Haemoglobin')!.flag).toBe('low');
    expect(fbc.abnormal).toBe(1);
    expect(list.find(i => i.id === 'eu')!.results[0].flag).toMatch(/high/);
    expect(list[1].results[0].flag).toBe('abnormal');
  });

  it('nothing before the admission date', () => {
    expect(admissionInvestigations(investigations, [], { from: '2026-12-05T00:00:00Z', to: '2026-12-06T00:00:00Z' })).toEqual([]);
  });

  it('a result with no recorded flag and no dictionary range stays unflagged', () => {
    expect(flagForResult({ parameterName: 'Colour', value: 'Straw' })).toBeUndefined();
  });
});

describe('saved on the summary', () => {
  const list = admissionInvestigations(investigations, labRequests, window);
  const picked = list.filter(i => i.id === 'fbc' || i.id === 'eu');
  const block = investigationsBlock(picked, 'Chest X-ray 3 Dec: clear');
  const course = withInvestigations('Admitted with a left leg burn; grafted on day 3.', block);

  it('only the picked results, with dates and flags, plus free text', () => {
    expect(block.startsWith(INVESTIGATIONS_HEADING)).toBe(true);
    expect(block).toMatch(/2 Dec 2026 – Full blood count: Haemoglobin 8\.1 g\/dL \(L\), WBC 6\.2/);
    expect(block).toMatch(/4 Dec 2026 – Electrolytes: Potassium 6\.4 mmol\/L \(H/);
    expect(block).not.toMatch(/Wound swab/);
    expect(block).toMatch(/- Chest X-ray 3 Dec: clear/);
  });

  it('nothing picked and no text: the hospital course is saved as typed', () => {
    expect(withInvestigations('Typed course.', investigationsBlock([], ' '))).toBe('Typed course.');
  });

  it('reads back apart for the view and the PDF, and re-saving does not duplicate', () => {
    const s = splitHospitalCourse(course);
    expect(s.course).toBe('Admitted with a left leg burn; grafted on day 3.');
    expect(s.investigations).toHaveLength(3);
    expect(s.investigations[2]).toBe('Chest X-ray 3 Dec: clear');
    expect(splitHospitalCourse(withInvestigations(course, block)).investigations).toHaveLength(3);
  });

  it('the form saves it, and the view, print and PDF show it', () => {
    const form = readFileSync('src/domains/discharge/components/DischargeFormModal.tsx', 'utf8');
    expect(form).toMatch(/hospitalCourse: courseWithInvestigations\(data\),\s*\.\.\.structuredInvestigations\(data\)/);
    expect(form).toMatch(/<DischargeInvestigationsPicker/);
    const pdf = readFileSync('src/utils/dischargePdfGenerator.tsx', 'utf8');
    expect(pdf).toMatch(/summaryInvestigations\(summary\)\.investigations/);
    const view = readFileSync('src/domains/discharge/components/DischargeSummaryView.tsx', 'utf8');
    expect(view).toMatch(/summaryInvestigations\(summary\)\.investigations/);
  });
});

describe('abnormal results are ticked when the list loads (owner, 7 Dec 2026)', () => {
  const list = admissionInvestigations(investigations, labRequests, window);

  it('every investigation with an abnormal result, and no normal one', () => {
    const normal = admissionInvestigations([inv('normal', 'Urea', '2026-12-02T10:00:00Z', [{ parameterName: 'Colour', value: 'Straw' }])], [], window);
    expect(normal[0].abnormal).toBe(0);
    expect(defaultPickedIds([...list, ...normal]).sort()).toEqual(['eu', 'fbc', `${LAB_REQUEST_ID_PREFIX}lr1`].sort());
    expect(defaultPickedIds(normal)).toEqual([]);
  });

  it('the form ticks them once, only when no choice is held yet (a draft keeps the clinician\'s unticks)', () => {
    const form = readFileSync('src/domains/discharge/components/DischargeFormModal.tsx', 'utf8');
    expect(form).toMatch(/if \(watchedInvestigationIds === undefined\) setValue\('investigationIds', defaultPickedIds\(admissionResults\)\)/);
    expect(form).not.toMatch(/investigationIds: \[\],/);
  });
});

describe('saved structured, and read back', () => {
  const list = admissionInvestigations(investigations, labRequests, window);
  const picked = list.filter(i => i.id === 'fbc' || i.id === 'eu');
  const stored = toStoredInvestigations(picked);

  it('one entry per result: test, name, value, unit, flag, at, source', () => {
    expect(stored).toHaveLength(3);
    expect(stored[0]).toEqual({ test: 'Full blood count', name: 'Haemoglobin', value: '8.1', unit: 'g/dL', flag: 'low', at: '2026-12-02T09:00:00.000Z', source: 'results', investigationId: 'fbc' });
    expect(stored[1]).toMatchObject({ name: 'WBC', value: '6.2' });
    expect(stored[1].flag === undefined || stored[1].flag === 'normal').toBe(true);
    expect(stored[2]).toMatchObject({ test: 'Electrolytes', name: 'Potassium', source: 'results' });
    expect(JSON.parse(JSON.stringify(stored))).toEqual(stored);
  });

  it('a new summary is read from the structured list (same lines as the block), course without the block', () => {
    const note = 'Chest X-ray 3 Dec: clear';
    const s = {
      hospitalCourse: withInvestigations('Grafted on day 3.', investigationsBlock(picked, note)),
      investigations: stored,
      investigationsNote: note,
    };
    const r = summaryInvestigations(s);
    expect(r.course).toBe('Grafted on day 3.');
    expect(r.investigations).toEqual(splitHospitalCourse(s.hospitalCourse).investigations);
    expect(r.investigations[0]).toMatch(/^2 Dec 2026 – Full blood count: Haemoglobin 8\.1 g\/dL \(L\), WBC 6\.2/);
    expect(r.investigations[2]).toBe(note);
  });

  it('the structured list wins over a block edited elsewhere', () => {
    const r = summaryInvestigations({ hospitalCourse: `Course.\n\n${INVESTIGATIONS_HEADING}\n- something else`, investigations: stored.slice(2), investigationsNote: '' });
    expect(r.investigations).toHaveLength(1);
    expect(r.investigations[0]).toMatch(/Electrolytes: Potassium 6\.4/);
    expect(r.course).toBe('Course.');
  });

  it('an older summary (no structured list) falls back to the block inside the hospital course', () => {
    const old = { hospitalCourse: `Admitted with a scald.\n\n${INVESTIGATIONS_HEADING}\n- 1 Nov 2026 – Full blood count: Haemoglobin 9.0 g/dL (L)\n- Wound swab: no growth` };
    const r = summaryInvestigations(old);
    expect(r.course).toBe('Admitted with a scald.');
    expect(r.investigations).toEqual(['1 Nov 2026 – Full blood count: Haemoglobin 9.0 g/dL (L)', 'Wound swab: no growth']);
    expect(summaryInvestigations({ hospitalCourse: 'Plain course.' })).toEqual({ course: 'Plain course.', investigations: [] });
  });

  it('a structured list pulled back from the cloud (JSONB) reads the same', () => {
    const cloud = JSON.parse(JSON.stringify(stored));
    expect(summaryInvestigations({ hospitalCourse: '', investigations: cloud }).investigations).toHaveLength(2);
  });
});
