/**
 * What is wrong with a submission from a public home-care link, or null.
 * The SAME limits are checked again by the database
 * (app_home_care_payload_problem in
 * supabase/migrations/20261205120000_home_care.sql), because the page that
 * sends it is public. Pure, no imports beyond types.
 */

import type { MemberSubmissionPayload, PatientSubmissionPayload } from './types';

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
const SIGNER_CAPACITY_IDS = ['patient', 'parent_guardian', 'relative', 'legal_representative'] as const;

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
}

/**
 * Who may sign:
 *  - a CHILD (under 18): a parent or legal guardian only, never the child,
 *    confirming parental responsibility, with relationship and reason; the
 *    child's assent recorded from 7 years;
 *  - an adult or older person: the patient, or a relative / next of kin or a
 *    legally authorised representative, who gives their relationship, why the
 *    patient is not signing, and whether the patient lacks capacity (with the
 *    concern described when they do).
 */
export function signerProblem(s: Record<string, unknown>, req: Pick<PatientRequirements, 'ageGroup' | 'assentExpected'>): string | null {
  for (const k of Object.keys(s)) if (!SIGNER_KEYS.has(k)) return `unknown signer field ${k.slice(0, 40)}`;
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
  if (s.phone !== undefined && s.phone !== '' && !phoneOk(s.phone)) return 'signer phone';
  return null;
}

export function patientPayloadProblem(p: unknown, required: PatientRequirements): string | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not an object';
  const o = p as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!PATIENT_KEYS.has(k)) return `unknown field ${k.slice(0, 40)}`;
  if (o.kind !== 'patient') return 'kind';
  const s = o.signer as Record<string, unknown> | undefined;
  if (!s || typeof s !== 'object' || Array.isArray(s)) return 'signer';
  const sp = signerProblem(s, required);
  if (sp) return sp;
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

/** The server's problem code in words. */
export function problemInWords(code: string): string {
  if (/^signer name/.test(code)) return 'Type your full name (first name and surname).';
  if (code === 'child signer') return 'The patient is a child: the agreement must be signed by a parent or legal guardian, not by the child.';
  if (code === 'parental responsibility') return 'Confirm that you are the child\'s parent or legal guardian with parental responsibility.';
  if (code === 'assent') return 'Record whether the child agrees (assent), declines, or is unable to say.';
  if (code === 'capacity question') return 'Say whether the patient is able to make this decision themselves.';
  if (code === 'capacity concern') return 'Describe why you believe the patient cannot make this decision.';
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
