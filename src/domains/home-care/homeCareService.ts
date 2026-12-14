/**
 * The coordinator's side of home care.
 *
 *  Enrolments  device-first (Dexie homeCareEnrolments) and synced like every
 *              clinical table (cloud home_care_enrolments).
 *  Links       cloud-only, online-only (home_care_shares): built on this
 *              device from the enrolment, frozen with a SHA-256 of what they
 *              show, token and PIN made here with Web Crypto (only hashes
 *              leave the device); the raw link and PIN are returned once.
 *  Responses   home_care_submissions, pending until accepted into the plan
 *              (model.ts) or rejected with a reason.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../../services/supabaseClient';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import { logAuditEvent } from '../../services/auditService';
import { generatePin, generateSalt, generateToken, hashPin, sha256Hex } from '../review-share/shareCrypto';
import { ageProfile } from './ageProfile';
import { agreementVersionFor, documentHash, memberDocument, patientDocument, patientName, patientOptionsSnapshot, snapshotOf, type PatientBasics } from './documents';
import { canSendPlan } from './lifecycle';
import { withDerived, type SubmissionRow } from './model';
import { homeCareLink } from './route';
import type { HomeCareEnrolment, HomeCareSettings, LinkKind, LinkSnapshot, TeamMember } from './types';

export const SHARES_TABLE = 'home_care_shares';
export const SUBMISSIONS_TABLE = 'home_care_submissions';
export const MIGRATION_FILE = 'supabase/migrations/20261205120000_home_care.sql';
export const MAX_SNAPSHOT_BYTES = 500_000;

export const SHARE_COLUMNS = 'id, enrolment_id, patient_id, kind, recipient_key, recipient_name, recipient_phone, created_by_name, created_at, expires_at, revoked_at, revoked_reason, content_hash, access_count, last_accessed_at, pin_failures_total, locked_until, submitted_at, submission_id';
export const SUBMISSION_COLUMNS = 'id, share_id, enrolment_id, patient_id, kind, recipient_key, submitter_name, submitter_phone, content_hash, ip, user_agent, submitted_at, payload, status, decided_at, decided_by_name, decision_note';

export interface ShareRow {
  id: string;
  enrolment_id: string;
  patient_id: string;
  kind: LinkKind;
  recipient_key: string;
  recipient_name: string | null;
  recipient_phone: string | null;
  created_by_name: string | null;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
  content_hash: string;
  access_count: number;
  last_accessed_at: string | null;
  pin_failures_total: number;
  locked_until: string | null;
  submitted_at: string | null;
  submission_id: string | null;
}

type Sb = Pick<SupabaseClient, 'from'>;

export class HomeCareError extends Error {
  constructor(message: string, readonly kind: 'offline' | 'not_configured' | 'not_signed_in' | 'not_installed' | 'too_large' | 'not_found' | 'decided' | 'server') {
    super(message);
    this.name = 'HomeCareError';
  }
}

export const OFFLINE_MESSAGE = 'Home-care links need an internet connection. Connect and try again — nothing was sent.';

export function explainError(e: unknown): HomeCareError {
  if (e instanceof HomeCareError) return e;
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = String(err.message ?? e ?? '');
  if (err.code === '42501' || /permission denied|row-level security|JWT|not authorized|401|403/i.test(msg)) {
    return new HomeCareError('Your session is not signed in to the cloud. Sign out and sign in again while online, then retry.', 'not_signed_in');
  }
  if (err.code === 'PGRST205' || err.code === '42P01' || err.code === 'PGRST202' || /does not exist|schema cache/i.test(msg)) {
    return new HomeCareError(`Home care is not set up on the server yet. An administrator must run ${MIGRATION_FILE} in Supabase.`, 'not_installed');
  }
  if (/already been decided/i.test(msg)) return new HomeCareError('This response has already been accepted or rejected.', 'decided');
  if (/Failed to fetch|NetworkError|network|timeout|ECONN/i.test(msg)) return new HomeCareError(OFFLINE_MESSAGE, 'offline');
  return new HomeCareError(`The server refused: ${msg || 'unknown error'}`, 'server');
}

export interface Deps {
  supabase: Sb | null;
  online: () => boolean;
  origin: string;
  now: () => Date;
}

export const defaultDeps = (): Deps => ({
  supabase: defaultSupabase,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  origin: typeof window !== 'undefined' ? window.location.origin : '',
  now: () => new Date(),
});

export function ready(d: Deps): Sb {
  if (!d.online()) throw new HomeCareError(OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new HomeCareError('Home-care links need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

export async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explainError(e); }
  if (res.error) throw explainError(res.error);
  return res.data;
}

// ── Enrolments (device + sync) ─────────────────────────────────────────────

export async function saveEnrolment(e: HomeCareEnrolment, actor?: { id: string; name?: string }, now: Date = new Date()): Promise<HomeCareEnrolment> {
  const next = withDerived(e, now, actor);
  await db.homeCareEnrolments.put(next);
  await syncRecord('homeCareEnrolments', next as unknown as Record<string, unknown>);
  return next;
}

export const getEnrolment = (id: string) => db.homeCareEnrolments.get(id);

export async function patientBasics(patientId: string): Promise<PatientBasics | null> {
  const p = await db.patients.get(patientId);
  if (!p) return null;
  return {
    firstName: p.firstName, lastName: p.lastName, middleName: p.middleName, hospitalNumber: p.hospitalNumber,
    dateOfBirth: p.dateOfBirth, gender: p.gender, allergies: p.allergies,
  };
}

/**
 * The SHA-256 of the patient document as the plan stands now (to see whether a
 * signature still covers it), on the agreement version it was signed on.
 */
export function currentPatientHash(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings, now: Date = new Date()): string {
  return documentHash(patientDocument(e, p, s, now, agreementVersionFor(e)));
}

// ── Links ──────────────────────────────────────────────────────────────────

export interface CreateLinkInput {
  enrolment: HomeCareEnrolment;
  kind: LinkKind;
  member?: TeamMember;
  patient: PatientBasics;
  settings: HomeCareSettings;
  recipientName?: string;
  recipientPhone?: string;
  expiresInDays: number;
  sharedBy: { id: string; name: string };
}

export interface CreatedLink {
  shareId: string;
  link: string;
  pin: string;
  expiresAt: Date;
  snapshot: LinkSnapshot;
}

/** The snapshot a link will carry (pure apart from the clock). */
export function buildSnapshot(i: Pick<CreateLinkInput, 'enrolment' | 'kind' | 'member' | 'patient' | 'settings'>, now: Date): LinkSnapshot {
  if (i.kind === 'member') {
    if (!i.member) throw new HomeCareError('Choose the team member to send the link to.', 'not_found');
    return snapshotOf(memberDocument(i.enrolment, i.member, i.patient, i.settings, now), now);
  }
  // Plan options: one document per plan; the family chooses and signs one.
  if (i.enrolment.fees?.planOptions) return patientOptionsSnapshot(i.enrolment, i.patient, i.settings, now);
  return snapshotOf(patientDocument(i.enrolment, i.patient, i.settings, now), now);
}

export async function createLink(i: CreateLinkInput, deps: Partial<Deps> = {}): Promise<CreatedLink> {
  // The plan and its fees go to the patient only after the needs assessment.
  if (i.kind === 'patient') {
    const gate = canSendPlan(i.enrolment);
    if (!gate.ok) throw new HomeCareError(gate.reason ?? 'Complete the needs assessment first.', 'server');
  }
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  const now = d.now();
  const snapshot = buildSnapshot(i, now);
  if (new TextEncoder().encode(JSON.stringify(snapshot)).length > MAX_SNAPSHOT_BYTES) {
    throw new HomeCareError('The plan is too long to send as a link. Shorten the longest notes and try again.', 'too_large');
  }
  const token = generateToken();
  const pin = generatePin();
  const salt = generateSalt();
  const shareId = globalThis.crypto.randomUUID();
  const days = Math.max(1, Math.min(30, Math.round(i.expiresInDays || 14)));
  const row = (await check(sb.from(SHARES_TABLE).insert({
    id: shareId,
    token_hash: await sha256Hex(token),
    pin_hash: await hashPin(salt, pin),
    pin_salt: salt,
    enrolment_id: i.enrolment.id,
    patient_id: i.enrolment.patientId,
    hospital_id: i.enrolment.hospitalId ?? null,
    kind: i.kind,
    recipient_key: i.kind === 'patient' ? 'patient' : i.member!.id,
    recipient_name: i.recipientName?.trim() || (i.kind === 'member' ? i.member?.name : null) || null,
    recipient_phone: i.recipientPhone?.trim() || (i.kind === 'member' ? i.member?.phone : null) || null,
    patient_name: patientName(i.patient),
    created_by: i.sharedBy.id,
    created_by_name: i.sharedBy.name,
    expires_at: new Date(now.getTime() + days * 86_400_000).toISOString(),
    snapshot,
    snapshot_at: snapshot.snapshotAt,
    content_hash: snapshot.contentHash,
  }).select('id, expires_at').single())) as unknown as { id: string; expires_at: string };
  void logAuditEvent(i.sharedBy.id, 'create', SHARES_TABLE, shareId, { newValue: { enrolmentId: i.enrolment.id, kind: i.kind, recipient: i.member?.name ?? 'patient' } });
  return { shareId, link: homeCareLink(d.origin, token), pin, expiresAt: new Date(row?.expires_at ?? now.getTime() + days * 86_400_000), snapshot };
}

export async function listLinks(enrolmentId: string, deps: Partial<Deps> = {}): Promise<ShareRow[]> {
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  return (await check(sb.from(SHARES_TABLE).select(SHARE_COLUMNS).eq('enrolment_id', enrolmentId).order('created_at', { ascending: false }).limit(100))) as unknown as ShareRow[];
}

export async function revokeLink(shareId: string, deps: Partial<Deps> = {}) {
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  await check(sb.from(SHARES_TABLE).update({ revoked_at: d.now().toISOString(), revoked_reason: 'revoked' }).eq('id', shareId));
}

export function linkState(s: Pick<ShareRow, 'revoked_at' | 'revoked_reason' | 'expires_at' | 'locked_until' | 'submitted_at'>, now: Date = new Date()): 'active' | 'locked' | 'answered' | 'expired' | 'revoked' | 'replaced' {
  if (s.submitted_at) return 'answered';
  if (s.revoked_at) return s.revoked_reason === 'replaced' ? 'replaced' : 'revoked';
  if (new Date(s.expires_at).getTime() <= now.getTime()) return 'expired';
  if (s.locked_until && new Date(s.locked_until).getTime() > now.getTime()) return 'locked';
  return 'active';
}

// ── Responses ──────────────────────────────────────────────────────────────

export async function listSubmissions(q: { enrolmentId?: string; status?: SubmissionRow['status'] }, deps: Partial<Deps> = {}): Promise<SubmissionRow[]> {
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  let query = sb.from(SUBMISSIONS_TABLE).select(SUBMISSION_COLUMNS);
  if (q.enrolmentId) query = query.eq('enrolment_id', q.enrolmentId);
  if (q.status) query = query.eq('status', q.status);
  return (await check(query.order('submitted_at', { ascending: false }).limit(200))) as unknown as SubmissionRow[];
}

export async function decideSubmission(id: string, decision: 'accepted' | 'rejected', user: { id: string; name: string }, note?: string, deps: Partial<Deps> = {}) {
  if (decision === 'rejected' && !note?.trim()) throw new HomeCareError('Give a reason for rejecting the response.', 'server');
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  const updated = (await check(sb.from(SUBMISSIONS_TABLE).update({
    status: decision, decided_by: user.id, decided_by_name: user.name, decision_note: note?.trim() || null,
  }).eq('id', id).eq('status', 'pending').select('id'))) as unknown as { id: string }[] | null;
  if (!updated || updated.length === 0) throw new HomeCareError('This response has already been accepted or rejected.', 'decided');
  void logAuditEvent(user.id, 'update', SUBMISSIONS_TABLE, id, { newValue: { status: decision } });
}

/** Age profile of a patient for the UI. */
export const profileOf = (p: PatientBasics | null, now: Date = new Date()) => ageProfile(p?.dateOfBirth, now);
