/**
 * Where the "Measure several wounds" draft is kept: a small IndexedDB
 * database of its own, 'woundBatchDrafts', one draft per patient.
 *
 * Separate from the EMR's database (src/database) on purpose: no schema bump,
 * no sync hooks. It holds work in progress on this device only and is never
 * uploaded; once an item is saved, its assessment goes through the normal
 * synced path and its copy here is dropped.
 */

import Dexie, { type Table } from 'dexie';
import { prunePhotos, restoreDraft, summariseDraft, hasUnfinishedWork, type BatchDraft, type DraftSummary } from './batchCapture';

export const BATCH_DRAFT_DB_NAME = 'woundBatchDrafts';

class BatchDraftDatabase extends Dexie {
  drafts!: Table<BatchDraft, string>;

  constructor() {
    super(BATCH_DRAFT_DB_NAME);
    this.version(1).stores({ drafts: 'patientId, updatedAt' });
  }
}

let instance: BatchDraftDatabase | null = null;

function draftDb(): BatchDraftDatabase | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!instance) instance = new BatchDraftDatabase();
  return instance;
}

/** The unfinished batch for this patient, or null. */
export async function loadBatchDraft(patientId: string): Promise<BatchDraft | null> {
  const db = draftDb();
  if (!db) return null;
  try {
    const draft = restoreDraft(await db.drafts.get(patientId));
    return hasUnfinishedWork(draft) ? draft : null;
  } catch (e) {
    console.warn('[WoundBatch] Could not read the batch draft:', e);
    return null;
  }
}

/** Keep the batch on the device. False when it could not be kept (e.g. storage full). */
export async function saveBatchDraft(draft: BatchDraft): Promise<boolean> {
  const db = draftDb();
  if (!db) return false;
  try {
    await db.drafts.put(prunePhotos(draft));
    return true;
  } catch (e) {
    console.warn('[WoundBatch] Could not keep the batch draft:', e);
    return false;
  }
}

export async function deleteBatchDraft(patientId: string): Promise<void> {
  const db = draftDb();
  if (!db) return;
  try {
    await db.drafts.delete(patientId);
  } catch (e) {
    console.warn('[WoundBatch] Could not delete the batch draft:', e);
  }
}

/** Every unfinished batch on this device, newest first. */
export async function listBatchDrafts(): Promise<DraftSummary[]> {
  const db = draftDb();
  if (!db) return [];
  try {
    const all = await db.drafts.toArray();
    return all
      .map(restoreDraft)
      .filter(hasUnfinishedWork)
      .map(summariseDraft)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (e) {
    console.warn('[WoundBatch] Could not list batch drafts:', e);
    return [];
  }
}
