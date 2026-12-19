/**
 * The coordinator's side of the family link: make one (token and PIN made
 * with Web Crypto, only hashes leave the device; the raw link and PIN are
 * returned once), list and withdraw links, and read the family's ticks.
 * Cloud-only and online-only (home_care_family_links / home_care_family_ticks,
 * supabase/migrations/20261229100000_home_care_family_link.sql).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../../../services/supabaseClient';
import { logAuditEvent } from '../../../services/auditService';
import { generatePin, generateSalt, generateToken, hashPin, sha256Hex } from '../../review-share/shareCrypto';
import { explainError, HomeCareError, OFFLINE_MESSAGE } from '../homeCareService';
import { patientName, type PatientBasics } from '../documents';
import type { HomeCareEnrolment, HomeCareSettings } from '../types';
import { visitLinkDays } from '../visits/schedule';
import { MAX_VISIT_LINK_DAYS, VISIT_LINK_GRACE_DAYS } from '../visits/visitTypes';
import { homeCareFamilyLink } from '../visits/route';
import { familyDocument, familySnapshotOf } from './familyDocument';
import type { FamilyLinkSnapshot, FamilyTick } from './familyTypes';
export { samePerson } from './familyLogic';

export const FAMILY_LINKS_TABLE = 'home_care_family_links';
export const FAMILY_TICKS_TABLE = 'home_care_family_ticks';
export const FAMILY_MIGRATION = 'supabase/migrations/20261229100000_home_care_family_link.sql';
/** Each caregiver has their own link (20261230100000_home_care_role_links.sql): a new one replaces only the same person's. */
export const MAX_OPEN_FAMILY_LINKS = 10;

export const FAMILY_LINK_COLUMNS = 'id, enrolment_id, patient_id, family_name, family_phone, created_by_name, created_at, expires_at, revoked_at, revoked_reason, access_count, last_accessed_at, locked_until, tick_count, last_tick_at';
const TICK_COLUMNS = 'id, client_tick_id, task_id, task_kind, task_title, done_at, done_by_name, details, note, flags';

export interface FamilyLinkRow {
  id: string; enrolment_id: string; patient_id: string; family_name: string | null; family_phone: string | null;
  created_by_name: string | null; created_at: string; expires_at: string; revoked_at: string | null; revoked_reason: string | null;
  access_count: number; last_accessed_at: string | null; locked_until: string | null; tick_count: number; last_tick_at: string | null;
}

type Sb = Pick<SupabaseClient, 'from'>;
export interface FamilyDeps { supabase: Sb | null; online: () => boolean; origin: string; now: () => Date }
const defaults = (): FamilyDeps => ({
  supabase: defaultSupabase,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  origin: typeof window !== 'undefined' ? window.location.origin : '',
  now: () => new Date(),
});

function ready(d: FamilyDeps): Sb {
  if (!d.online()) throw new HomeCareError(OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new HomeCareError('The family link needs the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}
function explain(e: unknown): HomeCareError {
  const raw = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e ?? '');
  if (/family_link_limit/.test(raw)) return new HomeCareError(`This patient already has ${MAX_OPEN_FAMILY_LINKS} open caregiver links. Withdraw one first.`, 'server');
  const x = explainError(e);
  return x.kind === 'not_installed' ? new HomeCareError(`The family link is not set up on the server yet. An administrator must run ${FAMILY_MIGRATION} in Supabase.`, 'not_installed') : x;
}
async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explain(e); }
  if (res.error) throw explain(res.error);
  return res.data;
}

export interface CreatedFamilyLink { linkId: string; link: string; pin: string; expiresAt: Date; snapshot: FamilyLinkSnapshot }

export async function createFamilyLink(i: {
  enrolment: HomeCareEnrolment; patient: PatientBasics; settings: HomeCareSettings; family: { name?: string; phone?: string }; sharedBy: { id: string; name: string };
}, deps: Partial<FamilyDeps> = {}): Promise<CreatedFamilyLink> {
  const d = { ...defaults(), ...deps };
  const sb = ready(d);
  if (i.enrolment.status !== 'active') throw new HomeCareError('The family link is sent once care has started.', 'server');
  const now = d.now();
  const snapshot = familySnapshotOf(familyDocument(i.enrolment, i.patient, i.settings, now), now);
  if (!snapshot.document.tasks.length) throw new HomeCareError('No care task is given to the family in the plan.', 'server');
  if (!i.family.name?.trim()) throw new HomeCareError('Write the name of the person this link is for (each caregiver has their own link).', 'server');
  const token = generateToken();
  const pin = generatePin();
  const salt = generateSalt();
  const id = globalThis.crypto.randomUUID();
  const days = visitLinkDays(i.enrolment, now, VISIT_LINK_GRACE_DAYS, MAX_VISIT_LINK_DAYS);
  const row = (await check(sb.from(FAMILY_LINKS_TABLE).insert({
    id,
    token_hash: await sha256Hex(token),
    pin_hash: await hashPin(salt, pin),
    pin_salt: salt,
    enrolment_id: i.enrolment.id,
    patient_id: i.enrolment.patientId,
    hospital_id: i.enrolment.hospitalId ?? null,
    family_name: i.family.name?.trim() || null,
    family_phone: i.family.phone?.trim() || null,
    patient_name: patientName(i.patient),
    created_by: i.sharedBy.id,
    created_by_name: i.sharedBy.name,
    expires_at: new Date(now.getTime() + days * 86_400_000).toISOString(),
    snapshot,
    snapshot_at: snapshot.snapshotAt,
    content_hash: snapshot.contentHash,
  }).select('id, expires_at').single())) as unknown as { id: string; expires_at: string };
  void logAuditEvent(i.sharedBy.id, 'create', FAMILY_LINKS_TABLE, id, { newValue: { enrolmentId: i.enrolment.id, family: i.family.name } });
  return { linkId: id, link: homeCareFamilyLink(d.origin, token), pin, expiresAt: new Date(row?.expires_at ?? now.getTime() + days * 86_400_000), snapshot };
}

export async function listFamilyLinks(enrolmentId: string, deps: Partial<FamilyDeps> = {}): Promise<FamilyLinkRow[]> {
  const sb = ready({ ...defaults(), ...deps });
  return (await check(sb.from(FAMILY_LINKS_TABLE).select(FAMILY_LINK_COLUMNS).eq('enrolment_id', enrolmentId).order('created_at', { ascending: false }).limit(50))) as unknown as FamilyLinkRow[];
}

export async function revokeFamilyLink(id: string, deps: Partial<FamilyDeps> = {}): Promise<void> {
  const sb = ready({ ...defaults(), ...deps });
  await check(sb.from(FAMILY_LINKS_TABLE).update({ revoked_at: new Date().toISOString(), revoked_reason: 'revoked' }).eq('id', id));
}

/** The family's ticks on an enrolment since a time, newest first. */
export async function fetchFamilyTicks(enrolmentId: string, sinceIso: string, deps: Partial<FamilyDeps> = {}): Promise<FamilyTick[]> {
  const sb = ready({ ...defaults(), ...deps });
  return (await check(sb.from(FAMILY_TICKS_TABLE).select(TICK_COLUMNS).eq('enrolment_id', enrolmentId).gte('done_at', sinceIso).order('done_at', { ascending: false }).limit(500))) as unknown as FamilyTick[];
}

export const familyLinkState = (l: Pick<FamilyLinkRow, 'revoked_at' | 'revoked_reason' | 'expires_at' | 'locked_until'>, now = new Date()) =>
  l.revoked_at ? (l.revoked_reason === 'replaced' ? 'replaced' : 'revoked')
    : Date.parse(l.expires_at) <= now.getTime() ? 'expired'
    : l.locked_until && Date.parse(l.locked_until) > now.getTime() ? 'locked' : 'active';
