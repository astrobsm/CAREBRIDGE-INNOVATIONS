/**
 * The scan queue: save first, read when the network allows, confirm by hand.
 *
 *   enqueueScan      pages + job written to Dexie in ONE transaction before
 *                    any network call (status 'queued'); then mirrored.
 *   runScanJob       reads one job with Claude (timeout just above the
 *                    function's limit). Transient failure -> 'queued' with
 *                    the reason; other failures count attempts, 6 -> 'failed';
 *                    success -> 'ready' with fields + raw text. A job is never
 *                    read twice at once (in-flight map keyed by job id).
 *   runScanQueue     this device's queued jobs, oldest first; 'reading' for
 *                    over 5 minutes goes back to 'queued'; stops offline.
 *   startScanRunner  app start, the `online` event, every 2 minutes while the
 *                    tab is visible.
 *   apply / discard  only the clinician moves a job on from 'ready'.
 *
 * Jobs are mirrored to the cloud (scan_jobs) through the normal sync path
 * (syncRecord now, the dirty-row push later). Page images of a patient's scan
 * are patient photos (patient_photos), synced like every other photo.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import { aiFailureReason } from '../../services/aiProxy';
import { photoRows, syncPhotos, type CapturedPhoto } from '../photos/photoService';
import type { PatientPhoto } from '../photos/records';
import type { Patient, User } from '../../types';
import { patientFullName } from '../../utils/patientName';
import {
  MAX_ATTEMPTS, READ_TIMEOUT_MS, RUN_INTERVAL_MS, readTimeoutFor, staleReadingAfter,
  confidenceOrNull, isFinal, isTransientError, mergeScanJob, normaliseJob, statusMayMove,
  type ScanJob, type ScanPage, type ScanPageRef, type ScanTarget,
} from './records';
import type { ReadResult, ReaderJob, ReaderPage } from './readers';

// ── Environment (replaceable in tests) ─────────────────────────────────────

const DEVICE_KEY = 'AstroHEALTH_device_id';

function defaultDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = `device_${Date.now()}_${Math.random().toString(36).slice(2, 15)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return 'device_unknown';
  }
}

type Reader = (target: ScanTarget, pages: ReaderPage[], signal: AbortSignal, job?: ReaderJob) => Promise<ReadResult>;

const defaultReader: Reader = async (target, pages, signal, job) => {
  // Loaded when first needed: the readers pull in the lab and MDT services.
  const { readerFor } = await import('./readers');
  return readerFor(target)(pages, signal, job);
};

interface QueueEnv {
  isOnline: () => boolean;
  deviceId: () => string;
  now: () => Date;
  read: Reader;
  readTimeoutMs: number;
}

const DEFAULT_ENV: QueueEnv = {
  isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  deviceId: defaultDeviceId,
  now: () => new Date(),
  read: defaultReader,
  readTimeoutMs: READ_TIMEOUT_MS,
};
let env: QueueEnv = { ...DEFAULT_ENV };

/** Tests: replace parts of the environment (online state, device, clock, reader). */
export function configureScanQueue(patch: Partial<QueueEnv>): void { env = { ...env, ...patch }; }
export function resetScanQueueForTests(): void {
  env = { ...DEFAULT_ENV };
  inflight.clear();
  controllers.clear();
  watchers.clear();
  listeners.clear();
  queueRun = null;
}

export const thisDeviceId = () => env.deviceId();
const iso = () => env.now().toISOString();

// ── Announcements ──────────────────────────────────────────────────────────

type FinishListener = (job: ScanJob, info: { watched: boolean }) => void;
const listeners = new Set<FinishListener>();
const watchers = new Map<string, number>();

/** Hear when a job is read (ready). The header keeper shows the toast. */
export function onScanJobRead(fn: FinishListener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** An open scanner is waiting for this job: no toast while it watches. */
export function watchScanJob(id: string): () => void {
  watchers.set(id, (watchers.get(id) ?? 0) + 1);
  return () => {
    const n = (watchers.get(id) ?? 1) - 1;
    if (n <= 0) watchers.delete(id); else watchers.set(id, n);
  };
}

function announce(job: ScanJob) {
  const watched = watchers.has(job.id);
  for (const fn of [...listeners]) {
    try { fn(job, { watched }); } catch { /* a listener never breaks the queue */ }
  }
}

// ── Saving ─────────────────────────────────────────────────────────────────

async function mirror(job: ScanJob): Promise<void> {
  try { await syncRecord('scanJobs', job as unknown as Record<string, unknown>); } catch { /* the dirty-row push sends it later */ }
}

export interface EnqueueInput {
  target: ScanTarget;
  label: string;
  documentType: string;
  patient?: Pick<Patient, 'id' | 'firstName' | 'lastName' | 'hospitalNumber' | 'hospitalId' | 'registeredHospitalId'> & { middleName?: string } | null;
  /** The form's route; ':jobId' is replaced by the new job's id. */
  returnPath: string;
  pages: CapturedPhoto[];
  user: User;
  /**
   * Patient photo kind for the pages ('lab_slip', 'document', 'wound'). A
   * wound-monitor photo is 'wound', so the usual rule applies: consent for
   * clinical photography must be recorded (the monitor asks once per patient).
   */
  photoKind?: 'lab_slip' | 'document' | 'wound';
  /** The patient (or guardian) consented to clinical photography (required for 'wound'). */
  consentForPhotography?: boolean;
  /** Caption of the pages in the patient's photos. */
  caption?: string;
  /**
   * What the reader needs besides the pages, kept in `fields` until the job is
   * read (a report's plan: its text-layer pages). Replaced by the read fields.
   */
  fields?: unknown;
}

/**
 * Save the pages and the job on this device (one transaction, no network),
 * then mirror both. Returns the queued job; reading is separate.
 */
export async function enqueueScan(input: EnqueueInput): Promise<ScanJob> {
  if (!input.pages.length) throw new Error('Add at least one page');
  const id = uuidv4();
  const ts = iso();
  const p = input.patient ?? null;
  const hospitalId = p ? (p.hospitalId || p.registeredHospitalId || input.user.hospitalId || null) : (input.user.hospitalId || null);
  let photos: PatientPhoto[] = [];
  let pages: ScanPage[] = [];
  if (p) {
    photos = photoRows(input.pages, {
      patientId: p.id, hospitalId: hospitalId ?? undefined, kind: input.photoKind ?? 'document', takenAt: ts,
      consentForPhotography: input.consentForPhotography === true,
      caption: input.caption ?? `Scanned for reading: ${input.label}`,
    }, input.user);
  } else {
    pages = input.pages.map(c => ({ id: c.id, jobId: id, dataUrl: c.dataUrl, thumbDataUrl: c.thumbDataUrl, width: c.width, height: c.height, bytes: c.bytes, createdAt: ts }));
  }
  const pageRefs: ScanPageRef[] = input.pages.map(c => ({ id: c.id, store: p ? 'patientPhotos' : 'scanPages' }));
  const name = `${input.user.firstName || ''} ${input.user.lastName || ''}`.trim();
  const job: ScanJob = {
    id, status: 'queued', target: input.target, label: input.label, documentType: input.documentType,
    patientId: p?.id ?? null, hospitalId,
    patientName: p ? (patientFullName(p) || null) : null, hospitalNumber: p?.hospitalNumber || null,
    returnPath: input.returnPath.replace(':jobId', encodeURIComponent(id)), pageRefs, mime: 'image/jpeg',
    deviceId: env.deviceId(), createdBy: input.user.id, createdByName: name || null,
    attempts: 0, lastError: null, fields: input.fields ?? null, rawText: null, confidence: null,
    appliedBy: null, appliedByName: null, appliedAt: null,
    createdAt: ts, updatedAt: ts,
  };
  await db.transaction('rw', db.scanJobs, db.scanPages, db.patientPhotos, async () => {
    if (photos.length) await db.patientPhotos.bulkPut(photos);
    if (pages.length) await db.scanPages.bulkPut(pages);
    await db.scanJobs.put(job);
  });
  // Network only after the scan is safe on the device.
  if (photos.length) { try { await syncPhotos(photos, input.user); } catch { /* pushed later */ } }
  void mirror(job);
  return job;
}

/** The page images of a job that are on this device, in order. Missing pages are left out. */
export async function loadJobPages(job: Pick<ScanJob, 'pageRefs'>): Promise<Array<ReaderPage & { thumbDataUrl: string; width?: number; height?: number; bytes?: number }>> {
  const out: Array<ReaderPage & { thumbDataUrl: string; width?: number; height?: number; bytes?: number }> = [];
  for (const ref of job.pageRefs ?? []) {
    const row = ref.store === 'scanPages' ? await db.scanPages.get(ref.id) : await db.patientPhotos.get(ref.id);
    if (row?.dataUrl) out.push({ id: ref.id, dataUrl: row.dataUrl, thumbDataUrl: row.thumbDataUrl || row.dataUrl, width: row.width, height: row.height, bytes: row.bytes });
  }
  return out;
}

// ── Reading ────────────────────────────────────────────────────────────────

const inflight = new Map<string, Promise<ScanJob | undefined>>();
const controllers = new Map<string, AbortController>();

/** Is this job being read on this device right now? */
export const isReadingHere = (id: string) => inflight.has(id);

/**
 * Read one queued job now. Resolves with the job as it then stands (still
 * 'queued' when offline or deferred). Two calls at once share one read.
 */
export function runScanJob(id: string): Promise<ScanJob | undefined> {
  const running = inflight.get(id);
  if (running) return running;
  const p = (async () => {
    try { return await readOnce(id); } finally { inflight.delete(id); controllers.delete(id); }
  })();
  inflight.set(id, p);
  return p;
}

async function readOnce(id: string): Promise<ScanJob | undefined> {
  const found = await db.scanJobs.get(id);
  if (!found) return undefined;
  if (!env.isOnline()) return found; // nothing is sent while offline
  // Claim the job: only a queued job is read.
  let claimed: ScanJob | undefined;
  await db.transaction('rw', db.scanJobs, async () => {
    const cur = await db.scanJobs.get(id);
    if (!cur || cur.status !== 'queued') return;
    claimed = { ...normaliseJob(cur), status: 'reading', updatedAt: iso() };
    await db.scanJobs.put(claimed);
  });
  if (!claimed) return db.scanJobs.get(id);
  void mirror(claimed);
  const job = claimed;

  let result: ReadResult | undefined;
  let failure: unknown;
  const pages = await loadJobPages(job);
  if (pages.length < job.pageRefs.length || !pages.length) {
    failure = new Error('The scanned page is not on this device');
  } else {
    const ctrl = new AbortController();
    controllers.set(id, ctrl);
    // Page-by-page readers get the timeout once per page (records.ts).
    const timer = setTimeout(() => ctrl.abort(), readTimeoutFor(job.target, pages.length, env.readTimeoutMs));
    try {
      result = await env.read(job.target, pages.map(p => ({ id: p.id, dataUrl: p.dataUrl })), ctrl.signal, { id: job.id, returnPath: job.returnPath, fields: job.fields });
    } catch (e) {
      failure = e;
    } finally {
      clearTimeout(timer);
    }
  }

  // Commit, unless the job moved on meanwhile (discarded here, or read and
  // applied on another device and pulled): then the result is dropped.
  let next: ScanJob | undefined;
  await db.transaction('rw', db.scanJobs, async () => {
    const cur = await db.scanJobs.get(id);
    if (!cur || cur.status !== 'reading') { next = cur; return; }
    const base = normaliseJob(cur);
    const ts = iso();
    if (result) {
      next = { ...base, status: 'ready', fields: result.fields ?? null, rawText: result.rawText ?? null, confidence: confidenceOrNull(result.confidence), lastError: null, updatedAt: ts };
    } else if (isTransientError(failure)) {
      next = { ...base, status: 'queued', lastError: reasonOf(failure, true), updatedAt: ts };
    } else {
      const attempts = (base.attempts || 0) + 1;
      next = { ...base, status: attempts >= MAX_ATTEMPTS ? 'failed' : 'queued', attempts, lastError: reasonOf(failure, false), updatedAt: ts };
    }
    await db.scanJobs.put(next);
  });
  if (next && next.status !== 'reading') void mirror(next);
  if (next?.status === 'ready' && result) announce(next);
  return next;
}

function reasonOf(e: unknown, transient: boolean): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'AbortError' || name === 'TimeoutError') return 'The assisted reading took too long: it will be read again when the connection is better.';
  if (transient && typeof navigator !== 'undefined' && navigator.onLine === false) return 'You are offline: it will be read when the network returns.';
  const words = aiFailureReason(e);
  return transient ? `${words} It will be read again automatically.` : words;
}

/** Abort every read in progress (the device went offline): they go back to the queue. */
export function abortReads(): void {
  for (const c of controllers.values()) c.abort();
}

let queueRun: Promise<number> | null = null;

/**
 * Read this device's queued jobs, oldest first. A job left 'reading' for over
 * five minutes (the tab closed mid-read) is queued again first. Resolves with
 * how many were read (ready). Calls while a run is going share it.
 */
export function runScanQueue(): Promise<number> {
  if (queueRun) return queueRun;
  queueRun = (async () => {
    try {
      if (!env.isOnline()) return 0;
      const mine = env.deviceId();
      const now = env.now().getTime();
      const all = (await db.scanJobs.where('deviceId').equals(mine).toArray()).map(normaliseJob);
      for (const j of all) {
        if (j.status === 'reading' && !inflight.has(j.id) && now - new Date(j.updatedAt).getTime() > staleReadingAfter(j.target, j.pageRefs?.length ?? 1)) {
          await change(j.id, cur => (cur.status === 'reading' ? { ...cur, status: 'queued', lastError: 'The read was interrupted: it will be read again.', updatedAt: iso() } : null));
        }
      }
      const queued = (await db.scanJobs.where('deviceId').equals(mine).toArray())
        .map(normaliseJob)
        .filter(j => j.status === 'queued')
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      let read = 0;
      for (const j of queued) {
        if (!env.isOnline()) break; // stop as soon as the device goes offline
        const after = await runScanJob(j.id);
        if (after?.status === 'ready') read++;
      }
      return read;
    } finally {
      queueRun = null;
    }
  })();
  return queueRun;
}

// ── The clinician's actions ────────────────────────────────────────────────

async function change(id: string, f: (j: ScanJob) => ScanJob | null): Promise<ScanJob | undefined> {
  let out: ScanJob | undefined;
  await db.transaction('rw', db.scanJobs, async () => {
    const cur = await db.scanJobs.get(id);
    if (!cur) return;
    const next = f(normaliseJob(cur));
    if (!next) { out = cur; return; }
    out = next;
    await db.scanJobs.put(next);
  });
  if (out) void mirror(out);
  return out;
}

/** Retry a failed (or waiting) job: attempts back to 0, then read it if online. */
export async function retryScanJob(id: string): Promise<ScanJob | undefined> {
  const job = await change(id, j => (j.status === 'failed' || j.status === 'queued')
    ? { ...j, status: 'queued', attempts: 0, lastError: null, updatedAt: iso() }
    : null);
  if (job?.status === 'queued' && env.isOnline()) void runScanJob(id);
  return job;
}

/** Read one job now (the tray's "Read now"). */
export async function readScanJobNow(id: string): Promise<ScanJob | undefined> {
  const cur = await db.scanJobs.get(id);
  if (cur?.status === 'failed') return retryScanJob(id);
  return runScanJob(id);
}

/** Discard a job (the caller asks the clinician first). Final. */
export async function discardScanJob(id: string): Promise<ScanJob | undefined> {
  controllers.get(id)?.abort();
  return change(id, j => (statusMayMove(j.status, 'discarded') && !isFinal(j.status))
    ? { ...j, status: 'discarded', updatedAt: iso() }
    : null);
}

/**
 * Change where a job returns to (its form's context: the wound-monitor photo
 * saved with an assessment before its reading came back). Not once final.
 */
export async function setScanJobReturnPath(id: string, returnPath: string): Promise<ScanJob | undefined> {
  return change(id, j => (!isFinal(j.status) && j.returnPath !== returnPath)
    ? { ...j, returnPath, updatedAt: iso() }
    : null);
}

/** The clinician applied the reviewed fields to the record. Final. */
export async function markScanJobApplied(id: string, user: Pick<User, 'id' | 'firstName' | 'lastName'>): Promise<ScanJob | undefined> {
  return change(id, j => (!isFinal(j.status))
    ? { ...j, status: 'applied', appliedBy: user.id, appliedByName: `${user.firstName || ''} ${user.lastName || ''}`.trim() || null, appliedAt: iso(), updatedAt: iso() }
    : null);
}

/** A copy from the cloud, merged by the never-backwards rule (the sync engine calls this). */
export function mergePulledScanJob(stored: ScanJob | undefined, incoming: ScanJob): ScanJob {
  return mergeScanJob(stored, incoming);
}

// ── Background runner ──────────────────────────────────────────────────────

let runnerStop: (() => void) | null = null;

/** Start reading in the background (idempotent). Returns the stop function. */
export function startScanRunner(): () => void {
  if (runnerStop) return runnerStop;
  if (typeof window === 'undefined') return () => {};
  const kick = () => { void runScanQueue().catch(() => {}); };
  const onOnline = () => kick();
  const onOffline = () => abortReads();
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  const timer = window.setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') kick();
  }, RUN_INTERVAL_MS);
  kick(); // app start
  runnerStop = () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.clearInterval(timer);
    runnerStop = null;
  };
  return runnerStop;
}
