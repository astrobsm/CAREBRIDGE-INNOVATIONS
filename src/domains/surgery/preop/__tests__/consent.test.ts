import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ScannedDocument } from '../../../../types';
import { buildPackageTemplate } from '../buildPackage';
import { editConsentSection, newPackage } from '../packageOps';
import {
  addSignedConsent, consentState, freezeConsent, signingProblems, verifyConsent, withdrawConsent,
} from '../consentRecord';
import { renderConsentPdf } from '../consentPdf';
import { consentItem } from '../../journey/readiness';
import { buildPatientTimeline } from '../../../patients/patientTimeline';
import { E_CONSENT_FIELD } from '../../services/surgeryAttachments';
import { hashOf } from '../sha256';
import type { SignedConsentRecord } from '../types';
import { inputFor, surgeryFor, signing, AT, PNG } from './fixtures';



const pkg0 = () => newPackage(buildPackageTemplate(inputFor()), { kind: 'workflow' }, { id: 'u1' }, AT);

function signed(pkg = pkg0(), input = signing()) {
  const { content, contentHash } = freezeConsent({ pkg, surgeryId: 's1', patientId: 'p1', input, clinician: { id: 'u1', name: 'Dr Eze' }, at: AT });
  const record: SignedConsentRecord = { id: `r${content.version}`, version: content.version, status: 'signed', content, contentHash, signedAt: AT, documentId: `d${content.version}` };
  return { pkg: addSignedConsent(pkg, record), record };
}

const eDoc = (recordId: string, over: Partial<ScannedDocument> = {}): ScannedDocument => ({
  id: `d-${recordId}`, patientId: 'p1', encounterId: 's1', documentType: 'consent_form' as never, title: 'Signed e-consent',
  pages: [], fullText: '', createdBy: 'u1', createdAt: new Date(AT), updatedAt: new Date(AT),
  extractedFields: [{ key: 'surgeryAttachment', label: 'x', value: 'consent' }, { key: E_CONSENT_FIELD, label: 'x', value: recordId }] as never,
  ...over,
});
const paper = (createdAt = AT): ScannedDocument => ({
  ...eDoc('x'), id: 'paper', title: 'Signed consent (scan.pdf)', createdAt: new Date(createdAt),
  extractedFields: [{ key: 'surgeryAttachment', label: 'x', value: 'consent' }] as never,
});

describe('signing the consent', () => {
  it('needs teach-back, questions answered, the patient\'s and the surgeon\'s signatures', () => {
    const draft = pkg0().consent;
    expect(signingProblems(draft, signing(), 40)).toEqual([]);
    const p = signingProblems(draft, signing({ teachBack: false, questionsAnswered: false, signatures: [] }), 40);
    expect(p.join(' ')).toMatch(/Teach-back/);
    expect(p.join(' ')).toMatch(/Questions/);
    expect(p.join(' ')).toMatch(/Patient's signature/);
    expect(p.join(' ')).toMatch(/Surgeon's signature/);
  });

  it('a child is consented by a parent or guardian, with the relationship and reason', () => {
    const draft = pkg0().consent;
    expect(signingProblems(draft, signing(), 9).join(' ')).toMatch(/parent or guardian/);
    const parent = signing({
      signer: 'representative', capacity: 'child',
      representative: { name: 'Mrs Obi', relationship: 'Mother', reason: 'The patient is 9 years old' },
      signatures: [
        { role: 'representative', name: 'Mrs Obi', relationship: 'Mother', method: 'signature', at: AT, imageDataUrl: PNG },
        { role: 'surgeon', name: 'Dr Eze', method: 'signature', at: AT, imageDataUrl: PNG },
      ],
    });
    expect(signingProblems(draft, parent, 9)).toEqual([]);
  });

  it('a thumbprint needs a witness; an interpreter must sign when used', () => {
    const draft = pkg0().consent;
    const thumb = signing({ signatures: [
      { role: 'patient', name: 'Ada Obi', method: 'thumbprint_on_paper', at: AT },
      { role: 'surgeon', name: 'Dr Eze', method: 'signature', at: AT, imageDataUrl: PNG },
    ] });
    expect(signingProblems(draft, thumb, 40).join(' ')).toMatch(/witness/);
    expect(signingProblems(draft, { ...thumb, signatures: [...thumb.signatures, { role: 'witness', name: 'Nurse B', method: 'signature', at: AT, imageDataUrl: PNG }] }, 40)).toEqual([]);
    expect(signingProblems(draft, signing({ interpreterUsed: true }), 40).join(' ')).toMatch(/Interpreter/);
  });
});

describe('the signed consent is frozen and versioned', () => {
  it('hashes the content (signature images by their own hash) and verifies it', () => {
    const { record } = signed();
    expect(record.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyConsent(record)).toBe(true);
    expect(JSON.stringify(record.content)).not.toContain('base64');
    expect(record.content.signatures[0].imageHash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.content.language).toBe('English');
    const tampered = { ...record, content: { ...record.content, anaesthesiaAgreed: 'local' } };
    expect(verifyConsent(tampered)).toBe(false);
  });

  it('a change after signing needs a new version; signing again supersedes the old one', () => {
    const first = signed();
    expect(consentState(first.pkg).changedSinceSigning).toBe(false);
    const edited = editConsentSection(first.pkg, 0, { body: 'You are being offered a split skin graft to the left leg.' });
    expect(edited.consentEdited).toBe(true);
    expect(consentState(edited).changedSinceSigning).toBe(true);
    expect(edited.consents[0].content.draft).toEqual(first.pkg.consent); // the signed record is untouched
    const second = signed(edited);
    expect(second.record.version).toBe(2);
    expect(second.pkg.consents.map(c => c.status)).toEqual(['superseded', 'signed']);
    expect(consentState(second.pkg).changedSinceSigning).toBe(false);
    expect(second.record.content.draftHash).toBe(hashOf(edited.consent));
  });

  it('withdrawal is recorded with a reason', () => {
    const { pkg } = signed();
    expect(() => withdrawConsent(pkg, ' ', { id: 'u1' }, AT)).toThrow();
    const w = withdrawConsent(pkg, 'Patient changed her mind', { id: 'u1', name: 'Dr Eze' }, '2026-11-30T09:00:00.000Z');
    expect(w.consents[0]).toMatchObject({ status: 'withdrawn', withdrawal: { reason: 'Patient changed her mind' } });
    expect(consentState(w).current).toBeUndefined();
  });

  it('renders the signed PDF (hash on it) and the blank printable copy', () => {
    const { record } = signed();
    const signedPdf = renderConsentPdf({ draft: record.content.draft, patient: { name: 'Ada Obi', hospitalNumber: 'H-1' } }, { content: record.content, contentHash: record.contentHash, images: { patient: PNG, surgeon: PNG } });
    expect(signedPdf.getNumberOfPages()).toBeGreaterThan(1);
    expect(signedPdf.output()).toContain(record.contentHash.slice(0, 16));
    const blank = renderConsentPdf({ draft: record.content.draft, patient: { name: 'Ada Obi', hospitalNumber: 'H-1' } });
    expect(blank.output()).toContain('PATIENT DECLARATION');
  });
});

describe('readiness accepts a signed e-consent or an uploaded paper consent', () => {
  it('e-consent in force: done; paper upload: done; nothing: missing', () => {
    const { pkg, record } = signed();
    expect(consentItem(surgeryFor({ preopPackage: pkg }), [eDoc(record.id)])).toMatchObject({ status: 'done', detail: expect.stringMatching(/E-consent version 1/) });
    expect(consentItem(surgeryFor(), [paper()])).toMatchObject({ status: 'done', detail: expect.stringMatching(/Paper consent/) });
    expect(consentItem(surgeryFor(), []).status).toBe('missing');
  });

  it('a consent changed since signing, or a superseded record, does not count', () => {
    const { pkg, record } = signed();
    const changed = editConsentSection(pkg, 0, { body: 'Different text' });
    expect(consentItem(surgeryFor({ preopPackage: changed }), [eDoc(record.id)])).toMatchObject({ status: 'missing', detail: expect.stringMatching(/new version/) });
    const superseded = { ...pkg, consents: pkg.consents.map(c => ({ ...c, status: 'superseded' as const })) };
    expect(consentItem(surgeryFor({ preopPackage: superseded }), [eDoc(record.id)]).status).toBe('missing');
  });

  it('withdrawal stops any consent until a new one is signed or uploaded after it', () => {
    const { pkg, record } = signed();
    const w = withdrawConsent(pkg, 'Changed mind', { id: 'u1' }, '2026-11-30T09:00:00.000Z');
    expect(consentItem(surgeryFor({ preopPackage: w }), [eDoc(record.id), paper()]).status).toBe('missing');
    expect(consentItem(surgeryFor({ preopPackage: w }), [paper('2026-12-01T09:00:00.000Z')]).status).toBe('done');
  });
});

describe('timeline', () => {
  it('shows the package being built, each consent signed, and a withdrawal', () => {
    const { pkg } = signed();
    const w = withdrawConsent(pkg, 'Changed mind', { id: 'u1' }, '2026-11-30T09:00:00.000Z');
    const titles = buildPatientTimeline({ patientId: 'p1', surgeries: [surgeryFor({ preopPackage: w })] } as never, new Date(AT)).map(i => i.title);
    expect(titles).toEqual(expect.arrayContaining(['Pre-op package built: Split skin graft', 'Consent signed (version 1): Split skin graft', 'Consent withdrawn: Split skin graft']));
  });
});

describe('the Surgical workflow\'s separate consent PDF is retired', () => {
  const SRC = join(__dirname, '../../../..');
  const files = (dir: string): string[] => readdirSync(dir).flatMap(f => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
  it('no source references the old consent generators, and the dead generators are gone', () => {
    const offenders = files(SRC)
      .filter(f => !f.includes('__tests__'))
      .filter(f => /generateSurgicalConsentPDF|generateConsentFormPDF|counselingPdfGenerator|surgeryPdfGenerator/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
    expect(existsSync(join(SRC, 'utils/counselingPdfGenerator.ts'))).toBe(false);
    expect(existsSync(join(SRC, 'domains/surgery/utils/surgeryPdfGenerator.ts'))).toBe(false);
  });
  it('the workflow builds the consent from the pre-op package, not its own document', () => {
    const page = readFileSync(join(SRC, 'domains/surgery/pages/SurgicalWorkflowPage.tsx'), 'utf8');
    expect(page).toContain('PreopPackagePanel');
    expect(page).not.toMatch(/downloadConsentPDF|consentDetails/);
  });
});
