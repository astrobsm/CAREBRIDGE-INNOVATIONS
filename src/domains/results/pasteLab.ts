/**
 * "Paste results": results copied as text (a lab's WhatsApp message, an
 * email, a portal page, a PDF's text) read by Claude into the same editable
 * tables as a scanned slip. Pure: the sheet calls Claude and saves.
 *
 * Unlike a slip, pasted text often holds several tests AND several dates (a
 * cumulative report). Each test on each date becomes its own table, so every
 * date is saved as its own result and the trend charts get every point.
 *
 * Identifiers: the text is ours to clean before it leaves the device. Lines
 * that are labelled as identifiers ("Name:", "Hosp No:", "Age:") are dropped,
 * and the patient's own names, hospital number and phone numbers are replaced
 * (deidentifyText). Claude is also told not to transcribe identifiers, and
 * normaliseScan drops any row that looks like one.
 */
import { deidentifyText } from '../clinical/clerking/aiSuggestions';
import { IDENTIFIER, normaliseScan, type NormalisedScan } from './scanLab';
import type { ScanGroup } from './multiSlip';

/** The most text read at once (a long cumulative report fits easily). */
export const PASTE_MAX_CHARS = 20_000;

export const PASTE_SYSTEM_PROMPT = `You read laboratory results that a hospital clinician has pasted as text (copied from a lab's message, email, portal or report). You transcribe; you do not interpret.
Return ONLY one JSON object:
{
  "tests": [
    {
      "test_name": string|null,
      "sample_date": "YYYY-MM-DD"|null,
      "components": [
        {"name": string, "value": string|null, "unit": string|null, "reference_range": string|null, "flag": string|null, "readable": boolean}
      ],
      "unreadable": [string]
    }
  ]
}
Rules:
- One entry in "tests" per test per sample date. If the text gives the same test on several dates (a cumulative or trend report), make one entry for each date.
- Transcribe exactly what is written. NEVER guess, estimate, complete or correct a value, unit or range. If a value is ambiguous, set "value": null and "readable": false.
- "value" is the result as written, as a string (keep "<", ">" and decimal points exactly). "unit" and "reference_range" only when written in the text for that line; otherwise null. Never supply a reference range from your own knowledge.
- "flag" only when the text gives one (H, L, HH, LL, *, "high", "low"); otherwise null.
- "sample_date": the collection or report date written for that test; null if absent or unclear. Nigerian labs usually write dates day-first (DD/MM/YYYY).
- One component per result line. Include culture / microscopy text results with the text as "value".
- Do NOT transcribe patient identifiers: no names, hospital or folder numbers, ages, addresses, phone numbers, or the names of doctors and laboratory staff. Some identifiers have already been replaced with [PATIENT] or [HOSPITAL-NO]; ignore those.
- "unreadable": short notes on parts of the text you could not make sense of. Empty array if none.
- If the text holds no laboratory results, return {"tests": []}.`;

export const PASTE_USER_PREFIX = 'Transcribe the laboratory results in this pasted text as the JSON object described. Leave out every patient identifier.\n\n---\n';

/** A line that is only an identifier label and its value ("Name: …", "Hosp. No - …"). */
const IDENTIFIER_LINE = new RegExp(`^\\s*${IDENTIFIER.source}\\s*[:#=\\-–—.]`, 'i');

/**
 * The pasted text as it may be sent: identifier lines dropped, the patient's
 * own identifiers and any phone or email replaced, trimmed to the limit.
 */
export function prepPastedText(text: string, identifiers: Array<string | null | undefined>): string {
  const kept = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter(line => !IDENTIFIER_LINE.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, PASTE_MAX_CHARS);
  return deidentifyText(kept, identifiers);
}

/** Claude's reply → one normalised scan per test per date (empty ones left out). */
export function normalisePasted(reply: unknown, now: Date = new Date()): { scans: NormalisedScan[]; notes: string[] } {
  let j: unknown = reply;
  if (typeof j === 'string') {
    const t = j.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    try { j = JSON.parse(t); } catch { return { scans: [], notes: ['Claude did not return a readable answer'] }; }
  }
  if (!j || typeof j !== 'object') return { scans: [], notes: ['Claude did not return a readable answer'] };
  const o = j as Record<string, unknown>;
  // Tolerate a single test returned without the "tests" wrapper.
  const list = Array.isArray(o.tests) ? o.tests : Array.isArray(o.components) ? [o] : [];
  const scans: NormalisedScan[] = [];
  const notes: string[] = [];
  for (const t of list) {
    const s = normaliseScan(t, now);
    notes.push(...s.unreadable);
    if (s.rows.length) scans.push(s);
  }
  return { scans, notes: Array.from(new Set(notes)).slice(0, 10) };
}

const norm = (s: string | undefined) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const dayOf = (iso?: string) => (iso ? iso.slice(0, 10) : '');

/**
 * Scans → tables: the same test on the same date is one table (rows repeated
 * are kept once, first wins); the same test on another date is another table.
 * Sorted by date, oldest first (undated last), so they read like the report.
 */
export function groupPasted(scans: NormalisedScan[]): ScanGroup[] {
  const groups: ScanGroup[] = [];
  scans.forEach((scan, i) => {
    const test = scan.panelId ? `panel:${scan.panelId}` : norm(scan.testName) ? `name:${norm(scan.testName)}` : `test:${i}`;
    const key = `${test}@${dayOf(scan.sampleDate)}`;
    let g = groups.find(x => x.key === key);
    if (!g) {
      g = { key, testName: scan.testName || '', panelId: scan.panelId || '', sampleDate: scan.sampleDate, rows: [], unreadable: [], pages: [], slipIds: [] };
      groups.push(g);
    }
    if (!g.testName && scan.testName) g.testName = scan.testName;
    const have = new Set(g.rows.map(x => norm(x.name)));
    for (const row of scan.rows) {
      const n = norm(row.name);
      if (n && have.has(n)) continue;
      if (n) have.add(n);
      g.rows.push({ ...row, id: `t${i}_${row.id}` });
    }
    g.unreadable.push(...scan.unreadable);
  });
  return groups.sort((a, b) => {
    if (!a.sampleDate !== !b.sampleDate) return a.sampleDate ? -1 : 1;
    return String(a.sampleDate ?? '').localeCompare(String(b.sampleDate ?? ''));
  });
}

// ── The pasted text survives a reload (kept on this device until saved) ────

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const draftKey = (patientId: string) => `astrohealth.resultsPaste.${patientId}`;
/** A draft older than this is dropped rather than offered back. */
const DRAFT_DAYS = 3;

export function loadPasteDraft(store: KeyValueStore | null, patientId: string, now = Date.now()): string {
  if (!store) return '';
  try {
    const raw = store.getItem(draftKey(patientId));
    if (!raw) return '';
    const d = JSON.parse(raw) as { text?: unknown; at?: unknown };
    if (typeof d.text !== 'string' || typeof d.at !== 'number' || now - d.at > DRAFT_DAYS * 86_400_000) {
      store.removeItem(draftKey(patientId));
      return '';
    }
    return d.text;
  } catch {
    return '';
  }
}

export function savePasteDraft(store: KeyValueStore | null, patientId: string, text: string, now = Date.now()): void {
  if (!store) return;
  try {
    if (text.trim()) store.setItem(draftKey(patientId), JSON.stringify({ text: text.slice(0, PASTE_MAX_CHARS), at: now }));
    else store.removeItem(draftKey(patientId));
  } catch {
    /* storage full or blocked: the text stays on screen */
  }
}
