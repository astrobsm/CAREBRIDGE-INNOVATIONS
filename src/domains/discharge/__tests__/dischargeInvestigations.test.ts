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
  flagForResult,
  INVESTIGATIONS_HEADING,
  investigationsBlock,
  splitHospitalCourse,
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
    expect(form).toMatch(/hospitalCourse: courseWithInvestigations\(data\)/);
    expect(form).toMatch(/<DischargeInvestigationsPicker/);
    const pdf = readFileSync('src/utils/dischargePdfGenerator.tsx', 'utf8');
    expect(pdf).toMatch(/splitHospitalCourse\(summary\.hospitalCourse\)\.investigations/);
    const view = readFileSync('src/domains/discharge/components/DischargeSummaryView.tsx', 'utf8');
    expect(view).toMatch(/splitHospitalCourse\(summary\.hospitalCourse\)\.investigations/);
  });
});
