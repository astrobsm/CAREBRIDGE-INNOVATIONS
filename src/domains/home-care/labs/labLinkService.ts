/**
 * The coordinator's side of the lab links: make one for a lab team member
 * (token and PIN made with Web Crypto, only hashes leave the device; the raw
 * link and PIN are returned once), list and withdraw links, and read what was
 * entered on them. Cloud-only and online-only (home_care_lab_links /
 * home_care_lab_entries, supabase/migrations/20261230100000_home_care_role_links.sql).
 *
 * The snapshot is the minimum the lab person needs to reach the patient and
 * take the samples: the name, the home and access, the lab schedule, who to
 * call. No diagnoses, no HIV. The requests themselves are read live.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../../../services/supabaseClient';
import { logAuditEvent } from '../../../services/auditService';
import { generatePin, generateSalt, generateToken, hashPin, sha256Hex } from '../../review-share/shareCrypto';
import { patientName, type PatientBasics } from '../documents';
import { explainError, HomeCareError, OFFLINE_MESSAGE } from '../homeCareService';
import type { HomeCareEnrolment, HomeCareSettings } from '../types';
import { visitLinkDays } from '../visits/schedule';
import { MAX_VISIT_LINK_DAYS, VISIT_LINK_GRACE_DAYS } from '../visits/visitTypes';
import { homeCareLabLink } from '../visits/route';
import { MAX_OPEN_LAB_LINKS, type LabEntry, type LabLinkSnapshot } from './labLinkTypes';
import { labLinkDocument, labSnapshotOf } from './labLinkDocument';

export { labLinkDocument, labSnapshotOf };

export const LAB_LINKS_TABLE = 'home_care_lab_links';
export const LAB_ENTRIES_TABLE = 'home_care_lab_entries';
export const LAB_LINK_MIGRATION = 'supabase/migrations/20261230100000_home_care_role_links.sql';
const LINK_COLUMNS = 'id, enrolment_id, patient_id, member_key, lab_name, lab_phone, created_by_name, created_at, expires_at, revoked_at, revoked_reason, access_count, last_accessed_at, locked_until, entry_count, last_entry_at';
const ENTRY_COLUMNS = 'id, client_entry_id, request_id, action, done_at, done_by_name, note, results, flags';

export interface LabLinkRow {
  id: string; enrolment_id: string; patient_id: string; member_key: string | null; lab_name: string; lab_phone: string | null;
  created_by_name: string | null; created_at: string; expires_at: string; revoked_at: string | null; revoked_reason: string | null;
  access_count: number; last_accessed_at: string | null; locked_until: string | null; entry_count: number; last_entry_at: string | null;
}

type Sb = Pick<SupabaseClient, 'from'>;
export interface LabLinkDeps { supabase: Sb | null; online: () => boolean; origin: string; now: () => Date }
const defaults = (): LabLinkDeps => ({
  supabase: defaultSupabase,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  origin: typeof window !== 'undefined' ? window.location.origin : '',
  now: () => new Date(),
});

function ready(d: LabLinkDeps): Sb {
  if (!d.online()) throw new HomeCareError(OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new HomeCareError('The lab link needs the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}
function explain(e: unknown): HomeCareError {
  const raw = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e ?? '');
  if (/lab_link_limit/.test(raw)) return new HomeCareError(`This patient already has ${MAX_OPEN_LAB_LINKS} open lab links. Withdraw one first.`, 'server');
  const x = explainError(e);
  return x.kind === 'not_installed' ? new HomeCareError(`The lab link is not set up on the server yet. An administrator must run ${LAB_LINK_MIGRATION} in Supabase.`, 'not_installed') : x;
}
async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explain(e); }
  if (res.error) throw explain(res.error);
  return res.data;
}

export interface CreatedLabLink { linkId: string; link: string; pin: string; expiresAt: Date; snapshot: LabLinkSnapshot }

export async function createLabLink(i: {
  enrolment: HomeCareEnrolment; patient: PatientBasics; settings: HomeCareSettings;
  lab: { name: string; phone?: string; memberKey?: string }; sharedBy: { id: string; name: string };
}, deps: Partial<LabLinkDeps> = {}): Promise<CreatedLabLink> {
  const d = { ...defaults(), ...deps };
  const sb = ready(d);
  if (i.enrolment.status !== 'active') throw new HomeCareError('The lab link is sent once care has started.', 'server');
  const name = i.lab.name.trim();
  if (!name) throw new HomeCareError('Write the name of the lab person this link is for.', 'server');
  const now = d.now();
  const snapshot = labSnapshotOf(labLinkDocument(i.enrolment, i.patient, i.settings), now);
  const token = generateToken();
  const pin = generatePin();
  const salt = generateSalt();
  const id = globalThis.crypto.randomUUID();
  const days = visitLinkDays(i.enrolment, now, VISIT_LINK_GRACE_DAYS, MAX_VISIT_LINK_DAYS);
  const row = (await check(sb.from(LAB_LINKS_TABLE).insert({
    id,
    token_hash: await sha256Hex(token),
    pin_hash: await hashPin(salt, pin),
    pin_salt: salt,
    enrolment_id: i.enrolment.id,
    patient_id: i.enrolment.patientId,
    hospital_id: i.enrolment.hospitalId ?? null,
    member_key: i.lab.memberKey || null,
    lab_name: name,
    lab_phone: i.lab.phone?.trim() || null,
    patient_name: patientName(i.patient),
    created_by: i.sharedBy.id,
    created_by_name: i.sharedBy.name,
    expires_at: new Date(now.getTime() + days * 86_400_000).toISOString(),
    snapshot,
    snapshot_at: snapshot.snapshotAt,
    content_hash: snapshot.contentHash,
  }).select('id, expires_at').single())) as unknown as { id: string; expires_at: string };
  void logAuditEvent(i.sharedBy.id, 'create', LAB_LINKS_TABLE, id, { newValue: { enrolmentId: i.enrolment.id, lab: name } });
  return { linkId: id, link: homeCareLabLink(d.origin, token), pin, expiresAt: new Date(row?.expires_at ?? now.getTime() + days * 86_400_000), snapshot };
}

export async function listLabLinks(enrolmentId: string, deps: Partial<LabLinkDeps> = {}): Promise<LabLinkRow[]> {
  const sb = ready({ ...defaults(), ...deps });
  return (await check(sb.from(LAB_LINKS_TABLE).select(LINK_COLUMNS).eq('enrolment_id', enrolmentId).order('created_at', { ascending: false }).limit(50))) as unknown as LabLinkRow[];
}

export async function revokeLabLink(id: string, deps: Partial<LabLinkDeps> = {}): Promise<void> {
  const sb = ready({ ...defaults(), ...deps });
  await check(sb.from(LAB_LINKS_TABLE).update({ revoked_at: new Date().toISOString(), revoked_reason: 'revoked' }).eq('id', id));
}

/** What was entered on the lab links of an enrolment since a time, newest first. */
export async function fetchLabEntries(enrolmentId: string, sinceIso: string, deps: Partial<LabLinkDeps> = {}): Promise<LabEntry[]> {
  const sb = ready({ ...defaults(), ...deps });
  return (await check(sb.from(LAB_ENTRIES_TABLE).select(ENTRY_COLUMNS).eq('enrolment_id', enrolmentId).gte('done_at', sinceIso).order('done_at', { ascending: false }).limit(200))) as unknown as LabEntry[];
}

export const labLinkState = (l: Pick<LabLinkRow, 'revoked_at' | 'revoked_reason' | 'expires_at' | 'locked_until'>, now = new Date()) =>
  l.revoked_at ? (l.revoked_reason === 'replaced' ? 'replaced' : 'revoked')
    : Date.parse(l.expires_at) <= now.getTime() ? 'expired'
    : l.locked_until && Date.parse(l.locked_until) > now.getTime() ? 'locked' : 'active';
