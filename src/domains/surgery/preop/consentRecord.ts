/**
 * The e-consent: validate, freeze, hash, version, withdraw. Pure.
 *
 * A signed consent is FROZEN: its content (the consent text as shown, who
 * signed and how, capacity, representative, teach-back, questions, language,
 * device, time, and the SHA-256 of each signature image) is hashed with
 * SHA-256 over canonical JSON, the hash is printed on the signed PDF, and the
 * PDF's own SHA-256 is stored. A later change to the consent text does not
 * touch the signed record: the package sees that the draft no longer matches
 * the signed draft (draftHash) and asks for a new version. Signing a new
 * version supersedes the old one; withdrawal is recorded and stops any
 * consent (e-consent or paper) from counting until a new one is signed.
 *
 * English only for now (owner decision).
 */
import type { ConsentDraft } from '../../clinical/procedureReview/types';
import { hashOf, sha256Hex } from './sha256';
import type { ConsentSignature, FrozenConsentContent, PreopPackage, RemoteSigningRecord, SignedConsentRecord } from './types';

export type SignatureInput = ConsentSignature & { imageDataUrl?: string };

export interface ConsentSigningInput {
  capacity: FrozenConsentContent['capacity'];
  signer: FrozenConsentContent['signer'];
  representative?: FrozenConsentContent['representative'];
  interpreterUsed: boolean;
  teachBack: boolean;
  questionsAnswered: boolean;
  questionsNote?: string;
  anaesthesiaAgreed: string;
  photographyConsent: '' | 'yes' | 'no';
  bloodConsent: '' | 'yes' | 'no' | 'not_applicable';
  specimenAcknowledged: boolean;
  signatures: SignatureInput[];
  device: string;
  /** Signed by the patient through a consent link, countersigned here. */
  remote?: RemoteSigningRecord;
}

/** Nigeria: 18 is the age of consent to treatment; younger patients are consented by a parent or guardian. */
export const ADULT_AGE = 18;

const sig = (i: ConsentSigningInput, role: ConsentSignature['role']) => i.signatures.find(s => s.role === role);
const hasMark = (s: SignatureInput | undefined) =>
  !!s && !!s.name.trim() && (s.method === 'thumbprint_on_paper' || !!s.imageDataUrl);

/** What stops the consent being signed. Empty: it can be signed. */
export function signingProblems(draft: ConsentDraft | null, i: ConsentSigningInput, patientAgeYears: number | null): string[] {
  const out: string[] = [];
  if (!draft) return ['There is no consent to sign for this operation'];
  const minor = patientAgeYears != null && patientAgeYears < ADULT_AGE;
  if ((minor || i.capacity === 'child') && i.signer !== 'representative') out.push('A child is consented by a parent or guardian: choose "Parent / guardian / representative"');
  if (i.capacity === 'lacks_capacity' && i.signer !== 'representative') out.push('The patient lacks capacity: a representative signs, with the reason recorded');
  if (i.signer === 'representative') {
    const r = i.representative;
    if (!r?.name.trim()) out.push('Representative\'s name');
    if (!r?.relationship.trim()) out.push('Representative\'s relationship to the patient');
    if (!r?.reason.trim()) out.push('Why the representative signs (e.g. the patient is a child)');
  }
  if (!i.teachBack) out.push('Teach-back: the patient (or representative) explained the operation and its main risks back');
  if (!i.questionsAnswered) out.push('Questions invited and answered');
  if (!i.anaesthesiaAgreed.trim()) out.push('The anaesthetic agreed');
  if (draft.photography && !i.photographyConsent) out.push('Clinical photography: yes or no');
  if (draft.bloodProducts !== 'unlikely' && (i.bloodConsent === '' || i.bloodConsent === 'not_applicable')) out.push('Blood transfusion: yes or no');
  if (draft.specimen && !i.specimenAcknowledged) out.push('Tissue for laboratory examination acknowledged');
  const signerSig = sig(i, i.signer);
  if (!hasMark(signerSig)) out.push(i.signer === 'patient' ? 'Patient\'s signature or thumbprint' : 'Representative\'s signature or thumbprint');
  const thumb = signerSig && signerSig.method !== 'signature';
  if (thumb && !hasMark(sig(i, 'witness'))) out.push('A witness signs when the patient gives a thumbprint');
  if (i.interpreterUsed && !hasMark(sig(i, 'interpreter'))) out.push('Interpreter\'s name and signature');
  const surgeon = sig(i, 'surgeon');
  if (!surgeon || !surgeon.name.trim() || surgeon.method !== 'signature' || !surgeon.imageDataUrl) out.push('Surgeon\'s signature');
  return out;
}

/** The frozen content and its hash. */
export function freezeConsent(args: {
  pkg: PreopPackage; surgeryId: string; patientId: string; input: ConsentSigningInput;
  clinician: { id: string; name?: string }; at: string;
}): { content: FrozenConsentContent; contentHash: string } {
  const { pkg, input } = args;
  if (!pkg.consent) throw new Error('There is no consent to sign');
  const version = Math.max(0, ...pkg.consents.map(c => c.version)) + 1;
  const content: FrozenConsentContent = {
    surgeryId: args.surgeryId, patientId: args.patientId, version,
    procedureName: pkg.consent.procedureName, draft: pkg.consent, draftHash: hashOf(pkg.consent),
    capacity: input.capacity, signer: input.signer,
    representative: input.signer === 'representative' ? input.representative : undefined,
    interpreterUsed: input.interpreterUsed, language: 'English',
    teachBack: input.teachBack, questionsAnswered: input.questionsAnswered, questionsNote: input.questionsNote?.trim() || undefined,
    anaesthesiaAgreed: input.anaesthesiaAgreed.trim(),
    photographyConsent: input.photographyConsent === 'yes' ? 'yes' : 'no',
    bloodConsent: input.bloodConsent === '' ? 'not_applicable' : input.bloodConsent,
    specimenAcknowledged: input.specimenAcknowledged,
    signatures: input.signatures.filter(s => s.name.trim()).map(({ imageDataUrl, ...s }) => ({
      ...s, name: s.name.trim(), ...(imageDataUrl ? { imageHash: sha256Hex(imageDataUrl) } : {}),
    })),
    device: input.device, signedAt: args.at, clinician: args.clinician,
    ...(input.remote ? { remote: input.remote } : {}),
  };
  return { content, contentHash: hashOf(content) };
}

/** Check a stored record against its hash. */
export const verifyConsent = (r: Pick<SignedConsentRecord, 'content' | 'contentHash'>) => hashOf(r.content) === r.contentHash;

/** The package with a newly signed version; any earlier signed version is superseded. */
export function addSignedConsent(pkg: PreopPackage, record: SignedConsentRecord): PreopPackage {
  return {
    ...pkg,
    consents: [...pkg.consents.map(c => (c.status === 'signed' ? { ...c, status: 'superseded' as const, supersededAt: record.signedAt } : c)), record],
    consentWithdrawnAt: undefined,
  };
}

/** The patient withdrew consent. */
export function withdrawConsent(pkg: PreopPackage, reason: string, actor: { id: string; name?: string }, at: string): PreopPackage {
  if (!reason.trim()) throw new Error('Record why consent was withdrawn');
  return {
    ...pkg,
    consents: pkg.consents.map(c => (c.status === 'signed' ? { ...c, status: 'withdrawn' as const, withdrawal: { at, by: actor.id, byName: actor.name, reason: reason.trim() } } : c)),
    consentWithdrawnAt: at,
  };
}

export interface ConsentState {
  /** The version in force (signed, not superseded or withdrawn). */
  current?: SignedConsentRecord;
  latest?: SignedConsentRecord;
  /** The consent text changed after the current version was signed: a new version must be signed. */
  changedSinceSigning: boolean;
  withdrawnAt?: string;
}

export function consentState(pkg: PreopPackage | undefined): ConsentState {
  if (!pkg) return { changedSinceSigning: false };
  const current = pkg.consents.filter(c => c.status === 'signed').sort((a, b) => b.version - a.version)[0];
  const latest = [...pkg.consents].sort((a, b) => b.version - a.version)[0];
  return {
    current, latest, withdrawnAt: pkg.consentWithdrawnAt,
    changedSinceSigning: !!current && !!pkg.consent && hashOf(pkg.consent) !== current.content.draftHash,
  };
}
