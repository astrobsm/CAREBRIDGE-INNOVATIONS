/**
 * The two OPEN home-care links: one practice-wide URL each, no PIN.
 *
 *   /home-care-apply   a patient (or a parent / relative for them) applies to
 *                      be enrolled in home care;
 *   /home-care-join    a professional or carer offers to join the practice's
 *                      home-care team.
 *
 * Nothing happens on submit except that the form is stored as PENDING: staff
 * review every one (accept / decline / spam; approve / reject / spam) before
 * anything else. The applicant signs the form (SignaturePad): the signature
 * confirms the form and its consents — it is NOT the care agreement, which is
 * signed later on the plan link.
 *
 * This module is shared by the public pages (no EMR), the staff screens and
 * the tests: the payload shapes, the choice lists, the consent texts and
 * their version, the validation (the SAME rules are checked again by the
 * database: app_home_care_apply_problem / app_home_care_join_problem in
 * supabase/migrations/20261206100000_home_care_applications.sql) and the
 * content hash the signature covers.
 *
 * Pure. Imports only types and constants from ./types and the synchronous
 * SHA-256 used by every signed document in the app.
 */

import { hashOf } from '../surgery/preop/sha256';
import { TEAM_ROLES, TEAM_ROLE_LABEL, type TeamRole } from './types';
import { phoneOk } from './validate';
import { headshotPayloadProblem, headshotProblemInWords, type HeadshotPayload } from '../headshots/headshotRules';

// ── Limits (the database repeats them) ─────────────────────────────────────

export const INTAKE_LIMITS = {
  nameMin: 2,
  nameMax: 120,
  shortMax: 200,
  textMax: 1500,
  descriptionMin: 10,
  descriptionMax: 2000,
  emailMax: 160,
  hospitalNumberMax: 40,
  /** Everything but the signature image, as JSON bytes. */
  textBytesMax: 32_000,
  /** The signature PNG, as base64 characters. */
  signatureMinChars: 200,
  signatureMaxChars: 200_000,
  /** The whole payload, as JSON bytes (text + signature). */
  totalBytesMax: 250_000,
  deviceMax: 300,
  /** A human cannot fill the form faster than this (seconds): faster is treated as a bot. */
  minFillSeconds: 5,
  maxReferees: 2,
  maxYearsExperience: 60,
  maxFee: 10_000_000,
} as const;

export const APPLY_CONSENT_VERSION = 'HC-APPLY-2026.12-v1';
export const JOIN_CONSENT_VERSION = 'HC-JOIN-2026.12-v1';

// ── Choice lists ───────────────────────────────────────────────────────────

export const CARE_NEEDS = [
  { id: 'wound_care', label: 'Wound care / dressings' },
  { id: 'post_op', label: 'Care after an operation' },
  { id: 'nursing', label: 'Nursing care' },
  { id: 'physiotherapy', label: 'Physiotherapy' },
  { id: 'nutrition', label: 'Diet / nutrition support' },
  { id: 'injections_iv', label: 'Injections / drip (IV) medicines' },
  { id: 'catheter_stoma', label: 'Catheter or stoma care' },
  { id: 'palliative', label: 'Palliative / comfort care' },
  { id: 'elderly', label: 'Care of an elderly person' },
  { id: 'child', label: 'Care of a child' },
  { id: 'other', label: 'Other' },
] as const;
export type CareNeedId = typeof CARE_NEEDS[number]['id'];

/** Health conditions asked on the PUBLIC form. HIV is deliberately not asked here: the clinician asks at the assessment. */
export const APPLY_CONDITIONS = [
  { id: 'diabetes', label: 'Diabetes' },
  { id: 'hypertension', label: 'High blood pressure' },
  { id: 'sickle_cell', label: 'Sickle cell disease' },
  { id: 'stroke', label: 'Stroke' },
  { id: 'heart', label: 'Heart disease' },
  { id: 'kidney', label: 'Kidney disease' },
  { id: 'cancer', label: 'Cancer' },
  { id: 'asthma_copd', label: 'Asthma / lung disease' },
  { id: 'epilepsy', label: 'Epilepsy / seizures' },
  { id: 'dementia', label: 'Dementia / memory problems' },
  { id: 'pressure_sores', label: 'Pressure sores / bed sores' },
] as const;
export type ApplyConditionId = typeof APPLY_CONDITIONS[number]['id'];

export const MOBILITY = [
  { id: 'unaided', label: 'Walks without help' },
  { id: 'with_help', label: 'Walks with help (stick, frame or a person)' },
  { id: 'bedbound', label: 'Bedbound / cannot walk' },
] as const;
export type MobilityId = typeof MOBILITY[number]['id'];

export const APPLICANT_ROLES = [
  { id: 'patient', label: 'I am the patient' },
  { id: 'parent_guardian', label: 'I am the parent / legal guardian (patient under 18)' },
  { id: 'relative_carer', label: 'I am a relative or carer applying for the patient' },
] as const;
export type ApplicantRole = typeof APPLICANT_ROLES[number]['id'];

export const EXISTING_PATIENT = [
  { id: 'yes', label: 'Yes' },
  { id: 'no', label: 'No' },
  { id: 'unsure', label: 'Not sure' },
] as const;
export type ExistingPatient = typeof EXISTING_PATIENT[number]['id'];

export const DAYS = [
  { id: 'mon', label: 'Mon' }, { id: 'tue', label: 'Tue' }, { id: 'wed', label: 'Wed' }, { id: 'thu', label: 'Thu' },
  { id: 'fri', label: 'Fri' }, { id: 'sat', label: 'Sat' }, { id: 'sun', label: 'Sun' },
] as const;
export type DayId = typeof DAYS[number]['id'];

export const TIMES = [
  { id: 'morning', label: 'Mornings' },
  { id: 'afternoon', label: 'Afternoons' },
  { id: 'evening', label: 'Evenings' },
  { id: 'any', label: 'Any time' },
] as const;
export type TimeId = typeof TIMES[number]['id'];

export const HEARD_FROM = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'flyer', label: 'Flyer / poster' },
  { id: 'website', label: 'Website' },
  { id: 'doctor', label: 'A doctor or hospital' },
  { id: 'friend_family', label: 'Friend or family' },
  { id: 'social_media', label: 'Facebook / Instagram / other' },
  { id: 'existing_patient', label: 'I am already a patient here' },
  { id: 'other', label: 'Other' },
] as const;
export type HeardFromId = typeof HEARD_FROM[number]['id'];

export const COMPETENCIES = [
  { id: 'paediatric', label: 'Children (paediatric)' },
  { id: 'elderly', label: 'Older people' },
  { id: 'wound_care', label: 'Wound care' },
  { id: 'palliative', label: 'Palliative / end-of-life care' },
  { id: 'iv_therapy', label: 'IV therapy / cannulation' },
  { id: 'injections', label: 'Injections' },
  { id: 'stoma_catheter', label: 'Stoma / catheter care' },
  { id: 'pressure_care', label: 'Pressure-area care' },
  { id: 'diabetes', label: 'Diabetes care' },
  { id: 'tube_feeding', label: 'Tube (NG / PEG) feeding' },
  { id: 'tracheostomy', label: 'Tracheostomy care' },
  { id: 'rehabilitation', label: 'Rehabilitation / mobility' },
  { id: 'nutrition', label: 'Nutrition support' },
  { id: 'phlebotomy', label: 'Blood sampling' },
  { id: 'mental_health', label: 'Mental health' },
] as const;
export type CompetencyId = typeof COMPETENCIES[number]['id'];

export const labelOf = (list: readonly { id: string; label: string }[], id: string | undefined) => list.find(x => x.id === id)?.label ?? id ?? '';

/** Registration with a regulator is required for every role but care assistants and 'other'. */
export const joinRegistrationRequired = (role: TeamRole | string | undefined) => !!role && role !== 'care_assistant' && role !== 'other';

// ── Notices (shown on the forms and confirmation pages) ────────────────────

export const EMERGENCY_NOTICE = 'This is an application, not an emergency service. In an emergency, call 112 or go to the nearest hospital now.';

export const WHAT_HAPPENS_NEXT = [
  'Pay the home assessment fee and upload the receipt (the next page shows the amount and the account).',
  'We confirm the payment and call you to book the assessment visit.',
  'A clinician assesses the patient at home and gives you the care plan and its fees straight after.',
  'Care starts once you sign the agreement and pay the plan fees.',
] as const;

export const FEES_EXCLUSION_NOTICE = 'The home care fees cover the visits and services in your plan. Medicines, laboratory tests and other investigations are NOT included. They are charged separately, only if and when they are needed, and we will tell you before any such charge.';

export const APPLY_SIGNATURE_NOTICE = 'Your signature confirms this application and the consents on it. It is not the care agreement: if we can help, you will read and sign the agreement later, with the care plan and fees.';

/** The data-protection notice (Nigeria Data Protection Act 2023), in plain words. */
export const APPLY_PRIVACY_NOTICE: { title: string; text: string }[] = [
  { title: 'What we collect', text: 'The details on this form: who the patient is, how to reach you, the home address, and the health information you choose to give about the care needed.' },
  { title: 'Why', text: 'Only to review this application, contact you about it, assess the patient\'s needs and, if care goes ahead, plan and give that care.' },
  { title: 'Who sees it', text: 'The practice\'s clinical and home-care coordination staff. It is not sold, not used for marketing and not shared outside the practice without your consent, unless the law requires it.' },
  { title: 'How long we keep it', text: 'If care does not go ahead, we delete the application within 12 months. If the patient joins our care, it becomes part of their medical record and is kept as the law requires for medical records.' },
  { title: 'Your rights', text: 'You can ask to see or correct the information, or withdraw your consent and ask us to delete the application, by calling or messaging the practice. You may also complain to the Nigeria Data Protection Commission.' },
];

export const JOIN_PRIVACY_NOTICE: { title: string; text: string }[] = [
  { title: 'What we collect', text: 'The details on this form: your name, your photo (headshot), profession, registration, experience, contact details, the areas you can cover, your availability and (if you give them) your referees.' },
  { title: 'Why', text: 'To review your offer to join our home-care team, check your registration and references, keep you in our team directory, identify you (your photo on your profile and ID card), and contact you about home-care assignments.' },
  { title: 'Who sees it', text: 'The practice\'s home-care coordinators and managers. Your name, role and phone are shared with a patient\'s family only when you are assigned to their care.' },
  { title: 'How long we keep it', text: 'While you are in the directory, and for up to 12 months after you leave it or if we do not take your offer forward.' },
  { title: 'Your rights', text: 'You can ask to see, correct or delete your details at any time by calling or messaging the practice. You may also complain to the Nigeria Data Protection Commission.' },
];

export const NOT_COLLECTED_ON_JOIN = 'Do not send bank details or ID documents here. If we take your offer forward, the practice collects them from you directly.';

// ── Consents (ids are checked by the database) ─────────────────────────────

export const APPLY_CONSENTS = [
  { id: 'data_processing', text: 'I have read the privacy notice above and I consent to the practice using the information on this form, including health information, to review this application and assess and plan the patient\'s care.' },
  { id: 'contact', text: 'I agree to be contacted about this application by phone call, SMS or WhatsApp on the numbers I gave.' },
  { id: 'accurate', text: 'The information I have given is true and complete as far as I know.' },
  { id: 'meds_lab_excluded', text: 'I understand that medicines and laboratory services are not included in the home care fees and will be charged separately if needed.' },
  { id: 'not_emergency', text: 'I understand this is an application, not an emergency service, and that care starts only after an assessment, an agreed plan, a signed agreement and payment.' },
  { id: 'relative_authority', text: 'I have the patient\'s permission to apply for them, or the patient cannot make this decision themselves and I am acting in their best interests.' },
  { id: 'parental_responsibility', text: 'I am the child\'s parent or legal guardian and I hold parental responsibility for the child.' },
] as const;
export type ApplyConsentId = typeof APPLY_CONSENTS[number]['id'];

export function requiredApplyConsents(role: ApplicantRole | '' | undefined): ApplyConsentId[] {
  const base: ApplyConsentId[] = ['data_processing', 'contact', 'accurate', 'meds_lab_excluded', 'not_emergency'];
  if (role === 'relative_carer') return [...base, 'relative_authority'];
  if (role === 'parent_guardian') return [...base, 'parental_responsibility'];
  return base;
}

export const JOIN_CONSENTS = [
  { id: 'data_directory', text: 'I have read the privacy notice above and I consent to the practice keeping my details in its home-care team directory and contacting me about assignments.' },
  { id: 'standards', text: 'I agree to work to the practice\'s home-care standards summarised above, within my scope of practice and competence.' },
  { id: 'confidentiality', text: 'I will keep every patient\'s information confidential and share it only with the care team.' },
  { id: 'declaration', text: 'The information I have given is true, and my professional registration (if any) is current and not restricted. I will tell the practice at once if that changes.' },
] as const;
export type JoinConsentId = typeof JOIN_CONSENTS[number]['id'];
export const JOIN_CONSENT_IDS: JoinConsentId[] = JOIN_CONSENTS.map(c => c.id);

// ── Payloads ───────────────────────────────────────────────────────────────

export interface IntakeSignature {
  /** The signer's typed full name. */
  signerName: string;
  /** Device time of signing (the server's received time is stored too). */
  signedAt: string;
  mime: 'image/png';
  /** Base64 PNG (no data: prefix). */
  data: string;
}

export interface ApplicationPayload {
  v: 1;
  kind: 'application';
  applicant: { role: ApplicantRole; name?: string; phone?: string; relationship?: string; email?: string };
  patient: {
    fullName: string;
    /** YYYY-MM-DD, or ageYears. */
    dateOfBirth?: string;
    ageYears?: number;
    sex: 'male' | 'female';
    phone?: string;
    altPhone?: string;
    email?: string;
    existingPatient: ExistingPatient;
    hospitalNumber?: string;
  };
  address: { house: string; landmark?: string; lga: string; state: string; gps?: { lat: number; lng: number; accuracyM?: number } };
  care: { needs: CareNeedId[]; otherNeed?: string; description: string };
  clinical: {
    diagnosis?: string; recentSurgery?: string; referrer?: string; medicines?: string; allergies?: string;
    conditions: ApplyConditionId[]; otherCondition?: string;
  };
  home: { mobility: MobilityId; livesWith?: string };
  preferences: { startDate?: string; days: DayId[]; times?: TimeId; notes?: string; heardFrom?: HeardFromId };
  consents: ApplyConsentId[];
  consentVersion: string;
  signature: IntakeSignature;
  /** SHA-256 of applicationHashInput(this payload). */
  contentHash: string;
  /** Honeypot: hidden from people; anything in it marks the form as a bot's. */
  website?: string;
  fillSeconds?: number;
  device?: string;
}

export interface TeamProfilePayload {
  v: 1;
  kind: 'team_profile';
  name: string;
  role: TeamRole;
  roleDetail?: string;
  registration?: { body?: string; number?: string; expiresOn?: string };
  qualifications?: string;
  yearsExperience?: number;
  competencies: CompetencyId[];
  otherCompetency?: string;
  phone: string;
  email?: string;
  homeArea: string;
  coverAreas?: string;
  availability: { days: DayId[]; times?: TimeId; notes?: string };
  feePerVisit?: number;
  referees: { name: string; phone: string; relationship: string }[];
  consents: JoinConsentId[];
  consentVersion: string;
  signature: IntakeSignature;
  contentHash: string;
  website?: string;
  fillSeconds?: number;
  device?: string;
  /**
   * The headshot (20261215100000_staff_headshots.sql). The page requires it;
   * the server keeps it optional (a page cached before it can still send).
   * Not part of what is signed: the server stores it apart from the payload.
   */
  photo?: HeadshotPayload;
}

// ── The content the signature covers ───────────────────────────────────────

const OUTSIDE_HASH = new Set(['contentHash', 'website', 'fillSeconds', 'device', 'photo']);

/**
 * What the signature covers: the whole form (with the consent version and
 * the consents ticked) and the signer's name and time — everything except the
 * signature image itself, the honeypot, the timing and the device.
 */
export function intakeHashInput(p: ApplicationPayload | TeamProfilePayload): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) {
    if (OUTSIDE_HASH.has(k) || v === undefined) continue;
    if (k === 'signature') {
      const s = v as IntakeSignature;
      out.signature = { signerName: s.signerName, signedAt: s.signedAt };
    } else out[k] = v;
  }
  return JSON.parse(JSON.stringify(out)) as Record<string, unknown>;
}

export const intakeContentHash = (p: ApplicationPayload | TeamProfilePayload) => hashOf(intakeHashInput(p));

/** The hash on the record still matches the content (staff review). */
export const intakeHashMatches = (p: ApplicationPayload | TeamProfilePayload) => /^[0-9a-f]{64}$/.test(p.contentHash ?? '') && intakeContentHash(p) === p.contentHash;

// ── Validation (mirrored in the database) ──────────────────────────────────

const str = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
const optStr = (v: unknown, max: number) => v === undefined || (typeof v === 'string' && v.length <= max);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const ids = (list: readonly { id: string }[]) => new Set(list.map(x => x.id));
const idList = (v: unknown, allowed: Set<string>, max: number) =>
  Array.isArray(v) && v.length <= max && v.every(x => typeof x === 'string' && allowed.has(x)) && new Set(v).size === v.length;
const unknownKey = (o: Record<string, unknown>, keys: readonly string[], where: string) => {
  const k = Object.keys(o).find(x => !keys.includes(x));
  return k ? `unknown field ${where}${k.slice(0, 40)}` : null;
};
export const isoDayOk = (v: unknown) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const emailOk = (v: unknown) => typeof v === 'string' && v.length <= INTAKE_LIMITS.emailMax && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const optPhone = (v: unknown) => v === undefined || v === '' || phoneOk(v);
const optEmail = (v: unknown) => v === undefined || v === '' || emailOk(v);
const jsonBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** Whole years on `today` (UTC calendar) for a YYYY-MM-DD date of birth. */
export function yearsFrom(dob: string, today: Date): number {
  const [y, m, d] = dob.split('-').map(Number);
  let age = today.getUTCFullYear() - y;
  if (today.getUTCMonth() + 1 < m || (today.getUTCMonth() + 1 === m && today.getUTCDate() < d)) age--;
  return age;
}

/** The patient's age in whole years from the form (DOB first, else the age given), or null. */
export function applicationAge(p: Pick<ApplicationPayload, 'patient'>, today: Date = new Date()): number | null {
  if (p.patient?.dateOfBirth && isoDayOk(p.patient.dateOfBirth)) return yearsFrom(p.patient.dateOfBirth, today);
  return typeof p.patient?.ageYears === 'number' ? p.patient.ageYears : null;
}

function signatureProblem(s: unknown): string | null {
  if (!isObj(s)) return 'signature';
  const bad = unknownKey(s, ['signerName', 'signedAt', 'mime', 'data'], 'signature.');
  if (bad) return bad;
  if (!str(s.signerName, INTAKE_LIMITS.nameMin, INTAKE_LIMITS.nameMax) || !/\s/.test(String(s.signerName).trim())) return 'signer name';
  if (typeof s.signedAt !== 'string' || s.signedAt.length > 40 || Number.isNaN(Date.parse(s.signedAt))) return 'signature';
  if (s.mime !== 'image/png' || typeof s.data !== 'string') return 'signature';
  if (s.data.length < INTAKE_LIMITS.signatureMinChars || s.data.length > INTAKE_LIMITS.signatureMaxChars || !/^[A-Za-z0-9+/]+={0,2}$/.test(s.data)) return 'signature';
  return null;
}

function commonProblem(o: Record<string, unknown>, version: string): string | null {
  if (o.v !== 1) return 'version';
  if (o.consentVersion !== version) return 'consent version';
  if (typeof o.contentHash !== 'string' || !/^[0-9a-f]{64}$/.test(o.contentHash)) return 'content hash';
  if (!optStr(o.website, 200)) return 'website';
  if (o.fillSeconds !== undefined && (typeof o.fillSeconds !== 'number' || !Number.isFinite(o.fillSeconds) || o.fillSeconds < 0)) return 'fill time';
  if (!optStr(o.device, INTAKE_LIMITS.deviceMax)) return 'device';
  const sp = signatureProblem(o.signature);
  if (sp) return sp;
  if (jsonBytes(o) > INTAKE_LIMITS.totalBytesMax) return 'too large';
  const { signature, ...rest } = o;
  if (jsonBytes({ ...rest, signature: { ...(signature as Record<string, unknown>), data: '' } }) > INTAKE_LIMITS.textBytesMax) return 'too large';
  return null;
}

/** A filled honeypot, or a form sent faster than a person could: the server pretends to accept it and stores nothing. */
export function looksLikeBot(p: { website?: unknown; fillSeconds?: unknown }): boolean {
  if (typeof p.website === 'string' && p.website.trim() !== '') return true;
  return typeof p.fillSeconds === 'number' && p.fillSeconds < INTAKE_LIMITS.minFillSeconds;
}

const APP_KEYS = ['v', 'kind', 'applicant', 'patient', 'address', 'care', 'clinical', 'home', 'preferences', 'consents', 'consentVersion', 'signature', 'contentHash', 'website', 'fillSeconds', 'device'] as const;

export function applicationProblem(p: unknown, today: Date = new Date()): string | null {
  if (!isObj(p)) return 'not an object';
  const bad = unknownKey(p, APP_KEYS, '');
  if (bad) return bad;
  if (p.kind !== 'application') return 'kind';
  if (looksLikeBot(p)) return 'spam';
  const L = INTAKE_LIMITS;

  const a = p.applicant;
  if (!isObj(a)) return 'applicant';
  const ba = unknownKey(a, ['role', 'name', 'phone', 'relationship', 'email'], 'applicant.');
  if (ba) return ba;
  if (!ids(APPLICANT_ROLES).has(String(a.role))) return 'applicant role';
  if (a.role !== 'patient') {
    if (!str(a.name, L.nameMin, L.nameMax)) return 'applicant name';
    if (!phoneOk(a.phone)) return 'applicant phone';
    if (!str(a.relationship, 2, 60)) return 'relationship';
  } else {
    if (!optStr(a.name, L.nameMax) || !optStr(a.relationship, 60) || !optPhone(a.phone)) return 'applicant';
  }
  if (!optEmail(a.email)) return 'applicant email';

  const pt = p.patient;
  if (!isObj(pt)) return 'patient';
  const bp = unknownKey(pt, ['fullName', 'dateOfBirth', 'ageYears', 'sex', 'phone', 'altPhone', 'email', 'existingPatient', 'hospitalNumber'], 'patient.');
  if (bp) return bp;
  if (!str(pt.fullName, L.nameMin, L.nameMax) || !/\s/.test(String(pt.fullName).trim())) return 'patient name';
  if (pt.dateOfBirth !== undefined) {
    if (!isoDayOk(pt.dateOfBirth) || String(pt.dateOfBirth) < '1900-01-01' || new Date(`${pt.dateOfBirth}T00:00:00Z`).getTime() > today.getTime()) return 'date of birth';
  } else if (!(typeof pt.ageYears === 'number' && Number.isInteger(pt.ageYears) && pt.ageYears >= 0 && pt.ageYears <= 120)) return 'age';
  if (pt.dateOfBirth !== undefined && pt.ageYears !== undefined) return 'age';
  if (pt.sex !== 'male' && pt.sex !== 'female') return 'sex';
  if (a.role === 'patient' ? !phoneOk(pt.phone) : !optPhone(pt.phone)) return 'patient phone';
  if (!optPhone(pt.altPhone)) return 'alternative phone';
  if (!optEmail(pt.email)) return 'patient email';
  if (!ids(EXISTING_PATIENT).has(String(pt.existingPatient))) return 'existing patient';
  if (!optStr(pt.hospitalNumber, L.hospitalNumberMax)) return 'hospital number';

  const age = applicationAge({ patient: pt as ApplicationPayload['patient'] }, today);
  if (age !== null && age < 18 && a.role !== 'parent_guardian') return 'child applicant';
  if (a.role === 'parent_guardian' && (age === null || age >= 18)) return 'guardian of adult';

  const ad = p.address;
  if (!isObj(ad)) return 'address';
  const bd = unknownKey(ad, ['house', 'landmark', 'lga', 'state', 'gps'], 'address.');
  if (bd) return bd;
  if (!str(ad.house, 5, L.shortMax)) return 'house address';
  if (!optStr(ad.landmark, L.shortMax)) return 'landmark';
  if (!str(ad.lga, 2, 80)) return 'lga';
  if (!str(ad.state, 2, 80)) return 'state';
  if (ad.gps !== undefined) {
    const g = ad.gps;
    if (!isObj(g) || unknownKey(g, ['lat', 'lng', 'accuracyM'], '')) return 'location';
    if (typeof g.lat !== 'number' || typeof g.lng !== 'number' || Math.abs(g.lat) > 90 || Math.abs(g.lng) > 180) return 'location';
    if (g.accuracyM !== undefined && (typeof g.accuracyM !== 'number' || g.accuracyM < 0 || g.accuracyM > 100_000)) return 'location';
  }

  const c = p.care;
  if (!isObj(c)) return 'care';
  const bc = unknownKey(c, ['needs', 'otherNeed', 'description'], 'care.');
  if (bc) return bc;
  if (!idList(c.needs, ids(CARE_NEEDS), CARE_NEEDS.length) || (c.needs as string[]).length === 0) return 'care needs';
  if ((c.needs as string[]).includes('other') ? !str(c.otherNeed, 2, L.shortMax) : c.otherNeed !== undefined) return 'other need';
  if (!str(c.description, L.descriptionMin, L.descriptionMax)) return 'description';

  const cl = p.clinical;
  if (!isObj(cl)) return 'clinical';
  const bcl = unknownKey(cl, ['diagnosis', 'recentSurgery', 'referrer', 'medicines', 'allergies', 'conditions', 'otherCondition'], 'clinical.');
  if (bcl) return bcl;
  for (const k of ['diagnosis', 'recentSurgery', 'referrer', 'allergies', 'otherCondition'] as const) if (!optStr(cl[k], L.shortMax * 2)) return k;
  if (!optStr(cl.medicines, L.textMax)) return 'medicines';
  if (!idList(cl.conditions, ids(APPLY_CONDITIONS), APPLY_CONDITIONS.length)) return 'conditions';

  const h = p.home;
  if (!isObj(h)) return 'home';
  const bh = unknownKey(h, ['mobility', 'livesWith'], 'home.');
  if (bh) return bh;
  if (!ids(MOBILITY).has(String(h.mobility))) return 'mobility';
  if (!optStr(h.livesWith, L.shortMax)) return 'lives with';

  const pr = p.preferences;
  if (!isObj(pr)) return 'preferences';
  const bpr = unknownKey(pr, ['startDate', 'days', 'times', 'notes', 'heardFrom'], 'preferences.');
  if (bpr) return bpr;
  if (pr.startDate !== undefined && !isoDayOk(pr.startDate)) return 'start date';
  if (!idList(pr.days, ids(DAYS), 7)) return 'days';
  if (pr.times !== undefined && !ids(TIMES).has(String(pr.times))) return 'times';
  if (!optStr(pr.notes, L.textMax)) return 'notes';
  if (pr.heardFrom !== undefined && !ids(HEARD_FROM).has(String(pr.heardFrom))) return 'heard from';

  if (!idList(p.consents, ids(APPLY_CONSENTS), APPLY_CONSENTS.length)) return 'consents';
  for (const id of requiredApplyConsents(a.role as ApplicantRole)) if (!(p.consents as string[]).includes(id)) return 'consents';

  return commonProblem(p, APPLY_CONSENT_VERSION);
}

const JOIN_KEYS = ['v', 'kind', 'name', 'role', 'roleDetail', 'registration', 'qualifications', 'yearsExperience', 'competencies', 'otherCompetency', 'phone', 'email', 'homeArea', 'coverAreas', 'availability', 'feePerVisit', 'referees', 'consents', 'consentVersion', 'signature', 'contentHash', 'website', 'fillSeconds', 'device', 'photo'] as const;

export function teamProfileProblem(p: unknown): string | null {
  if (!isObj(p)) return 'not an object';
  const bad = unknownKey(p, JOIN_KEYS, '');
  if (bad) return bad;
  if (p.kind !== 'team_profile') return 'kind';
  if (looksLikeBot(p)) return 'spam';
  const L = INTAKE_LIMITS;
  if (!str(p.name, L.nameMin, L.nameMax) || !/\s/.test(String(p.name).trim())) return 'name';
  if (!(TEAM_ROLES as readonly string[]).includes(String(p.role))) return 'role';
  if (p.role === 'other' ? !str(p.roleDetail, 2, 80) : !optStr(p.roleDetail, 80)) return 'role detail';
  const r = p.registration;
  if (r !== undefined) {
    if (!isObj(r) || unknownKey(r, ['body', 'number', 'expiresOn'], '')) return 'registration';
    if (!optStr(r.body, 60) || !optStr(r.number, 60)) return 'registration';
    if (r.expiresOn !== undefined && !isoDayOk(r.expiresOn)) return 'registration expiry';
  }
  if (joinRegistrationRequired(p.role as TeamRole)) {
    if (!isObj(r) || !str(r.body, 2, 60) || !str(r.number, 2, 60)) return 'registration';
  }
  if (!optStr(p.qualifications, L.textMax)) return 'qualifications';
  if (p.yearsExperience !== undefined && !(typeof p.yearsExperience === 'number' && Number.isInteger(p.yearsExperience) && p.yearsExperience >= 0 && p.yearsExperience <= L.maxYearsExperience)) return 'experience';
  if (!idList(p.competencies, ids(COMPETENCIES), COMPETENCIES.length)) return 'competencies';
  if (!optStr(p.otherCompetency, L.shortMax)) return 'competencies';
  if (!phoneOk(p.phone)) return 'phone';
  if (!optEmail(p.email)) return 'email';
  if (!str(p.homeArea, 2, 120)) return 'home area';
  if (!optStr(p.coverAreas, L.shortMax * 2)) return 'cover areas';
  const av = p.availability;
  if (!isObj(av) || unknownKey(av, ['days', 'times', 'notes'], '')) return 'availability';
  if (!idList(av.days, ids(DAYS), 7) || (av.days as string[]).length === 0) return 'availability';
  if (av.times !== undefined && !ids(TIMES).has(String(av.times))) return 'availability';
  if (!optStr(av.notes, L.shortMax * 2)) return 'availability';
  if (p.feePerVisit !== undefined && !(typeof p.feePerVisit === 'number' && Number.isFinite(p.feePerVisit) && p.feePerVisit >= 0 && p.feePerVisit <= L.maxFee)) return 'fee';
  if (!Array.isArray(p.referees) || p.referees.length > L.maxReferees) return 'referees';
  for (const ref of p.referees as unknown[]) {
    if (!isObj(ref) || unknownKey(ref, ['name', 'phone', 'relationship'], '')) return 'referees';
    if (!str(ref.name, L.nameMin, L.nameMax) || !phoneOk(ref.phone) || !str(ref.relationship, 2, 80)) return 'referees';
  }
  if (!idList(p.consents, ids(JOIN_CONSENTS), JOIN_CONSENTS.length)) return 'consents';
  for (const id of JOIN_CONSENT_IDS) if (!(p.consents as string[]).includes(id)) return 'consents';
  // The headshot is checked on its own, after the rest (as the server does), and is not counted in the size limits.
  const { photo, ...body } = p;
  const common = commonProblem(body, JOIN_CONSENT_VERSION);
  if (common) return common;
  if (photo !== undefined && photo !== null) {
    const bad = headshotPayloadProblem(photo);
    if (bad) return `photo: ${bad}`;
  }
  return null;
}

/** A problem code in words, for the public forms. */
export function intakeProblemInWords(code: string): string {
  if (code === 'photo' || code.startsWith('photo:')) return headshotProblemInWords(code === 'photo' ? 'missing' : code);
  const m: Record<string, string> = {
    'applicant role': 'Say who is filling in the form.',
    'applicant name': 'Enter your own full name.',
    'applicant phone': 'Enter a phone number we can reach you on.',
    relationship: 'Give your relationship to the patient.',
    'patient name': 'Enter the patient\'s full name (first name and surname).',
    'date of birth': 'Enter a real date of birth, or give the age instead.',
    age: 'Enter the patient\'s date of birth or age in years.',
    sex: 'Choose the patient\'s sex.',
    'patient phone': 'Enter the patient\'s phone number.',
    'alternative phone': 'Check the alternative phone number.',
    'existing patient': 'Say whether the patient has been seen at the practice before.',
    'child applicant': 'The patient is under 18: a parent or legal guardian must apply. Choose "I am the parent / legal guardian".',
    'guardian of adult': 'The patient is 18 or over: choose "I am a relative or carer" instead of parent / guardian, or check the date of birth.',
    'house address': 'Enter the house address.',
    lga: 'Enter the Local Government Area (LGA).',
    state: 'Enter the state.',
    location: 'The location could not be read. Try "Use my location" again, or leave it out.',
    'care needs': 'Choose at least one kind of care needed.',
    'other need': 'Describe the "other" care needed.',
    description: 'Describe the problem in a few words (at least 10 characters).',
    mobility: 'Say how well the patient walks.',
    'start date': 'Check the preferred start date.',
    consents: 'Tick each statement to confirm it.',
    signature: 'Sign in the box with your finger.',
    'signer name': 'Type your full name (first name and surname) under the signature.',
    'too large': 'The form is too long. Shorten the longest answers and try again.',
    'consent version': 'This page is out of date. Reload it and try again.',
    'content hash': 'This page is out of date. Reload it and try again.',
    name: 'Enter your full name (first name and surname).',
    role: 'Choose your profession.',
    'role detail': 'Describe your role.',
    registration: 'Enter your registration body and number.',
    'registration expiry': 'Check the registration expiry date.',
    experience: 'Years of experience must be a whole number.',
    competencies: 'Check the skills you chose.',
    phone: 'Enter a phone number we can reach you on (WhatsApp if possible).',
    email: 'Check the email address.',
    'applicant email': 'Check the email address.',
    'patient email': 'Check the email address.',
    'home area': 'Enter the area / LGA where you live.',
    availability: 'Choose the days you are usually available.',
    fee: 'Enter your usual fee per visit in naira (numbers only), or leave it blank.',
    referees: 'Each referee needs a name, a phone number and how they know you.',
  };
  return m[code] ?? `The form could not be sent (${code || 'unknown problem'}). Check your entries and try again.`;
}

/** The role list for the join form. */
export const JOIN_ROLE_OPTIONS = TEAM_ROLES.map(r => ({ id: r, label: TEAM_ROLE_LABEL[r] }));

/** The short reference given to the applicant: HC-XXXXXX / HT-XXXXXX (the server makes it). */
export const REFERENCE_PATTERN = /^H[CT]-[A-HJ-NP-Z2-9]{6}$/;
