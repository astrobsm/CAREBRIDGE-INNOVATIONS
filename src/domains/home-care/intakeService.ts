/**
 * The staff side of the two open links: read the applications and team
 * profiles, and record decisions. Cloud-only and online-only, read straight
 * from Supabase like the link responses (home_care_submissions): these rows
 * are written only by the server functions, are reviewed online, and do not
 * belong on every device — so there is no Dexie table and no sync.
 *
 * What a decision CREATES (the patient, the draft enrolment) goes through the
 * normal device-first paths (registerNewPatient, saveEnrolment) and syncs.
 */

import { logAuditEvent } from '../../services/auditService';
import { HomeCareError, check, defaultDeps, explainError, ready, type Deps } from './homeCareService';
import type { ApplicationRow, ApplicationStatus, ProfileStatus, TeamProfileRow } from './intakeMapping';

export const APPLICATIONS_TABLE = 'home_care_applications';
export const TEAM_PROFILES_TABLE = 'home_care_team_profiles';
export const INTAKE_MIGRATION_FILE = 'supabase/migrations/20261206100000_home_care_applications.sql';

/** The fee columns (20261221100000_home_care_assessment_fee.sql); read only when the server has them. */
export const APPLICATION_FEE_COLUMNS = ', assessment_fee, fee_status, fee_confirmed_at, fee_confirmed_by_name, fee_note';
export const APPLICATION_COLUMNS = 'id, reference, hospital_id, patient_name, contact_phone, applicant_role, applicant_name, applicant_phone, care_needs, lga, state, payload, content_hash, consent_version, signer_name, submitted_at, status, reviewed_by_name, reviewed_at, decision_note, patient_id, enrolment_id, ip, user_agent';
export const PROFILE_COLUMNS = 'id, reference, hospital_id, name, role, phone, email, registration_body, registration_number, registration_expires_on, home_area, competencies, fee_per_visit, payload, content_hash, consent_version, signer_name, submitted_at, status, reviewed_by_name, reviewed_at, decision_note, registration_verified_on, verification_note, ip, user_agent';
/** The directory needs no signature images: lighter. */
const DIRECTORY_COLUMNS = PROFILE_COLUMNS.replace(', payload', ', payload->roleDetail, payload->availability');

/** An error in words, naming THIS migration when the tables are missing. */
export function intakeErrorMessage(e: unknown): string {
  const err = explainError(e);
  return err.kind === 'not_installed'
    ? `Applications and team sign-ups are not set up on the server yet. An administrator must run ${INTAKE_MIGRATION_FILE} in Supabase.`
    : err.message;
}

export async function listApplications(status?: ApplicationStatus, deps: Partial<Deps> = {}): Promise<ApplicationRow[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const read = (columns: string) => {
    let q = sb.from(APPLICATIONS_TABLE).select(columns);
    if (status) q = q.eq('status', status);
    return check(q.order('submitted_at', { ascending: false }).limit(200));
  };
  try {
    return (await read(APPLICATION_COLUMNS + APPLICATION_FEE_COLUMNS)) as unknown as ApplicationRow[];
  } catch (e) {
    // Before the fee migration is run: the applications as they were.
    if (e instanceof HomeCareError && e.kind === 'not_installed') return (await read(APPLICATION_COLUMNS)) as unknown as ApplicationRow[];
    throw e;
  }
}

/** One application (for the enrolment it became): with its fee once the fee migration is run. */
export async function getApplication(id: string, deps: Partial<Deps> = {}): Promise<ApplicationRow | null> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const read = async (columns: string) => ((await check(sb.from(APPLICATIONS_TABLE).select(columns).eq('id', id).limit(1))) as unknown as ApplicationRow[] | null)?.[0] ?? null;
  try {
    return await read(APPLICATION_COLUMNS + APPLICATION_FEE_COLUMNS);
  } catch (e) {
    if (e instanceof HomeCareError && e.kind === 'not_installed') return read(APPLICATION_COLUMNS);
    throw e;
  }
}

export async function listTeamProfiles(status?: ProfileStatus, deps: Partial<Deps> = {}): Promise<TeamProfileRow[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  let q = sb.from(TEAM_PROFILES_TABLE).select(PROFILE_COLUMNS);
  if (status) q = q.eq('status', status);
  return (await check(q.order('submitted_at', { ascending: false }).limit(200))) as unknown as TeamProfileRow[];
}

/** Approved profiles for the TeamEditor directory (without the signature images). */
export async function listDirectory(deps: Partial<Deps> = {}): Promise<TeamProfileRow[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = (await check(sb.from(TEAM_PROFILES_TABLE).select(DIRECTORY_COLUMNS).eq('status', 'approved').order('name').limit(500))) as unknown as (TeamProfileRow & { roleDetail?: string; availability?: TeamProfileRow['payload']['availability'] })[];
  return rows.map(r => ({ ...r, payload: { roleDetail: r.roleDetail, availability: r.availability, competencies: r.competencies } as TeamProfileRow['payload'] }));
}

/** Pending counts for the badges. */
export async function pendingCounts(deps: Partial<Deps> = {}): Promise<{ applications: number; profiles: number }> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const count = async (table: string) => {
    const res = await check(sb.from(table).select('id', { count: 'exact', head: false }).eq('status', 'pending').limit(1000)) as unknown as { id: string }[] | null;
    return res?.length ?? 0;
  };
  const [applications, profiles] = await Promise.all([count(APPLICATIONS_TABLE), count(TEAM_PROFILES_TABLE)]);
  return { applications, profiles };
}

type Who = { id: string; name: string };

async function update(table: string, id: string, from: string[], patch: Record<string, unknown>, user: Who, deps: Partial<Deps>) {
  const sb = ready({ ...defaultDeps(), ...deps });
  const updated = (await check(sb.from(table).update({ ...patch, reviewed_by: user.id, reviewed_by_name: user.name })
    .eq('id', id).in('status', from).select('id'))) as unknown as { id: string }[] | null;
  if (!updated || updated.length === 0) throw new HomeCareError('Someone else has already decided this one. Refresh the list.', 'decided');
  void logAuditEvent(user.id, 'update', table, id, { newValue: patch });
}

export async function acceptApplication(id: string, link: { patientId: string; enrolmentId: string }, user: Who, deps: Partial<Deps> = {}) {
  await update(APPLICATIONS_TABLE, id, ['pending'], { status: 'accepted', patient_id: link.patientId, enrolment_id: link.enrolmentId, decision_note: null }, user, deps);
}

export async function declineApplication(id: string, reason: string, user: Who, deps: Partial<Deps> = {}) {
  if (!reason.trim()) throw new HomeCareError('Give a reason for declining the application.', 'server');
  await update(APPLICATIONS_TABLE, id, ['pending'], { status: 'declined', decision_note: reason.trim() }, user, deps);
}

export async function markApplicationSpam(id: string, user: Who, deps: Partial<Deps> = {}) {
  await update(APPLICATIONS_TABLE, id, ['pending'], { status: 'spam' }, user, deps);
}

export async function restoreApplication(id: string, user: Who, deps: Partial<Deps> = {}) {
  await update(APPLICATIONS_TABLE, id, ['spam'], { status: 'pending' }, user, deps);
}

export async function approveProfile(id: string, v: { verifiedOn?: string; note?: string }, user: Who, deps: Partial<Deps> = {}) {
  await update(TEAM_PROFILES_TABLE, id, ['pending'], {
    status: 'approved', registration_verified_on: v.verifiedOn || null, verification_note: v.note?.trim() || null, decision_note: null,
  }, user, deps);
}

export async function rejectProfile(id: string, reason: string, user: Who, deps: Partial<Deps> = {}) {
  if (!reason.trim()) throw new HomeCareError('Give a reason for rejecting the profile.', 'server');
  await update(TEAM_PROFILES_TABLE, id, ['pending', 'approved'], { status: 'rejected', decision_note: reason.trim() }, user, deps);
}

export async function markProfileSpam(id: string, user: Who, deps: Partial<Deps> = {}) {
  await update(TEAM_PROFILES_TABLE, id, ['pending'], { status: 'spam' }, user, deps);
}

export async function restoreProfile(id: string, user: Who, deps: Partial<Deps> = {}) {
  await update(TEAM_PROFILES_TABLE, id, ['spam'], { status: 'pending' }, user, deps);
}

/** Record (or correct) the registration check on a pending or approved profile. */
export async function recordVerification(id: string, v: { verifiedOn?: string; note?: string }, user: Who, deps: Partial<Deps> = {}) {
  const sb = ready({ ...defaultDeps(), ...deps });
  await check(sb.from(TEAM_PROFILES_TABLE).update({ registration_verified_on: v.verifiedOn || null, verification_note: v.note?.trim() || null })
    .eq('id', id).in('status', ['pending', 'approved']).select('id'));
  void logAuditEvent(user.id, 'update', TEAM_PROFILES_TABLE, id, { newValue: { verifiedOn: v.verifiedOn } });
}
