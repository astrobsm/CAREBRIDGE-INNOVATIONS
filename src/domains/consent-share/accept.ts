/**
 * Countersigning a consent the patient signed through a link: what must be
 * true first, and the ConsentSigningInput handed to the existing signing path
 * (signConsent -> signingProblems / freezeConsent / addSignedConsent), so the
 * result is the same frozen, hashed, PDF'd SignedConsentRecord as on-screen
 * signing. Pure.
 */
import type { ConsentDraft } from '../clinical/procedureReview/types';
import type { ConsentSigningInput, SignatureInput } from '../surgery/preop/consentRecord';
import { hashOf } from '../surgery/preop/sha256';
import type { PreopPackage } from '../surgery/preop/types';
import type { ConsentSubmissionRow } from './consentShareService';

export const DRAFT_CHANGED_MESSAGE = 'The consent text has changed since this link was sent, so the patient signed a different text. Reject this one and send the patient a new link.';

/** True when the consent on this device is not the text the patient read. */
export const draftChangedSince = (current: ConsentDraft | null | undefined, draftHash: string) => !current || hashOf(current) !== draftHash;

/** The record already filed from this submission (a retry after a failed cloud update must not sign twice). */
export const recordFromSubmission = (pkg: PreopPackage | undefined, submissionId: string) =>
  pkg?.consents.find(c => c.content.remote?.submissionId === submissionId);

export interface CountersignInput {
  /** The surgeon has read the patient's own words and they show understanding. */
  teachBackConfirmed: boolean;
  /** Required when the patient asked to speak to the surgeon. */
  questionsAnswered: boolean;
  surgeonNote: string;
  surgeon: { name: string; imageDataUrl?: string };
}

/** What stops the surgeon countersigning. Empty: it can be filed. */
export function countersignProblems(s: Pick<ConsentSubmissionRow, 'status' | 'draft_hash' | 'payload'>, current: ConsentDraft | null | undefined, c: CountersignInput): string[] {
  const out: string[] = [];
  if (s.status !== 'pending') out.push('This signed consent has already been decided');
  if (draftChangedSince(current, s.draft_hash)) out.push(DRAFT_CHANGED_MESSAGE);
  if (!c.teachBackConfirmed) out.push('Confirm that the patient\'s own words show they understand the operation and its main risks (otherwise reject)');
  if (s.payload.questionsChoice === 'speak_to_surgeon') {
    if (!c.questionsAnswered) out.push('The patient asked to speak to you before signing: tick that their questions were answered');
    if (!c.surgeonNote.trim()) out.push('Note how the questions were answered (when, and by what means)');
  }
  if (!c.surgeon.name.trim() || !c.surgeon.imageDataUrl) out.push('Your signature');
  return out;
}

/** The device line on the record: where the patient signed, and where it was countersigned. */
export const remoteDeviceLine = (patientDevice: string | null | undefined, staffDevice: string) =>
  `Remote link: ${(patientDevice || 'unknown device').slice(0, 160)} · countersigned on ${(staffDevice || 'unknown device').slice(0, 160)}`;

/** The signing input for signConsent. */
export function remoteSigningInput(
  s: ConsentSubmissionRow, draft: Pick<ConsentDraft, 'bloodProducts'>, c: CountersignInput, staffDevice: string, countersignedAt: string,
): ConsentSigningInput {
  const p = s.payload;
  const rep = p.signedBy === 'representative' && p.representative
    ? { name: s.signer_name, relationship: p.representative.relationship, reason: p.representative.reason }
    : undefined;
  const role = p.signedBy === 'patient' ? 'patient' : 'representative';
  const answered = p.questionsChoice === 'none' || c.questionsAnswered;
  const note = [
    p.questions?.trim() ? `Patient's questions: ${p.questions.trim()}` : '',
    p.questionsChoice === 'speak_to_surgeon' ? 'Asked to speak to the surgeon before signing' : '',
    c.surgeonNote.trim() ? `Surgeon: ${c.surgeonNote.trim()}` : '',
  ].filter(Boolean).join(' — ');
  const signatures: SignatureInput[] = [
    {
      role, name: s.signer_name, method: 'signature', at: s.submitted_at,
      imageDataUrl: `data:image/png;base64,${s.signature_png}`,
      ...(rep ? { relationship: rep.relationship } : {}),
    },
    { role: 'surgeon', name: c.surgeon.name.trim(), method: 'signature', at: countersignedAt, imageDataUrl: c.surgeon.imageDataUrl },
  ];
  return {
    capacity: p.signedBy === 'patient' ? 'has_capacity' : (p.representative?.capacity ?? 'lacks_capacity'),
    signer: p.signedBy,
    representative: rep,
    interpreterUsed: false,
    teachBack: c.teachBackConfirmed,
    questionsAnswered: answered,
    questionsNote: note || undefined,
    anaesthesiaAgreed: p.anaesthesiaAgreed,
    photographyConsent: p.photographyConsent ?? '',
    bloodConsent: draft.bloodProducts === 'unlikely' ? 'not_applicable' : (p.bloodConsent ?? ''),
    specimenAcknowledged: p.specimenAcknowledged === true,
    signatures,
    device: remoteDeviceLine(s.signer_device, staffDevice),
    remote: {
      linkId: s.share_id, submissionId: s.id, submittedAt: s.submitted_at, signerPhone: s.signer_phone,
      teachBackText: p.teachBack, ...(p.questions?.trim() ? { questions: p.questions.trim() } : {}),
      questionsChoice: p.questionsChoice, ...(c.surgeonNote.trim() ? { surgeonAnswer: c.surgeonNote.trim() } : {}),
    },
  };
}
