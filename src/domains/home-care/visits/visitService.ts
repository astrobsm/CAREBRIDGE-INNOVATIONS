/**
 * The coordinator's side of visits.
 *
 *  Visit links   cloud-only, online-only (home_care_visit_links): the snapshot
 *                built here (visitDocument.ts), token and PIN made with Web
 *                Crypto (only hashes leave the device); the raw link and PIN
 *                are returned once. One live link per member per enrolment.
 *  Visits        written only by the anonymous RPC; read here and cached on
 *                the device (Dexie homeCareVisits) so the duty board still
 *                shows the last known visits without signal. Staff may only
 *                review them (reviewed / queried with a note).
 *  Duty events   chases and commendations: device first (Dexie
 *                homeCareDutyEvents) and synced (home_care_duty_events).
 *  Photos        written only by the anonymous photo RPC; the list (without
 *                the images) is fetched with the visits and cached (Dexie
 *                homeCareVisitPhotos); an image is fetched when first shown.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../../../services/supabaseClient';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { logAuditEvent } from '../../../services/auditService';
import { generatePin, generateSalt, generateToken, hashPin, sha256Hex } from '../../review-share/shareCrypto';
import { explainError, HomeCareError, OFFLINE_MESSAGE } from '../homeCareService';
import { patientName, type PatientBasics } from '../documents';
import { TEAM_ROLE_LABEL, type HomeCareEnrolment, type HomeCareSettings, type TeamMember } from '../types';
import { homeCareVisitLink } from './route';
import { visitLinkDays } from './schedule';
import { visitDocument, visitSnapshotOf } from './visitDocument';
import {
  MAX_VISIT_LINK_DAYS, VISIT_LINK_GRACE_DAYS, type HomeCareDutyEvent, type HomeCareVisit, type HomeCareVisitPhoto, type VisitFlag, type VisitLinkSnapshot,
} from './visitTypes';

export const VISIT_LINKS_TABLE = 'home_care_visit_links';
export const VISITS_TABLE = 'home_care_visits';
export const VISITS_MIGRATION = 'supabase/migrations/20261206140000_home_care_visits.sql';
export const PHOTOS_TABLE = 'home_care_visit_photos';
/** Everything but the image itself (data), so the list stays small. */
export const PHOTO_META_COLUMNS = 'id, visit_id, client_photo_id, enrolment_id, patient_id, member_key, member_name, kind, caption, mime, bytes, width, height, taken_at, created_at, updated_at';

export const VISIT_LINK_COLUMNS = 'id, enrolment_id, patient_id, member_key, member_name, member_phone, member_role, created_by_name, created_at, expires_at, revoked_at, revoked_reason, access_count, last_accessed_at, locked_until, visit_count, last_visit_at';
const VISIT_COLUMNS = 'id, client_visit_id, link_id, enrolment_id, patient_id, hospital_id, member_key, member_name, member_role, status, arrive, leave, duration_minutes, planned_minutes, device_submitted_at, submitted_at, clock_skew_seconds, services, vitals, wound, medicines, red_flags, urgent, notes, handover, confirmed_by_name, confirmed_by_relationship, signature, flags, review_note, reviewed_by_name, reviewed_at, created_at, updated_at';

export interface VisitLinkRow {
  id: string; enrolment_id: string; patient_id: string; member_key: string; member_name: string | null; member_phone: string | null;
  member_role: string | null; created_by_name: string | null; created_at: string; expires_at: string; revoked_at: string | null;
  revoked_reason: string | null; access_count: number; last_accessed_at: string | null; locked_until: string | null;
  visit_count: number; last_visit_at: string | null;
}

type Sb = Pick<SupabaseClient, 'from'>;
export interface VisitDeps { supabase: Sb | null; online: () => boolean; origin: string; now: () => Date }

const defaults = (): VisitDeps => ({
  supabase: defaultSupabase,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  origin: typeof window !== 'undefined' ? window.location.origin : '',
  now: () => new Date(),
});

function ready(d: VisitDeps): Sb {
  if (!d.online()) throw new HomeCareError(OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new HomeCareError('Visit links need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

function explain(e: unknown): HomeCareError {
  const x = explainError(e);
  return x.kind === 'not_installed' ? new HomeCareError(`Visit tracking is not set up on the server yet. An administrator must run ${VISITS_MIGRATION} in Supabase.`, 'not_installed') : x;
}

async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explain(e); }
  if (res.error) throw explain(res.error);
  return res.data;
}

// ── Visit links ────────────────────────────────────────────────────────────

export interface CreatedVisitLink { linkId: string; link: string; pin: string; expiresAt: Date; snapshot: VisitLinkSnapshot }

export function buildVisitSnapshot(e: HomeCareEnrolment, m: TeamMember, p: PatientBasics, s: HomeCareSettings, now: Date): VisitLinkSnapshot {
  return visitSnapshotOf(visitDocument(e, m, p, s, now), now);
}

export async function createVisitLink(i: {
  enrolment: HomeCareEnrolment; member: TeamMember; patient: PatientBasics; settings: HomeCareSettings; sharedBy: { id: string; name: string };
}, deps: Partial<VisitDeps> = {}): Promise<CreatedVisitLink> {
  const d = { ...defaults(), ...deps };
  const sb = ready(d);
  if (i.enrolment.status !== 'active') throw new HomeCareError('Visit links are sent once care has started.', 'server');
  const now = d.now();
  const snapshot = buildVisitSnapshot(i.enrolment, i.member, i.patient, i.settings, now);
  const token = generateToken();
  const pin = generatePin();
  const salt = generateSalt();
  const id = globalThis.crypto.randomUUID();
  const days = visitLinkDays(i.enrolment, now, VISIT_LINK_GRACE_DAYS, MAX_VISIT_LINK_DAYS);
  const row = (await check(sb.from(VISIT_LINKS_TABLE).insert({
    id,
    token_hash: await sha256Hex(token),
    pin_hash: await hashPin(salt, pin),
    pin_salt: salt,
    enrolment_id: i.enrolment.id,
    patient_id: i.enrolment.patientId,
    hospital_id: i.enrolment.hospitalId ?? null,
    member_key: i.member.id,
    member_name: i.member.name || null,
    member_phone: i.member.phone || null,
    member_role: TEAM_ROLE_LABEL[i.member.role],
    patient_name: patientName(i.patient),
    created_by: i.sharedBy.id,
    created_by_name: i.sharedBy.name,
    expires_at: new Date(now.getTime() + days * 86_400_000).toISOString(),
    snapshot,
    snapshot_at: snapshot.snapshotAt,
    content_hash: snapshot.contentHash,
  }).select('id, expires_at').single())) as unknown as { id: string; expires_at: string };
  void logAuditEvent(i.sharedBy.id, 'create', VISIT_LINKS_TABLE, id, { newValue: { enrolmentId: i.enrolment.id, member: i.member.name } });
  return { linkId: id, link: homeCareVisitLink(d.origin, token), pin, expiresAt: new Date(row?.expires_at ?? now.getTime() + days * 86_400_000), snapshot };
}

export async function listVisitLinks(enrolmentId: string, deps: Partial<VisitDeps> = {}): Promise<VisitLinkRow[]> {
  const sb = ready({ ...defaults(), ...deps });
  return (await check(sb.from(VISIT_LINKS_TABLE).select(VISIT_LINK_COLUMNS).eq('enrolment_id', enrolmentId).order('created_at', { ascending: false }).limit(100))) as unknown as VisitLinkRow[];
}

export async function revokeVisitLink(id: string, deps: Partial<VisitDeps> = {}) {
  const d = { ...defaults(), ...deps };
  await check(ready(d).from(VISIT_LINKS_TABLE).update({ revoked_at: d.now().toISOString(), revoked_reason: 'revoked' }).eq('id', id));
}

export function visitLinkState(l: Pick<VisitLinkRow, 'revoked_at' | 'revoked_reason' | 'expires_at' | 'locked_until'>, now = new Date()): 'active' | 'locked' | 'expired' | 'revoked' | 'replaced' {
  if (l.revoked_at) return l.revoked_reason === 'replaced' ? 'replaced' : 'revoked';
  if (Date.parse(l.expires_at) <= now.getTime()) return 'expired';
  if (l.locked_until && Date.parse(l.locked_until) > now.getTime()) return 'locked';
  return 'active';
}

// ── Visits ─────────────────────────────────────────────────────────────────

/** A cloud row as the app's record. */
export function visitFromRow(r: Record<string, unknown>): HomeCareVisit {
  const g = <T,>(k: string) => (r[k] ?? null) as T;
  return {
    id: String(r.id), clientVisitId: String(r.client_visit_id ?? ''), linkId: String(r.link_id ?? ''),
    enrolmentId: String(r.enrolment_id), patientId: String(r.patient_id), hospitalId: g('hospital_id'),
    memberKey: String(r.member_key), memberName: g('member_name'), memberRole: g('member_role'),
    status: (r.status as HomeCareVisit['status']) ?? 'submitted',
    arrive: (r.arrive as HomeCareVisit['arrive']) ?? {}, leave: g('leave'),
    durationMinutes: g('duration_minutes'), plannedMinutes: g('planned_minutes'),
    deviceSubmittedAt: g('device_submitted_at'), submittedAt: g('submitted_at'), clockSkewSeconds: g('clock_skew_seconds'),
    services: g('services'), vitals: g('vitals'), wound: g('wound'), medicines: g('medicines'), redFlags: g('red_flags'),
    urgent: r.urgent === true, notes: g('notes'), handover: g('handover'),
    confirmedByName: g('confirmed_by_name'), confirmedByRelationship: g('confirmed_by_relationship'), signature: g('signature'),
    flags: (Array.isArray(r.flags) ? r.flags : []) as VisitFlag[],
    reviewNote: g('review_note'), reviewedByName: g('reviewed_by_name'), reviewedAt: g('reviewed_at'),
    createdAt: String(r.created_at), updatedAt: String(r.updated_at ?? r.created_at),
  };
}

export const VISITS_REFRESHED_KEY = 'astrohealth.homeCare.visitsRefreshedAt';

/** Fetch recent visits (default: the last 70 days) into the device cache. */
export async function refreshVisits(q: { enrolmentId?: string; sinceDays?: number } = {}, deps: Partial<VisitDeps> = {}): Promise<number> {
  const d = { ...defaults(), ...deps };
  const sb = ready(d);
  const since = new Date(d.now().getTime() - (q.sinceDays ?? 70) * 86_400_000).toISOString();
  let query = sb.from(VISITS_TABLE).select(VISIT_COLUMNS).gte('created_at', since);
  if (q.enrolmentId) query = query.eq('enrolment_id', q.enrolmentId);
  const rows = (await check(query.order('created_at', { ascending: false }).limit(1000))) as unknown as Record<string, unknown>[];
  const visits = (rows ?? []).map(visitFromRow);
  if (visits.length) await db.homeCareVisits.bulkPut(visits);
  // The photos' list with the visits (best effort: the table may not be installed yet).
  await refreshVisitPhotos({ enrolmentId: q.enrolmentId, sinceDays: q.sinceDays }, d).catch(() => 0);
  try { localStorage.setItem(VISITS_REFRESHED_KEY, d.now().toISOString()); } catch { /* ignore */ }
  return visits.length;
}

// ── Photos ─────────────────────────────────────────────────────────────────

export function photoFromRow(r: Record<string, unknown>): HomeCareVisitPhoto {
  const n = (v: unknown) => (typeof v === 'number' ? v : v == null ? null : Number(v));
  return {
    id: String(r.id), visitId: String(r.visit_id), clientPhotoId: String(r.client_photo_id ?? ''), enrolmentId: String(r.enrolment_id),
    patientId: String(r.patient_id), memberKey: String(r.member_key ?? ''), memberName: (r.member_name as string | null) ?? null,
    kind: String(r.kind ?? 'other'), caption: (r.caption as string | null) ?? null, mime: String(r.mime ?? 'image/jpeg'),
    ...(typeof r.data === 'string' ? { data: r.data } : {}),
    bytes: n(r.bytes) ?? 0, width: n(r.width), height: n(r.height), takenAt: (r.taken_at as string | null) ?? null,
    createdAt: String(r.created_at), updatedAt: String(r.updated_at ?? r.created_at),
  };
}

/** Fetch the photos' list (no images) into the device cache, keeping images already fetched. */
export async function refreshVisitPhotos(q: { enrolmentId?: string; sinceDays?: number } = {}, deps: Partial<VisitDeps> = {}): Promise<number> {
  const d = { ...defaults(), ...deps };
  const sb = ready(d);
  const since = new Date(d.now().getTime() - (q.sinceDays ?? 70) * 86_400_000).toISOString();
  let query = sb.from(PHOTOS_TABLE).select(PHOTO_META_COLUMNS).gte('created_at', since);
  if (q.enrolmentId) query = query.eq('enrolment_id', q.enrolmentId);
  const rows = (await check(query.order('created_at', { ascending: false }).limit(2000))) as unknown as Record<string, unknown>[];
  const photos = (rows ?? []).map(photoFromRow);
  if (!photos.length) return 0;
  const have = await db.homeCareVisitPhotos.bulkGet(photos.map(p => p.id));
  await db.homeCareVisitPhotos.bulkPut(photos.map((p, i) => (have[i]?.data ? { ...p, data: have[i]!.data } : p)));
  return photos.length;
}

/** Fetch the images of these photos that this device does not have yet. Returns how many arrived. */
export async function loadPhotoImages(ids: string[], deps: Partial<VisitDeps> = {}): Promise<number> {
  const have = await db.homeCareVisitPhotos.bulkGet(ids);
  const need = ids.filter((_, i) => !have[i]?.data);
  if (!need.length) return 0;
  const sb = ready({ ...defaults(), ...deps });
  const rows = (await check(sb.from(PHOTOS_TABLE).select(`${PHOTO_META_COLUMNS}, data`).in('id', need))) as unknown as Record<string, unknown>[];
  const photos = (rows ?? []).map(photoFromRow);
  if (photos.length) await db.homeCareVisitPhotos.bulkPut(photos);
  return photos.length;
}

export const visitsRefreshedAt = (): string | null => { try { return localStorage.getItem(VISITS_REFRESHED_KEY); } catch { return null; } };

/** Mark a visit reviewed, or query it (a note for the member, shown on their link). */
export async function reviewVisit(id: string, status: 'reviewed' | 'queried', note: string, user: { id: string; name: string }, deps: Partial<VisitDeps> = {}): Promise<HomeCareVisit> {
  if (status === 'queried' && !note.trim()) throw new HomeCareError('Write the query for the team member.', 'server');
  const sb = ready({ ...defaults(), ...deps });
  const rows = (await check(sb.from(VISITS_TABLE).update({ status, review_note: note.trim() || null, reviewed_by_name: user.name })
    .eq('id', id).select(VISIT_COLUMNS))) as unknown as Record<string, unknown>[];
  if (!rows?.length) throw new HomeCareError('The visit was not found on the server.', 'not_found');
  const v = visitFromRow(rows[0]);
  await db.homeCareVisits.put(v);
  void logAuditEvent(user.id, 'update', VISITS_TABLE, id, { newValue: { status } });
  return v;
}

// ── Chases and commendations ───────────────────────────────────────────────

export async function logDutyEvent(ev: Omit<HomeCareDutyEvent, 'id' | 'createdAt' | 'updatedAt' | 'channel'>, now: Date = new Date()): Promise<HomeCareDutyEvent> {
  const ts = now.toISOString();
  const rec: HomeCareDutyEvent = { ...ev, id: globalThis.crypto.randomUUID(), channel: 'whatsapp', createdAt: ts, updatedAt: ts };
  await db.homeCareDutyEvents.put(rec);
  void syncRecord('homeCareDutyEvents', rec as unknown as Record<string, unknown>);
  return rec;
}
