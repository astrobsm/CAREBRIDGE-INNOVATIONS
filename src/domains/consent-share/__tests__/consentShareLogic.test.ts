/**
 * Consent links: the snapshot, the validator (the database mirrors it), the
 * form -> payload conversion, and countersigning through the existing
 * signing path (signingProblems / freezeConsent / addSignedConsent / PDF).
 */
import { describe, it, expect } from 'vitest';
import { buildPackageTemplate } from '../../surgery/preop/buildPackage';
import { editConsentSection, newPackage } from '../../surgery/preop/packageOps';
import { addSignedConsent, consentState, freezeConsent, signingProblems, verifyConsent } from '../../surgery/preop/consentRecord';
import { renderConsentPdf } from '../../surgery/preop/consentPdf';
import { hashOf } from '../../surgery/preop/sha256';
import type { SignedConsentRecord } from '../../surgery/preop/types';
import { inputFor, AT, PNG } from '../../surgery/preop/__tests__/fixtures';
import { buildConsentSnapshot } from '../snapshot';
import { consentPayloadProblem, consentProblemInWords, requirementsOf } from '../validate';
import { emptyForm, formToPayload, loadForm, pngBase64, saveForm, type ConsentDraftForm } from '../public/draft';
import { countersignProblems, DRAFT_CHANGED_MESSAGE, recordFromSubmission, remoteDeviceLine, remoteSigningInput } from '../accept';
import { consentShareState, type ConsentSubmissionRow } from '../consentShareService';
import { consentShareWhatsApp, initialsOf } from '../whatsapp';
import { CONSENT_LIMITS, type ConsentLinkPayload } from '../types';

const pkg0 = () => newPackage(buildPackageTemplate(inputFor()), { kind: 'workflow' }, { id: 'u1' }, AT);
const PNG64 = pngBase64(PNG);
const snapFor = (pkg = pkg0(), ageYears: number | null = 40) =>
  buildConsentSnapshot({ draft: pkg.consent!, patientName: 'Ada Obi', ageYears, hospitalName: 'Clinic', surgeonName: 'Dr Eze', scheduledDate: '2026-12-10T08:00:00Z', sharedBy: 'Dr Eze' });

function filled(snap = snapFor(), over: Partial<ConsentDraftForm> = {}): ConsentDraftForm {
  const c = snap.consent;
  return {
    ...emptyForm(snap),
    signedBy: snap.patient.minor ? 'representative' : 'patient', name: 'Ada Obi', phone: '0803 123 4567',
    teachBack: 'A skin graft for my leg wound; the graft may not take, infection, a scar.',
    questions: '', questionsChoice: 'none',
    anaesthesiaAgreed: c.anaesthesiaOptions[0] ?? 'general',
    photographyConsent: c.photography ? 'yes' : '', bloodConsent: c.bloodProducts !== 'unlikely' ? 'no' : '', specimenAcknowledged: c.specimen,
    signatureDataUrl: PNG,
    ...over,
  };
}

function submissionFrom(payload: ConsentLinkPayload, draftHash: string, over: Partial<ConsentSubmissionRow> = {}): ConsentSubmissionRow {
  const { signature, ...stored } = payload;
  return {
    id: 'sub-1', share_id: 'link-1', surgery_id: 's1', patient_id: 'p1', draft_hash: draftHash,
    signed_by: payload.signedBy, signer_name: payload.signer.name, signer_phone: payload.signer.phone, signer_device: 'Android (mobile)', ip: null,
    submitted_at: '2026-12-06T18:00:00.000Z', payload: stored, signature_png: signature.data,
    status: 'pending', decided_at: null, decided_by: null, decided_by_name: null, decision_note: null, consent_record_id: null, ...over,
  };
}

describe('the snapshot', () => {
  it('carries the consent sections exactly, the choices, the declaration and the draft hash — not the clinician-only parts', () => {
    const pkg = pkg0();
    const s = snapFor(pkg);
    expect(s.consent.sections).toEqual(JSON.parse(JSON.stringify(pkg.consent!.sections)));
    expect(s.consent.anaesthesiaOptions).toEqual(pkg.consent!.anaesthesiaOptions);
    expect(s.draftHash).toBe(hashOf(pkg.consent));
    expect(s.declaration).toMatch(/I confirm that the operation named above has been explained to me/);
    expect(JSON.stringify(s)).not.toContain('"topics"');
    expect(JSON.stringify(s)).not.toContain('"why"');
    expect(s.patient.minor).toBe(false);
    expect(snapFor(pkg, 9).patient.minor).toBe(true);
  });
});

describe('the validator', () => {
  const snap = snapFor();
  const req = requirementsOf(snap);
  const good = () => formToPayload(filled(snap), snap, 'Android (mobile)');

  it('accepts a complete patient submission', () => {
    expect(consentPayloadProblem(good(), req)).toBeNull();
  });
  it('refuses missing or wrong parts', () => {
    const cases: [string, (p: Record<string, unknown>) => void, string][] = [
      ['unknown field', p => { p.evil = 1; }, 'unknown field evil'],
      ['teach-back missing', p => { delete p.teachBack; }, 'teach-back'],
      ['teach-back too short', p => { p.teachBack = 'yes'; }, 'teach-back'],
      ['no question choice', p => { p.questionsChoice = ''; }, 'questions choice'],
      ['anaesthetic not offered', p => { p.anaesthesiaAgreed = 'hypnosis'; }, 'anaesthetic'],
      ['signature jpeg', p => { p.signature = { mime: 'image/jpeg', data: PNG64 }; }, 'signature type'],
      ['signature not PNG', p => { p.signature = { mime: 'image/png', data: '/9j/' + 'A'.repeat(100) }; }, 'signature data'],
      ['signature too large', p => { p.signature = { mime: 'image/png', data: 'iVBORw0KGgo' + 'A'.repeat(CONSENT_LIMITS.signatureChars) }; }, 'signature data'],
      ['signature empty', p => { p.signature = { mime: 'image/png', data: '' }; }, 'signature data'],
      ['bad phone', p => { p.signer = { name: 'Ada', phone: '12' }; }, 'signer phone'],
      ['who signs missing', p => { p.signedBy = ''; }, 'who signs'],
      ['representative without details', p => { p.signedBy = 'representative'; }, 'representative missing'],
    ];
    for (const [label, mutate, want] of cases) {
      const p = good() as unknown as Record<string, unknown>;
      mutate(p);
      expect(consentPayloadProblem(p, req), label).toBe(want);
    }
  });
  it('asks only for the items the consent asks about (mirrors signingProblems)', () => {
    const p = good() as unknown as Record<string, unknown>;
    if (snap.consent.photography) { const q = { ...p }; delete q.photographyConsent; expect(consentPayloadProblem(q, req)).toBe('photography'); }
    if (snap.consent.specimen) { const q = { ...p }; delete q.specimenAcknowledged; expect(consentPayloadProblem(q, req)).toBe('specimen'); }
    const none = { ...req, photography: false, bloodProducts: 'unlikely' as const, specimen: false, anaesthesiaOptions: [] };
    expect(consentPayloadProblem({ ...p, photographyConsent: 'yes' }, none)).toBe('photography not asked');
    const bare = { ...p }; delete bare.photographyConsent; delete bare.bloodConsent; delete bare.specimenAcknowledged;
    expect(consentPayloadProblem({ ...bare, bloodConsent: 'yes' }, none)).toBe('blood not asked');
    expect(consentPayloadProblem({ ...bare, anaesthesiaAgreed: 'local anaesthesia' }, none)).toBeNull();
    const blood = { ...req, bloodProducts: 'likely' as const };
    expect(consentPayloadProblem({ ...p, bloodConsent: undefined }, blood)).toBe('blood');
  });
  it('a child: only a parent or guardian, capacity "child"', () => {
    const child = snapFor(pkg0(), 9);
    const f = filled(child);
    expect(f.signedBy).toBe('representative');
    expect(f.capacity).toBe('child');
    expect(consentPayloadProblem(formToPayload({ ...f, signedBy: 'patient' }, child, ''), requirementsOf(child))).toBe('a child is consented by a parent or guardian');
    expect(consentPayloadProblem(formToPayload({ ...f, relationship: 'Mother' }, child, ''), requirementsOf(child))).toBeNull();
    expect(consentPayloadProblem(formToPayload({ ...f, relationship: 'Mother', capacity: 'lacks_capacity' }, child, ''), requirementsOf(child))).toBe('representative capacity');
  });
  it('every reason has words for the patient', () => {
    for (const r of ['signer name', 'signer phone', 'teach-back', 'questions choice', 'anaesthetic', 'photography', 'blood', 'specimen', 'signature data', 'who signs']) {
      expect(consentProblemInWords(r)).not.toMatch(/Please check the form/);
    }
  });
});

describe('the form and its draft', () => {
  it('never stores the signature (or a PIN); restores the rest', () => {
    const snap = snapFor();
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } } as unknown as Storage;
    saveForm(store, 'k', filled(snap));
    expect([...mem.values()].join('')).not.toContain('base64');
    const back = loadForm(store, 'k', snap);
    expect(back.teachBack).toMatch(/skin graft/);
    expect(back.signatureDataUrl).toBeUndefined();
  });
  it('sends the signature as base64 without the data: prefix, and drops empty questions', () => {
    const p = formToPayload(filled(), snapFor(), 'dev');
    expect(p.signature).toEqual({ mime: 'image/png', data: PNG64 });
    expect(p.signature.data.startsWith('iVBORw0KGgo')).toBe(true);
    expect('questions' in p).toBe(false);
    expect('representative' in p).toBe(false);
  });
});

describe('countersigning through the existing signing path', () => {
  const surgeon = { name: 'Dr Eze', imageDataUrl: PNG };
  const ok = { teachBackConfirmed: true, questionsAnswered: false, surgeonNote: '', surgeon };

  it('builds a valid, frozen, hashed SignedConsentRecord (same as on-screen signing)', () => {
    const pkg = pkg0();
    const snap = snapFor(pkg);
    const sub = submissionFrom(formToPayload(filled(snap, { questions: 'How long in hospital?' }), snap, 'Android (mobile)'), snap.draftHash);
    expect(countersignProblems(sub, pkg.consent, ok)).toEqual([]);
    const input = remoteSigningInput(sub, pkg.consent!, ok, 'Chrome on Windows', AT);
    expect(signingProblems(pkg.consent, input, 40)).toEqual([]);
    expect(input.device).toBe(remoteDeviceLine('Android (mobile)', 'Chrome on Windows'));
    expect(input.device).toBe('Remote link: Android (mobile) · countersigned on Chrome on Windows');
    const { content, contentHash } = freezeConsent({ pkg, surgeryId: 's1', patientId: 'p1', input, clinician: { id: 'u1', name: 'Dr Eze' }, at: AT });
    const patientSig = content.signatures.find(s => s.role === 'patient')!;
    expect(patientSig.at).toBe(sub.submitted_at);
    expect(patientSig.method).toBe('signature');
    expect(patientSig.imageHash).toMatch(/^[0-9a-f]{64}$/);
    expect(content.signatures.find(s => s.role === 'surgeon')?.at).toBe(AT);
    expect(content.draftHash).toBe(snap.draftHash);
    expect(content.draft).toEqual(pkg.consent);
    expect(content.remote).toMatchObject({ linkId: 'link-1', submissionId: 'sub-1', teachBackText: expect.stringMatching(/skin graft/), questions: 'How long in hospital?', questionsChoice: 'none' });
    expect(content.questionsNote).toMatch(/How long in hospital/);
    const record: SignedConsentRecord = { id: 'r1', version: content.version, status: 'signed', content, contentHash, signedAt: AT };
    expect(verifyConsent(record)).toBe(true);
    const next = addSignedConsent(pkg, record);
    expect(consentState(next).current?.id).toBe('r1');
    expect(recordFromSubmission(next, 'sub-1')?.id).toBe('r1');
    expect(recordFromSubmission(next, 'other')).toBeUndefined();
    // the signed PDF renders, with the remote lines
    const pdf = renderConsentPdf({ draft: content.draft, patient: { name: 'Ada Obi', hospitalNumber: 'H-1' } }, { content, contentHash, images: { patient: PNG, surgeon: PNG } });
    expect(pdf.getNumberOfPages()).toBeGreaterThan(0);
  });

  it('a representative signing for a child maps to capacity "child" with the relationship', () => {
    const pkg = pkg0();
    const snap = snapFor(pkg, 9);
    const sub = submissionFrom(formToPayload(filled(snap, { name: 'Mrs Obi', relationship: 'Mother' }), snap, ''), snap.draftHash);
    const input = remoteSigningInput(sub, pkg.consent!, ok, 'staff', AT);
    expect(input).toMatchObject({ capacity: 'child', signer: 'representative', representative: { name: 'Mrs Obi', relationship: 'Mother' } });
    expect(input.signatures[0]).toMatchObject({ role: 'representative', relationship: 'Mother' });
    expect(signingProblems(pkg.consent, input, 9)).toEqual([]);
  });

  it('refuses when the consent text changed since the link was made', () => {
    const pkg = pkg0();
    const snap = snapFor(pkg);
    const sub = submissionFrom(formToPayload(filled(snap), snap, ''), snap.draftHash);
    const edited = editConsentSection(pkg, 0, { body: 'Changed wording' });
    expect(hashOf(edited.consent)).not.toBe(snap.draftHash);
    expect(countersignProblems(sub, edited.consent, ok)).toContain(DRAFT_CHANGED_MESSAGE);
    expect(countersignProblems(sub, null, ok)).toContain(DRAFT_CHANGED_MESSAGE);
  });

  it('"speak to the surgeon" needs the questions-answered tick and a note', () => {
    const pkg = pkg0();
    const snap = snapFor(pkg);
    const sub = submissionFrom(formToPayload(filled(snap, { questionsChoice: 'speak_to_surgeon', questions: 'Will it hurt?' }), snap, ''), snap.draftHash);
    expect(countersignProblems(sub, pkg.consent, ok).length).toBe(2);
    const answered = { ...ok, questionsAnswered: true, surgeonNote: 'Phoned 6 Dec, explained analgesia' };
    expect(countersignProblems(sub, pkg.consent, answered)).toEqual([]);
    const input = remoteSigningInput(sub, pkg.consent!, answered, 'staff', AT);
    expect(input.questionsAnswered).toBe(true);
    expect(input.remote?.surgeonAnswer).toMatch(/Phoned/);
    // without the tick, the signing path itself refuses too
    expect(signingProblems(pkg.consent, remoteSigningInput(sub, pkg.consent!, ok, 'staff', AT), 40)).toContain('Questions invited and answered');
  });

  it('needs the teach-back confirmed and the surgeon\'s own signature; decided submissions are refused', () => {
    const pkg = pkg0();
    const snap = snapFor(pkg);
    const sub = submissionFrom(formToPayload(filled(snap), snap, ''), snap.draftHash);
    expect(countersignProblems(sub, pkg.consent, { ...ok, teachBackConfirmed: false }).length).toBe(1);
    expect(countersignProblems(sub, pkg.consent, { ...ok, surgeon: { name: 'Dr Eze' } })).toContain('Your signature');
    expect(countersignProblems({ ...sub, status: 'accepted' }, pkg.consent, ok)).toContain('This signed consent has already been decided');
    expect(signingProblems(pkg.consent, remoteSigningInput(sub, pkg.consent!, { ...ok, surgeon: { name: 'Dr Eze' } }, 'staff', AT), 40)).toContain('Surgeon\'s signature');
  });
});

describe('links and messages', () => {
  it('the WhatsApp text has the link and initials, never the PIN or the full name', () => {
    const url = consentShareWhatsApp('https://x.test/consent-link/TOKEN', { sharedBy: 'Dr Eze', patientInitials: initialsOf('Ada Obi'), expiresAt: new Date('2026-12-13T12:00:00Z'), phoneDigits: '2348031234567' });
    const text = decodeURIComponent(url.split('?text=')[1]);
    expect(url.startsWith('https://wa.me/2348031234567?text=')).toBe(true);
    expect(text).toContain('https://x.test/consent-link/TOKEN');
    expect(text).toContain('(A.O.)');
    expect(text).not.toContain('Ada Obi');
    expect(text).not.toMatch(/PIN[: ]+\d{4}/);
    expect(text).toMatch(/PIN will be sent to you separately/);
  });
  it('link states', () => {
    const base = { revoked_at: null, revoked_reason: null, expires_at: '2099-01-01T00:00:00Z', locked_until: null, submission_count: 0 };
    expect(consentShareState(base)).toBe('active');
    expect(consentShareState({ ...base, submission_count: 1 })).toBe('signed');
    expect(consentShareState({ ...base, revoked_at: AT, revoked_reason: 'replaced' })).toBe('replaced');
    expect(consentShareState({ ...base, expires_at: '2000-01-01T00:00:00Z' })).toBe('expired');
  });
  it('the teach-back minimum stays 10 characters (owner, 7 Dec 2026), here and in the database', () => {
    expect(CONSENT_LIMITS.teachBackMin).toBe(10);
    const pkg = pkg0();
    const snap = snapFor(pkg);
    const req = requirementsOf(snap);
    expect(consentPayloadProblem(formToPayload(filled(snap, { teachBack: 'x'.repeat(10) }), snap, 'test'), req)).toBeNull();
    expect(consentPayloadProblem(formToPayload(filled(snap, { teachBack: 'x'.repeat(9) }), snap, 'test'), req)).not.toBeNull();
  });
});
