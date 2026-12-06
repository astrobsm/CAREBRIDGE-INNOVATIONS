/**
 * The surgeon's side of consent links.
 *
 *   createConsentShare   insert the link with its frozen snapshot; the raw
 *                        token and PIN are returned once and never stored.
 *   listConsentShares / revokeConsentShare
 *   listConsentSubmissions
 *   markConsentDecided   record countersign / reject in the cloud. The sheet
 *                        files the consent on this device first (signConsent),
 *                        and the record carries the submission id, so a
 *                        failure to record the decision can be retried
 *                        without signing twice.
 *
 * Online-only: links and submissions are cloud rows; nothing is queued.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../../services/supabaseClient';
import { generatePin, generateSalt, generateToken, hashPin, sha256Hex } from '../review-share/shareCrypto';
import { consentLink } from './route';
import type { ConsentLinkPayload, ConsentShareSnapshot } from './types';

export const SHARES_TABLE = 'consent_shares';
export const SUBMISSIONS_TABLE = 'consent_share_submissions';
export const MIGRATION_FILE = 'supabase/migrations/20261212100000_consent_shares.sql';
export const MAX_SNAPSHOT_BYTES = 350_000;

export const SHARE_COLUMNS = 'id, surgery_id, patient_id, hospital_id, patient_name, procedure_name, draft_hash, created_by, created_by_name, invitee_phone, created_at, expires_at, revoked_at, revoked_reason, access_count, last_accessed_at, pin_failures_total, locked_until, submission_count, last_submitted_at';
export const SUBMISSION_COLUMNS = 'id, share_id, surgery_id, patient_id, draft_hash, signed_by, signer_name, signer_phone, signer_device, ip, submitted_at, payload, signature_png, status, decided_at, decided_by, decided_by_name, decision_note, consent_record_id';

export interface ConsentShareRow {
  id: string; surgery_id: string; patient_id: string; hospital_id: string | null;
  patient_name: string | null; procedure_name: string | null; draft_hash: string; created_by: string; created_by_name: string | null;
  invitee_phone: string | null; created_at: string; expires_at: string;
  revoked_at: string | null; revoked_reason: string | null; access_count: number; last_accessed_at: string | null;
  pin_failures_total: number; locked_until: string | null; submission_count: number; last_submitted_at: string | null;
}

/** The payload as stored: the signature is in signature_png, not here. */
export type StoredConsentPayload = Omit<ConsentLinkPayload, 'signature'>;

export interface ConsentSubmissionRow {
  id: string; share_id: string; surgery_id: string; patient_id: string; draft_hash: string;
  signed_by: 'patient' | 'representative'; signer_name: string; signer_phone: string; signer_device: string | null; ip: string | null;
  submitted_at: string; payload: StoredConsentPayload; signature_png: string;
  status: 'pending' | 'accepted' | 'rejected'; decided_at: string | null; decided_by: string | null;
  decided_by_name: string | null; decision_note: string | null; consent_record_id: string | null;
}

type Sb = Pick<SupabaseClient, 'from'>;

export class ConsentShareError extends Error {
  constructor(message: string, readonly kind: 'offline' | 'not_configured' | 'not_signed_in' | 'not_installed' | 'too_large' | 'decided' | 'server') {
    super(message);
    this.name = 'ConsentShareError';
  }
}

export const OFFLINE_MESSAGE = 'Consent links need an internet connection. Connect and try again — nothing was shared.';

export function explainConsentShareError(e: unknown): ConsentShareError {
  if (e instanceof ConsentShareError) return e;
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = String(err.message ?? e ?? '');
  if (err.code === '42501' || /permission denied|row-level security|JWT|not authorized|401|403/i.test(msg)) {
    return new ConsentShareError('Your session is not signed in to the cloud. Sign out and sign in again while online, then retry.', 'not_signed_in');
  }
  if (err.code === 'PGRST205' || err.code === '42P01' || err.code === 'PGRST202' || /does not exist|schema cache/i.test(msg)) {
    return new ConsentShareError(`Consent links are not set up on the server yet. An administrator must run ${MIGRATION_FILE} in Supabase.`, 'not_installed');
  }
  if (/already been decided/i.test(msg)) return new ConsentShareError('This signed consent has already been countersigned or rejected.', 'decided');
  if (/Failed to fetch|NetworkError|network|timeout|ECONN/i.test(msg)) return new ConsentShareError(OFFLINE_MESSAGE, 'offline');
  return new ConsentShareError(`The server refused: ${msg || 'unknown error'}`, 'server');
}

export interface ConsentShareDeps { supabase: Sb | null; online: () => boolean; origin: string }
const defaultDeps = (): ConsentShareDeps => ({
  supabase: defaultSupabase,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  origin: typeof window !== 'undefined' ? window.location.origin : '',
});

function ready(d: ConsentShareDeps): Sb {
  if (!d.online()) throw new ConsentShareError(OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new ConsentShareError('Consent links need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explainConsentShareError(e); }
  if (res.error) throw explainConsentShareError(res.error);
  return res.data;
}

export interface CreateConsentShareInput {
  surgeryId: string;
  patientId: string;
  hospitalId?: string | null;
  patientName: string;
  procedureName: string;
  inviteePhone?: string;
  expiresAt: Date;
  snapshot: ConsentShareSnapshot;
  sharedBy: { id: string; name: string };
}

export interface CreatedConsentShare { shareId: string; link: string; pin: string; expiresAt: Date }

export async function createConsentShare(input: CreateConsentShareInput, deps: Partial<ConsentShareDeps> = {}): Promise<CreatedConsentShare> {
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  if (new TextEncoder().encode(JSON.stringify(input.snapshot)).length > MAX_SNAPSHOT_BYTES) {
    throw new ConsentShareError('The consent is too long to send as a link. Print it for paper signing instead.', 'too_large');
  }
  const token = generateToken();
  const pin = generatePin();
  const salt = generateSalt();
  const shareId = globalThis.crypto.randomUUID();
  const rows = await check(sb.from(SHARES_TABLE).insert({
    id: shareId,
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
    invitee_phone: input.inviteePhone?.trim() || null,
    expires_at: input.expiresAt.toISOString(),
    snapshot: input.snapshot,
    snapshot_at: new Date().toISOString(),
  }).select('id, expires_at')) as { id: string; expires_at: string }[] | null;
  const expires = rows?.[0]?.expires_at ? new Date(rows[0].expires_at) : input.expiresAt;
  return { shareId, link: consentLink(d.origin, token), pin, expiresAt: expires };
}

export async function listConsentShares(surgeryId: string, deps: Partial<ConsentShareDeps> = {}): Promise<ConsentShareRow[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  return (await check(sb.from(SHARES_TABLE).select(SHARE_COLUMNS).eq('surgery_id', surgeryId).order('created_at', { ascending: false }))) as ConsentShareRow[];
}

export async function revokeConsentShare(shareId: string, deps: Partial<ConsentShareDeps> = {}) {
  const sb = ready({ ...defaultDeps(), ...deps });
  await check(sb.from(SHARES_TABLE).update({ revoked_at: new Date().toISOString(), revoked_reason: 'revoked' }).eq('id', shareId));
}

export function consentShareState(s: Pick<ConsentShareRow, 'revoked_at' | 'revoked_reason' | 'expires_at' | 'locked_until' | 'submission_count'>, now: Date = new Date()): 'active' | 'signed' | 'locked' | 'expired' | 'revoked' | 'replaced' {
  if (s.revoked_at) return s.revoked_reason === 'replaced' ? 'replaced' : 'revoked';
  if (new Date(s.expires_at).getTime() <= now.getTime()) return 'expired';
  if (s.submission_count > 0) return 'signed';
  if (s.locked_until && new Date(s.locked_until).getTime() > now.getTime()) return 'locked';
  return 'active';
}

export async function listConsentSubmissions(surgeryId: string, deps: Partial<ConsentShareDeps> = {}): Promise<ConsentSubmissionRow[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  return (await check(sb.from(SUBMISSIONS_TABLE).select(SUBMISSION_COLUMNS).eq('surgery_id', surgeryId).order('submitted_at', { ascending: false }))) as ConsentSubmissionRow[];
}

/** Pending signed consents for an operation (a light count for the consent card); 0 when offline or not set up. */
export async function pendingConsentCount(surgeryId: string, deps: Partial<ConsentShareDeps> = {}): Promise<number> {
  try {
    const sb = ready({ ...defaultDeps(), ...deps });
    const rows = (await check(sb.from(SUBMISSIONS_TABLE).select('id').eq('surgery_id', surgeryId).eq('status', 'pending'))) as { id: string }[] | null;
    return rows?.length ?? 0;
  } catch { return 0; }
}

export async function markConsentDecided(
  submissionId: string, decision: 'accepted' | 'rejected', by: { id: string; name: string },
  extra: { note?: string; consentRecordId?: string } = {}, deps: Partial<ConsentShareDeps> = {},
) {
  if (decision === 'rejected' && !extra.note?.trim()) throw new ConsentShareError('Give a reason for rejecting.', 'server');
  const sb = ready({ ...defaultDeps(), ...deps });
  await check(sb.from(SUBMISSIONS_TABLE).update({
    status: decision, decided_by: by.id, decided_by_name: by.name, decision_note: extra.note?.trim() || null,
    ...(decision === 'accepted' && extra.consentRecordId ? { consent_record_id: extra.consentRecordId } : {}),
  }).eq('id', submissionId).eq('status', 'pending'));
}
