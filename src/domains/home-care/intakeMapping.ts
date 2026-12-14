/**
 * The staff side of the two open links, as pure functions:
 *
 *  applications   the row as read from home_care_applications; the existing
 *                 patients it may be (hospital number, phone, name + date of
 *                 birth) so a duplicate is never created silently; the
 *                 registration input for a new patient (registerNewPatient);
 *                 the draft enrolment prefilled from it (address, landmark,
 *                 GPS, care needs → plan goals and interventions, contact
 *                 person → emergency contacts, conditions, medicines,
 *                 allergies, preferred start and days) with the needs
 *                 assessment prefilled; the WhatsApp messages to the applicant.
 *  team profiles  the row as read from home_care_team_profiles; the team
 *                 member an approved profile becomes in the TeamEditor; the
 *                 registration-expiry flag.
 */

import type { RegistrationInput } from '../patients/services/registrationDraft';
import {
  APPLY_CONDITIONS, CARE_NEEDS, COMPETENCIES, DAYS, HEARD_FROM, MOBILITY, TIMES, labelOf, yearsFrom, isoDayOk,
  type ApplicationPayload, type CareNeedId, type TeamProfilePayload,
} from './intake';
import { newMember } from './model';
import type {
  DisciplineIntervention, EmergencyContact, HomeCareEnrolment, HomeMedication, NeedsAssessment, TeamMember, TeamRole,
} from './types';
import { TEAM_ROLE_LABEL } from './types';

// ── Rows ───────────────────────────────────────────────────────────────────

export type ApplicationStatus = 'pending' | 'accepted' | 'declined' | 'spam';
export type ProfileStatus = 'pending' | 'approved' | 'rejected' | 'spam';

export interface ApplicationRow {
  id: string;
  reference: string;
  hospital_id: string | null;
  patient_name: string;
  contact_phone: string | null;
  applicant_role: ApplicationPayload['applicant']['role'];
  applicant_name: string | null;
  applicant_phone: string | null;
  care_needs: string[];
  lga: string | null;
  state: string | null;
  payload: ApplicationPayload;
  content_hash: string;
  consent_version: string;
  signer_name: string;
  submitted_at: string;
  status: ApplicationStatus;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  decision_note: string | null;
  patient_id: string | null;
  enrolment_id: string | null;
  ip: string | null;
  user_agent: string | null;
  /**
   * The home assessment fee (20261221100000_home_care_assessment_fee.sql).
   * fee_status undefined = that file is not run yet: nothing is blocked.
   */
  assessment_fee?: number | null;
  fee_status?: 'awaiting' | 'confirmed' | 'not_required';
  fee_confirmed_at?: string | null;
  fee_confirmed_by_name?: string | null;
  fee_note?: string | null;
}

export interface TeamProfileRow {
  id: string;
  reference: string;
  hospital_id: string | null;
  name: string;
  role: TeamRole;
  phone: string;
  email: string | null;
  registration_body: string | null;
  registration_number: string | null;
  registration_expires_on: string | null;
  home_area: string | null;
  competencies: string[];
  fee_per_visit: number | string | null;
  payload: TeamProfilePayload;
  content_hash: string;
  consent_version: string;
  signer_name: string;
  submitted_at: string;
  status: ProfileStatus;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  decision_note: string | null;
  registration_verified_on: string | null;
  verification_note: string | null;
  ip: string | null;
  user_agent: string | null;
}

// ── Duplicate candidates ───────────────────────────────────────────────────

export interface PatientLike {
  id: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  hospitalNumber?: string;
  phone?: string;
  alternatePhone?: string;
  dateOfBirth?: Date | string;
  nextOfKin?: { phone?: string };
  isActive?: boolean;
}

export type MatchReason = 'hospital number' | 'phone' | 'name and date of birth' | 'name';

export interface PatientCandidate<P extends PatientLike = PatientLike> {
  patient: P;
  reasons: MatchReason[];
  /** Higher is a stronger match. */
  score: number;
}

const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '');
/** The last 10 digits: 08031234567, +2348031234567 and 2348031234567 are the same number. */
export const phoneKey = (s: unknown) => { const d = digits(s); return d.length >= 7 ? d.slice(-10) : ''; };
const words = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z\s'-]/g, ' ').split(/[\s'-]+/).filter(w => w.length >= 2);
const isoDay = (d: Date | string | undefined) => {
  if (!d) return '';
  const x = d instanceof Date ? d : new Date(d);
  return Number.isNaN(x.getTime()) ? '' : x.toISOString().slice(0, 10);
};
const normNumber = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Existing patients this application may be: the same hospital number, the
 * same phone (patient's, alternative or applicant's against the patient's
 * phones and next of kin), or the same first and last name (with the date of
 * birth, a strong match; without, a weak one). Strongest first, at most `max`.
 */
export function matchCandidates<P extends PatientLike>(app: ApplicationPayload, patients: readonly P[], max = 8): PatientCandidate<P>[] {
  const num = normNumber(app.patient.hospitalNumber);
  const phones = new Set([app.patient.phone, app.patient.altPhone, app.applicant.phone].map(phoneKey).filter(Boolean));
  const nameWords = words(app.patient.fullName);
  const first = nameWords[0];
  const last = nameWords[nameWords.length - 1];
  const dob = app.patient.dateOfBirth ?? '';
  const out: PatientCandidate<P>[] = [];
  for (const p of patients) {
    if (p.isActive === false) continue;
    const reasons: MatchReason[] = [];
    let score = 0;
    if (num && normNumber(p.hospitalNumber) === num) { reasons.push('hospital number'); score += 100; }
    const theirs = [p.phone, p.alternatePhone, p.nextOfKin?.phone].map(phoneKey).filter(Boolean);
    if (theirs.some(x => phones.has(x))) { reasons.push('phone'); score += 40; }
    const pw = new Set(words([p.firstName, p.middleName, p.lastName].join(' ')));
    const nameMatch = nameWords.length >= 2 && pw.has(first) && pw.has(last);
    if (nameMatch && dob && isoDay(p.dateOfBirth) === dob) { reasons.push('name and date of birth'); score += 60; }
    else if (nameMatch) { reasons.push('name'); score += 20; }
    if (score > 0) out.push({ patient: p, reasons, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

// ── Registration of a new patient ──────────────────────────────────────────

/** "Ada Ngozi Obi" → first Ada, middle Ngozi, last Obi. */
export function splitName(full: string): { firstName: string; middleName?: string; lastName: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts[0], middleName: parts.slice(1, -1).join(' ') || undefined, lastName: parts[parts.length - 1] };
}

const ddmmyyyy = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };

/**
 * What registerNewPatient() is given for a new patient from an application.
 * The folder number is left blank (the standard auto-number); a number the
 * applicant typed is a claim to an EXISTING record and is matched, never reused.
 */
export function registrationInputFrom(app: ApplicationPayload, hospitalId?: string): RegistrationInput {
  const n = splitName(app.patient.fullName);
  const notPatient = app.applicant.role !== 'patient';
  const address = [app.address.house, app.address.landmark && `(${app.address.landmark})`, app.address.lga, app.address.state].filter(Boolean).join(', ');
  return {
    firstName: n.firstName,
    middleName: n.middleName,
    lastName: n.lastName,
    ...(app.patient.dateOfBirth ? { dobMode: 'dob' as const, dateOfBirth: ddmmyyyy(app.patient.dateOfBirth) } : { dobMode: 'age' as const, ageYears: String(app.patient.ageYears ?? '') }),
    gender: app.patient.sex,
    phone: app.patient.phone || (notPatient ? app.applicant.phone : '') || '',
    email: app.patient.email || undefined,
    address,
    folderNumber: '',
    nextOfKinName: notPatient ? app.applicant.name : undefined,
    nextOfKinPhone: notPatient ? app.applicant.phone : app.patient.altPhone,
    hospitalId,
  };
}

// ── The draft enrolment ────────────────────────────────────────────────────

/** Who usually gives each kind of care asked for (the coordinator edits the plan). */
export const NEED_ROLE: Record<CareNeedId, TeamRole> = {
  wound_care: 'wound_care_nurse',
  post_op: 'nurse',
  nursing: 'nurse',
  physiotherapy: 'physiotherapist',
  nutrition: 'dietician',
  injections_iv: 'nurse',
  catheter_stoma: 'nurse',
  palliative: 'nurse',
  elderly: 'care_assistant',
  child: 'nurse',
  other: 'nurse',
};

const DAY_LABEL = (id: string) => labelOf(DAYS, id);
const splitList = (s: string | undefined) => (s ?? '').split(/[\n;,]+/).map(x => x.trim()).filter(Boolean);

export function careNeedLabels(app: ApplicationPayload): string[] {
  return app.care.needs.map(n => (n === 'other' && app.care.otherNeed ? `Other: ${app.care.otherNeed}` : labelOf(CARE_NEEDS, n)));
}

export function conditionLabels(app: ApplicationPayload): string[] {
  return [...app.clinical.conditions.map(c => labelOf(APPLY_CONDITIONS, c)), ...(app.clinical.otherCondition ? [app.clinical.otherCondition] : [])];
}

/** The preferred days and times, in words ("Mon, Wed, Fri · Mornings"). */
export function preferenceText(app: ApplicationPayload): string {
  const days = app.preferences.days.map(DAY_LABEL).join(', ');
  const times = app.preferences.times ? labelOf(TIMES, app.preferences.times) : '';
  return [days, times].filter(Boolean).join(' · ');
}

/** The needs assessment as the application leaves it: everything the clinician should check, nothing completed. */
export function assessmentFromApplication(app: ApplicationPayload): NeedsAssessment {
  const findings = [
    `Application: ${app.care.description}`,
    app.clinical.diagnosis && `Diagnosis given: ${app.clinical.diagnosis}`,
    app.clinical.recentSurgery && `Recent surgery / admission: ${app.clinical.recentSurgery}`,
    `Mobility: ${labelOf(MOBILITY, app.home.mobility)}`,
  ].filter(Boolean).join('\n');
  return {
    source: 'application',
    place: 'home',
    homeVisit: true,
    needs: careNeedLabels(app),
    findings,
    careLevel: app.home.mobility === 'bedbound' ? 'daily' : undefined,
  };
}

/**
 * The draft enrolment's content from an application, over a new enrolment
 * (model.newEnrolment): only what the application says, for the coordinator
 * to check. Fields already filled are kept.
 */
export function enrolmentFromApplication(base: HomeCareEnrolment, row: Pick<ApplicationRow, 'id' | 'reference' | 'payload'>, now: Date): HomeCareEnrolment {
  const app = row.payload;
  const pl = base.plan ?? {};
  const contact: EmergencyContact[] = app.applicant.role !== 'patient' && app.applicant.name && app.applicant.phone
    ? [{ name: app.applicant.name, relationship: app.applicant.relationship, phone: app.applicant.phone }]
    : [];
  if (app.patient.altPhone) contact.push({ name: 'Alternative number (from the application)', phone: app.patient.altPhone });
  const meds: HomeMedication[] = splitList(app.clinical.medicines).map(name => ({ name, notes: 'As listed on the application — check the dose with the patient and the prescriber.' }));
  const interventions: DisciplineIntervention[] = app.care.needs.map(n => ({
    role: NEED_ROLE[n],
    text: `Requested on the application: ${n === 'other' && app.care.otherNeed ? app.care.otherNeed : labelOf(CARE_NEEDS, n)}.`,
  }));
  const problems = [app.clinical.diagnosis, ...conditionLabels(app)].filter((x): x is string => !!x && !!x.trim());
  const sickle = app.clinical.conditions.includes('sickle_cell');
  const pref = preferenceText(app);
  const extra = [
    `From application ${row.reference} (${new Date(now).toISOString().slice(0, 10)}).`,
    app.clinical.recentSurgery && `Recent surgery / admission: ${app.clinical.recentSurgery}.`,
    app.clinical.referrer && `Referred by: ${app.clinical.referrer}.`,
    `Mobility: ${labelOf(MOBILITY, app.home.mobility)}.`,
    app.preferences.notes && `Notes from the applicant: ${app.preferences.notes}`,
  ].filter(Boolean).join('\n');
  return {
    ...base,
    applicationId: row.id,
    address: {
      ...base.address,
      houseAddress: base.address.houseAddress || app.address.house,
      landmark: base.address.landmark || app.address.landmark,
      lga: base.address.lga || app.address.lga,
      state: base.address.state || app.address.state,
      ...(app.address.gps && !base.address.gps ? { gps: { ...app.address.gps, at: now.toISOString() } } : {}),
      whoIsHome: base.address.whoIsHome || app.home.livesWith,
    },
    schedule: {
      ...base.schedule,
      startDate: base.schedule.startDate || app.preferences.startDate,
      notes: base.schedule.notes || (pref ? `Preferred: ${pref}` : undefined),
    },
    plan: {
      ...pl,
      problems: pl.problems?.length ? pl.problems : problems,
      allergies: pl.allergies?.length ? pl.allergies : splitList(app.clinical.allergies).filter(a => !/^(none|nil|no|nkda|none known)$/i.test(a)),
      goals: pl.goals?.length ? pl.goals : careNeedLabels(app).map(l => `${l} at home`),
      interventions: pl.interventions?.length ? pl.interventions : interventions,
      medications: pl.medications?.length ? pl.medications : meds,
      emergencyContacts: pl.emergencyContacts?.length ? pl.emergencyContacts : contact,
      ...(sickle ? { conditions: { ...pl.conditions, sickleCell: { ...pl.conditions?.sickleCell, enabled: true } } } : {}),
    },
    assessment: base.assessment?.completedAt ? base.assessment : assessmentFromApplication(app),
    notes: [base.notes, extra].filter(Boolean).join('\n'),
  };
}

// ── Messages to the applicant ──────────────────────────────────────────────

const hello = (name?: string | null) => (name?.trim() ? `Dear ${name.trim()},` : 'Hello,');

/** Who to write to: the applicant (a relative / parent) or the patient. */
export function applicantContact(row: Pick<ApplicationRow, 'payload'>): { name: string; phone: string | undefined } {
  const a = row.payload.applicant;
  if (a.role !== 'patient' && a.name) return { name: a.name, phone: a.phone };
  return { name: row.payload.patient.fullName, phone: row.payload.patient.phone || row.payload.patient.altPhone };
}

export function declineText(row: Pick<ApplicationRow, 'reference' | 'payload'>, reason: string, o: { practiceName: string; practicePhone?: string; signedBy?: string }): string {
  const c = applicantContact(row);
  return [
    hello(c.name),
    '',
    `Thank you for applying to ${o.practiceName} for home care (reference ${row.reference}). We have carefully reviewed the application and, I am sorry, we are not able to offer home care at this time.`,
    '',
    `Reason: ${reason.trim()}`,
    '',
    `If the situation changes, or you would like to discuss other options, please call us${o.practicePhone ? ` on ${o.practicePhone}` : ''}. In an emergency, go to the nearest hospital or call 112.`,
    ...(o.signedBy ? ['', `${o.signedBy}, ${o.practiceName}`] : []),
  ].join('\n');
}

/** After accepting: the next step is the needs assessment (with its fee, only if one is set). */
export function assessmentInviteText(row: Pick<ApplicationRow, 'reference' | 'payload'>, o: { practiceName: string; practicePhone?: string; signedBy?: string; visitFee?: number }): string {
  const c = applicantContact(row);
  return [
    hello(c.name),
    '',
    `Thank you for applying to ${o.practiceName} for home care (reference ${row.reference}). The next step is a needs assessment: a clinician will assess ${row.payload.applicant.role === 'patient' ? 'your' : 'the patient\'s'} needs, at home or in clinic. We will call you to agree a time.`,
    ...(typeof o.visitFee === 'number' && o.visitFee > 0 ? ['', `The assessment visit fee is ₦${o.visitFee.toLocaleString('en-GB')}. It is separate from the home care fees.`] : []),
    '',
    'After the assessment we will send you the care plan and the fees to consider. Medicines, laboratory tests and other investigations are not included in the home care fees; they are charged separately, only if and when they are needed.',
    ...(o.practicePhone ? ['', `Questions: ${o.practicePhone}.`] : []),
    ...(o.signedBy ? ['', `${o.signedBy}, ${o.practiceName}`] : []),
  ].join('\n');
}

/** The fee's state in a few words for the list, or null when the server has no fee yet. */
export function feeChip(r: Pick<ApplicationRow, 'fee_status' | 'status'>, receiptWaiting: boolean): { text: string; tone: string } | null {
  if (!r.fee_status || r.fee_status === 'not_required' || r.status === 'declined' || r.status === 'spam') return null;
  if (r.fee_status === 'confirmed') return { text: 'Fee confirmed', tone: 'bg-teal-100 text-teal-900' };
  if (receiptWaiting) return { text: 'Receipt to check', tone: 'bg-amber-500 text-white' };
  return { text: 'Fee awaited', tone: 'bg-gray-100 text-gray-700' };
}

/** Accepting needs the fee confirmed (the server refuses too); before the fee migration nothing is blocked. */
export const feeBlocksAccept = (r: Pick<ApplicationRow, 'fee_status'>) => r.fee_status === 'awaiting';

/** The planned assessment visit, as staff type it (date YYYY-MM-DD, time HH:MM). */
export interface PlannedVisit { date?: string; time?: string }

/** "Tuesday 16 December 2026 at 10:00", or null when no valid date. */
export function plannedVisitText(v: PlannedVisit | undefined): string | null {
  if (!v?.date || !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return null;
  const d = new Date(`${v.date}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v.date) return null;
  // Spelled out by hand: the phone's own date format varies ("Wednesday, 16 December" vs "Wednesday 16 December").
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const day = `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return v.time && /^\d{2}:\d{2}$/.test(v.time) ? `${day} at ${v.time}` : day;
}

/**
 * The home assessment fee, by WhatsApp: for an application sent before the
 * fee page existed (or whenever staff want to remind the family). The family
 * pays, sends the receipt back on WhatsApp, and staff confirm the fee.
 */
export function feeRequestText(row: Pick<ApplicationRow, 'reference' | 'payload'>, o: {
  practiceName: string; practicePhone?: string; signedBy?: string; fee: number;
  bankName: string; accountName: string; accountNumber: string; visit?: PlannedVisit;
}): string {
  const c = applicantContact(row);
  const when = plannedVisitText(o.visit);
  return [
    hello(c.name),
    '',
    `Thank you for applying to ${o.practiceName} for home care (reference ${row.reference}). The next step is a home assessment: a clinician visits ${row.payload.applicant.role === 'patient' ? 'you' : 'the patient'} at home to assess the care needed, and you receive the care plan and its fees straight after the visit.`,
    '',
    `The home assessment fee is ₦${o.fee.toLocaleString('en-GB')}. It pays for the assessment only and is separate from the care fees.`,
    '',
    'Please pay into:',
    `Bank: ${o.bankName}`,
    `Account name: ${o.accountName}`,
    `Account number: ${o.accountNumber}`,
    `Use ${row.reference} as the narration, then send a picture or screenshot of the receipt to this WhatsApp number.`,
    '',
    when
      ? `Once the fee is confirmed, the assessment visit is planned for ${when}. Please tell us if that time does not suit you.`
      : 'Once the fee is confirmed, we will call you to agree the date and time of the visit.',
    ...(o.practicePhone ? ['', `Questions: ${o.practicePhone}.`] : []),
    ...(o.signedBy ? ['', `${o.signedBy}, ${o.practiceName}`] : []),
  ].join('\n');
}

/** The assessment fee is confirmed: the visit date and time (or a call to agree one). */
export function feeConfirmedText(row: Pick<ApplicationRow, 'reference' | 'payload'>, o: { practiceName: string; practicePhone?: string; signedBy?: string; visit?: PlannedVisit }): string {
  const c = applicantContact(row);
  const when = plannedVisitText(o.visit);
  return [
    hello(c.name),
    '',
    `We have received the home assessment fee for application ${row.reference} — thank you.`,
    '',
    when
      ? `The clinician will visit on ${when}, at the address you gave. Please tell us if that time does not suit you.`
      : 'We will call you shortly to agree the date and time of the home visit.',
    '',
    'You receive the care plan and its fees straight after the assessment. Care starts once those fees are paid.',
    ...(o.practicePhone ? ['', `Questions: ${o.practicePhone}.`] : []),
    ...(o.signedBy ? ['', `${o.signedBy}, ${o.practiceName}`] : []),
  ].join('\n');
}

export function profileRejectText(row: Pick<TeamProfileRow, 'name' | 'reference'>, reason: string, o: { practiceName: string; signedBy?: string }): string {
  return [
    hello(row.name),
    '',
    `Thank you for offering to join the ${o.practiceName} home-care team (reference ${row.reference}). We have reviewed your profile and are not able to add you to our team directory at this time.`,
    '',
    `Reason: ${reason.trim()}`,
    '',
    'We appreciate your interest and wish you well.',
    ...(o.signedBy ? ['', `${o.signedBy}, ${o.practiceName}`] : []),
  ].join('\n');
}

export function profileApprovedText(row: Pick<TeamProfileRow, 'name' | 'reference'>, o: { practiceName: string; signedBy?: string }): string {
  return [
    hello(row.name),
    '',
    `Thank you for offering to join the ${o.practiceName} home-care team (reference ${row.reference}). Your profile has been approved and you are now in our team directory.`,
    '',
    'When a patient needs your skills we will send you an assignment link with the patient\'s needs, the schedule and the fee, for you to accept or decline. We will also contact you to collect your bank details and a copy of your ID and licence.',
    ...(o.signedBy ? ['', `${o.signedBy}, ${o.practiceName}`] : []),
  ].join('\n');
}

// ── Team profiles → the TeamEditor directory ───────────────────────────────

export type RegistrationFlag = 'expired' | 'expiring' | 'current' | 'unknown';

/** Expired, expiring within 60 days, current, or unknown (no date). */
export function registrationFlag(expiresOn: string | null | undefined, now: Date = new Date()): RegistrationFlag {
  if (!expiresOn || !isoDayOk(expiresOn)) return 'unknown';
  const today = now.toISOString().slice(0, 10);
  if (expiresOn < today) return 'expired';
  const soon = new Date(now.getTime() + 60 * 86_400_000).toISOString().slice(0, 10);
  return expiresOn <= soon ? 'expiring' : 'current';
}

export const REGISTRATION_FLAG_TEXT: Record<RegistrationFlag, string> = {
  expired: 'Registration EXPIRED',
  expiring: 'Registration expires soon',
  current: 'Registration current',
  unknown: 'Registration expiry not given',
};

export const competencyLabels = (ids: readonly string[] | undefined) => (ids ?? []).map(id => labelOf(COMPETENCIES, id));

const feeOf = (v: unknown) => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) && n >= 0 && v !== null && v !== '' ? n : undefined; };

/** An approved profile as a new team member: nothing to retype. */
export function teamMemberFromProfile(row: TeamProfileRow, id: string): TeamMember {
  const p = row.payload;
  const base = newMember({ id, role: row.role, source: 'external', name: row.name, phone: row.phone, email: row.email ?? undefined });
  const comps = row.competencies?.length ? row.competencies : p.competencies ?? [];
  const fee = feeOf(row.fee_per_visit);
  const pattern = [p.availability?.days?.map(DAY_LABEL).join(', '), p.availability?.times && labelOf(TIMES, p.availability.times), p.availability?.notes].filter(Boolean).join(' · ');
  return {
    ...base,
    roleDetail: p.roleDetail || undefined,
    profession: TEAM_ROLE_LABEL[row.role],
    registrationBody: row.registration_body || base.registrationBody,
    registrationNumber: row.registration_number || undefined,
    registrationExpiresOn: row.registration_expires_on || undefined,
    competencies: [...comps],
    paediatricCompetent: comps.includes('paediatric') || undefined,
    visitPattern: pattern || undefined,
    ...(fee !== undefined ? { feePerVisit: fee, feeSource: 'coordinator' as const } : {}),
    profileId: row.id,
  };
}

/** For the directory picker: "Ada Obi — Nurse · Enugu North · ₦8,000/visit · Registration EXPIRED". */
export function profileOptionLabel(row: TeamProfileRow, now: Date = new Date()): string {
  const flag = registrationFlag(row.registration_expires_on, now);
  const fee = feeOf(row.fee_per_visit);
  return [
    `${row.name} — ${TEAM_ROLE_LABEL[row.role] ?? row.role}`,
    row.home_area,
    fee !== undefined ? `₦${fee.toLocaleString('en-GB')}/visit` : '',
    flag === 'expired' || flag === 'expiring' ? REGISTRATION_FLAG_TEXT[flag] : '',
  ].filter(Boolean).join(' · ');
}

// ── Everything submitted, in words (the review sheets) ─────────────────────

type Block = { title: string; lines: string[] };
const lines = (...xs: (string | false | null | undefined)[]) => xs.filter((x): x is string => !!x && !!x.trim());

export function applicationSummary(app: ApplicationPayload, now: Date = new Date()): Block[] {
  const a = app.applicant;
  const roleText = a.role === 'patient' ? 'The patient' : a.role === 'parent_guardian' ? 'Parent / legal guardian' : 'Relative / carer';
  return [
    { title: 'Who applied', lines: lines(roleText, a.name && `Name: ${a.name}`, a.relationship && `Relationship: ${a.relationship}`, a.phone && `Phone: ${a.phone}`, a.email && `Email: ${a.email}`) },
    {
      title: 'The patient',
      lines: lines(
        app.patient.fullName, applicationAgeText(app, now), `Sex: ${app.patient.sex}`,
        app.patient.phone && `Phone: ${app.patient.phone}`, app.patient.altPhone && `Other phone: ${app.patient.altPhone}`,
        app.patient.email && `Email: ${app.patient.email}`,
        `Seen here before: ${app.patient.existingPatient}${app.patient.hospitalNumber ? ` (number given: ${app.patient.hospitalNumber})` : ''}`,
      ),
    },
    {
      title: 'Home address',
      lines: lines(app.address.house, app.address.landmark && `Landmark: ${app.address.landmark}`, `${app.address.lga}, ${app.address.state}`,
        app.address.gps && `GPS ${app.address.gps.lat}, ${app.address.gps.lng} (±${app.address.gps.accuracyM ?? '?'} m)`),
    },
    { title: 'Care needed', lines: lines(...careNeedLabels(app), `“${app.care.description}”`) },
    {
      title: 'Health background',
      lines: lines(
        app.clinical.diagnosis && `Diagnosis: ${app.clinical.diagnosis}`, app.clinical.recentSurgery && `Recent surgery / admission: ${app.clinical.recentSurgery}`,
        app.clinical.referrer && `Referred by: ${app.clinical.referrer}`, app.clinical.medicines && `Medicines: ${app.clinical.medicines}`,
        app.clinical.allergies && `Allergies: ${app.clinical.allergies}`, conditionLabels(app).length > 0 && `Conditions: ${conditionLabels(app).join(', ')}`,
      ),
    },
    { title: 'At home', lines: lines(`Mobility: ${labelOf(MOBILITY, app.home.mobility)}`, app.home.livesWith && `Lives with: ${app.home.livesWith}`) },
    {
      title: 'Preferences',
      lines: lines(app.preferences.startDate && `Start: ${app.preferences.startDate}`, preferenceText(app) && `When: ${preferenceText(app)}`,
        app.preferences.notes && `Notes: ${app.preferences.notes}`, app.preferences.heardFrom && `Heard about us: ${labelOf(HEARD_FROM, app.preferences.heardFrom)}`),
    },
  ].filter(b => b.lines.length > 0);
}

export function profileSummary(p: TeamProfilePayload): Block[] {
  return [
    { title: 'Profession', lines: lines(`${TEAM_ROLE_LABEL[p.role] ?? p.role}${p.roleDetail ? ` — ${p.roleDetail}` : ''}`, p.qualifications && `Qualifications: ${p.qualifications}`, typeof p.yearsExperience === 'number' && `${p.yearsExperience} year(s) of experience`) },
    { title: 'Registration', lines: lines(p.registration?.body && `Body: ${p.registration.body}`, p.registration?.number && `Number: ${p.registration.number}`, p.registration?.expiresOn && `Valid until: ${p.registration.expiresOn}`) },
    { title: 'Skills', lines: lines(...competencyLabels(p.competencies), p.otherCompetency && `Other: ${p.otherCompetency}`) },
    { title: 'Contact and coverage', lines: lines(`Phone: ${p.phone}`, p.email && `Email: ${p.email}`, `Lives in: ${p.homeArea}`, p.coverAreas && `Covers: ${p.coverAreas}`) },
    {
      title: 'Availability and fee',
      lines: lines(p.availability.days.map(DAY_LABEL).join(', '), p.availability.times && labelOf(TIMES, p.availability.times), p.availability.notes,
        typeof p.feePerVisit === 'number' && `Usual fee: ₦${p.feePerVisit.toLocaleString('en-GB')} per visit`),
    },
    { title: 'Referees', lines: p.referees.map(r => `${r.name} (${r.relationship}) — ${r.phone}`) },
  ].filter(b => b.lines.length > 0);
}

/** The patient's age from the application (for the review screen). */
export function applicationAgeText(app: ApplicationPayload, now: Date = new Date()): string {
  if (app.patient.dateOfBirth && isoDayOk(app.patient.dateOfBirth)) return `${yearsFrom(app.patient.dateOfBirth, now)} years (born ${app.patient.dateOfBirth})`;
  return typeof app.patient.ageYears === 'number' ? `${app.patient.ageYears} years (age given)` : 'Age not given';
}
