/**
 * The surgeon's side of surgery links (anaesthetist / nurses).
 *
 *   createSurgeryShare   insert the link with its frozen snapshot; the raw
 *                        token and PIN are returned once and never stored.
 *   listSurgeryShares / revokeSurgeryShare
 *   listSurgerySubmissions / loadSubmissionPhotos
 *   markDecided          record accept / reject in the cloud. The page applies
 *                        an accepted submission on this device first (step 8
 *                        save, step 2 results, vital-sign rows), so a failure
 *                        to record the decision can be retried without
 *                        applying twice (vital-sign ids derive from the
 *                        submission id).
 *
 * Online-only: links and submissions are cloud rows; nothing is queued.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../../services/supabaseClient';
import { generatePin, generateSalt, generateToken, hashPin, sha256Hex } from '../review-share/shareCrypto';
import { surgeryLink } from './route';
import type { SurgeryLinkPayload, SurgeryShareKind, SurgeryShareSnapshot } from './types';

export const SHARES_TABLE = 'surgery_shares';
export const SUBMISSIONS_TABLE = 'surgery_share_submissions';
export const PHOTOS_TABLE = 'surgery_share_submission_photos';
export const MIGRATION_FILE = 'supabase/migrations/20261211100000_surgery_shares.sql';
export const MAX_SNAPSHOT_BYTES = 500_000;

export const SHARE_COLUMNS = 'id, kind, surgery_id, patient_id, hospital_id, patient_name, procedure_name, created_by, created_by_name, invitee_name, invitee_phone, created_at, expires_at, revoked_at, revoked_reason, access_count, last_accessed_at, pin_failures_total, locked_until, submission_count, last_submitted_at';
export const SUBMISSION_COLUMNS = 'id, share_id, kind, surgery_id, patient_id, reviewer_name, reviewer_phone, reviewer_device, ip, submitted_at, payload, photo_count, status, decided_at, decided_by, decided_by_name, decision_note';

export interface SurgeryShareRow {
  id: string; kind: SurgeryShareKind; surgery_id: string; patient_id: string; hospital_id: string | null;
  patient_name: string | null; procedure_name: string | null; created_by: string; created_by_name: string | null;
  invitee_name: string | null; invitee_phone: string | null; created_at: string; expires_at: string;
  revoked_at: string | null; revoked_reason: string | null; access_count: number; last_accessed_at: string | null;
  pin_failures_total: number; locked_until: string | null; submission_count: number; last_submitted_at: string | null;
}

export interface SurgerySubmissionRow {
  id: string; share_id: string; kind: SurgeryShareKind; surgery_id: string; patient_id: string;
  reviewer_name: string; reviewer_phone: string; reviewer_device: string | null; ip: string | null;
  submitted_at: string; payload: SurgeryLinkPayload; photo_count: number;
  status: 'pending' | 'accepted' | 'rejected'; decided_at: string | null; decided_by: string | null;
  decided_by_name: string | null; decision_note: string | null;
}

export interface SubmissionPhotoRow { id: string; submission_id: string; seq: number; mime: string; data: string; width: number | null; height: number | null; caption: string | null }

type Sb = Pick<SupabaseClient, 'from'>;

export class SurgeryShareError extends Error {
  constructor(message: string, readonly kind: 'offline' | 'not_configured' | 'not_signed_in' | 'not_installed' | 'too_large' | 'decided' | 'server') {
    super(message);
    this.name = 'SurgeryShareError';
  }
}

export const OFFLINE_MESSAGE = 'Surgery links need an internet connection. Connect and try again — nothing was shared.';

export function explainSurgeryShareError(e: unknown): SurgeryShareError {
  if (e instanceof SurgeryShareError) return e;
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = String(err.message ?? e ?? '');
  if (err.code === '42501' || /permission denied|row-level security|JWT|not authorized|401|403/i.test(msg)) {
    return new SurgeryShareError('Your session is not signed in to the cloud. Sign out and sign in again while online, then retry.', 'not_signed_in');
  }
  if (err.code === 'PGRST205' || err.code === '42P01' || err.code === 'PGRST202' || /does not exist|schema cache/i.test(msg)) {
    return new SurgeryShareError(`Surgery links are not set up on the server yet. An administrator must run ${MIGRATION_FILE} in Supabase.`, 'not_installed');
  }
  if (/already been decided/i.test(msg)) return new SurgeryShareError('This submission has already been accepted or rejected.', 'decided');
  if (/Failed to fetch|NetworkError|network|timeout|ECONN/i.test(msg)) return new SurgeryShareError(OFFLINE_MESSAGE, 'offline');
  return new SurgeryShareError(`The server refused: ${msg || 'unknown error'}`, 'server');
}

export interface SurgeryShareDeps { supabase: Sb | null; online: () => boolean; origin: string }
const defaultDeps = (): SurgeryShareDeps => ({
  supabase: defaultSupabase,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  origin: typeof window !== 'undefined' ? window.location.origin : '',
});

function ready(d: SurgeryShareDeps): Sb {
  if (!d.online()) throw new SurgeryShareError(OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new SurgeryShareError('Surgery links need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explainSurgeryShareError(e); }
  if (res.error) throw explainSurgeryShareError(res.error);
  return res.data;
}

export interface CreateSurgeryShareInput {
  kind: SurgeryShareKind;
  surgeryId: string;
  patientId: string;
  hospitalId?: string | null;
  patientName: string;
  procedureName: string;
  inviteeName?: string;
  inviteePhone?: string;
  expiresAt: Date;
  snapshot: SurgeryShareSnapshot;
  sharedBy: { id: string; name: string };
}

export interface CreatedSurgeryShare { shareId: string; link: string; pin: string; expiresAt: Date }

export async function createSurgeryShare(input: CreateSurgeryShareInput, deps: Partial<SurgeryShareDeps> = {}): Promise<CreatedSurgeryShare> {
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  if (new TextEncoder().encode(JSON.stringify(input.snapshot)).length > MAX_SNAPSHOT_BYTES) {
    throw new SurgeryShareError('The link would be too large to send. Remove some consumables or results and try again.', 'too_large');
  }
  const token = generateToken();
  const pin = generatePin();
  const salt = generateSalt();
  const shareId = globalThis.crypto.randomUUID();
  const rows = await check(sb.from(SHARES_TABLE).insert({
    id: shareId,
    kind: input.kind,
    token_hash: await sha256Hex(token),
    pin_hash: await hashPin(salt, pin),
    pin_salt: salt,
    surgery_id: input.surgeryId,
    patient_id: input.patientId,
    hospital_id: input.hospitalId ?? null,
    patient_name: input.patientName,
    procedure_name: input.procedureName,
    created_by: input.sharedBy.id,
    created_by_name: input.sharedBy.name,
    invitee_name: input.inviteeName?.trim() || null,
    invitee_phone: input.inviteePhone?.trim() || null,
    expires_at: input.expiresAt.toISOString(),
    snapshot: input.snapshot,
    snapshot_at: new Date().toISOString(),
  }).select('id, expires_at')) as { id: string; expires_at: string }[] | null;
  const expires = rows?.[0]?.expires_at ? new Date(rows[0].expires_at) : input.expiresAt;
  return { shareId, link: surgeryLink(d.origin, token), pin, expiresAt: expires };
}

export async function listSurgeryShares(surgeryId: string, deps: Partial<SurgeryShareDeps> = {}): Promise<SurgeryShareRow[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  return (await check(sb.from(SHARES_TABLE).select(SHARE_COLUMNS).eq('surgery_id', surgeryId).order('created_at', { ascending: false }))) as SurgeryShareRow[];
}

export async function revokeSurgeryShare(shareId: string, deps: Partial<SurgeryShareDeps> = {}) {
  const sb = ready({ ...defaultDeps(), ...deps });
  await check(sb.from(SHARES_TABLE).update({ revoked_at: new Date().toISOString(), revoked_reason: 'revoked' }).eq('id', shareId));
}

export function surgeryShareState(s: Pick<SurgeryShareRow, 'revoked_at' | 'revoked_reason' | 'expires_at' | 'locked_until'>, now: Date = new Date()): 'active' | 'locked' | 'expired' | 'revoked' | 'replaced' {
  if (s.revoked_at) return s.revoked_reason === 'replaced' ? 'replaced' : 'revoked';
  if (new Date(s.expires_at).getTime() <= now.getTime()) return 'expired';
  if (s.locked_until && new Date(s.locked_until).getTime() > now.getTime()) return 'locked';
  return 'active';
}

export async function listSurgerySubmissions(surgeryId: string, deps: Partial<SurgeryShareDeps> = {}): Promise<SurgerySubmissionRow[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  return (await check(sb.from(SUBMISSIONS_TABLE).select(SUBMISSION_COLUMNS).eq('surgery_id', surgeryId).order('submitted_at', { ascending: false }))) as SurgerySubmissionRow[];
}

export async function loadSubmissionPhotos(submissionId: string, deps: Partial<SurgeryShareDeps> = {}): Promise<SubmissionPhotoRow[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  return (await check(sb.from(PHOTOS_TABLE).select('id, submission_id, seq, mime, data, width, height, caption').eq('submission_id', submissionId).order('seq'))) as SubmissionPhotoRow[];
}

export async function markDecided(submissionId: string, decision: 'accepted' | 'rejected', by: { id: string; name: string }, note?: string, deps: Partial<SurgeryShareDeps> = {}) {
  if (decision === 'rejected' && !note?.trim()) throw new SurgeryShareError('Give a reason for rejecting.', 'server');
  const sb = ready({ ...defaultDeps(), ...deps });
  await check(sb.from(SUBMISSIONS_TABLE).update({
    status: decision, decided_by: by.id, decided_by_name: by.name, decision_note: note?.trim() || null,
  }).eq('id', submissionId).eq('status', 'pending'));
}
