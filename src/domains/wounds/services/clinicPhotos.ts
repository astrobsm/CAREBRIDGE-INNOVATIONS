/**
 * "Clinic photos": wound photographs taken in a busy clinic before anyone is
 * identified, sorted into one set per patient, and assigned to the patient
 * later in the consulting room.
 *
 * The clinician works alone: at the bedside there is time only to photograph.
 * Each patient's set should start with a photo of their folder or name tag
 * (the identification photo), then the wounds, each with an optional short
 * note ("left heel"). "Next patient" starts a new set.
 *
 * In the consulting room each set is assigned to a patient: the identification
 * photo is shown large beside the chosen patient's name and hospital number,
 * and only once that is confirmed do the wound photos move into the patient's
 * "Measure several wounds" batch (batchCapture.ts), where they are named,
 * matched to a wound, traced and saved as usual. The identification photo is
 * used only for matching and is never saved to the patient's record.
 *
 * Pure: the set's shape, its changes, the stored form's validation and the
 * move into a batch. The IndexedDB side is clinicPhotoStore.ts.
 */

import {
  addPhoto, backToList, createDraft, defaultTarget, guessSiteFromLabel, updateItem,
  type BatchDraft, type BatchPhoto, type BatchTarget,
} from './batchCapture';
import { blankNewWound } from './woundRegistration';

export const CLINIC_SET_VERSION = 1;

/** One photograph in a set: a wound, or the patient's folder / name tag. */
export interface ClinicPhoto extends BatchPhoto {
  /** The photo of the folder or name tag that says whose set this is. */
  isIdPhoto: boolean;
  /** A short note typed at the bedside, e.g. "left heel". Becomes the wound's name. */
  note: string;
}

/** The photos of one patient, not yet assigned to anyone. */
export interface ClinicSet {
  version: typeof CLINIC_SET_VERSION;
  id: string;
  createdAt: string;
  updatedAt: string;
  photos: ClinicPhoto[];
}

export function createSet(id: string, now: string): ClinicSet {
  return { version: CLINIC_SET_VERSION, id, createdAt: now, updatedAt: now, photos: [] };
}

const touch = (s: ClinicSet, now: string): ClinicSet => ({ ...s, updatedAt: now });

/**
 * Add a photo. An identification photo goes first, and replaces an earlier
 * one (a set has one); a wound photo goes at the end.
 */
export function addClinicPhoto(s: ClinicSet, photo: BatchPhoto, isIdPhoto: boolean, now: string): ClinicSet {
  const p: ClinicPhoto = { ...photo, isIdPhoto, note: '' };
  const photos = isIdPhoto
    ? [p, ...s.photos.filter(x => !x.isIdPhoto)]
    : [...s.photos, p];
  return touch({ ...s, photos }, now);
}

export function setPhotoNote(s: ClinicSet, photoId: string, note: string, now: string): ClinicSet {
  if (!s.photos.some(p => p.id === photoId)) return s;
  return touch({ ...s, photos: s.photos.map(p => (p.id === photoId ? { ...p, note } : p)) }, now);
}

export function removeClinicPhoto(s: ClinicSet, photoId: string, now: string): ClinicSet {
  if (!s.photos.some(p => p.id === photoId)) return s;
  return touch({ ...s, photos: s.photos.filter(p => p.id !== photoId) }, now);
}

/**
 * "This is the folder / name tag" (or not): a photo taken as a wound photo
 * by mistake, or the other way round. Only one identification photo per set;
 * it is moved to the front.
 */
export function markIdPhoto(s: ClinicSet, photoId: string, isId: boolean, now: string): ClinicSet {
  const target = s.photos.find(p => p.id === photoId);
  if (!target) return s;
  if (!isId) {
    return touch({ ...s, photos: s.photos.map(p => (p.id === photoId ? { ...p, isIdPhoto: false } : p)) }, now);
  }
  const rest = s.photos
    .filter(p => p.id !== photoId)
    .map(p => (p.isIdPhoto ? { ...p, isIdPhoto: false } : p));
  return touch({ ...s, photos: [{ ...target, isIdPhoto: true }, ...rest] }, now);
}

/**
 * "Next patient" was forgotten: split the set so that this photo and every
 * one after it form a new set. Nothing happens on the first photo.
 */
export function splitSetAt(s: ClinicSet, photoId: string, newSetId: string, now: string): [ClinicSet, ClinicSet] | null {
  const at = s.photos.findIndex(p => p.id === photoId);
  if (at <= 0) return null;
  return [
    touch({ ...s, photos: s.photos.slice(0, at) }, now),
    { version: CLINIC_SET_VERSION, id: newSetId, createdAt: s.photos[at].takenAt || now, updatedAt: now, photos: s.photos.slice(at) },
  ];
}

export const idPhotoOf = (s: ClinicSet): ClinicPhoto | undefined => s.photos.find(p => p.isIdPhoto);
export const woundPhotosOf = (s: ClinicSet): ClinicPhoto[] => s.photos.filter(p => !p.isIdPhoto);

/** A set with no photo in it is not worth keeping. */
export const isEmptySet = (s: ClinicSet): boolean => s.photos.length === 0;

/** What stops a set from being assigned, in plain words; empty when it can be. */
export function assignProblems(s: ClinicSet): string[] {
  return woundPhotosOf(s).length ? [] : ['There are no wound photos in this set.'];
}

/** "10:42" or "10:42–10:51": when a set's photos were taken. */
export function takenTimeLabel(s: ClinicSet, today: Date = new Date()): string {
  const times = s.photos.map(p => new Date(p.takenAt)).filter(d => !Number.isNaN(d.getTime()));
  if (!times.length) return '';
  times.sort((a, b) => a.getTime() - b.getTime());
  const hm = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const first = times[0], last = times[times.length - 1];
  const day = first.toDateString() === today.toDateString()
    ? ''
    : `${first.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, `;
  return hm(first) === hm(last) ? `${day}${hm(first)}` : `${day}${hm(first)}–${hm(last)}`;
}

// ── Moving a set into the patient's batch ───────────────────────────────────

/**
 * The patient's batch with this set's wound photos added: each becomes an
 * item named from its note, with "New wound" (site and side read from the
 * note) when the patient has no wounds yet. The identification photo is left
 * out. Safe to repeat: a photo already in the batch is not added twice.
 */
export function mergeSetIntoDraft(
  draft: BatchDraft | null,
  set: ClinicSet,
  patientId: string,
  existingWoundCount: number,
  now: string,
  newId: () => string,
): BatchDraft {
  if (draft && draft.patientId !== patientId) throw new Error('That batch belongs to another patient.');
  let d = draft ?? createDraft(patientId, now);
  const have = new Set(d.photos.map(p => p.id));
  for (const p of woundPhotosOf(set)) {
    if (have.has(p.id)) continue;
    const { isIdPhoto: _id, note, ...photo } = p;
    const label = note.trim();
    let target: BatchTarget | null = defaultTarget(existingWoundCount);
    if (target?.kind === 'new' && label) {
      target = { kind: 'new', wound: { ...blankNewWound(), ...guessSiteFromLabel(label) } };
    }
    const itemId = newId();
    d = addPhoto(d, photo, itemId, now, target);
    if (label) d = updateItem(d, itemId, { label }, now);
  }
  // Naming and choosing the wound come first.
  return backToList(d, now);
}

// ── The stored form ─────────────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function restorePhoto(v: unknown): ClinicPhoto | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.dataUrl) || !v.dataUrl.startsWith('data:image/')) return null;
  const width = Number(v.width), height = Number(v.height);
  if (!(width > 0) || !(height > 0)) return null;
  const det = isObj(v.detected) && Number(v.detected.pixelsPerCm) > 0
    ? { pixelsPerCm: Number(v.detected.pixelsPerCm), method: String(v.detected.method ?? ''), label: String(v.detected.label ?? '') }
    : null;
  return {
    id: v.id,
    dataUrl: v.dataUrl,
    width,
    height,
    takenAt: isStr(v.takenAt) ? v.takenAt : '',
    detected: det,
    isIdPhoto: v.isIdPhoto === true,
    note: isStr(v.note) ? v.note : '',
  };
}

/** A set read back from the device, checked; null when nothing usable is left. */
export function restoreSet(raw: unknown): ClinicSet | null {
  if (!isObj(raw) || raw.version !== CLINIC_SET_VERSION || !isStr(raw.id)) return null;
  const photos = (Array.isArray(raw.photos) ? raw.photos : []).map(restorePhoto).filter(Boolean) as ClinicPhoto[];
  if (!photos.length) return null;
  // One identification photo, first.
  const id = photos.find(p => p.isIdPhoto);
  const ordered = id ? [id, ...photos.filter(p => p !== id).map(p => ({ ...p, isIdPhoto: false }))] : photos;
  return {
    version: CLINIC_SET_VERSION,
    id: raw.id,
    createdAt: isStr(raw.createdAt) ? raw.createdAt : '',
    updatedAt: isStr(raw.updatedAt) ? raw.updatedAt : '',
    photos: ordered,
  };
}
