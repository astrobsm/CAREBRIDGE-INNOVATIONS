/**
 * The visit page's photos waiting to be sent, in the phone's IndexedDB (a
 * photo is up to 250 kB: localStorage, about 5 MB for everything, is too
 * small). One object store keyed by PendingPhoto.key. Falls back to memory
 * (kept until the tab closes) when IndexedDB is unavailable, e.g. some
 * private-browsing modes. Never holds the PIN.
 */

import { createMemoryPhotoStore, type PendingPhoto, type PhotoStore } from './photoQueue';

const DB_NAME = 'hc-visit-photos';
const STORE = 'photos';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'key' }).createIndex('scope', 'scope');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(d: IDBDatabase, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = f(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function createIdbPhotoStore(): PhotoStore {
  if (typeof indexedDB === 'undefined') return createMemoryPhotoStore();
  let dbp: Promise<IDBDatabase> | null = null;
  const memory = createMemoryPhotoStore();
  let failed = false;
  const db = () => (dbp ??= open().catch(e => { failed = true; throw e; }));
  return {
    async list(scope) {
      if (failed) return memory.list(scope);
      try {
        const rows = await run(await db(), 'readonly', s => s.index('scope').getAll(scope) as IDBRequest<PendingPhoto[]>);
        return [...rows, ...(await memory.list(scope))].sort((a, b) => (a.takenAt < b.takenAt ? -1 : 1));
      } catch { return memory.list(scope); }
    },
    async put(p) {
      try { if (!failed) { await run(await db(), 'readwrite', s => s.put(p)); return; } } catch { /* fall back */ }
      await memory.put(p);
    },
    async remove(key) {
      await memory.remove(key);
      try { if (!failed) await run(await db(), 'readwrite', s => s.delete(key)); } catch { /* nothing kept */ }
    },
  };
}
