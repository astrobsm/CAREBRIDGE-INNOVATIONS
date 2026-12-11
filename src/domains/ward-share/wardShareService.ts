/**
 * The owner's side of shared ward-round links.
 *
 *   createWardShare      build today's snapshot on THIS device (the cloud copy
 *                        may lag), compress a few wound thumbnails, and insert
 *                        the link row. The server sets the expiry (next Lagos
 *                        midnight). The raw token and PIN are returned once.
 *   listWardShares / revokeWardShare
 *   listSubmissions / loadSubmissionPhotos
 *   approveSubmission    apply the (edited) review on this device exactly like
 *                        a ward-round save, then record the decision in the
 *                        cloud. Idempotent: every row id is derived from the
 *                        submission id, and a round already applied here is
 *                        not applied again (a retry only records the decision).
 *   rejectSubmission     record the decision with a reason; nothing is applied.
 *
 * Online-only (the links and submissions are cloud rows): nothing is queued.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { v5 as uuidv5 } from 'uuid';
import { supabase as defaultSupabase } from '../../services/supabaseClient';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import { logAuditEvent } from '../../services/auditService';
import type { Admission, Patient, User } from '../../types';
import type { PatientPhoto } from '../photos/records';
import type { MonitoredWound } from '../wounds/monitorTypes';
import { savePhotos } from '../photos/photoService';
import { filterHiddenScanPages } from '../scan-queue/hiddenPages';
import { THUMB_EDGE, THUMB_QUALITY } from '../photos/gallery';
import { compressOnCanvas } from '../review-share/photoCompress';
import { generatePin, generateSalt, generateToken, hashPin, sha256Hex } from '../review-share/shareCrypto';
import { saveWardRound } from '../patients/wardRound/wardRoundService';
import { buildFluidPicture, factsFrom, fluidSummaryLines } from '../fluids/summary';
import { buildWardShareSnapshot, type PhotoSource, type WardSnapshotInput } from './snapshotBuilder';
import { approverName, buildApproval, rejectionProblem, type WardSubmissionRow } from './approval';
import { lagosDayKey, lagosMidnightAfter } from './lagosTime';
import { wardReviewLink } from './route';
import type { WardReviewPayload, WardShareSnapshot, WardSnapPhoto } from './types';

export const SHARES_TABLE = 'ward_round_shares';
export const SUBMISSIONS_TABLE = 'ward_round_submissions';
export const SUB_PHOTOS_TABLE = 'ward_round_submission_photos';
export const LOG_TABLE = 'ward_round_share_access_log';
export const MIGRATION_FILE = 'supabase/migrations/20261130130000_ward_round_shares.sql';
/** The snapshot must stay well under the database check (1.5 MB). */
export const MAX_SNAPSHOT_BYTES = 1_200_000;
/** One snapshot thumbnail: ~110 kB of JPEG at most. */
export const THUMB_MAX_CHARS = 150_000;

export const SHARE_COLUMNS = 'id, patient_id, hospital_id, admission_id, patient_name, created_by, created_by_name, invitee_name, invitee_phone, round_day, created_at, expires_at, revoked_at, revoked_reason, snapshot_at, access_count, last_accessed_at, pin_failures_total, locked_until, submitted_at, submission_id, patient_agreed, patient_agreed_at, patient_agreed_by';
export const SUBMISSION_COLUMNS = 'id, share_id, patient_id, hospital_id, admission_id, round_day, reviewer_name, reviewer_role, reviewer_phone, reviewer_device, ip, user_agent, submitted_at, payload, photo_count, status, decided_at, decided_by, decided_by_name, decision_note, applied_round_id';

export interface WardShareRow {
  id: string;
  patient_id: string;
  hospital_id: string | null;
  admission_id: string | null;
  patient_name: string | null;
  created_by: string;
  created_by_name: string | null;
  invitee_name: string | null;
  invitee_phone: string | null;
  round_day: string | null;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
  snapshot_at: string | null;
  access_count: number;
  last_accessed_at: string | null;
  pin_failures_total: number;
  locked_until: string | null;
  submitted_at: string | null;
  submission_id: string | null;
  /** The patient (or a relative) agreed to review by a covering clinician; stamped by the server. */
  patient_agreed: boolean;
  patient_agreed_at: string | null;
  patient_agreed_by: string | null;
}

export interface SubmissionPhotoRow {
  id: string;
  submission_id: string;
  seq: number;
  mime: string;
  data: string;
  width: number | null;
  height: number | null;
  caption: string | null;
  wound_id: string | null;
}

type Sb = Pick<SupabaseClient, 'from'>;

export class WardShareError extends Error {
  constructor(message: string, readonly kind: 'offline' | 'not_configured' | 'not_signed_in' | 'not_installed' | 'too_large' | 'not_found' | 'decided' | 'server') {
    super(message);
    this.name = 'WardShareError';
  }
}

export const PATIENT_AGREEMENT_MESSAGE = 'Record that the patient (or a relative) agrees to review by a covering clinician before sharing.';

export const OFFLINE_MESSAGE = 'Shared ward-round links need an internet connection. Connect and try again — nothing was shared.';

interface PgError { code?: string; message?: string }

export function explainWardShareError(e: unknown): WardShareError {
  if (e instanceof WardShareError) return e;
  const err = (e ?? {}) as PgError;
  const msg = String(err.message ?? e ?? '');
  if (err.code === '42501' || /permission denied|row-level security|JWT|not authorized|401|403/i.test(msg)) {
    return new WardShareError('Your session is not signed in to the cloud. Sign out and sign in again while online, then retry.', 'not_signed_in');
  }
  if (err.code === 'PGRST205' || err.code === '42P01' || err.code === 'PGRST202' || /does not exist|schema cache/i.test(msg)) {
    return new WardShareError(`Shared ward rounds are not set up on the server yet. An administrator must run ${MIGRATION_FILE} in Supabase.`, 'not_installed');
  }
  if (/agrees to review by a covering clinician/i.test(msg)) return new WardShareError(PATIENT_AGREEMENT_MESSAGE, 'server');
  if (/already been decided/i.test(msg)) return new WardShareError('This shared ward round has already been approved or rejected.', 'decided');
  if (/Failed to fetch|NetworkError|network|timeout|ECONN/i.test(msg)) return new WardShareError(OFFLINE_MESSAGE, 'offline');
  return new WardShareError(`The server refused: ${msg || 'unknown error'}`, 'server');
}

export interface WardShareDeps {
  supabase: Sb | null;
  online: () => boolean;
  origin: string;
  now: () => Date;
}

const defaultDeps = (): WardShareDeps => ({
  supabase: defaultSupabase,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  origin: typeof window !== 'undefined' ? window.location.origin : '',
  now: () => new Date(),
});

function ready(d: WardShareDeps): Sb {
  if (!d.online()) throw new WardShareError(OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new WardShareError('Shared ward rounds need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explainWardShareError(e); }
  if (res.error) throw explainWardShareError(res.error);
  return res.data;
}

// ── Building the snapshot ──────────────────────────────────────────────────

/** Everything the snapshot needs, read for ONE patient from this device. */
export async function loadSnapshotInput(patientId: string, admissionId?: string): Promise<WardSnapshotInput & { patient: Patient; admission: Admission | null; hospitalId?: string }> {
  const patient = await db.patients.get(patientId);
  if (!patient) throw new WardShareError('This patient is not on this device.', 'not_found');
  const [admissions, surgeries, encounters, problems, progress, monitoredWounds, woundAssessments, photos, vitals, investigations, planItems, users] = await Promise.all([
    db.admissions.where('patientId').equals(patientId).toArray(),
    db.surgeries.where('patientId').equals(patientId).toArray(),
    db.clinicalEncounters.where('patientId').equals(patientId).toArray(),
    db.clinicalProblems.where('patientId').equals(patientId).toArray(),
    db.problemProgress.where('patientId').equals(patientId).toArray(),
    db.monitoredWounds.where('patientId').equals(patientId).toArray(),
    db.woundAssessments.where('patientId').equals(patientId).toArray(),
    db.patientPhotos.where('patientId').equals(patientId).toArray(),
    db.vitalSigns.where('patientId').equals(patientId).toArray(),
    db.investigations.where('patientId').equals(patientId).toArray(),
    db.clinicalPlanItems.where('patientId').equals(patientId).toArray(),
    db.users.toArray(),
  ]);
  const admission = (admissionId ? admissions.find(a => a.id === admissionId) : undefined)
    ?? admissions.find(a => a.status === 'active')
    ?? null;
  const hospitalId = admission?.hospitalId || patient.hospitalId || patient.registeredHospitalId;
  const hospital = hospitalId ? await db.hospitals.get(hospitalId) : undefined;
  return {
    patient, admission, hospitalId, hospitalName: hospital?.name, surgeries, encounters, problems, progress,
    monitoredWounds, woundAssessments, vitals, investigations, planItems,
    // Pages of a discarded scan are not shared (kept, never deleted): scan-queue/hiddenPages.ts.
    photos: await filterHiddenScanPages(photos, patientId),
    fluidLines: await fluidLinesFor(patient, vitals),
    userNames: new Map(users.filter(u => u.id).map(u => [u.id!, [u.firstName, u.lastName].filter(Boolean).join(' ')])),
  };
}

/** The fluid chart in words for the snapshot; nothing (never a failed share) when it cannot be read. */
async function fluidLinesFor(patient: Patient, vitals: WardSnapshotInput['vitals']): Promise<string[]> {
  try {
    const [entries, measurements, burnAssessments] = await Promise.all([
      db.fluidBalanceEntries.where('patientId').equals(patient.id).toArray(),
      db.nutritionMeasurements.where('patientId').equals(patient.id).toArray(),
      db.burnAssessments.where('patientId').equals(patient.id).toArray(),
    ]);
    if (!entries.length) return [];
    const now = new Date();
    return fluidSummaryLines(buildFluidPicture(entries, factsFrom({ patient, vitals, measurements, burnAssessments, now }), now));
  } catch {
    return [];
  }
}

export type ThumbCompressor =(dataUrl: string) => Promise<{ dataUrl: string }>;
const canvasThumb: ThumbCompressor = (src) => compressOnCanvas(src, 480, 0.7);

/** Small JPEG thumbnails for the snapshot; a photo that fails or is too big is skipped. */
export async function snapshotThumbs(sources: PhotoSource[], compress: ThumbCompressor = canvasThumb): Promise<WardSnapPhoto[]> {
  const out: WardSnapPhoto[] = [];
  for (const s of sources) {
    try {
      const { dataUrl } = await compress(s.dataUrl);
      const data = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
      if (data === dataUrl || data.length > THUMB_MAX_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) continue;
      out.push({ caption: s.caption, takenAt: s.takenAt, mime: 'image/jpeg', data });
    } catch { /* skipped */ }
  }
  return out;
}

export interface CreateWardShareInput {
  patientId: string;
  admissionId?: string;
  inviteeName?: string;
  inviteePhone?: string;
  /** The patient (or a relative) agrees to review by a covering clinician. Required. */
  patientAgreed: boolean;
  sharedBy: { id: string; name: string };
}

export interface CreatedWardShare {
  shareId: string;
  link: string;
  pin: string;
  expiresAt: Date;
  snapshot: WardShareSnapshot;
}

export async function createWardShare(input: CreateWardShareInput, deps: Partial<WardShareDeps> = {}, compress?: ThumbCompressor): Promise<CreatedWardShare> {
  if (input.patientAgreed !== true) throw new WardShareError(PATIENT_AGREEMENT_MESSAGE, 'server');
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  const now = d.now();
  const loaded = await loadSnapshotInput(input.patientId, input.admissionId);
  const { snapshot, photoSources } = buildWardShareSnapshot(loaded, now);
  snapshot.photos = await snapshotThumbs(photoSources, compress);
  if (new TextEncoder().encode(JSON.stringify(snapshot)).length > MAX_SNAPSHOT_BYTES) {
    snapshot.photos = [];
    snapshot.notes.push('Photos were left out to keep the link small.');
  }

  const token = generateToken();
  const pin = generatePin();
  const salt = generateSalt();
  const shareId = globalThis.crypto.randomUUID();
  const row = (await check(sb.from(SHARES_TABLE).insert({
    id: shareId,
    token_hash: await sha256Hex(token),
    pin_hash: await hashPin(salt, pin),
    pin_salt: salt,
    patient_id: input.patientId,
    hospital_id: loaded.hospitalId ?? null,
    admission_id: loaded.admission?.id ?? null,
    patient_name: snapshot.patient.name,
    created_by: input.sharedBy.id,
    created_by_name: input.sharedBy.name,
    invitee_name: input.inviteeName?.trim() || null,
    invitee_phone: input.inviteePhone?.trim() || null,
    // The server replaces this with the next Lagos midnight.
    expires_at: lagosMidnightAfter(now).toISOString(),
    snapshot,
    snapshot_at: snapshot.snapshotAt,
    // The server refuses the link without it and stamps when and by whom.
    patient_agreed: true,
  }).select('id, expires_at').single())) as unknown as { id: string; expires_at: string };
  void logAuditEvent(input.sharedBy.id, 'create', 'ward_round_shares', shareId, { newValue: { patientId: input.patientId, invitee: input.inviteeName || null } });
  return { shareId, link: wardReviewLink(d.origin, token), pin, expiresAt: new Date(row?.expires_at ?? lagosMidnightAfter(now)), snapshot };
}

export async function listWardShares(patientId: string, deps: Partial<WardShareDeps> = {}): Promise<WardShareRow[]> {
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  return (await check(sb.from(SHARES_TABLE).select(SHARE_COLUMNS).eq('patient_id', patientId).order('created_at', { ascending: false }).limit(20))) as unknown as WardShareRow[];
}

export async function revokeWardShare(shareId: string, deps: Partial<WardShareDeps> = {}) {
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  await check(sb.from(SHARES_TABLE).update({ revoked_at: d.now().toISOString(), revoked_reason: 'revoked' }).eq('id', shareId));
}

/** Where a link stands. */
export function wardShareState(s: Pick<WardShareRow, 'revoked_at' | 'expires_at' | 'locked_until' | 'submitted_at'>, now: Date = new Date()): 'active' | 'locked' | 'submitted' | 'expired' | 'revoked' {
  if (s.submitted_at) return 'submitted';
  if (s.revoked_at) return 'revoked';
  if (new Date(s.expires_at).getTime() <= now.getTime()) return 'expired';
  if (s.locked_until && new Date(s.locked_until).getTime() > now.getTime()) return 'locked';
  return 'active';
}

export async function listSubmissions(q: { patientId?: string; status?: 'pending' | 'approved' | 'rejected'; sinceDay?: string }, deps: Partial<WardShareDeps> = {}): Promise<WardSubmissionRow[]> {
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  let query = sb.from(SUBMISSIONS_TABLE).select(SUBMISSION_COLUMNS);
  if (q.patientId) query = query.eq('patient_id', q.patientId);
  if (q.status) query = query.eq('status', q.status);
  if (q.sinceDay) query = query.gte('round_day', q.sinceDay);
  return (await check(query.order('submitted_at', { ascending: false }).limit(100))) as unknown as WardSubmissionRow[];
}

export async function loadSubmissionPhotos(submissionId: string, deps: Partial<WardShareDeps> = {}): Promise<SubmissionPhotoRow[]> {
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  return (await check(sb.from(SUB_PHOTOS_TABLE).select('id, submission_id, seq, mime, data, width, height, caption, wound_id').eq('submission_id', submissionId).order('seq'))) as unknown as SubmissionPhotoRow[];
}

// ── Deciding ───────────────────────────────────────────────────────────────

/** A fixed namespace: ids derived from a submission are the same on every device. */
const NAMESPACE = '6f1f4a8e-2b7d-4c3e-9a51-0d8e7b2c4f10';
export const derivedId = (submissionId: string, kind: string, i = 0) => uuidv5(`${submissionId}:${kind}:${i}`, NAMESPACE);

const SAFE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface ApproveInput {
  submission: WardSubmissionRow;
  /** The owner's edited copy of the payload. */
  edited: WardReviewPayload;
  /** Indexes of the plan suggestions accepted as tasks. */
  accepted: ReadonlySet<number>;
  photos: SubmissionPhotoRow[];
  patient: Pick<Patient, 'id' | 'firstName' | 'lastName' | 'hospitalNumber'>;
  admission?: Pick<Admission, 'id' | 'hospitalId' | 'wardName' | 'bedNumber' | 'admissionDiagnosis'> | null;
}

export async function approveSubmission(input: ApproveInput, user: User, deps: Partial<WardShareDeps> = {}, thumb: (src: string) => Promise<string> = async src => (await compressOnCanvas(src, THUMB_EDGE, THUMB_QUALITY)).dataUrl) {
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  const sub = input.submission;
  if (sub.status !== 'pending') throw new WardShareError('This shared ward round has already been decided.', 'decided');
  const approver = { id: user.id, name: approverName(user) };
  const idFor = (kind: string, i = 0) => derivedId(sub.id, kind, i);
  const roundId = idFor('round');
  const hospitalId = input.admission?.hospitalId || sub.hospital_id || undefined;

  const alreadyApplied = (await db.problemProgress.where('patientId').equals(sub.patient_id).filter(e => e.roundId === roundId).count()) > 0;
  let applied = { photos: 0, vitals: 0, wounds: 0, results: 0, entries: 0 };
  let plan: ReturnType<typeof buildApproval> | null = null;

  if (!alreadyApplied) {
    // Photos first, so the round's note can list them.
    const ts = d.now().toISOString();
    const consent = input.edited.photoConsent === true;
    const rows: PatientPhoto[] = [];
    if (consent) {
      for (const ph of input.photos) {
        if (!SAFE_MIME.has(ph.mime) || !/^[A-Za-z0-9+/]+={0,2}$/.test(ph.data)) continue;
        const dataUrl = `data:${ph.mime};base64,${ph.data}`;
        let thumbDataUrl = dataUrl;
        try { thumbDataUrl = await thumb(dataUrl); } catch { /* keep the full image as its own thumbnail */ }
        rows.push({
          id: idFor('photo', ph.seq), patientId: sub.patient_id, hospitalId, takenAt: sub.submitted_at,
          kind: ph.wound_id ? 'wound' : 'clinical', consentForPhotography: true,
          caption: [ph.caption?.trim(), `${sub.reviewer_name} via shared ward round`].filter(Boolean).join(' — '),
          dataUrl, thumbDataUrl, width: ph.width ?? undefined, height: ph.height ?? undefined, bytes: Math.floor((ph.data.length * 3) / 4),
          authorId: user.id, authorName: approver.name, authorRole: user.role ? String(user.role) : undefined, createdAt: ts, updatedAt: ts,
        });
      }
    }
    const problems = await db.clinicalProblems.where('patientId').equals(sub.patient_id).toArray();
    const wounds = await db.monitoredWounds.where('patientId').equals(sub.patient_id).toArray();
    plan = buildApproval(sub, input.edited, input.accepted, {
      approver, hospitalId, admissionId: input.admission?.id, problems, wounds, idFor, photoIds: rows.map(r => r.id), now: d.now(),
    });

    if (rows.length) await savePhotos(rows, user);
    if (plan.vitals) {
      await db.vitalSigns.put(plan.vitals);
      await syncRecord('vitalSigns', plan.vitals as unknown as Record<string, unknown>);
    }
    for (const a of plan.woundAssessments) {
      await db.woundAssessments.put(a);
      await syncRecord('woundAssessments', a as unknown as Record<string, unknown>);
      const w = await db.monitoredWounds.get(a.woundId);
      if (w) {
        const next: MonitoredWound = { ...w, updatedAt: a.updatedAt, ...(Number(a.areaCm2) === 0 ? { status: 'healed' as const } : {}) };
        await db.monitoredWounds.put(next);
        await syncRecord('monitoredWounds', next as unknown as Record<string, unknown>);
      }
    }
    for (const inv of plan.investigations) {
      await db.investigations.put(inv);
      await syncRecord('investigations', inv as unknown as Record<string, unknown>);
    }
    // Last: the round itself is the marker that this submission was applied here.
    const saved = await saveWardRound(plan.wardRound, {
      patient: input.patient, wardName: input.admission?.wardName, bedNumber: input.admission?.bedNumber,
      admissionId: input.admission?.id, diagnosis: input.admission?.admissionDiagnosis,
    }, user, { roundId });
    applied = { photos: rows.length, vitals: plan.vitals ? 1 : 0, wounds: plan.woundAssessments.length, results: plan.investigations.length, entries: saved.entries.length };
  }

  const approvedPayload = plan?.approvedPayload
    ?? { ...(({ photos: _p, ...rest }) => rest)(input.edited), acceptedPlan: [...input.accepted].sort((a, b) => a - b), approvedBy: approver.name };
  const updated = (await check(sb.from(SUBMISSIONS_TABLE).update({
    status: 'approved', decided_by: user.id, decided_by_name: approver.name, approved_payload: approvedPayload, applied_round_id: roundId,
  }).eq('id', sub.id).eq('status', 'pending').select('id'))) as unknown as { id: string }[] | null;
  if (!updated || updated.length === 0) {
    throw new WardShareError('Applied on this device, but the approval could not be recorded (someone may have decided it already). Refresh the list.', 'decided');
  }
  void logAuditEvent(user.id, 'update', 'ward_round_submissions', sub.id, { newValue: { status: 'approved', roundId, reviewer: sub.reviewer_name, ...applied, alreadyApplied } });
  return { roundId, alreadyApplied, applied };
}

export async function rejectSubmission(submissionId: string, reason: string, user: User, deps: Partial<WardShareDeps> = {}) {
  const problem = rejectionProblem(reason);
  if (problem) throw new WardShareError(problem, 'server');
  const d = { ...defaultDeps(), ...deps };
  const sb = ready(d);
  const updated = (await check(sb.from(SUBMISSIONS_TABLE).update({
    status: 'rejected', decided_by: user.id, decided_by_name: approverName(user), decision_note: reason.trim(),
  }).eq('id', submissionId).eq('status', 'pending').select('id'))) as unknown as { id: string }[] | null;
  if (!updated || updated.length === 0) throw new WardShareError('This shared ward round has already been decided.', 'decided');
  void logAuditEvent(user.id, 'update', 'ward_round_submissions', submissionId, { newValue: { status: 'rejected' } });
}

/** Today's Lagos day, for "today's links" and the task list. */
export const todayLagos = (now: Date = new Date()) => lagosDayKey(now);
