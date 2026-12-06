/**
 * What is wrong with a consent-link submission, or null. The database
 * function app_consent_share_payload_problem checks the same rules again (the
 * page that sends it is public). Mirrors signingProblems in
 * src/domains/surgery/preop/consentRecord.ts for what the patient's side can
 * supply: who signs, teach-back, questions, the anaesthetic, and the
 * photography / blood / specimen items only when the consent asks about them.
 * No imports beyond ./types.
 */
import { CONSENT_LIMITS, PNG_BASE64_PREFIX, type ConsentShareSnapshot } from './types';

export type ConsentRequirements = Pick<ConsentShareSnapshot['consent'], 'anaesthesiaOptions' | 'photography' | 'bloodProducts' | 'specimen'> & { minor: boolean };

export const requirementsOf = (s: Pick<ConsentShareSnapshot, 'consent' | 'patient'>): ConsentRequirements => ({
  anaesthesiaOptions: s.consent.anaesthesiaOptions, photography: s.consent.photography,
  bloodProducts: s.consent.bloodProducts, specimen: s.consent.specimen, minor: s.patient.minor,
});

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
const PHONE = /^[0-9+() .-]{7,24}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const TOP_KEYS = ['v', 'kind', 'signer', 'signedBy', 'representative', 'teachBack', 'questions', 'questionsChoice', 'anaesthesiaAgreed',
  'photographyConsent', 'bloodConsent', 'specimenAcknowledged', 'signature'];

/** The JSON size of the payload without its signature, in UTF-8 bytes. */
export function payloadBytesWithoutSignature(p: Record<string, unknown>): number {
  const { signature: _s, ...rest } = p;
  return new TextEncoder().encode(JSON.stringify(rest)).length;
}

export function consentPayloadProblem(p: unknown, req: ConsentRequirements): string | null {
  if (!isObj(p)) return 'not an object';
  for (const k of Object.keys(p)) if (!TOP_KEYS.includes(k)) return `unknown field ${k.slice(0, 40)}`;
  if (p.kind !== 'consent') return 'wrong kind for this link';
  if (typeof p.v !== 'number') return 'version';
  if (payloadBytesWithoutSignature(p) > CONSENT_LIMITS.payloadBytes) return 'too large';

  const s = p.signer;
  if (!isObj(s)) return 'signer missing';
  for (const k of Object.keys(s)) if (!['name', 'phone', 'device'].includes(k)) return `signer field ${k.slice(0, 40)}`;
  if (!str(s.name, 2, CONSENT_LIMITS.name)) return 'signer name';
  if (typeof s.phone !== 'string' || !PHONE.test(s.phone.trim()) || s.phone.replace(/\D/g, '').length < 7) return 'signer phone';
  if ('device' in s && !str(s.device, 0, 300)) return 'signer device';

  if (p.signedBy !== 'patient' && p.signedBy !== 'representative') return 'who signs';
  if (p.signedBy === 'patient') {
    if ('representative' in p) return 'representative not expected';
    if (req.minor) return 'a child is consented by a parent or guardian';
  } else {
    const r = p.representative;
    if (!isObj(r)) return 'representative missing';
    for (const k of Object.keys(r)) if (!['relationship', 'reason', 'capacity'].includes(k)) return `representative field ${k.slice(0, 40)}`;
    if (!str(r.relationship, 2, CONSENT_LIMITS.relationship)) return 'representative relationship';
    if (!str(r.reason, 2, CONSENT_LIMITS.reason)) return 'representative reason';
    if (r.capacity !== 'child' && r.capacity !== 'lacks_capacity') return 'representative capacity';
    if (req.minor && r.capacity !== 'child') return 'representative capacity';
  }

  if (!str(p.teachBack, CONSENT_LIMITS.teachBackMin, CONSENT_LIMITS.text)) return 'teach-back';
  if ('questions' in p && !str(p.questions, 0, CONSENT_LIMITS.text)) return 'questions';
  if (p.questionsChoice !== 'none' && p.questionsChoice !== 'speak_to_surgeon') return 'questions choice';

  if (!str(p.anaesthesiaAgreed, 1, CONSENT_LIMITS.anaesthesia)) return 'anaesthetic';
  if (req.anaesthesiaOptions.length && !req.anaesthesiaOptions.includes(p.anaesthesiaAgreed as string)) return 'anaesthetic';

  if (req.photography) { if (p.photographyConsent !== 'yes' && p.photographyConsent !== 'no') return 'photography'; }
  else if ('photographyConsent' in p) return 'photography not asked';
  if (req.bloodProducts !== 'unlikely') { if (p.bloodConsent !== 'yes' && p.bloodConsent !== 'no') return 'blood'; }
  else if ('bloodConsent' in p) return 'blood not asked';
  if (req.specimen) { if (p.specimenAcknowledged !== true) return 'specimen'; }
  else if ('specimenAcknowledged' in p) return 'specimen not asked';

  const g = p.signature;
  if (!isObj(g)) return 'signature missing';
  for (const k of Object.keys(g)) if (!['mime', 'data'].includes(k)) return `signature field ${k.slice(0, 40)}`;
  if (g.mime !== 'image/png') return 'signature type';
  if (typeof g.data !== 'string' || g.data.length < 64 || g.data.length > CONSENT_LIMITS.signatureChars
    || !g.data.startsWith(PNG_BASE64_PREFIX) || !BASE64.test(g.data)) return 'signature data';
  return null;
}

/** The validator's terse reason, for the person filling the form. */
export function consentProblemInWords(problem: string): string {
  if (problem === 'signer name') return 'Enter your full name.';
  if (problem === 'signer phone') return 'Enter a phone number the surgeon can call you on.';
  if (problem === 'who signs') return 'Choose who is signing: the patient, or a parent / guardian / representative.';
  if (problem === 'a child is consented by a parent or guardian') return 'The patient is under 18: a parent or guardian must sign.';
  if (problem.startsWith('representative')) return 'Say how you are related to the patient, why you are signing for them, and choose the reason.';
  if (problem === 'teach-back') return `Write, in your own words, what operation you are having and its main risks (at least ${CONSENT_LIMITS.teachBackMin} characters).`;
  if (problem === 'questions choice') return 'Choose "I have no more questions" or "I want to speak to the surgeon before signing".';
  if (problem === 'anaesthetic') return 'Choose the anaesthetic you agree to.';
  if (problem === 'photography') return 'Answer the question about clinical photographs.';
  if (problem === 'blood') return 'Answer the question about blood transfusion.';
  if (problem === 'specimen') return 'Tick the box about tissue sent to the laboratory.';
  if (problem === 'signature missing' || problem === 'signature data' || problem === 'signature type') return 'Sign in the box with your finger. If you have signed, clear it and sign again.';
  return `Please check the form (${problem}).`;
}
