/**
 * The ward's side of the nurse links: make one for a nurse (token and PIN
 * made with Web Crypto, only hashes leave the device; the raw link and PIN
 * are returned once), put admitted patients on it and take them off, list
 * and withdraw links, and read what was charted on them.
 * Cloud-only and online-only (supabase/migrations/20261231120000_ward_nurse_links.sql).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../../services/supabaseClient';
import { logAuditEvent } from '../../services/auditService';
import { generatePin, generateSalt, generateToken, hashPin, sha256Hex } from '../review-share/shareCrypto';
import { nurseLinkUrl } from './route';
import { NURSE_ENTRIES_TABLE, NURSE_LINK_LIMITS, NURSE_LINK_MIGRATION, NURSE_LINK_PATIENTS_TABLE, NURSE_LINKS_TABLE } from './wardNurseTypes';

export class NurseLinkError extends Error {
  constructor(message: string, readonly kind: 'offline' | 'not_configured' | 'not_installed' | 'not_signed_in' | 'server') {
    super(message);
    this.name = 'NurseLinkError';
  }
}

export const NURSE_OFFLINE_MESSAGE = 'Nurse links need an internet connection. Connect and try again; nothing was sent.';

export const NURSE_LINK_COLUMNS = 'id, hospital_id, nurse_user_id, nurse_name, nurse_phone, created_by_name, created_at, expires_at, revoked_at, revoked_reason, access_count, last_accessed_at, locked_until, entry_count, last_entry_at';
const ASSIGNMENT_COLUMNS = 'id, link_id, patient_id, admission_id, added_by_name, added_at, removed_at';
const ENTRY_COLUMNS = 'id, link_id, patient_id, kind, done_at, done_by_name, summary, target_table, target_id, flags, created_at';

export interface NurseLinkRow {
  id: string; hospital_id: string | null; nurse_user_id: string | null; nurse_name: string; nurse_phone: string | null;
  created_by_name: string | null; created_at: string; expires_at: string; revoked_at: string | null; revoked_reason: string | null;
  access_count: number; last_accessed_at: string | null; locked_until: string | null; entry_count: number; last_entry_at: string | null;
}
export interface NurseAssignmentRow { id: string; link_id: string; patient_id: string; admission_id: string; added_by_name: string | null; added_at: string; removed_at: string | null }
export interface NurseEntryRow {
  id: string; link_id: string; patient_id: string; kind: string; done_at: string; done_by_name: string; summary: string | null;
  target_table: string | null; target_id: string | null; flags: string[]; created_at: string;
}

type Sb = Pick<SupabaseClient, 'from'>;
export interface NurseDeps { supabase: Sb | null; online: () => boolean; origin: string; now: () => Date }
const defaults = (): NurseDeps => ({
  supabase: defaultSupabase,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  origin: typeof window !== 'undefined' ? window.location.origin : '',
  now: () => new Date(),
});

function ready(d: NurseDeps): Sb {
  if (!d.online()) throw new NurseLinkError(NURSE_OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new NurseLinkError('Nurse links need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

export function explainNurseError(e: unknown): NurseLinkError {
  if (e instanceof NurseLinkError) return e;
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = String(err.message ?? e ?? '');
  if (/ward_nurse_link_limit/.test(msg)) return new NurseLinkError(`${NURSE_LINK_LIMITS.maxOpenLinks} nurse links are open. Withdraw one first.`, 'server');
  if (/ward_nurse_patient_limit/.test(msg)) return new NurseLinkError(`A nurse link holds at most ${NURSE_LINK_LIMITS.maxPatients} patients.`, 'server');
  if (/ward_nurse_not_admitted/.test(msg)) return new NurseLinkError('Only patients who are admitted now can be put on a nurse link.', 'server');
  if (/ward_nurse_link_closed/.test(msg)) return new NurseLinkError('This nurse link is withdrawn or expired. Make a new one.', 'server');
  if (err.code === '23505' || /duplicate key/i.test(msg)) return new NurseLinkError('That patient is already on this link.', 'server');
  if (err.code === 'PGRST205' || err.code === '42P01' || /does not exist|schema cache/i.test(msg)) {
    return new NurseLinkError(`Nurse links are not set up on the server yet. An administrator must run ${NURSE_LINK_MIGRATION} in Supabase.`, 'not_installed');
  }
  if (err.code === '42501' || /permission denied|row-level security|JWT|not authorized|401|403/i.test(msg)) {
    return new NurseLinkError('Your session is not signed in to the cloud. Sign out and sign in again while online, then retry.', 'not_signed_in');
  }
  if (/Failed to fetch|NetworkError|network|timeout|ECONN/i.test(msg)) return new NurseLinkError(NURSE_OFFLINE_MESSAGE, 'offline');
  return new NurseLinkError(`The server refused: ${msg || 'unknown error'}`, 'server');
}

async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explainNurseError(e); }
  if (res.error) throw explainNurseError(res.error);
  return res.data;
}

export interface CreatedNurseLink { linkId: string; link: string; pin: string; expiresAt: Date }
export interface AdmittedRef { patientId: string; admissionId: string; hospitalId?: string | null }

export const clampDays = (days: number | undefined) =>
  Math.min(NURSE_LINK_LIMITS.maxDays, Math.max(1, Math.round(Number.isFinite(days as number) ? (days as number) : NURSE_LINK_LIMITS.defaultDays)));

/** A link for one nurse, with the patients to start with. A new link for the same nurse replaces the old one. */
export async function createNurseLink(i: {
  nurse: { userId?: string | null; name: string; phone?: string | null }; days?: number; hospitalId?: string | null;
  patients: AdmittedRef[]; sharedBy: { id: string; name: string };
}, deps: Partial<NurseDeps> = {}): Promise<CreatedNurseLink> {
  const d = { ...defaults(), ...deps };
  const sb = ready(d);
  const name = i.nurse.name.trim();
  if (!name) throw new NurseLinkError('Choose the nurse, or write their name.', 'server');
  if (i.patients.length > NURSE_LINK_LIMITS.maxPatients) throw new NurseLinkError(`A nurse link holds at most ${NURSE_LINK_LIMITS.maxPatients} patients.`, 'server');
  const token = generateToken();
  const pin = generatePin();
  const salt = generateSalt();
  const id = globalThis.crypto.randomUUID();
  const now = d.now();
  const days = clampDays(i.days);
  const row = (await check(sb.from(NURSE_LINKS_TABLE).insert({
    id,
    token_hash: await sha256Hex(token),
    pin_hash: await hashPin(salt, pin),
    pin_salt: salt,
    hospital_id: i.hospitalId ?? null,
    nurse_user_id: i.nurse.userId ?? null,
    nurse_name: name,
    nurse_phone: i.nurse.phone?.trim() || null,
    created_by: i.sharedBy.id,
    created_by_name: i.sharedBy.name,
    expires_at: new Date(now.getTime() + days * 86_400_000).toISOString(),
  }).select('id, expires_at').single())) as unknown as { id: string; expires_at: string };
  if (i.patients.length) await assignPatients(id, i.patients, i.sharedBy, deps);
  void logAuditEvent(i.sharedBy.id, 'create', NURSE_LINKS_TABLE, id, { newValue: { nurse: name, patients: i.patients.length, days } });
  return { linkId: id, link: nurseLinkUrl(d.origin, token), pin, expiresAt: new Date(row?.expires_at ?? now.getTime() + days * 86_400_000) };
}

export async function assignPatients(linkId: string, patients: AdmittedRef[], by: { id: string; name: string }, deps: Partial<NurseDeps> = {}): Promise<void> {
  if (!patients.length) return;
  const sb = ready({ ...defaults(), ...deps });
  await check(sb.from(NURSE_LINK_PATIENTS_TABLE).insert(patients.map(p => ({
    id: globalThis.crypto.randomUUID(), link_id: linkId, patient_id: p.patientId, admission_id: p.admissionId, hospital_id: p.hospitalId ?? null,
    added_by: by.id, added_by_name: by.name,
  }))));
}

export async function removeAssignment(assignmentId: string, by: { id: string }, deps: Partial<NurseDeps> = {}): Promise<void> {
  const sb = ready({ ...defaults(), ...deps });
  await check(sb.from(NURSE_LINK_PATIENTS_TABLE).update({ removed_at: new Date().toISOString(), removed_by: by.id }).eq('id', assignmentId));
}

export async function listNurseLinks(deps: Partial<NurseDeps> = {}): Promise<NurseLinkRow[]> {
  const sb = ready({ ...defaults(), ...deps });
  return (await check(sb.from(NURSE_LINKS_TABLE).select(NURSE_LINK_COLUMNS).order('created_at', { ascending: false }).limit(60))) as unknown as NurseLinkRow[];
}

/** The patients currently on the links (not removed). */
export async function listAssignments(linkIds: string[], deps: Partial<NurseDeps> = {}): Promise<NurseAssignmentRow[]> {
  if (!linkIds.length) return [];
  const sb = ready({ ...defaults(), ...deps });
  return (await check(sb.from(NURSE_LINK_PATIENTS_TABLE).select(ASSIGNMENT_COLUMNS).in('link_id', linkIds).is('removed_at', null).limit(1000))) as unknown as NurseAssignmentRow[];
}

export async function revokeNurseLink(id: string, deps: Partial<NurseDeps> = {}): Promise<void> {
  const sb = ready({ ...defaults(), ...deps });
  await check(sb.from(NURSE_LINKS_TABLE).update({ revoked_at: new Date().toISOString(), revoked_reason: 'revoked' }).eq('id', id));
}

/** What was charted on a link, newest first. */
export async function listNurseEntries(linkId: string, deps: Partial<NurseDeps> = {}): Promise<NurseEntryRow[]> {
  const sb = ready({ ...defaults(), ...deps });
  return (await check(sb.from(NURSE_ENTRIES_TABLE).select(ENTRY_COLUMNS).eq('link_id', linkId).order('done_at', { ascending: false }).limit(100))) as unknown as NurseEntryRow[];
}

export const nurseLinkState = (l: Pick<NurseLinkRow, 'revoked_at' | 'revoked_reason' | 'expires_at' | 'locked_until'>, now = new Date()) =>
  l.revoked_at ? (l.revoked_reason === 'replaced' ? 'replaced' : l.revoked_reason === 'pin_failures' ? 'blocked' : 'revoked')
    : Date.parse(l.expires_at) <= now.getTime() ? 'expired'
    : l.locked_until && Date.parse(l.locked_until) > now.getTime() ? 'locked' : 'active';

/** The message to send the nurse with the link (the PIN goes separately, by voice or another message). */
export function nurseLinkMessage(i: { nurseName: string; link: string; expiresAt: Date; practice?: string }): string {
  const until = i.expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
  return [
    `Hello ${i.nurseName}, this is your charting link for the admitted patients assigned to you${i.practice ? ` at ${i.practice}` : ''}:`,
    i.link,
    `Open it on your phone and enter the PIN you were given. Vital signs, fluids, medicines and wound dressings you save go straight into the patient's record under your name. The link is open until ${until}. Do not share it.`,
  ].join('\n');
}
