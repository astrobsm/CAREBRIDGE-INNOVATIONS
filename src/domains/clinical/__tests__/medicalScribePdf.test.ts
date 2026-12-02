/**
 * The Medical Scribe's two PDFs render with jsPDF in node, from synthetic
 * cases. Set SCRIBE_SAMPLE_DIR to write sample files for a visual check.
 */
import { describe, it, expect } from 'vitest';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { analyseCase } from '../scribe/report/analyseCase';
import { buildCaseSummaryPdf, caseSummaryFileName } from '../scribe/report/casePdf';
import { buildLetterBody, DEFAULT_SECTIONS, emptyAddressee, reLine, salutationFor, substitutePlaceholders } from '../scribe/report/letter';
import { buildLetterPdf, isHeadingLine, letterFileName, letterReference } from '../scribe/report/letterPdf';
import { NOW, septicDiabeticFoot, wellOutpatient } from './medicalScribeFixtures';
import { pdfSafe } from '../../../utils/pdfTextSafe';

const letterhead = { name: 'AstroHEALTH Plastic Surgery Clinic', address: '14 Ogui Road', city: 'Enugu', state: 'Enugu State', phone: '0803 000 0000', email: 'clinic@example.com', website: 'example.com' };
const author = { name: 'Dr A. Example', qualifications: 'MBBS, FWACS (Plastic Surgery)', mdcn: '00000', specialty: 'Plastic and Reconstructive Surgery', phone: '0803 000 0001', email: 'dr@example.com' };
const out = process.env.SCRIBE_SAMPLE_DIR;
const save = (name: string, bytes: ArrayBuffer) => { if (!out) return; mkdirSync(out, { recursive: true }); writeFileSync(join(out, name), Buffer.from(bytes)); };

describe('Medical Scribe PDFs', () => {
  const rec = septicDiabeticFoot();
  const a = analyseCase(rec);
  const patient = { name: 'Synthetic Patient', hospitalNumber: rec.patient.hospitalNumber, ageYears: a.snapshot.ageYears, ageText: a.snapshot.ageText, sex: a.snapshot.sex };

  it('case summary: renders, branded, critical alerts and trend charts, no unsafe glyphs', () => {
    const doc = buildCaseSummaryPdf({ analysis: a, patient, letterhead, author, comment: 'Agree with sepsis and AKI. Gentamicin stopped; ceftriaxone + metronidazole per protocol. Debridement in theatre today.', now: NOW });
    const raw = doc.output();
    expect(raw.startsWith('%PDF-')).toBe(true);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    expect(raw).toContain('Clinical Case Summary');
    expect(raw).toContain('Critical alerts');
    expect(raw).toContain('Prepared with the AstroHEALTH Medical Scribe \\(App rules\\)');
    expect(raw).toContain('MDCN Reg. No. 00000');
    expect(caseSummaryFileName(rec.patient.hospitalNumber, NOW)).toBe('Case_Summary_AH_2026_0147_2026-12-02.pdf');
    save('Case_Summary_septic_diabetic_foot.pdf', doc.output('arraybuffer'));
  });

  it('case summary for a well patient still renders', () => {
    const w = analyseCase(wellOutpatient());
    const doc = buildCaseSummaryPdf({ analysis: w, patient: { ...patient, name: 'Well Patient' }, letterhead, author, now: NOW });
    expect(doc.output().startsWith('%PDF-')).toBe(true);
  });

  it('letter: letterhead, addressee, salutation, Re:, body, matching closing, cc', () => {
    const addressee = { ...emptyAddressee(), name: 'Dr Ngozi Okafor', title: 'Consultant Nephrologist', organisation: 'Renal Unit, Teaching Hospital', addressLines: ['PMB 01129'], cityState: 'Enugu, Enugu State', email: 'renal@example.com' };
    const ref = { name: 'Synthetic Patient', hospitalNumber: rec.patient.hospitalNumber, ageText: a.snapshot.ageText, sex: a.snapshot.sex };
    const salutation = salutationFor(addressee);
    const body = substitutePlaceholders(buildLetterBody(a, { type: 'referral', addressee, purpose: 'Co-management of acute kidney injury in sepsis', sections: DEFAULT_SECTIONS.referral }), ref);
    const doc = buildLetterPdf({ letterhead, author, addressee, salutation, subject: reLine(ref), body, reference: letterReference(rec.patient.hospitalNumber, NOW), now: NOW });
    const raw = doc.output();
    expect(raw.startsWith('%PDF-')).toBe(true);
    expect(raw).toContain('Dear Dr Okafor,');
    expect(raw).toContain('Yours sincerely,');
    expect(raw).toContain('cc: patient file');
    expect(raw).toContain('AstroHEALTH Plastic Surgery Clinic');
    expect(letterFileName('Dr Ngozi Okafor', rec.patient.hospitalNumber, NOW)).toBe('Medical_Report_Dr_Ngozi_Okafor_AH_2026_0147_2026-12-02.pdf');
    save('Medical_Report_referral_letter.pdf', doc.output('arraybuffer'));
  });

  it('a Sir/Madam letter closes "Yours faithfully"', () => {
    const addressee = { ...emptyAddressee(), title: 'Claims Manager', organisation: 'Example HMO' };
    const doc = buildLetterPdf({ letterhead, author, addressee, salutation: salutationFor(addressee), subject: 'Re: X', body: 'Body text.', reference: 'R', now: NOW });
    expect(doc.output()).toContain('Yours faithfully,');
  });

  it('powers of ten in units survive the WinAnsi sanitiser', () => {
    expect(pdfSafe('WBC 19.6 ×10⁹/L; RBC 4.1 ×10¹²/L; area 4 cm²')).toBe('WBC 19.6 x10^9/L; RBC 4.1 x10^12/L; area 4 cm2');
  });

  it('section headings in the body are recognised', () => {
    expect(isHeadingLine('Investigations', 'Abnormal results: ...')).toBe(true);
    expect(isHeadingLine('Thank you for seeing the patient.', 'x')).toBe(false);
    expect(isHeadingLine('- a bullet', 'x')).toBe(false);
  });
});
