/**
 * Offline-first scanning: the scan job and its rules. Pure (no database, no
 * network), so the device, the tests and the server trigger can agree.
 *
 * A scan is saved on the device BEFORE anything is sent: the page images and
 * a job (status 'queued'). The job is then read by Claude through the server
 * proxy, now or later, and waits as 'ready' until the clinician reviews the
 * extracted fields and applies them ('applied') or discards them.
 *
 * Dexie `scanJobs`, Supabase `scan_jobs` (20261218100000_scan_jobs.sql).
 */

export const SCAN_STATUSES = ['queued', 'reading', 'failed', 'ready', 'applied', 'discarded'] as const;
export type ScanStatus = typeof SCAN_STATUSES[number];

/** Which scanner (and so which reader and which form) a job belongs to. */
export const SCAN_TARGETS = ['lab_slip', 'mdt_note', 'scan_to_text', 'transfusion_chart', 'document', 'wound_photo', 'report_text'] as const;
export type BaseScanTarget = typeof SCAN_TARGETS[number];
/**
 * One text field of one form: `text:<form scope>:<field name>`. Read as plain
 * text, like 'scan_to_text' (which stays for scans saved before fields had
 * their own target, and for a field whose form gives no scope). A scan read
 * later is offered back only to the field with the same target, for the same
 * patient, so "Additional notes" of one form never receives another form's scan.
 * scan_jobs.target is free text: no database change.
 */
export type TextFieldTarget = `text:${string}`;
export type ScanTarget = BaseScanTarget | TextFieldTarget;

export const SCAN_TARGET_LABEL: Record<BaseScanTarget, string> = {
  lab_slip: 'Lab slip',
  mdt_note: 'MDT note',
  scan_to_text: 'Scanned text',
  transfusion_chart: 'Transfusion chart',
  document: 'Scanned document',
  wound_photo: 'Wound photo',
  report_text: 'Report for analysis',
};

/** A target part: lower case; letters, digits, dots, dashes and underscores only (a colon would split the target). */
const targetPart = (s: string) => String(s ?? '').trim().toLowerCase().replace(/[^a-z0-9.\-_]+/g, '-').replace(/^-+|-+$/g, '');

/** The target of one field of one form, or null when either part is missing. */
export function textFieldTarget(scope: string | null | undefined, field: string | null | undefined): TextFieldTarget | null {
  const s = targetPart(scope ?? '');
  const f = targetPart(field ?? '');
  return s && f ? `text:${s}:${f}` : null;
}

/** Is this job read as plain text (a field scan, old or new)? */
export const isTextTarget = (t: string | null | undefined): boolean => t === 'scan_to_text' || /^text:/.test(String(t ?? ''));

/**
 * The scans a text field offers back: open, with the field's own target and
 * the same patient. No target or no patient: none (it stays in the tray).
 */
export function fieldJobs<T extends Pick<ScanJob, 'target' | 'patientId' | 'status'>>(jobs: T[], target: string | null | undefined, patientId: string | null | undefined): T[] {
  if (!target || !patientId || !/^text:/.test(target)) return [];
  return jobs.filter(j => j.target === target && j.patientId === patientId && !isFinal(j.status));
}

/** The text a text job read ('' when none). */
export function textOfJob(job: Pick<ScanJob, 'fields' | 'rawText'>): string {
  const f = (job.fields ?? null) as { text?: unknown } | null;
  const t = f && typeof f.text === 'string' ? f.text : (job.rawText ?? '');
  return String(t ?? '').trim();
}

/**
 * A field's value with scanned text added (never replacing what is there):
 * on a new line for a text box; joined with `sep` for a one-line input (' ')
 * or a comma list (', '), where the scanned lines are joined the same way.
 */
export function appendScanText(current: string | null | undefined, add: string | null | undefined, sep = '\n'): string {
  const cur = String(current ?? '');
  const lines = String(add ?? '').split(/\r?\n/).map(l => l.trim());
  const a = sep === '\n' ? String(add ?? '').trim() : lines.filter(Boolean).join(sep);
  if (!a) return cur;
  if (!cur.trim()) return a;
  return sep === '\n' ? `${cur.replace(/\s+$/, '')}\n${a}` : `${cur.trim()}${sep}${a}`;
}

/** A job's kind in words, for lists. */
export function targetLabel(t: ScanTarget | string): string {
  if ((SCAN_TARGETS as readonly string[]).includes(t)) return SCAN_TARGET_LABEL[t as BaseScanTarget];
  return isTextTarget(t) ? 'Scanned text' : String(t);
}

/**
 * Where a page image is kept. Pages of a patient's scan are patient photos
 * (patientPhotos, synced through patient_photos like every other photo), so
 * another device can open them; a page with no patient (a field scanned on a
 * page that is not a patient's) stays on this device only (scanPages).
 */
export interface ScanPageRef {
  id: string;
  store: 'patientPhotos' | 'scanPages';
}

/** A page kept on this device only (Dexie `scanPages`, never synced). */
export interface ScanPage {
  id: string;
  jobId: string;
  /** Compressed JPEG data URL (long edge <= 1600 px, <= ~600 KB). */
  dataUrl: string;
  thumbDataUrl: string;
  width?: number;
  height?: number;
  bytes?: number;
  createdAt: string;
}

export interface ScanJob {
  id: string;
  status: ScanStatus;
  target: ScanTarget;
  /** Plain-language name of what was scanned ("Lab slip, 2 pages"). */
  label: string;
  /** The kind of document ('lab_slip', 'document'). */
  documentType: string;
  patientId?: string | null;
  hospitalId?: string | null;
  /** As they were when scanned, for display (the toast, the tray). */
  patientName?: string | null;
  hospitalNumber?: string | null;
  /** The route of the form the scan came from (the toast's Open button). */
  returnPath: string;
  pageRefs: ScanPageRef[];
  mime: string;
  /** The device that saved the scan: only it reads the job. */
  deviceId: string;
  createdBy: string;
  createdByName?: string | null;
  /** Hard (non-transient) failures since the last retry. */
  attempts: number;
  lastError?: string | null;
  /** The extracted fields, in the target's own shape (see readers.ts). */
  fields?: unknown;
  rawText?: string | null;
  /** 0..1 when the reader gives one; null otherwise (never 0 for "unknown"). */
  confidence?: number | null;
  appliedBy?: string | null;
  appliedByName?: string | null;
  appliedAt?: string | null;
  /** The device's time, kept as it was. */
  createdAt: string;
  updatedAt: string;
}

/** After this many hard failures the job stops being retried by itself. */
export const MAX_ATTEMPTS = 6;
/** A job 'reading' for longer than this (the tab was closed mid-read) is queued again. */
export const STALE_READING_MS = 5 * 60_000;
/** The background runner's period while the tab is visible. */
export const RUN_INTERVAL_MS = 2 * 60_000;
/**
 * Client timeout of one read: just above the /api/ai-vision function's
 * maxDuration (60 s in vercel.json), so the server answers first when it can.
 */
export const READ_TIMEOUT_MS = 65_000;

/**
 * Readers that send each page to Claude on its own, one after another (a lab
 * slip, a document, a report, any text field). Their job gets the timeout
 * once PER PAGE: with one 65 s timer for the whole job, a 7-page slip was cut
 * off part-way through on every try and queued again for ever (12 Dec).
 */
export function readsPageByPage(target: string): boolean {
  return target === 'lab_slip' || target === 'scan_to_text' || target === 'document' || target === 'report_text' || target.startsWith('text:');
}

/** How long one read of this job may take. */
export function readTimeoutFor(target: string, pageCount: number, perRead: number = READ_TIMEOUT_MS): number {
  return readsPageByPage(target) ? perRead * Math.max(1, pageCount) : perRead;
}

/** A job 'reading' longer than this was cut off (the tab closed): queue it again. Never shorter than its own read. */
export function staleReadingAfter(target: string, pageCount: number): number {
  return Math.max(STALE_READING_MS, readTimeoutFor(target, pageCount) + 60_000);
}

/**
 * Status order. A late update from an offline queue never moves a job
 * backwards. queued and reading are both "waiting" (a deferred read goes back
 * from reading to queued), and failed may go back to waiting (Retry).
 * applied and discarded are final.
 */
export const STATUS_RANK: Record<ScanStatus, number> = { queued: 0, reading: 1, failed: 2, ready: 3, applied: 4, discarded: 4 };
export const isFinal = (s: ScanStatus) => s === 'applied' || s === 'discarded';
const WAITING = (s: ScanStatus) => s === 'queued' || s === 'reading';

/** May a job stored as `from` take the status `to`? (The server trigger applies the same rule.) */
export function statusMayMove(from: ScanStatus, to: ScanStatus): boolean {
  if (from === to) return true;
  if (isFinal(from)) return false;
  if (WAITING(from) && WAITING(to)) return true; // a read started, or deferred
  if (from === 'failed' && WAITING(to)) return true; // Retry
  return STATUS_RANK[to] > STATUS_RANK[from];
}

/** The fields that travel with the status: kept together when a stale update is refused. */
const RESULT_KEYS = ['status', 'fields', 'rawText', 'confidence', 'lastError', 'attempts', 'appliedBy', 'appliedByName', 'appliedAt'] as const;

/**
 * Merge an incoming copy (pulled from the cloud, or a realtime change) into
 * the stored one. The incoming copy wins unless its status may not follow the
 * stored one; then the stored status and its result are kept (the rest, such
 * as a later label, still comes in). Returns the stored row itself when
 * nothing would change.
 */
export function mergeScanJob(stored: ScanJob | undefined, incoming: ScanJob): ScanJob {
  const inc = normaliseJob(incoming);
  if (!stored) return inc;
  const cur = normaliseJob(stored);
  if (statusMayMove(cur.status, inc.status)) {
    // A final job keeps what it was applied with; nothing else to protect.
    return inc;
  }
  if (isFinal(cur.status)) return stored; // final: the stored row stays exactly as it is
  const kept: ScanJob = { ...inc };
  for (const k of RESULT_KEYS) (kept as unknown as Record<string, unknown>)[k] = (cur as unknown as Record<string, unknown>)[k];
  return kept;
}

/** A number, or null for missing / empty / not-a-number (Number(null) is 0). */
export function confidenceOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' && !v.trim()) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Repair a row from the cloud or an older device (arrays, numbers, nulls). */
export function normaliseJob(j: ScanJob): ScanJob {
  const status = (SCAN_STATUSES as readonly string[]).includes(j.status) ? j.status : 'queued';
  return {
    ...j,
    status,
    pageRefs: Array.isArray(j.pageRefs) ? j.pageRefs : [],
    attempts: Number.isFinite(Number(j.attempts)) && j.attempts !== null ? Number(j.attempts) : 0,
    confidence: confidenceOrNull(j.confidence),
  };
}

// ── Errors ─────────────────────────────────────────────────────────────────

/** An HTTP failure with its status (the proxy throws these). */
export interface HttpLikeError { status?: number; message?: string; name?: string }

/**
 * Transient: worth waiting for the network, never counted as an attempt.
 * Offline, timeout / abort, network error, HTTP 5xx, 408 or 429, and the
 * service worker's "You are offline" answer (a 503 with that body).
 */
export function isTransientError(e: unknown): boolean {
  if (e == null) return false;
  const err = e as HttpLikeError & { offline?: unknown };
  if (err.offline === true) return true; // the service worker's queued-offline answer
  const status = typeof err.status === 'number' ? err.status : undefined;
  if (status !== undefined) {
    if (status >= 500 || status === 408 || status === 429) return true;
    if (status >= 400) return false;
  }
  const name = String(err.name ?? '');
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  const msg = e instanceof Error ? e.message : String((err.message ?? e) || '');
  if (/you are offline|\boffline\b|failed to fetch|networkerror|network request failed|load failed|network error|timed? ?out|took too long|aborted/i.test(msg)) return true;
  if (/\((5\d\d|408|429)\)/.test(msg)) return true;
  return false;
}

// ── Display ────────────────────────────────────────────────────────────────

export const STATUS_WORDS: Record<ScanStatus, string> = {
  queued: 'Waiting for the network',
  reading: 'Being read',
  failed: 'Could not be read',
  ready: 'Ready to confirm',
  applied: 'Applied',
  discarded: 'Discarded',
};

/** Who the scan is about, for a toast or a list ("Ada Test (TEST 0042)"). */
export function patientWords(j: Pick<ScanJob, 'patientName' | 'hospitalNumber'>): string {
  const name = (j.patientName ?? '').trim();
  const num = (j.hospitalNumber ?? '').trim();
  if (name && num) return `${name} (${num})`;
  return name || num || '';
}

/** The background-finish toast's text. */
export function readToastText(j: Pick<ScanJob, 'label' | 'patientName' | 'hospitalNumber'>): string {
  const who = patientWords(j);
  return `Scan read: ${j.label}${who ? ` — ${who}` : ''}. Confirm it in the form`;
}

/** Jobs still to be dealt with (waiting, ready or failed), newest first. */
export const isOpen = (j: Pick<ScanJob, 'status'>) => !isFinal(j.status);

export function sortNewestFirst<T extends Pick<ScanJob, 'createdAt'>>(list: T[]): T[] {
  return [...list].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

/** Section banner wording: "2 scans read and ready to confirm", "1 saved, waiting for the network". */
export function bannerLines(jobs: Pick<ScanJob, 'status'>[]): { ready: string | null; waiting: string | null; failed: string | null } {
  const n = (s: ScanStatus[]) => jobs.filter(j => s.includes(j.status)).length;
  const ready = n(['ready']);
  const waiting = n(['queued', 'reading']);
  const failed = n(['failed']);
  return {
    ready: ready ? `${ready} scan${ready === 1 ? '' : 's'} read and ready to confirm` : null,
    waiting: waiting ? `${waiting} saved, waiting for the network` : null,
    failed: failed ? `${failed} could not be read` : null,
  };
}
