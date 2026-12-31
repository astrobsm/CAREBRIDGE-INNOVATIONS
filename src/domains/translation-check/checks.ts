/**
 * Translation check (owner, 30 Dec 2026): what fluent speakers ticked correct
 * and which of their corrections the owner approved, applied to the handout
 * wording at the moment a handout is built (screen and PDF alike).
 *
 * Every translated line has a stable key: a source prefix ("shared",
 * "sickle", "condition.<handout>") and the line's path in its wording table
 * ("care.2", "route.IV"). A key never names a language; the language is kept
 * beside it.
 *
 *  - An APPROVED correction replaces the printed line, but only while the
 *    English it was made against is still the English in the app: change the
 *    English and the old correction no longer applies (the line needs a new
 *    check).
 *  - A line is CHECKED when it carries an approved correction, or a fluent
 *    speaker ticked it correct against exactly this English and exactly the
 *    text now printed.
 *  - A correction that is waiting or rejected changes nothing.
 *
 * This file imports no wording (the wording files import it), so it has no
 * cycle. The snapshot is filled from the server (translationCheckService) and
 * kept on the device, so handouts printed offline use the last one fetched.
 */

export type CheckLanguage = 'pcm' | 'ig' | 'yo' | 'ha';
export const CHECK_LANGUAGES: readonly CheckLanguage[] = ['pcm', 'ig', 'yo', 'ha'];
export const isCheckLanguage = (l: string): l is CheckLanguage => (CHECK_LANGUAGES as readonly string[]).includes(l);

export interface CheckTick { key: string; language: CheckLanguage; english: string; shown: string }
export interface ApprovedCorrection { key: string; language: CheckLanguage; english: string; text: string; at: string }
export interface CheckSnapshot { ticks: CheckTick[]; approved: ApprovedCorrection[]; fetchedAt: string | null }

export const EMPTY_SNAPSHOT: CheckSnapshot = { ticks: [], approved: [], fetchedAt: null };
export const SNAPSHOT_STORAGE_KEY = 'translation-checks-v1';

let snapshot: CheckSnapshot = EMPTY_SNAPSHOT;
let approvedIdx = new Map<string, ApprovedCorrection>();
let tickIdx = new Set<string>();
let version = 0;
const listeners = new Set<() => void>();

const k2 = (language: string, key: string) => `${language}\u0000${key}`;
const k4 = (language: string, key: string, english: string, shown: string) => `${language}\u0000${key}\u0000${english}\u0000${shown}`;

function index(s: CheckSnapshot) {
  approvedIdx = new Map();
  // Newest approval per line wins.
  for (const a of [...s.approved].sort((x, y) => x.at.localeCompare(y.at))) approvedIdx.set(k2(a.language, a.key), a);
  tickIdx = new Set(s.ticks.map(t => k4(t.language, t.key, t.english, t.shown)));
}

function storage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

function valid(x: unknown): x is CheckSnapshot {
  const s = x as CheckSnapshot;
  return !!s && Array.isArray(s.ticks) && Array.isArray(s.approved);
}

/** Replace the snapshot (from the server, or a test). Kept on the device. */
export function setTranslationChecks(s: CheckSnapshot, persist = true): void {
  snapshot = {
    ticks: s.ticks.filter(t => isCheckLanguage(t.language)),
    approved: s.approved.filter(a => isCheckLanguage(a.language) && a.text.trim()),
    fetchedAt: s.fetchedAt ?? null,
  };
  index(snapshot);
  version++;
  if (persist) {
    try { storage()?.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot)); } catch { /* full or blocked: the in-memory copy still applies */ }
  }
  listeners.forEach(f => f());
}

export const getTranslationChecks = (): CheckSnapshot => snapshot;
export const translationChecksVersion = (): number => version;
export function subscribeTranslationChecks(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** Load the last snapshot kept on this device (start-up). */
export function loadStoredTranslationChecks(): void {
  try {
    const raw = storage()?.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (valid(s)) setTranslationChecks(s, false);
  } catch { /* a damaged copy is ignored */ }
}
loadStoredTranslationChecks();

/** The text to print for one line: an approved correction made against this English, else the app's own text. */
export function effectiveText(language: string, key: string, english: string, bundled: string): string {
  if (!isCheckLanguage(language)) return bundled;
  const a = approvedIdx.get(k2(language, key));
  return a && a.english === english ? a.text : bundled;
}

/** Has a fluent speaker checked this line as it is printed now? */
export function isLineChecked(language: string, key: string, english: string, bundled: string): boolean {
  if (!isCheckLanguage(language)) return true;
  const a = approvedIdx.get(k2(language, key));
  if (a && a.english === english) return true;
  return tickIdx.has(k4(language, key, english, bundled));
}

/** The approved correction that is in force for a line (null when none). */
export function approvedFor(language: string, key: string, english: string): ApprovedCorrection | null {
  if (!isCheckLanguage(language)) return null;
  const a = approvedIdx.get(k2(language, key));
  return a && a.english === english ? a : null;
}

// ── Wording tables ───────────────────────────────────────────────────────────

export interface Leaf { path: string; value: string }

/** Every string in a wording object, with its path ("care.2", "route.IV"), in a fixed order. */
export function flattenStrings(obj: unknown, path = ''): Leaf[] {
  if (typeof obj === 'string') return [{ path, value: obj }];
  const join = (p: string) => (path ? `${path}.${p}` : p);
  if (Array.isArray(obj)) return obj.flatMap((v, i) => flattenStrings(v, join(String(i))));
  if (obj && typeof obj === 'object') return Object.keys(obj).flatMap(k => flattenStrings((obj as Record<string, unknown>)[k], join(k)));
  return [];
}

export interface LinePair { key: string; english: string; translated: string }

/** The English and the translation of one wording table, line by line (paths missing from the English are left out). */
export function pairLines(prefix: string, english: unknown, translated: unknown): LinePair[] {
  const en = new Map(flattenStrings(english).map(l => [l.path, l.value]));
  return flattenStrings(translated)
    .filter(l => en.has(l.path))
    .map(l => ({ key: `${prefix}.${l.path}`, english: en.get(l.path) as string, translated: l.value }));
}

function withPath(node: unknown, english: unknown, prefix: string, language: string, path: string): unknown {
  if (typeof node === 'string') {
    return typeof english === 'string' ? effectiveText(language, `${prefix}.${path}`, english, node) : node;
  }
  const join = (p: string) => (path ? `${path}.${p}` : p);
  if (Array.isArray(node)) {
    const en = Array.isArray(english) ? english : [];
    return node.map((v, i) => withPath(v, en[i], prefix, language, join(String(i))));
  }
  if (node && typeof node === 'object') {
    const en = (english && typeof english === 'object' ? english : {}) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(node)) out[k] = withPath((node as Record<string, unknown>)[k], en[k], prefix, language, join(k));
    return out;
  }
  return node;
}

/** A translated wording table with the approved corrections in place (English: unchanged). Pure apart from the snapshot. */
export function withApproved<T>(english: T, translated: T, prefix: string, language: string): T {
  if (!isCheckLanguage(language) || approvedIdx.size === 0) return translated;
  return withPath(translated, english, prefix, language, '') as T;
}

/** Lines of a wording table not yet checked by a fluent speaker (English: none). */
export function uncheckedLines(prefix: string, english: unknown, translated: unknown, language: string): LinePair[] {
  if (!isCheckLanguage(language)) return [];
  return pairLines(prefix, english, translated).filter(p => !isLineChecked(language, p.key, p.english, p.translated));
}

/** Every line of these tables checked in this language? */
export function allLinesChecked(language: string, tables: Array<{ prefix: string; english: unknown; translated: unknown }>): boolean {
  if (!isCheckLanguage(language)) return true;
  return tables.every(t => uncheckedLines(t.prefix, t.english, t.translated, language).length === 0);
}

/** The {placeholders} a line uses, sorted ("{cups}", "{n}"). A correction must keep the same ones. */
export function placeholdersOf(text: string): string[] {
  return [...new Set(text.match(/\{[a-z]+\}/gi) ?? [])].sort();
}
export function samePlaceholders(a: string, b: string): boolean {
  return placeholdersOf(a).join('|') === placeholdersOf(b).join('|');
}
