import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assessFitness } from '../engine';
import { buildFitnessNote } from '../note';
import { buildFitnessPdf, FITNESS_DRAFT_FOOTER } from '../pdf';
import { buildFitnessRecord, fitnessSignKey, readFitnessPayload } from '../record';
import { contentKey, maySignOff, signOffValid, signedLine, type SignOff } from '../../../../utils/clinicianSignOff';
import { summaryClosingLines, summarySignKey } from '../../../substance-use/summarySignOff';
import { base } from './fixtures';

const pdfText = (doc: { output: (t: 'arraybuffer') => ArrayBuffer }) => Buffer.from(doc.output('arraybuffer')).toString('latin1');
const src = (p: string) => readFileSync(resolve(__dirname, '../../../..', p), 'utf8');

const i = base();
const a = assessFitness(i);
const note = buildFitnessNote(a, i, { includeHiv: false });
const signer = (key: string, role = 'consultant'): SignOff => ({ byId: 'u1', byName: 'Dr Test Owner', role, at: '2026-12-21T14:05:00', key });

describe('clinician sign-off helpers', () => {
  it('only doctors sign', () => {
    expect(maySignOff('consultant')).toBe(true);
    expect(maySignOff('anaesthetist')).toBe(true);
    expect(maySignOff('nurse')).toBe(false);
    expect(maySignOff(undefined)).toBe(false);
  });
  it('a sign-off lapses when the content changes', () => {
    const k = contentKey('x', 'note one');
    expect(signOffValid(signer(k), k)).toBe(true);
    expect(signOffValid(signer(k), contentKey('x', 'note two'))).toBe(false);
    expect(signOffValid(null, k)).toBe(false);
  });
  it('names the signer, without the admin role', () => {
    expect(signedLine(signer('k'))).toBe('Reviewed and approved by Dr Test Owner (consultant) on 21/12/2026 14:05.');
    expect(signedLine(signer('k', 'super_admin'))).toBe('Reviewed and approved by Dr Test Owner on 21/12/2026 14:05.');
  });
});

describe('surgical fitness sign-off', () => {
  const key = fitnessSignKey(a.verdict, note, false);
  it('is kept in the saved record (no new column) and reads back', () => {
    const row = buildFitnessRecord({ patientId: 'p1', inputs: i, overrides: {}, assessment: a, note, signOff: signer(key), by: { id: 'u1' }, now: '2026-12-21T14:05:00Z' }, () => 'id-1');
    expect(readFitnessPayload(row)!.signOff).toMatchObject({ byName: 'Dr Test Owner', key });
  });
  it('lapses when the note, the verdict or the HIV choice changes', () => {
    expect(fitnessSignKey(a.verdict, note + ' edited', false)).not.toBe(key);
    expect(fitnessSignKey(a.verdict === 'postpone' ? 'proceed' : 'postpone', note, false)).not.toBe(key);
    expect(fitnessSignKey(a.verdict, note, true)).not.toBe(key);
  });
  it('unsigned PDF says draft; signed PDF names the signer and drops the draft wording', () => {
    const opts = { patient: { name: 'Ada Testperson' }, procedure: 'Excision', note, includeHiv: false };
    const draft = pdfText(buildFitnessPdf(a, opts));
    expect(draft).toContain('not yet checked and signed');
    expect(draft).toContain('DRAFT: not yet signed');
    expect(FITNESS_DRAFT_FOOTER).toMatch(/^Draft/);
    const signed = pdfText(buildFitnessPdf(a, { ...opts, signOff: signer(key) }));
    expect(signed).toContain('Reviewed and approved by Dr Test Owner');
    expect(signed).not.toContain('DRAFT');
    expect(signed).not.toContain('not yet checked');
  });
  it('the sheet has the sign button, saves the sign-off and passes only a valid one to the PDF', () => {
    const sheet = src('domains/surgery/fitness/components/SurgicalFitnessSheet.tsx');
    expect(sheet).toContain('data-testid="fitness-sign"');
    expect(sheet).toContain('signOffValid(signOff, signKey)');
    expect(sheet).toMatch(/signOff: signed,\s*\}\);/);
  });
});

describe('substance-use clinical summary approval', () => {
  const form = { substances: [{ substanceName: 'Alcohol' }], age: 40 };
  const key = summarySignKey('p1', form);
  it('draft until approved; then names the approver', () => {
    const draft = summaryClosingLines(null, key, 'Dr A', '21 Dec 2026');
    expect(draft.signed).toBe(false);
    expect(draft.lines[0]).toMatch(/^DRAFT: not yet approved/);
    const ok = summaryClosingLines(signer(key), key, 'Dr A', '21 Dec 2026');
    expect(ok.signed).toBe(true);
    expect(ok.lines[0]).toBe('Reviewed and approved by Dr Test Owner (consultant) on 21/12/2026 14:05.');
    expect(ok.lines.join(' ')).not.toMatch(/DRAFT|DECISION SUPPORT/);
  });
  it('a change to the assessment needs a new approval', () => {
    const changed = summarySignKey('p1', { ...form, age: 41 });
    expect(summaryClosingLines(signer(key), changed, 'Dr A', 'x').signed).toBe(false);
  });
  it('the page has the approve button and uses the closing lines in the PDF', () => {
    const page = src('domains/substance-use/pages/SubstanceUseAssessmentPage.tsx');
    expect(page).toContain('data-testid="substance-summary-approve"');
    expect(page).toContain('summaryClosingLines(summarySignOff, summarySignKey(selectedPatientId, formData)');
    expect(page).not.toContain("doc.text('DISCLAIMER: This document is for CLINICAL DECISION SUPPORT only.'");
  });
});
