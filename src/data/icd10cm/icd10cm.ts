/**
 * ICD-10-CM (CDC / NCHS, public domain): every code and category heading
 * with its description, for the diagnosis picker (owner decision 19 Dec
 * 2026: the full list). The data module is about 3.3 MB, so it is imported
 * only when a picker first searches (its own lazy chunk, precached for
 * offline use like every other chunk); nothing on start-up loads it.
 *
 * ICD-10-CM is the US clinical modification of WHO ICD-10: the 3-character
 * categories match WHO ICD-10, and the extra characters add detail.
 */

export interface IcdEntry {
  /** With the dot: "L89.154". */
  code: string;
  title: string;
  /** False for a category heading ("L89 Pressure ulcer"): a valid diagnosis, but less specific. */
  billable: boolean;
}

/** "L89154" → "L89.154". */
export function formatIcdCode(raw: string): string {
  const c = raw.replace('.', '').toUpperCase();
  return c.length > 3 ? `${c.slice(0, 3)}.${c.slice(3)}` : c;
}

/** Undo the front coding of scripts/build-icd10cm.py. */
export function decodeIcd(packed: string): IcdEntry[] {
  const out: IcdEntry[] = [];
  let code = '';
  let title = '';
  for (const line of packed.split('\n')) {
    const tab = line.indexOf('\t');
    if (tab < 1) continue;
    let c = line.slice(0, tab);
    const billable = !c.endsWith('*');
    if (!billable) c = c.slice(0, -1);
    code = code.slice(0, c.charCodeAt(0) - 48) + c.slice(1);
    const d = line.slice(tab + 1);
    title = title.slice(0, d.charCodeAt(0) - 48) + d.slice(1);
    out.push({ code: formatIcdCode(code), title, billable });
  }
  return out;
}

export interface IcdIndex {
  entries: IcdEntry[];
  /** Lower-case titles, same order. */
  lower: string[];
  /** Codes without the dot, same order. */
  bare: string[];
  year: number;
}

let loading: Promise<IcdIndex> | null = null;

/** The list, decoded once per session. */
export function loadIcd10cm(): Promise<IcdIndex> {
  loading ??= import('./icd10cm.data').then(m => indexOf(decodeIcd(m.ICD10CM_PACKED), m.ICD10CM_YEAR));
  return loading;
}

export function indexOf(entries: IcdEntry[], year = 0): IcdIndex {
  return { entries, lower: entries.map(e => e.title.toLowerCase()), bare: entries.map(e => e.code.replace('.', '')), year };
}

/** Everyday words → the words the classification uses. */
const SYNONYMS: [RegExp, string][] = [
  [/\b(bed ?sores?|pressure sores?|decubitus)\b/g, 'pressure ulcer'],
  [/\bdfu\b/g, 'diabetes foot ulcer'],
  [/\bdm\b/g, 'diabetes mellitus'],
  [/\bhtn\b/g, 'hypertension'],
  [/\bscd\b/g, 'sickle-cell'],
  [/\bsickle cell\b/g, 'sickle-cell'],
  [/\bhs\b/g, 'hidradenitis suppurativa'],
  [/\buti\b/g, 'urinary tract infection'],
];

const looksLikeCode = (q: string) => /^[a-z]\d/i.test(q.trim());

/**
 * Search by code ("L89", "l89.15") or by words in any order ("sacral pressure
 * ulcer stage 4"): every word must start a word of the description. Category
 * headings and shorter descriptions first, so "pressure ulcer" shows the
 * category before its 150 sub-codes.
 */
export function searchIcd(index: IcdIndex, query: string, limit = 40): IcdEntry[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  if (looksLikeCode(q)) {
    const bare = q.replace(/[.\s]/g, '').toUpperCase();
    const hits: number[] = [];
    for (let i = 0; i < index.bare.length && hits.length < limit; i++) if (index.bare[i].startsWith(bare)) hits.push(i);
    return hits.map(i => index.entries[i]);
  }
  let text = q;
  for (const [re, to] of SYNONYMS) text = text.replace(re, to);
  const words = [...new Set(text.split(/[^a-z0-9-]+/).filter(w => w.length > 0))];
  if (!words.length) return [];
  const res = words.map(w => new RegExp(`(^|[^a-z0-9])${w.replace(/[-]/g, '\\-')}`));
  const hits: number[] = [];
  for (let i = 0; i < index.lower.length; i++) {
    const t = index.lower[i];
    if (res.every(r => r.test(t))) hits.push(i);
  }
  const startsWith = new RegExp(`^${words[0].replace(/[-]/g, '\\-')}`);
  hits.sort((a, b) => {
    const sa = startsWith.test(index.lower[a]) ? 0 : 1;
    const sb = startsWith.test(index.lower[b]) ? 0 : 1;
    if (sa !== sb) return sa - sb;
    const ha = index.entries[a].billable ? 1 : 0;
    const hb = index.entries[b].billable ? 1 : 0;
    if (ha !== hb) return ha - hb;
    return index.lower[a].length - index.lower[b].length || a - b;
  });
  return hits.slice(0, limit).map(i => index.entries[i]);
}
