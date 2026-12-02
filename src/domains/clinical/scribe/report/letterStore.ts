/**
 * Kept on this device (localStorage), per the owner's brief — no schema
 * change, no sync:
 *   - the address book of report addressees, most recently used first;
 *   - each clinician's letter profile (qualifications, MDCN number override,
 *     signature image, letter footer).
 * The storage is injectable so both are tested in node.
 */
import type { Addressee } from './letter';

export interface KeyValueStore { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

const browserStore = (): KeyValueStore | null => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
};

const read = <T,>(store: KeyValueStore | null, key: string, fallback: T): T => {
  if (!store) return fallback;
  try { const raw = store.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
};
const write = (store: KeyValueStore | null, key: string, value: unknown) => {
  if (!store) return;
  store.setItem(key, JSON.stringify(value));
};

// ── Address book ─────────────────────────────────────────────────────────

export const ADDRESS_BOOK_KEY = 'astrohealth.scribe.addressees.v1';
const MAX_ADDRESSEES = 100;

const newId = () => `adr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** Saved addressees, most recently used first. */
export function listAddressees(store: KeyValueStore | null = browserStore()): Addressee[] {
  const list = read<Addressee[]>(store, ADDRESS_BOOK_KEY, []);
  return (Array.isArray(list) ? list : [])
    .filter(a => a && typeof a === 'object' && typeof a.id === 'string')
    .sort((a, b) => String(b.lastUsedAt ?? '').localeCompare(String(a.lastUsedAt ?? '')) || a.name.localeCompare(b.name));
}

const sameAddressee = (a: Addressee, b: Addressee) =>
  a.name.trim().toLowerCase() === b.name.trim().toLowerCase() && a.organisation.trim().toLowerCase() === b.organisation.trim().toLowerCase();

/**
 * Add or update an addressee (by id, or by the same name and organisation) and
 * mark it used now. Returns the stored record.
 */
export function saveAddressee(a: Addressee, store: KeyValueStore | null = browserStore(), now = new Date()): Addressee {
  const list = listAddressees(store);
  const existing = list.find(x => (a.id && x.id === a.id) || sameAddressee(x, a));
  const rec: Addressee = {
    ...a,
    id: existing?.id || a.id || newId(),
    addressLines: (a.addressLines || []).map(l => l.trim()).filter(Boolean),
    lastUsedAt: now.toISOString(),
    useCount: (existing?.useCount ?? 0) + 1,
  };
  const next = [rec, ...list.filter(x => x.id !== rec.id)].slice(0, MAX_ADDRESSEES);
  write(store, ADDRESS_BOOK_KEY, next);
  return rec;
}

export function deleteAddressee(id: string, store: KeyValueStore | null = browserStore()): void {
  write(store, ADDRESS_BOOK_KEY, listAddressees(store).filter(a => a.id !== id));
}

// ── Letter profile ───────────────────────────────────────────────────────

export interface LetterProfile {
  /** e.g. "MBBS, FWACS (Plastic Surgery)". */
  qualifications: string;
  /** Overrides the licence number on the user record. */
  mdcnNumber: string;
  /** A downscaled PNG data URL. */
  signatureDataUrl: string;
  /** Optional line printed at the foot of every letter. */
  footer: string;
}

export const emptyLetterProfile = (): LetterProfile => ({ qualifications: '', mdcnNumber: '', signatureDataUrl: '', footer: '' });

export const letterProfileKey = (userId: string) => `astrohealth.letterProfile.${userId}.v1`;

export function loadLetterProfile(userId: string | undefined, store: KeyValueStore | null = browserStore()): LetterProfile {
  if (!userId) return emptyLetterProfile();
  return { ...emptyLetterProfile(), ...read<Partial<LetterProfile>>(store, letterProfileKey(userId), {}) };
}

export function saveLetterProfile(userId: string, p: LetterProfile, store: KeyValueStore | null = browserStore()): void {
  write(store, letterProfileKey(userId), {
    qualifications: p.qualifications.trim().slice(0, 200),
    mdcnNumber: p.mdcnNumber.trim().slice(0, 40),
    signatureDataUrl: /^data:image\/png;base64,/.test(p.signatureDataUrl) ? p.signatureDataUrl : '',
    footer: p.footer.trim().slice(0, 300),
  });
}

/** In-memory store, for tests. */
export function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); } };
}
