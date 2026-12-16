/**
 * The lab-slip pages photographed but not yet sent with "Read with Claude",
 * kept on this device as they are taken. A phone short of memory may reload
 * the page while the camera is open; the pages then come back instead of
 * being lost. Once "Read" saves them as a scan job, the draft is cleared.
 *
 * Its own small IndexedDB database (not Dexie, never synced): a draft is
 * device-only working state, and a schema change to the main database is not
 * needed for it.
 */
import type { CapturedPhoto } from '../photos/photoService';

const DB_NAME = 'astrohealth-drafts';
const STORE = 'slipTray';
/** A tray left longer than this is dropped rather than offered back. */
export const TRAY_DRAFT_DAYS = 3;

interface TrayDraft { patientId: string; slips: CapturedPhoto[]; at: number }

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'patientId' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  if (!db) return undefined;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = f(tx.objectStore(STORE));
      let out: T | undefined;
      if (req) req.onsuccess = () => { out = req.result; };
      tx.oncomplete = () => { db.close(); resolve(out); };
      tx.onerror = () => { db.close(); resolve(undefined); };
      tx.onabort = () => { db.close(); resolve(undefined); };
    } catch {
      db.close();
      resolve(undefined);
    }
  });
}

/** Is a stored draft still worth offering back? Pure. */
export function usableDraft(d: unknown, now = Date.now()): CapturedPhoto[] {
  if (!d || typeof d !== 'object') return [];
  const t = d as Partial<TrayDraft>;
  if (typeof t.at !== 'number' || now - t.at > TRAY_DRAFT_DAYS * 86_400_000 || !Array.isArray(t.slips)) return [];
  return t.slips.filter(s => s && typeof s.id === 'string' && typeof s.dataUrl === 'string' && s.dataUrl.startsWith('data:'));
}

export async function loadTrayDraft(patientId: string): Promise<CapturedPhoto[]> {
  const d = await run<TrayDraft>('readonly', s => s.get(patientId));
  const slips = usableDraft(d);
  if (d && !slips.length) await clearTrayDraft(patientId);
  return slips;
}

export async function saveTrayDraft(patientId: string, slips: CapturedPhoto[]): Promise<void> {
  if (!slips.length) { await clearTrayDraft(patientId); return; }
  await run('readwrite', s => s.put({ patientId, slips, at: Date.now() } satisfies TrayDraft));
}

export async function clearTrayDraft(patientId: string): Promise<void> {
  await run('readwrite', s => s.delete(patientId));
}

// ── Any scanner's pages (16 Dec 2026) ───────────────────────────────────────
// The same store keeps the document scanner's and the transfusion chart's
// pages, under a prefixed key in the `patientId` field (the store's keyPath,
// kept as it is so the database needs no new version): a lab-slip tray is
// keyed by the bare patient id, these by "document:<id>" or "transfusion:<user>".

/** Extra facts a scanner keeps with its pages (for example the chosen patient). */
export type PageDraftMeta = Record<string, string | undefined>;

export async function loadPageDraft(key: string): Promise<{ pages: CapturedPhoto[]; meta: PageDraftMeta }> {
  const d = await run<TrayDraft & { meta?: PageDraftMeta }>('readonly', s => s.get(key));
  const pages = usableDraft(d);
  if (d && !pages.length) await clearTrayDraft(key);
  return { pages, meta: (pages.length && d?.meta) || {} };
}

export async function savePageDraft(key: string, pages: CapturedPhoto[], meta: PageDraftMeta = {}): Promise<void> {
  if (!pages.length) { await clearTrayDraft(key); return; }
  await run('readwrite', s => s.put({ patientId: key, slips: pages, at: Date.now(), meta }));
}

export const clearPageDraft = clearTrayDraft;

/** URL marker: a scanner with pages not yet sent puts this in the address, so a reload reopens it. */
export const SCAN_DRAFT_PARAM = 'scanDraft';
