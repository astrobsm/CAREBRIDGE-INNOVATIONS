/**
 * What is wrong with a submission from a public home-care link, or null.
 * The SAME limits are checked again by the database
 * (app_home_care_payload_problem in
 * supabase/migrations/20261205120000_home_care.sql, redefined for agreement
 * v3 in 20261209100000_home_care_agreement_v3.sql), because the page that
 * sends it is public. Pure, no imports beyond types.
 */

import type { MemberSubmissionPayload, PatientLinkDocument, PatientSubmissionPayload } from './types';

export const LIMITS = {
  nameMin: 2,
  nameMax: 120,
  regMax: 60,
  bodyMax: 60,
  textMax: 1000,
  availabilityMax: 500,
  relationshipMax: 60,
  reasonMax: 300,
  feeMax: 10_000_000,
  /** Base64 PNG of the signature. */
  signatureMaxChars: 400_000,
  deviceMax: 300,
} as const;

const str = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
const optStr = (v: unknown, max: number) => v === undefined || (typeof v === 'string' && v.length <= max);
export const phoneOk = (v: unknown) => typeof v === 'string' && /^[0-9+() .-]{7,24}$/.test(v.trim()) && v.replace(/\D/g, '').length >= 7;

const MEMBER_KEYS = new Set(['v', 'kind', 'decision', 'name', 'phone', 'registrationBody', 'registrationNumber', 'feePerVisit', 'availability', 'notes', 'declineReason', 'confirmations', 'device']);
const PATIENT_KEYS = new Set(['v', 'kind', 'signer', 'clauses', 'signature', 'agreementVersion', 'contentHash', 'device']);
const SIGNER_KEYS = new Set(['name', 'capacity', 'relationship', 'reasonPatientNotSigning', 'phone', 'parentalResponsibility', 'childAssent', 'patientLacksCapacity', 'capacityConcern']);
/** Signer keys accepted only on a v3 document with signingRules.nextOfKinOrder. */
const KIN_KEYS = new Set(['kinRank', 'noHigherKin']);
const YOUNG_PERSON_KEYS = new Set(['name', 'signature', 'unable', 'unableReason']);
const SIGNER_CAPACITY_IDS = ['patient', 'parent_guardian', 'relative', 'legal_representative'] as const;
/** NEXT_OF_KIN_ORDER ids, in order (types.ts; the server has the same list). */
export const KIN_RANK_IDS = ['spouse', 'adult_child', 'parent', 'adult_sibling'] as const;
const pngOk = (sig: unknown) => {
  const s = sig as Record<string, unknown> | undefined;
  return !!s && typeof s === 'object' && s.mime === 'image/png' && typeof s.data === 'string'
    && s.data.length >= 200 && s.data.length <= LIMITS.signatureMaxChars && /^[A-Za-z0-9+/]+={0,2}$/.test(s.data);
};

export function memberPayloadProblem(p: unknown, requiredConfirmations: readonly string[], requireRegistration = true): string | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not an object';
  const o = p as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!MEMBER_KEYS.has(k)) return `unknown field ${k.slice(0, 40)}`;
  if (o.kind !== 'member') return 'kind';
  if (o.decision !== 'accept' && o.decision !== 'decline') return 'decision';
  if (!str(o.name, LIMITS.nameMin, LIMITS.nameMax)) return 'name';
  if (!phoneOk(o.phone)) return 'phone';
  if (!optStr(o.registrationBody, LIMITS.bodyMax)) return 'registration body';
  if (!optStr(o.registrationNumber, LIMITS.regMax)) return 'registration number';
  if (!optStr(o.availability, LIMITS.availabilityMax)) return 'availability';
  if (!optStr(o.notes, LIMITS.textMax)) return 'notes';
  if (!optStr(o.declineReason, LIMITS.reasonMax)) return 'decline reason';
  if (!optStr(o.device, LIMITS.deviceMax)) return 'device';
  if (!Array.isArray(o.confirmations) || o.confirmations.length > 20 || o.confirmations.some(c => typeof c !== 'string' || c.length > 40)) return 'confirmations';
  if (o.decision === 'accept') {
    if (typeof o.feePerVisit !== 'number' || !Number.isFinite(o.feePerVisit) || o.feePerVisit < 0 || o.feePerVisit > LIMITS.feeMax) return 'fee';
    if (requireRegistration && !str(o.registrationNumber, 1, LIMITS.regMax)) return 'registration number';
    for (const id of requiredConfirmations) if (!(o.confirmations as string[]).includes(id)) return 'confirmations';
  } else if (o.feePerVisit !== undefined) {
    return 'fee';
  }
  return null;
}

export interface PatientRequirements {
  clauses: readonly string[];
  contentHash: string;
  version: string;
  /** From the link's document: a child must be signed for by a parent / legal guardian. */
  ageGroup: 'child' | 'adult' | 'older' | 'unknown';
  /** A child of 7 or more: the child's assent must be recorded. */
  assentExpected: boolean;
  /** v3 document (signingRules.youngPersonSigns): the 16- or 17-year-old signs too, or the reason they cannot is given. */
  youngPersonSigns?: boolean;
  /** v3 document (signingRules.nextOfKinOrder): a relative signing for an adult who cannot decide gives their place in the order. */
  nextOfKinOrder?: boolean;
  /** The document is one plan of a link with plan options: its id must be sent as planChoice. */
  planChoice?: string;
}

/**
 * Who may sign:
 *  - a CHILD (under 18): a parent or legal guardian only, never the child,
 *    confirming parental responsibility, with relationship and reason; the
 *    child's assent recorded from 7 years;
 *  - an adult or older person: the patient, or a relative / next of kin or a
 *    legally authorised representative, who gives their relationship, why the
 *    patient is not signing, and whether the patient lacks capacity (with the
 *    concern described when they do);
 *  - v3 (nextOfKinOrder): a RELATIVE signing for an adult who cannot decide
 *    also gives their place in the next-of-kin order (spouse, adult child,
 *    parent, adult sibling) and confirms no one higher is available and
 *    willing. A legally authorised representative is not ranked; a relative
 *    signing at the direction of a patient who CAN decide is not ranked.
 */
export function signerProblem(s: Record<string, unknown>, req: Pick<PatientRequirements, 'ageGroup' | 'assentExpected' | 'nextOfKinOrder'>): string | null {
  for (const k of Object.keys(s)) if (!SIGNER_KEYS.has(k) && !(req.nextOfKinOrder && KIN_KEYS.has(k))) return `unknown signer field ${k.slice(0, 40)}`;
  if (!str(s.name, LIMITS.nameMin, LIMITS.nameMax) || !/\s/.test(String(s.name).trim())) return 'signer name';
  if (!(SIGNER_CAPACITY_IDS as readonly unknown[]).includes(s.capacity)) return 'signer capacity';
  if (req.ageGroup === 'child') {
    if (s.capacity !== 'parent_guardian') return 'child signer';
    if (s.parentalResponsibility !== true) return 'parental responsibility';
    if (req.assentExpected && !['given', 'declined', 'unable'].includes(String(s.childAssent))) return 'assent';
  } else if (s.capacity === 'parent_guardian') {
    return 'signer capacity';
  }
  if (s.childAssent !== undefined && !['given', 'declined', 'unable'].includes(String(s.childAssent))) return 'assent';
  if (s.parentalResponsibility !== undefined && typeof s.parentalResponsibility !== 'boolean') return 'parental responsibility';
  if (s.capacity !== 'patient') {
    if (!str(s.relationship, 2, LIMITS.relationshipMax)) return 'relationship';
    if (!str(s.reasonPatientNotSigning, 3, LIMITS.reasonMax)) return 'reason';
    if (req.ageGroup !== 'child') {
      if (typeof s.patientLacksCapacity !== 'boolean') return 'capacity question';
      if (s.patientLacksCapacity && !str(s.capacityConcern, 3, LIMITS.reasonMax)) return 'capacity concern';
    }
  }
  if (s.patientLacksCapacity !== undefined && typeof s.patientLacksCapacity !== 'boolean') return 'capacity question';
  if (!optStr(s.capacityConcern, LIMITS.reasonMax)) return 'capacity concern';
  if (s.kinRank !== undefined && !(KIN_RANK_IDS as readonly unknown[]).includes(s.kinRank)) return 'kin order';
  if (s.noHigherKin !== undefined && typeof s.noHigherKin !== 'boolean') return 'higher kin';
  if (req.nextOfKinOrder && req.ageGroup !== 'child' && s.capacity === 'relative' && s.patientLacksCapacity === true) {
    if (s.kinRank === undefined) return 'kin order';
    if (s.noHigherKin !== true) return 'higher kin';
  }
  if (s.phone !== undefined && s.phone !== '' && !phoneOk(s.phone)) return 'signer phone';
  return null;
}

/** The 16- or 17-year-old's own signature, or the reason they cannot sign (v3). */
export function youngPersonProblem(y: unknown): string | null {
  if (!y || typeof y !== 'object' || Array.isArray(y)) return 'young person';
  const o = y as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!YOUNG_PERSON_KEYS.has(k)) return `unknown young person field ${k.slice(0, 40)}`;
  if (o.unable !== undefined && typeof o.unable !== 'boolean') return 'young person';
  if (o.unable === true) {
    if (o.signature !== undefined) return 'young person';
    if (!str(o.unableReason, 3, LIMITS.reasonMax)) return 'young person reason';
    if (!optStr(o.name, LIMITS.nameMax)) return 'young person name';
    return null;
  }
  if (o.unableReason !== undefined) return 'young person';
  if (!str(o.name, LIMITS.nameMin, LIMITS.nameMax)) return 'young person name';
  if (!pngOk(o.signature)) return 'young person signature';
  return null;
}

export function patientPayloadProblem(p: unknown, required: PatientRequirements): string | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not an object';
  const o = p as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!PATIENT_KEYS.has(k) && !(required.youngPersonSigns && k === 'youngPerson') && !(required.planChoice && k === 'planChoice')) return `unknown field ${k.slice(0, 40)}`;
  if (required.planChoice && o.planChoice !== required.planChoice) return 'plan choice';
  if (o.kind !== 'patient') return 'kind';
  const s = o.signer as Record<string, unknown> | undefined;
  if (!s || typeof s !== 'object' || Array.isArray(s)) return 'signer';
  const sp = signerProblem(s, required);
  if (sp) return sp;
  if (required.youngPersonSigns) {
    const yp = youngPersonProblem(o.youngPerson);
    if (yp) return yp;
  }
  if (!Array.isArray(o.clauses) || o.clauses.length > 30 || o.clauses.some(c => typeof c !== 'string' || c.length > 40)) return 'clauses';
  for (const id of required.clauses) if (!(o.clauses as string[]).includes(id)) return 'clauses';
  const sig = o.signature as Record<string, unknown> | undefined;
  if (!sig || sig.mime !== 'image/png' || typeof sig.data !== 'string') return 'signature';
  if (sig.data.length < 200 || sig.data.length > LIMITS.signatureMaxChars || !/^[A-Za-z0-9+/]+={0,2}$/.test(sig.data)) return 'signature';
  if (o.agreementVersion !== required.version) return 'version';
  if (o.contentHash !== required.contentHash) return 'content changed';
  if (!optStr(o.device, LIMITS.deviceMax)) return 'device';
  return null;
}

/** What a patient link's own document requires of a signature (the server reads the same fields from the snapshot). */
export function patientRequirementsOf(doc: PatientLinkDocument, contentHash: string): PatientRequirements {
  return {
    clauses: doc.agreement.clauses.map(c => c.id), contentHash, version: doc.agreement.version,
    ageGroup: doc.patient.ageGroup, assentExpected: doc.patient.assentExpected,
    youngPersonSigns: doc.signingRules?.youngPersonSigns === true,
    nextOfKinOrder: doc.signingRules?.nextOfKinOrder === true,
    ...(doc.planOption ? { planChoice: doc.planOption.id } : {}),
  };
}

/** The server's problem code in words. */
export function problemInWords(code: string): string {
  if (/^signer name/.test(code)) return 'Type your full name (first name and surname).';
  if (code === 'plan choice') return 'Choose the 2-weekly or the monthly plan before signing.';
  if (code === 'child signer') return 'The patient is a child: the agreement must be signed by a parent or legal guardian, not by the child.';
  if (code === 'parental responsibility') return 'Confirm that you are the child\'s parent or legal guardian with parental responsibility.';
  if (code === 'assent') return 'Record whether the child agrees (assent), declines, or is unable to say.';
  if (code === 'capacity question') return 'Say whether the patient is able to make this decision themselves.';
  if (code === 'capacity concern') return 'Describe why you believe the patient cannot make this decision.';
  if (code === 'kin order') return 'Choose your relationship to the patient from the list (spouse, adult child, parent, adult brother or sister).';
  if (code === 'higher kin') return 'Confirm that no one higher in the list is available and willing to sign.';
  if (code === 'young person' || code === 'young person signature') return 'The patient (16 or 17) must sign in their own box too — or tick that they are unable to sign and say why.';
  if (code === 'young person name') return 'Type the young person\'s full name.';
  if (code === 'young person reason') return 'Say briefly why the young person is unable to sign.';
  if (code === 'signer capacity') return 'Choose who is signing.';
  if (code === 'relationship') return 'Give your relationship to the patient.';
  if (code === 'reason') return 'Say why the patient is not signing.';
  if (code === 'clauses') return 'Tick each statement to confirm it.';
  if (code === 'signature') return 'Sign in the box (with a finger or stylus).';
  if (code === 'content changed' || code === 'version') return 'The plan was changed after this link was sent. Ask the coordinator for a new link.';
  if (code === 'fee') return 'Enter your fee per visit in naira (numbers only).';
  if (code === 'registration number') return 'Enter your professional registration number.';
  if (code === 'confirmations') return 'Tick each confirmation to accept the assignment.';
  if (code === 'phone' || code === 'signer phone') return 'Enter a phone number we can reach you on.';
  if (code === 'name') return 'Enter your full name.';
  return `The form could not be sent (${code || 'unknown problem'}). Check your entries and try again.`;
}

export type { MemberSubmissionPayload, PatientSubmissionPayload };
