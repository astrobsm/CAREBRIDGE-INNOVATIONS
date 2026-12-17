/**
 * Where "Clinic photos" are kept until they are assigned: a small IndexedDB
 * database of its own, 'woundClinicPhotos', one row per set.
 *
 * Like the batch drafts (batchDraftStore.ts) it is separate from the EMR's
 * database on purpose: no schema bump, no sync hooks, never uploaded. These
 * photos belong to nobody yet, so they stay on this phone; once a set is
 * assigned, its wound photos move into that patient's batch and the set is
 * deleted.
 */

import Dexie, { type Table } from 'dexie';
import { loadBatchDraft, saveBatchDraft } from './batchDraftStore';
import { isEmptySet, mergeSetIntoDraft, restoreSet, type ClinicSet } from './clinicPhotos';

export const CLINIC_PHOTO_DB_NAME = 'woundClinicPhotos';

class ClinicPhotoDatabase extends Dexie {
  sets!: Table<ClinicSet, string>;

  constructor() {
    super(CLINIC_PHOTO_DB_NAME);
    this.version(1).stores({ sets: 'id, createdAt' });
  }
}

let instance: ClinicPhotoDatabase | null = null;

function clinicDb(): ClinicPhotoDatabase | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!instance) instance = new ClinicPhotoDatabase();
  return instance;
}

/** Every set waiting on this phone, oldest first (the order they were taken). */
export async function listClinicSets(): Promise<ClinicSet[]> {
  const db = clinicDb();
  if (!db) return [];
  try {
    const all = await db.sets.toArray();
    return (all.map(restoreSet).filter(Boolean) as ClinicSet[])
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch (e) {
    console.warn('[ClinicPhotos] Could not read the clinic photos:', e);
    return [];
  }
}

/** Keep a set (an empty one is deleted). False when it could not be kept, e.g. storage full. */
export async function saveClinicSet(set: ClinicSet): Promise<boolean> {
  const db = clinicDb();
  if (!db) return false;
  try {
    if (isEmptySet(set)) await db.sets.delete(set.id);
    else await db.sets.put(set);
    return true;
  } catch (e) {
    console.warn('[ClinicPhotos] Could not keep the clinic photos:', e);
    return false;
  }
}

export async function deleteClinicSet(id: string): Promise<void> {
  const db = clinicDb();
  if (!db) return;
  try {
    await db.sets.delete(id);
  } catch (e) {
    console.warn('[ClinicPhotos] Could not delete a clinic photo set:', e);
  }
}

/**
 * Move a set's wound photos into the patient's "Measure several wounds"
 * batch, then delete the set. The batch is written first, so a failure part
 * way leaves the photos in the set; repeating it never adds a photo twice.
 */
export async function assignClinicSet(setId: string, patientId: string, existingWoundCount: number): Promise<number> {
  const db = clinicDb();
  if (!db) throw new Error('Photos cannot be kept on this browser.');
  const set = restoreSet(await db.sets.get(setId));
  if (!set) throw new Error('Those photos are no longer on this phone.');
  const draft = await loadBatchDraft(patientId);
  const merged = mergeSetIntoDraft(draft, set, patientId, existingWoundCount, new Date().toISOString(), () => crypto.randomUUID());
  if (!(await saveBatchDraft(merged))) throw new Error('Could not keep the photos with the patient (is the phone\'s storage full?).');
  await db.sets.delete(setId);
  return merged.items.filter(i => i.status !== 'saved').length;
}

// ── The set being photographed ──────────────────────────────────────────────

/** Kept for this tab only, so a reload while the camera is open goes back to the same patient's set. */
export const CLINIC_CAPTURE_SESSION_KEY = 'woundClinicPhotos.capturing';

export function capturingSetId(): string | null {
  try { return sessionStorage.getItem(CLINIC_CAPTURE_SESSION_KEY); } catch { return null; }
}

export function rememberCapturing(id: string | null): void {
  try {
    if (id) sessionStorage.setItem(CLINIC_CAPTURE_SESSION_KEY, id);
    else sessionStorage.removeItem(CLINIC_CAPTURE_SESSION_KEY);
  } catch { /* private mode: the waiting list still has the photos */ }
}
