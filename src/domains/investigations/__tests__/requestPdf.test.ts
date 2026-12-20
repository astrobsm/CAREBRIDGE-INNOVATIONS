// The A4 investigation request PDF. Fictional patient only.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { InvestigationRequestBundle, InvestigationRequestItem, Patient } from '../../../types';
import { INVESTIGATION_CATALOG } from '../../../services/investigationRequestService';
import { ageText, buildInvestigationRequestPdf, departmentTitle, investigationRequestFileName, modifierText, requestSections } from '../requestPdf';

const patient = {
  id: 'pt-test', firstName: 'Ada', lastName: 'Testpatient', hospitalNumber: 'CB0000001', gender: 'female',
  dateOfBirth: '1960-03-15', ward: 'Ward Z',
} as unknown as Patient;

const item = (code: string, ticked = true, modifiers?: Record<string, unknown>): InvestigationRequestItem => {
  for (const c of INVESTIGATION_CATALOG) for (const g of c.groups) for (const it of g.items) {
    if (it.code === code) return { id: `i-${code}`, category: c.category, group: g.group, code, name: it.name, ticked, modifiers };
  }
  throw new Error(`no catalogue item ${code}`);
};

const bundle = (items: InvestigationRequestItem[]): InvestigationRequestBundle => ({
  id: '7240af27-0000-0000-0000-000000000000', patientId: 'pt-test', hospitalId: 'h1',
  requestDate: new Date('2026-12-19T21:01:08'), requestedBy: 'u1', requestedByName: 'Dr Test Clinician', clinicianDesignation: 'Registrar',
  diagnosis: 'Multiple pressure injuries', affectedSide: 'bilateral', priority: 'urgent', clinicalNotes: 'Fictional note for testing.',
  items, status: 'requested', createdAt: new Date(), updatedAt: new Date(),
});

const allCodes = INVESTIGATION_CATALOG.flatMap(c => c.groups.flatMap(g => g.items.map(i => i.code)));

describe('investigation request PDF', () => {
  it('lists only ticked tests, by department, in catalogue order', () => {
    const b = bundle([item('ddimer'), item('fbc'), item('hb', false)]);
    const s = requestSections(b);
    expect(s).toHaveLength(1);
    expect(s[0].title).toBe(departmentTitle(INVESTIGATION_CATALOG[0].title));
    expect(s[0].rows.map(r => r.name)).toEqual([item('fbc').name, item('ddimer').name]);
  });

  it('keeps departments in catalogue order whatever order they were ticked', () => {
    const last = INVESTIGATION_CATALOG[INVESTIGATION_CATALOG.length - 1].groups[0].items[0].code;
    const s = requestSections(bundle([item(last), item('fbc')]));
    expect(s.map(x => x.category)).toEqual([INVESTIGATION_CATALOG[0].category, INVESTIGATION_CATALOG[INVESTIGATION_CATALOG.length - 1].category]);
  });

  it('drops the "Laboratory Request —" prefix from department names', () => {
    expect(departmentTitle('Laboratory Request — Hematology')).toBe('Hematology');
    expect(departmentTitle('Radiology')).toBe('Radiology');
  });

  it('writes modifiers as words', () => {
    expect(modifierText({ units: 2 })).toBe('2 units');
    expect(modifierText({ side: 'left', empty: '' })).toBe('Side: left');
    expect(modifierText(undefined)).toBe('');
  });

  it('gives the age in years, or months for infants, and a dash when unknown', () => {
    const now = new Date('2026-12-19T12:00:00');
    expect(ageText(new Date('1960-03-15'), now)).toBe('66 years');
    expect(ageText(new Date('1960-12-20'), now)).toBe('65 years');
    expect(ageText(new Date('2026-03-01'), now)).toBe('9 months');
    expect(ageText(undefined, now)).toBe('—');
  });

  it('names the file by hospital number and date', () => {
    expect(investigationRequestFileName(patient, { requestDate: new Date('2026-12-19T10:00:00Z') })).toBe('Investigation-request-CB0000001-2026-12-19.pdf');
  });

  it('a short request is one A4 page with the tests, the patient and both sign-off blocks', () => {
    const doc = buildInvestigationRequestPdf(bundle([item('fbc'), item('ddimer'), item('crossmatch', true, { units: 2 })].filter(Boolean)), patient, { printedAt: new Date('2026-12-19T21:05:00') });
    expect(doc.getNumberOfPages()).toBe(1);
    const raw = doc.output();
    for (const t of ['Investigation request', 'Ada Testpatient', 'CB0000001', 'URGENT', 'Bilateral', 'Multiple pressure injuries', 'Full Blood Count', 'D-Dimer', '2 units', 'Requested by', 'For laboratory use', 'Page 1 of 1', 'Request 7240AF27']) {
      expect(raw, t).toContain(t);
    }
    // Unticked tests are not printed.
    expect(raw).not.toContain('Peripheral Blood Film');
  });

  it('a request of 16 tests across two departments, with notes and a diagnosis, still fits one page', () => {
    const codes = ['fbc', 'ddimer', 'crossmatch', 'esr', 'crp', 'urea', 'creatinine', ...allCodes.filter(c => /bil|^alt$|^ast$|^alp$|^ggt$|^tp$|albumin|^calcium$|^uric/.test(c))].slice(0, 16);
    expect(codes).toHaveLength(16);
    expect(buildInvestigationRequestPdf(bundle(codes.map(c => item(c, true, c === 'crossmatch' ? { units: 2 } : undefined))), patient).getNumberOfPages()).toBe(1);
  });

  it('a very long request flows onto more pages with numbered footers', () => {
    const doc = buildInvestigationRequestPdf(bundle(allCodes.map(c => item(c))), patient);
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThan(1);
    const raw = doc.output();
    expect(raw).toContain(`Page ${pages} of ${pages}`);
    expect(raw).toContain('continued');
  });

  it('the page no longer prints the app around the slip, and the old A4 print layout is gone', () => {
    const src = readFileSync(resolve(__dirname, '../components/InvestigationRequestForm.tsx'), 'utf8');
    expect(src).toContain('body > *:not(.ir-print-root) { display: none !important; }');
    expect(src).toContain('createPortal(');
    expect(src).not.toContain('A4InvestigationRequestPrint');
    expect(src).not.toMatch(/print-area-a4/);
  });
});
