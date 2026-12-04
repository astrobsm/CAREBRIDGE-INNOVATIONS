/**
 * "Measure several wounds": the batch of photos taken at one visit, and the
 * draft that keeps it on the device.
 *
 * A patient often has several wounds in one area. The clinician photographs
 * each (marker in frame) and names it, then traces and measures them one
 * after another. The batch is kept on the phone the whole time, so a page
 * reload — Android browsers often reload when the camera app takes over —
 * loses nothing that was captured or typed.
 *
 * Pure: queue transitions, the stored draft's shape and its validation, and
 * what is still required before an item can be saved. No database, sync or
 * browser dependency, so it can be unit-tested directly. The IndexedDB side
 * is batchDraftStore.ts.
 */

import type { Point, TissueRemainder, Trace } from '../../../services/planimetry';
import type { WoundAssessment } from '../monitorTypes';
import { ANATOMICAL_SITES, OTHER_OPTION, type OptionGroup } from '../../../data/anatomy';
import { newWoundProblem, type NewWoundDetails } from './woundRegistration';
import { areaProblem } from './assessmentForm';

export const BATCH_DRAFT_VERSION = 1;

/** One photograph, downscaled to the frame that is traced on. */
export interface BatchPhoto {
  id: string;
  /** JPEG data URL of the traced frame (the pixel space of its traces). */
  dataUrl: string;
  width: number;
  height: number;
  takenAt: string;
  /** A marker the detector found, in this frame's pixels: offered as a shortcut, never applied unasked. */
  detected?: { pixelsPerCm: number; method: string; label: string } | null;
}

/** Which wound a photo is of. */
export type BatchTarget =
  | { kind: 'existing'; woundId: string }
  | { kind: 'new'; wound: NewWoundDetails };

export type BatchItemStatus = 'pending' | 'skipped' | 'saved';

/** The scale and tracing on one item's photo, kept as they are drawn. */
export interface BatchTraceState {
  traces: Trace[];
  remainder?: TissueRemainder;
  scaleLine?: { a: Point; b: Point; cm: number } | null;
  pxPerCm: number | null;
  scaleLabel?: string;
  calibrationMethod: string;
  scaleReliable: boolean;
  /** The frame with the tracing drawn on, from Done. */
  annotated?: string | null;
  /** The tracing `annotated` shows (tracingKey), to tell when it is out of date. */
  annotatedKey?: string | null;
}

export interface BatchSavedRecord {
  woundId: string;
  woundLabel: string;
  assessmentId: string;
  areaCm2: number | null;
  savedAt: string;
}

/** One wound to measure. Several items may share a photo (several wounds in one frame). */
export interface BatchItem {
  id: string;
  photoId: string;
  /** The short name given to it, e.g. "Left heel – medial" or "Wound A". */
  label: string;
  target: BatchTarget | null;
  status: BatchItemStatus;
  /** Measurement and clinical values entered so far. */
  fields?: Partial<WoundAssessment>;
  trace?: BatchTraceState;
  /** A new wound already created for this item (so a retried save never creates it twice). */
  createdWoundId?: string;
  saved?: BatchSavedRecord;
}

export type BatchStage = 'capture' | 'measure';

export interface BatchDraft {
  version: typeof BATCH_DRAFT_VERSION;
  patientId: string;
  createdAt: string;
  updatedAt: string;
  stage: BatchStage;
  currentItemId: string | null;
  photos: BatchPhoto[];
  items: BatchItem[];
}

// ── Building and changing the batch ─────────────────────────────────────────

export function createDraft(patientId: string, now: string): BatchDraft {
  return {
    version: BATCH_DRAFT_VERSION,
    patientId,
    createdAt: now,
    updatedAt: now,
    stage: 'capture',
    currentItemId: null,
    photos: [],
    items: [],
  };
}

const touch = (d: BatchDraft, now: string): BatchDraft => ({ ...d, updatedAt: now });

/** The target a new item starts with: "New wound" when the patient has none yet. */
export function defaultTarget(existingWoundCount: number): BatchTarget | null {
  return existingWoundCount === 0 ? { kind: 'new', wound: {} } : null;
}

/** Add a photograph, and an item for it. */
export function addPhoto(
  d: BatchDraft,
  photo: BatchPhoto,
  itemId: string,
  now: string,
  target: BatchTarget | null = null,
): BatchDraft {
  const item: BatchItem = { id: itemId, photoId: photo.id, label: '', target, status: 'pending' };
  return touch({ ...d, photos: [...d.photos, photo], items: [...d.items, item] }, now);
}

/** "Use this photo for another wound too": another item on the same photo, placed after its siblings. */
export function addItemForPhoto(
  d: BatchDraft,
  photoId: string,
  itemId: string,
  now: string,
  target: BatchTarget | null = null,
): BatchDraft {
  if (!d.photos.some(p => p.id === photoId)) return d;
  const item: BatchItem = { id: itemId, photoId, label: '', target, status: 'pending' };
  let at = -1;
  d.items.forEach((it, i) => { if (it.photoId === photoId) at = i; });
  const items = [...d.items];
  items.splice(at + 1, 0, item);
  return touch({ ...d, items }, now);
}

export function updateItem(d: BatchDraft, itemId: string, patch: Partial<BatchItem>, now: string): BatchDraft {
  if (!d.items.some(i => i.id === itemId)) return d;
  return touch({ ...d, items: d.items.map(i => (i.id === itemId ? { ...i, ...patch } : i)) }, now);
}

/** Remove an item (never a saved one), and its photo when no other item uses it. */
export function removeItem(d: BatchDraft, itemId: string, now: string): BatchDraft {
  const item = d.items.find(i => i.id === itemId);
  if (!item || item.status === 'saved') return d;
  const items = d.items.filter(i => i.id !== itemId);
  const photos = items.some(i => i.photoId === item.photoId)
    ? d.photos
    : d.photos.filter(p => p.id !== item.photoId);
  return touch({
    ...d,
    items,
    photos,
    currentItemId: d.currentItemId === itemId ? null : d.currentItemId,
  }, now);
}

export function photoOf(d: BatchDraft, item: Pick<BatchItem, 'photoId'>): BatchPhoto | undefined {
  return d.photos.find(p => p.id === item.photoId);
}

/** How many items use this photo. */
export function itemsOnPhoto(d: BatchDraft, photoId: string): number {
  return d.items.filter(i => i.photoId === photoId).length;
}

// ── The capture stage ───────────────────────────────────────────────────────

/**
 * What is missing from an item before measuring can start: a name, and which
 * wound it is. (A new wound's registration may be completed when measuring.)
 */
export function captureProblems(item: BatchItem, existingWoundIds: ReadonlySet<string>): string[] {
  if (item.status === 'saved') return [];
  const out: string[] = [];
  if (!item.label.trim()) out.push('Give it a name');
  if (!item.target) out.push('Say which wound it is');
  else if (item.target.kind === 'existing' && !existingWoundIds.has(item.target.woundId)) {
    out.push('The chosen wound is no longer on this patient');
  }
  return out;
}

export function canStartMeasuring(d: BatchDraft, existingWoundIds: ReadonlySet<string>): boolean {
  return d.items.some(i => i.status !== 'saved')
    && d.items.every(i => captureProblems(i, existingWoundIds).length === 0);
}

// ── The measure stage ───────────────────────────────────────────────────────

/**
 * The next item to measure: the first not yet measured, in queue order;
 * once only skipped ones are left, those, starting after `afterId` so that
 * skipping moves on.
 */
export function nextToMeasure(d: BatchDraft, afterId?: string | null): BatchItem | null {
  const pending = d.items.filter(i => i.status === 'pending');
  if (pending.length) return pending[0];
  const skipped = d.items.filter(i => i.status === 'skipped');
  if (!skipped.length) return null;
  const at = afterId ? d.items.findIndex(i => i.id === afterId) : -1;
  return skipped.find(i => d.items.indexOf(i) > at) ?? skipped[0];
}

/** Start (or resume) measuring: the current item if it is still unsaved, else the next. */
export function startMeasuring(d: BatchDraft, now: string): BatchDraft {
  const current = d.items.find(i => i.id === d.currentItemId && i.status !== 'saved');
  const next = current ?? nextToMeasure(d);
  return touch({ ...d, stage: 'measure', currentItemId: next?.id ?? null }, now);
}

export function backToList(d: BatchDraft, now: string): BatchDraft {
  return touch({ ...d, stage: 'capture' }, now);
}

/** Skip this one for now: it comes back once the rest are done. */
export function skipItem(d: BatchDraft, itemId: string, now: string): BatchDraft {
  const item = d.items.find(i => i.id === itemId);
  if (!item || item.status === 'saved') return d;
  const skipped: BatchDraft = {
    ...d,
    items: d.items.map(i => (i.id === itemId ? { ...i, status: 'skipped' as const } : i)),
  };
  const next = nextToMeasure(skipped, itemId);
  return touch({ ...skipped, currentItemId: next?.id ?? null }, now);
}

/** Record an item as saved and move to the next. */
export function markSaved(d: BatchDraft, itemId: string, saved: BatchSavedRecord, now: string): BatchDraft {
  if (!d.items.some(i => i.id === itemId)) return d;
  const done: BatchDraft = {
    ...d,
    items: d.items.map(i => (i.id === itemId
      // The photo and the work are now in the assessment: the copy here is not needed.
      ? { ...i, status: 'saved' as const, saved, createdWoundId: saved.woundId, fields: undefined, trace: undefined }
      : i)),
  };
  const next = nextToMeasure(done, itemId);
  return touch({ ...done, currentItemId: next?.id ?? null }, now);
}

/** Choose an item to measure directly (from the list). */
export function measureItem(d: BatchDraft, itemId: string, now: string): BatchDraft {
  const item = d.items.find(i => i.id === itemId);
  if (!item || item.status === 'saved') return d;
  return touch({ ...d, stage: 'measure', currentItemId: itemId }, now);
}

/** "Wound 2 of 5": the item's place in the queue. */
export function queuePosition(d: BatchDraft, itemId: string): { index: number; total: number } {
  return { index: d.items.findIndex(i => i.id === itemId) + 1, total: d.items.length };
}

export function isBatchComplete(d: BatchDraft): boolean {
  return d.items.length > 0 && d.items.every(i => i.status === 'saved');
}

/** Photos whose every item is saved no longer need keeping on the device. */
export function prunePhotos(d: BatchDraft): BatchDraft {
  const needed = new Set(d.items.filter(i => i.status !== 'saved').map(i => i.photoId));
  const photos = d.photos.filter(p => needed.has(p.id));
  return photos.length === d.photos.length ? d : { ...d, photos };
}

/**
 * What is still required before an item can be saved, in plain words: an
 * area, and — for a new wound — the registration. Never saved incomplete.
 */
export function saveProblems(item: BatchItem, fields: Partial<WoundAssessment>): string[] {
  const out: string[] = [];
  const area = areaProblem(fields);
  if (area) out.push(`${area} Trace the margin with the scale set, or type the area.`);
  if (!item.target) out.push('Say which wound this is.');
  else if (item.target.kind === 'new' && !item.createdWoundId) {
    const reg = newWoundProblem(item.target.wound);
    if (reg) out.push(reg);
  }
  return out;
}

// ── The draft on the device ─────────────────────────────────────────────────

/** "Continue the unfinished batch (3 photos, saved 14:05)". */
export interface DraftSummary {
  patientId: string;
  photos: number;
  items: number;
  saved: number;
  remaining: number;
  updatedAt: string;
}

/** "14:05", or "3 Dec, 14:05" when not on `today`: when a batch was last kept. */
export function savedTimeLabel(iso: string, today: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === today.toDateString()
    ? time
    : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`;
}

export function summariseDraft(d: BatchDraft): DraftSummary {
  const saved = d.items.filter(i => i.status === 'saved').length;
  return {
    patientId: d.patientId,
    photos: d.photos.length,
    items: d.items.length,
    saved,
    remaining: d.items.length - saved,
    updatedAt: d.updatedAt,
  };
}

/** True when the draft holds anything worth offering back. */
export function hasUnfinishedWork(d: BatchDraft | null | undefined): d is BatchDraft {
  return !!d && d.items.some(i => i.status !== 'saved');
}

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function restorePhoto(v: unknown): BatchPhoto | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.dataUrl) || !v.dataUrl.startsWith('data:image/')) return null;
  const width = Number(v.width), height = Number(v.height);
  if (!(width > 0) || !(height > 0)) return null;
  const det = isObj(v.detected) && Number(v.detected.pixelsPerCm) > 0
    ? { pixelsPerCm: Number(v.detected.pixelsPerCm), method: String(v.detected.method ?? ''), label: String(v.detected.label ?? '') }
    : null;
  return { id: v.id, dataUrl: v.dataUrl, width, height, takenAt: isStr(v.takenAt) ? v.takenAt : '', detected: det };
}

function restoreTarget(v: unknown): BatchTarget | null {
  if (!isObj(v)) return null;
  if (v.kind === 'existing' && isStr(v.woundId)) return { kind: 'existing', woundId: v.woundId };
  if (v.kind === 'new') return { kind: 'new', wound: isObj(v.wound) ? { ...v.wound } : {} };
  return null;
}

function restoreTrace(v: unknown): BatchTraceState | undefined {
  if (!isObj(v) || !Array.isArray(v.traces)) return undefined;
  return {
    traces: v.traces.filter((t: unknown) => isObj(t) && isStr(t.role) && Array.isArray(t.points)) as Trace[],
    remainder: v.remainder,
    scaleLine: isObj(v.scaleLine) ? v.scaleLine as BatchTraceState['scaleLine'] : null,
    pxPerCm: Number(v.pxPerCm) > 0 ? Number(v.pxPerCm) : null,
    scaleLabel: isStr(v.scaleLabel) ? v.scaleLabel : undefined,
    calibrationMethod: isStr(v.calibrationMethod) ? v.calibrationMethod : 'none',
    scaleReliable: v.scaleReliable === true,
    annotated: isStr(v.annotated) ? v.annotated : null,
    annotatedKey: isStr(v.annotatedKey) ? v.annotatedKey : null,
  };
}

function restoreItem(v: unknown, photoIds: Set<string>): BatchItem | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.photoId)) return null;
  const status: BatchItemStatus = v.status === 'saved' || v.status === 'skipped' ? v.status : 'pending';
  const saved = status === 'saved' && isObj(v.saved) && isStr(v.saved.woundId) ? v.saved as BatchSavedRecord : undefined;
  // An unsaved item without its photo cannot be measured; a saved one no longer needs it.
  if (status === 'saved' ? !saved : !photoIds.has(v.photoId)) return null;
  return {
    id: v.id,
    photoId: v.photoId,
    label: isStr(v.label) ? v.label : '',
    target: restoreTarget(v.target),
    status,
    fields: isObj(v.fields) ? { ...v.fields } : undefined,
    trace: restoreTrace(v.trace),
    createdWoundId: isStr(v.createdWoundId) ? v.createdWoundId : undefined,
    saved,
  };
}

/**
 * A draft read back from the device, checked: anything malformed is dropped
 * rather than allowed to break the screen. Null when nothing usable is left.
 */
export function restoreDraft(raw: unknown): BatchDraft | null {
  if (!isObj(raw) || raw.version !== BATCH_DRAFT_VERSION || !isStr(raw.patientId)) return null;
  const photos = (Array.isArray(raw.photos) ? raw.photos : []).map(restorePhoto).filter(Boolean) as BatchPhoto[];
  const ids = new Set(photos.map(p => p.id));
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map((i: unknown) => restoreItem(i, ids)).filter(Boolean) as BatchItem[];
  if (!items.length) return null;
  const currentItemId = isStr(raw.currentItemId) && items.some(i => i.id === raw.currentItemId)
    ? raw.currentItemId : null;
  return {
    version: BATCH_DRAFT_VERSION,
    patientId: raw.patientId,
    createdAt: isStr(raw.createdAt) ? raw.createdAt : '',
    updatedAt: isStr(raw.updatedAt) ? raw.updatedAt : '',
    stage: raw.stage === 'measure' ? 'measure' : 'capture',
    currentItemId,
    photos,
    items,
  };
}

// ── Prefilling a new wound from its name ────────────────────────────────────

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/**
 * Read the site and side out of a name like "Left heel – medial": the listed
 * site whose words appear in it (the longest, so "Lateral malleolus" beats a
 * shorter match), and Left / Right / Bilateral / Midline. Only a suggestion,
 * to save retyping; nothing is filled when nothing matches.
 */
export function guessSiteFromLabel(
  label: string,
  groups: OptionGroup[] = ANATOMICAL_SITES,
): { anatomicalLocation?: string; bodySide?: string } {
  const text = norm(label);
  if (!text.trim()) return {};
  let best: string | undefined;
  let bestLen = 0;
  for (const g of groups) {
    for (const opt of g.options) {
      if (opt === OTHER_OPTION) continue;
      const n = norm(opt);
      if (n.trim() && text.includes(n) && n.length > bestLen) { best = opt; bestLen = n.length; }
    }
  }
  const out: { anatomicalLocation?: string; bodySide?: string } = {};
  if (best) out.anatomicalLocation = best;
  if (/ (bilateral|both) /.test(text)) out.bodySide = 'Bilateral';
  else if (/ (left|lt|l) /.test(text)) out.bodySide = 'Left';
  else if (/ (right|rt|r) /.test(text)) out.bodySide = 'Right';
  else if (/ midline /.test(text)) out.bodySide = 'Midline';
  return out;
}
