import { describe, it, expect } from 'vitest';
import { writeFileSync, mkdirSync } from 'fs';
import { dirname } from 'path';
import {
  IN_HOUSE_LAB, ageInYears, containerFor, detailRows, labRequestFileName, labRequestShareText,
  priorityBanner, rememberLab, testLines, type LabRequestFormInput,
} from '../labRequestForm';

const WHEN = new Date(2026, 11, 1, 9, 30);

const input = (over: Partial<LabRequestFormInput> = {}): LabRequestFormInput => ({
  laboratory: IN_HOUSE_LAB,
  hospitalName: 'AstroHEALTH Innovations in Healthcare',
  patient: { name: 'Maria Ezinne Nnadi', hospitalNumber: 'AH-2026-0042', age: 34, sex: 'female', ward: 'Female Surgical, bed 4' },
  priority: 'urgent',
  clinicalInfo: 'Pre-operative workup',
  tests: [
    { name: 'Full Blood Count (FBC)', specimen: 'EDTA Blood' },
    { name: 'ESR', specimen: 'EDTA Blood' },
    { name: 'Creatinine', specimen: 'Serum' },
    { name: 'Electrolytes (Na, K, Cl, HCO3)', specimen: 'Serum' },
    { name: 'CRP', specimen: 'Serum' },
  ],
  requestedBy: 'Okwesili Nnadi',
  requestedAt: WHEN,
  reference: 'AB12CD34',
  ...over,
});

describe('lab request form text', () => {
  it('one numbered line per test, with specimen and container', () => {
    expect(testLines(input().tests)).toEqual([
      '1. Full Blood Count (FBC) — EDTA Blood; EDTA tube (purple top)',
      '2. ESR — EDTA Blood; EDTA tube (purple top)',
      '3. Creatinine — Serum; Plain or gel tube (red or yellow top)',
      '4. Electrolytes (Na, K, Cl, HCO3) — Serum; Plain or gel tube (red or yellow top)',
      '5. CRP — Serum; Plain or gel tube (red or yellow top)',
    ]);
  });

  it('no specimen, or N/A, gives the test name alone; unknown specimens get no container', () => {
    expect(testLines([{ name: 'Chest X-ray', specimen: 'N/A' }, { name: 'Odd test' }, { name: 'Bone marrow', specimen: 'Bone Marrow' }]))
      .toEqual(['1. Chest X-ray', '2. Odd test', '3. Bone marrow — Bone Marrow']);
  });

  it('containers: blood culture bottles only for cultures; swabs; formalin', () => {
    expect(containerFor('Blood', 'Blood Culture')).toMatch(/culture bottles/);
    expect(containerFor('Blood', 'Something else')).toBeUndefined();
    expect(containerFor('Wound Swab')).toBe('Sterile swab in transport medium');
    expect(containerFor('HVS')).toBe('Sterile swab in transport medium');
    expect(containerFor('Tissue in Formalin')).toBe('Container with 10% formalin');
    expect(containerFor('Citrated Blood')).toMatch(/light blue/);
    expect(containerFor('Fluoride Blood')).toMatch(/grey/);
  });

  it('urgent and STAT get a banner; routine does not', () => {
    expect(priorityBanner('stat')).toBe('STAT: PROCESS IMMEDIATELY');
    expect(priorityBanner('urgent')).toBe('URGENT');
    expect(priorityBanner('routine')).toBeNull();
  });

  it('patient rows: empty values left out', () => {
    const rows = detailRows(input());
    expect(rows).toEqual([
      ['Patient', 'Maria Ezinne Nnadi'],
      ['Hospital No.', 'AH-2026-0042'],
      ['Age', '34 years'],
      ['Sex', 'Female'],
      ['Ward', 'Female Surgical, bed 4'],
      ['Priority', 'URGENT'],
      ['Date / time', '1 Dec 2026, 9:30 AM'],
      ['Request ref.', 'AB12CD34'],
    ]);
    const bare = detailRows(input({ patient: { name: 'X' }, reference: undefined, priority: 'routine' }));
    expect(bare.map(r => r[0])).toEqual(['Patient', 'Priority', 'Date / time']);
  });

  it('share text and file name', () => {
    const text = labRequestShareText(input({ laboratory: 'Lifeline Diagnostics' }));
    expect(text.split('\n').slice(0, 5)).toEqual([
      'Laboratory request to Lifeline Diagnostics',
      'URGENT',
      'Patient: Maria Ezinne Nnadi (AH-2026-0042)',
      'Clinical information: Pre-operative workup',
      'Tests:',
    ]);
    expect(text).toContain('5. CRP — Serum');
    expect(text.endsWith('Requested by: Okwesili Nnadi')).toBe(true);
    expect(labRequestFileName(input())).toBe('Lab_request_Maria_Ezinne_Nnadi_2026-12-01.pdf');
  });

  it('recent laboratories: newest first, no duplicates, at most five', () => {
    let list: string[] = [];
    for (const l of ['A Lab', 'B Lab', 'C Lab', 'D Lab', 'E Lab', 'F Lab']) list = rememberLab(list, l);
    expect(list).toEqual(['F Lab', 'E Lab', 'D Lab', 'C Lab', 'B Lab']);
    expect(rememberLab(list, ' c lab ')).toEqual(['c lab', 'F Lab', 'E Lab', 'D Lab', 'B Lab']);
    expect(rememberLab(list, '  ')).toEqual(list);
  });

  it('age in whole years', () => {
    expect(ageInYears(new Date(1992, 11, 2), WHEN)).toBe(33);
    expect(ageInYears(new Date(1992, 11, 1), WHEN)).toBe(34);
    expect(ageInYears(undefined, WHEN)).toBeUndefined();
    expect(ageInYears('not a date', WHEN)).toBeUndefined();
  });
});

describe('lab request form PDF', () => {
  it('one form with every test, the laboratory, the patient and a signature line', async () => {
    const { buildLabRequestPdf } = await import('../labRequestFormPdf');
    const doc = buildLabRequestPdf(input({ laboratory: 'Lifeline Diagnostics', priority: 'stat' }));
    expect(doc.getNumberOfPages()).toBe(1);
    const raw = String(doc.output());
    // jsPDF writes text as literal strings: check what is on the page.
    for (const s of [
      'LABORATORY REQUEST FORM', 'To: Lifeline Diagnostics', 'STAT: PROCESS IMMEDIATELY', 'Maria Ezinne Nnadi',
      'AH-2026-0042', 'Female Surgical, bed 4', 'Pre-operative workup', 'Tests requested \\(5\\)',
      '1. Full Blood Count \\(FBC\\)', '5. CRP', 'Requesting doctor: Okwesili Nnadi', 'Signature:',
    ]) expect(raw, s).toContain(s);
    const out = process.env.LAB_REQUEST_SAMPLE_PDF;
    if (out) {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, Buffer.from(doc.output('arraybuffer')));
    }
  });

  it('many tests run onto a second page rather than being cut', async () => {
    const { buildLabRequestPdf } = await import('../labRequestFormPdf');
    const tests = Array.from({ length: 45 }, (_, k) => ({ name: `Test number ${k + 1}`, specimen: 'Serum' }));
    const doc = buildLabRequestPdf(input({ tests }));
    expect(doc.getNumberOfPages()).toBe(2);
    expect(String(doc.output())).toContain('45. Test number 45');
  });
});
