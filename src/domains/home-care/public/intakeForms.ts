/**
 * The open forms' state (what the inputs hold, kept in sessionStorage so a
 * reload does not lose it — never the signature) and how it becomes the
 * payload that is signed, hashed and sent. Pure.
 */

import {
  APPLY_CONSENT_VERSION, JOIN_CONSENT_VERSION, intakeContentHash, joinRegistrationRequired, requiredApplyConsents,
  type ApplicantRole, type ApplicationPayload, type ApplyConditionId, type ApplyConsentId, type CareNeedId,
  type CompetencyId, type DayId, type ExistingPatient, type HeardFromId, type JoinConsentId, type MobilityId,
  type TeamProfilePayload, type TimeId,
} from '../intake';
import type { TeamRole } from '../types';
import type { HeadshotPayload } from '../../headshots/headshotRules';

export interface ApplyForm {
  role: ApplicantRole | '';
  applicantName: string; applicantPhone: string; relationship: string; applicantEmail: string;
  fullName: string; dobMode: 'dob' | 'age'; dob: string; ageYears: string; sex: '' | 'male' | 'female';
  phone: string; altPhone: string; email: string; existing: ExistingPatient | ''; hospitalNumber: string;
  house: string; landmark: string; lga: string; state: string;
  gps: { lat: number; lng: number; accuracyM?: number } | null;
  needs: CareNeedId[]; otherNeed: string; description: string;
  diagnosis: string; recentSurgery: string; referrer: string; medicines: string; allergies: string;
  conditions: ApplyConditionId[]; otherCondition: string;
  mobility: MobilityId | ''; livesWith: string;
  startDate: string; days: DayId[]; times: TimeId | ''; notes: string; heardFrom: HeardFromId | '';
  consents: ApplyConsentId[];
  signerName: string;
  /** Honeypot (hidden). */
  website: string;
  /** When the form was first opened in this tab (ms). */
  startedAt: number;
}

export const emptyApplyForm = (now = Date.now()): ApplyForm => ({
  role: '', applicantName: '', applicantPhone: '', relationship: '', applicantEmail: '',
  fullName: '', dobMode: 'dob', dob: '', ageYears: '', sex: '', phone: '', altPhone: '', email: '', existing: '', hospitalNumber: '',
  house: '', landmark: '', lga: '', state: 'Enugu', gps: null,
  needs: [], otherNeed: '', description: '',
  diagnosis: '', recentSurgery: '', referrer: '', medicines: '', allergies: '', conditions: [], otherCondition: '',
  mobility: '', livesWith: '',
  startDate: '', days: [], times: '', notes: '', heardFrom: '',
  consents: [], signerName: '', website: '', startedAt: now,
});

const t = (s: string) => s.trim();
/** A trimmed value, or nothing at all (so the key is absent from the JSON). */
const opt = (s: string) => (s.trim() ? s.trim() : undefined);

function strip<T extends Record<string, unknown>>(o: T): T {
  return JSON.parse(JSON.stringify(o)) as T;
}

export function applyFormToPayload(f: ApplyForm, signaturePng: string, now: Date, device?: string): ApplicationPayload {
  const notPatient = f.role !== 'patient';
  const age = f.ageYears.trim() && /^\d{1,3}$/.test(f.ageYears.trim()) ? Number(f.ageYears.trim()) : undefined;
  const required = requiredApplyConsents(f.role);
  const p: ApplicationPayload = strip({
    v: 1 as const,
    kind: 'application' as const,
    applicant: {
      role: (f.role || 'patient') as ApplicantRole,
      ...(notPatient ? { name: t(f.applicantName), phone: t(f.applicantPhone), relationship: t(f.relationship) } : {}),
      email: opt(f.applicantEmail),
    },
    patient: {
      fullName: t(f.fullName),
      ...(f.dobMode === 'dob' ? { dateOfBirth: opt(f.dob) } : { ageYears: age }),
      sex: f.sex as 'male' | 'female',
      phone: opt(f.phone), altPhone: opt(f.altPhone), email: opt(f.email),
      existingPatient: (f.existing || 'unsure') as ExistingPatient,
      hospitalNumber: f.existing === 'yes' ? opt(f.hospitalNumber) : undefined,
    },
    address: { house: t(f.house), landmark: opt(f.landmark), lga: t(f.lga), state: t(f.state), ...(f.gps ? { gps: f.gps } : {}) },
    care: { needs: [...f.needs], otherNeed: f.needs.includes('other') ? opt(f.otherNeed) : undefined, description: t(f.description) },
    clinical: {
      diagnosis: opt(f.diagnosis), recentSurgery: opt(f.recentSurgery), referrer: opt(f.referrer), medicines: opt(f.medicines),
      allergies: opt(f.allergies), conditions: [...f.conditions], otherCondition: opt(f.otherCondition),
    },
    home: { mobility: f.mobility as MobilityId, livesWith: opt(f.livesWith) },
    preferences: { startDate: opt(f.startDate), days: [...f.days], times: f.times || undefined, notes: opt(f.notes), heardFrom: f.heardFrom || undefined },
    // Only the statements shown for this applicant (a role change hides the others).
    consents: f.consents.filter(c => required.includes(c)),
    consentVersion: APPLY_CONSENT_VERSION,
    signature: { signerName: t(f.signerName), signedAt: now.toISOString(), mime: 'image/png' as const, data: signaturePng.replace(/^data:image\/png;base64,/, '') },
    contentHash: '',
    website: f.website ? f.website : undefined,
    fillSeconds: Math.max(0, Math.round((now.getTime() - f.startedAt) / 1000)),
    device,
  });
  return { ...p, contentHash: intakeContentHash(p) };
}

export interface JoinForm {
  name: string; role: TeamRole | ''; roleDetail: string;
  regBody: string; regNumber: string; regExpires: string;
  qualifications: string; years: string;
  competencies: CompetencyId[]; otherCompetency: string;
  phone: string; email: string; homeArea: string; coverAreas: string;
  days: DayId[]; times: TimeId | ''; availabilityNotes: string;
  fee: string;
  referees: { name: string; phone: string; relationship: string }[];
  consents: JoinConsentId[];
  signerName: string;
  website: string;
  startedAt: number;
}

export const emptyJoinForm = (now = Date.now()): JoinForm => ({
  name: '', role: '', roleDetail: '', regBody: '', regNumber: '', regExpires: '', qualifications: '', years: '',
  competencies: [], otherCompetency: '', phone: '', email: '', homeArea: '', coverAreas: '',
  days: [], times: '', availabilityNotes: '', fee: '',
  referees: [{ name: '', phone: '', relationship: '' }, { name: '', phone: '', relationship: '' }],
  consents: [], signerName: '', website: '', startedAt: now,
});

/** The join form as sent; the headshot rides along outside what is signed (intakeHashInput leaves it out). */
export function joinFormToPayload(f: JoinForm, signaturePng: string, now: Date, device?: string, photo?: HeadshotPayload | null): TeamProfilePayload {
  const years = /^\d{1,2}$/.test(f.years.trim()) ? Number(f.years.trim()) : undefined;
  const fee = f.fee.replace(/[,\s₦]/g, '');
  const reg = { body: opt(f.regBody), number: opt(f.regNumber), expiresOn: opt(f.regExpires) };
  const p: TeamProfilePayload = strip({
    v: 1 as const,
    kind: 'team_profile' as const,
    name: t(f.name),
    role: f.role as TeamRole,
    roleDetail: opt(f.roleDetail),
    registration: reg.body || reg.number || reg.expiresOn || joinRegistrationRequired(f.role) ? reg : undefined,
    qualifications: opt(f.qualifications),
    yearsExperience: years,
    competencies: [...f.competencies],
    otherCompetency: opt(f.otherCompetency),
    phone: t(f.phone),
    email: opt(f.email),
    homeArea: t(f.homeArea),
    coverAreas: opt(f.coverAreas),
    availability: { days: [...f.days], times: f.times || undefined, notes: opt(f.availabilityNotes) },
    feePerVisit: fee && /^\d+(\.\d+)?$/.test(fee) ? Number(fee) : undefined,
    // A referee row left completely blank is not sent.
    referees: f.referees.filter(r => r.name.trim() || r.phone.trim() || r.relationship.trim()).map(r => ({ name: t(r.name), phone: t(r.phone), relationship: t(r.relationship) })),
    consents: [...f.consents],
    consentVersion: JOIN_CONSENT_VERSION,
    signature: { signerName: t(f.signerName), signedAt: now.toISOString(), mime: 'image/png' as const, data: signaturePng.replace(/^data:image\/png;base64,/, '') },
    contentHash: '',
    website: f.website ? f.website : undefined,
    fillSeconds: Math.max(0, Math.round((now.getTime() - f.startedAt) / 1000)),
    device,
  });
  const out: TeamProfilePayload = { ...p, contentHash: intakeContentHash(p) };
  if (photo) out.photo = { mime: photo.mime, data: photo.data, ...(photo.width ? { width: photo.width } : {}), ...(photo.height ? { height: photo.height } : {}) };
  return out;
}

/** Restore a saved draft over the empty form (unknown keys dropped, types kept). */
export function restoreDraft<T extends object>(empty: T, raw: string | null | undefined): T {
  if (!raw) return empty;
  try {
    const saved = JSON.parse(raw) as Record<string, unknown>;
    const out = { ...empty } as Record<string, unknown>;
    for (const [k, def] of Object.entries(empty)) {
      const v = saved[k];
      if (v === undefined) continue;
      if (Array.isArray(def) ? Array.isArray(v) : def === null ? (v === null || typeof v === 'object') : typeof v === typeof def) out[k] = v;
    }
    return out as T;
  } catch {
    return empty;
  }
}
