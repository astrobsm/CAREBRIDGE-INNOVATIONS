/**
 * "Scan with Claude": a photographed lab slip read by Claude vision through
 * the server proxy (/api/ai-vision, proxyVisionJson), then normalised here
 * into rows the clinician checks and edits. Pure.
 *
 * Nothing Claude returns is saved by itself: the rows are a proposal shown in
 * an editable table, and only what the clinician confirms is written.
 *
 * Identifiers: the photograph necessarily goes (it is what is read), but no
 * name or number is added to the request, the prompt tells Claude not to
 * transcribe identifiers, and any row that looks like one is dropped here.
 */
import { parseLabValue, resolveAnalyte, guessPanel, type EntryRow } from './labPanels';

export const SCAN_SYSTEM_PROMPT = `You read photographed laboratory result slips for a hospital clinician. You transcribe; you do not interpret.
Return ONLY one JSON object:
{
  "test_name": string|null,
  "sample_date": "YYYY-MM-DD"|null,
  "components": [
    {"name": string, "value": string|null, "unit": string|null, "reference_range": string|null, "flag": string|null, "readable": boolean}
  ],
  "unreadable": [string]
}
Rules:
- Transcribe exactly what is printed or written. NEVER guess, estimate, complete or correct a value, unit or range. If any character of a value is unclear, set "value": null and "readable": false.
- "value" is the result as printed, as a string (keep "<", ">" and decimal points exactly as printed). "unit" and "reference_range" only when printed on the slip for that line; otherwise null. Never supply a reference range from your own knowledge.
- "flag" only when the slip prints one (H, L, HH, LL, *, "high", "low"); otherwise null.
- "sample_date": the collection or report date printed on the slip; null if absent or unclear. Slips from Nigeria usually write dates day-first (DD/MM/YYYY).
- One entry per result line. Include culture / microscopy text results with the text as "value".
- Do NOT transcribe patient identifiers: no names, hospital or folder numbers, ages, addresses, phone numbers, or the names of doctors and laboratory staff.
- "unreadable": short notes on parts of the slip you could not read (e.g. "bottom rows blurred"). Empty array if none.
- If the image is not a laboratory result, return {"test_name": null, "sample_date": null, "components": [], "unreadable": ["not a laboratory result"]}.`;

/** The user text sent with the image: no patient details at all. */
export const SCAN_USER_TEXT = 'Transcribe the laboratory results on this slip as the JSON object described. Leave out every patient identifier.';

export interface ScanRow extends EntryRow {
  /** Local row id for the editable table. */
  id: string;
  /** Claude could read this line with confidence. */
  readable: boolean;
  /** The flag printed on the slip, if any. */
  printedFlag?: string;
  /** Why the row needs the clinician's attention before saving. */
  attention?: string;
}

export interface NormalisedScan {
  testName?: string;
  /** ISO date (local midnight) of the sample, when printed and valid. */
  sampleDate?: string;
  panelId?: string;
  rows: ScanRow[];
  unreadable: string[];
}

export const IDENTIFIER = /\b(name|surname|patient|hosp(ital)?\s*(no|number)|folder|reg(istration)?\s*no|mrn|address|phone|tel|age|sex|gender|dob|date of birth|doctor|dr\.?|physician|consultant|scientist|signature|ward|bed|lab\s*no|specimen\s*no)\b/i;

const str = (v: unknown): string | undefined => {
  if (v == null) return undefined;
  const s = String(v).trim();
  return s && !/^(null|n\/a|na|none|-|—)$/i.test(s) ? s : undefined;
};

/** A printed date → ISO (local midnight). Day-first for slashed dates; rejects impossible and future dates. */
export function parseSlipDate(input: unknown, now: Date = new Date()): string | undefined {
  const s = str(input);
  if (!s) return undefined;
  let y: number, m: number, d: number;
  let mm = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mm) { y = +mm[1]; m = +mm[2]; d = +mm[3]; }
  else if ((mm = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) {
    d = +mm[1]; m = +mm[2]; y = +mm[3]; if (y < 100) y += 2000;
  } else return undefined;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return undefined;
  if (dt.getTime() > now.getTime() + 24 * 3600_000 || y < 2000) return undefined;
  return dt.toISOString();
}

/**
 * Claude's JSON (already parsed, or raw text) → rows for the editable table.
 * Tolerates a missing or malformed reply: what cannot be used becomes an
 * empty result with a note, never an exception.
 */
export function normaliseScan(reply: unknown, now: Date = new Date()): NormalisedScan {
  let j: unknown = reply;
  if (typeof j === 'string') {
    const t = j.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    try { j = JSON.parse(t); } catch { return { rows: [], unreadable: ['Claude did not return a readable answer'] }; }
  }
  if (!j || typeof j !== 'object') return { rows: [], unreadable: ['Claude did not return a readable answer'] };
  const o = j as Record<string, unknown>;
  const list = Array.isArray(o.components) ? o.components : Array.isArray(o.results) ? o.results : [];
  const rows: ScanRow[] = [];
  const seen = new Set<string>();
  list.forEach((c, i) => {
    if (!c || typeof c !== 'object') return;
    const r = c as Record<string, unknown>;
    const name = str(r.name ?? r.test ?? r.parameter);
    if (!name || IDENTIFIER.test(name)) return;
    const rawValue = str(r.value);
    const parsed = parseLabValue(rawValue ?? '');
    const def = resolveAnalyte(name);
    const unit = str(r.unit) ?? parsed.unit;
    const readable = r.readable !== false && rawValue != null;
    const dupKey = `${def?.key ?? name.toLowerCase()}`;
    const duplicate = seen.has(dupKey);
    seen.add(dupKey);
    const printedFlag = str(r.flag) ?? parsed.printedFlag;
    let attention: string | undefined;
    if (!readable) attention = 'Unreadable on the slip: type the value or leave it blank';
    else if (duplicate) attention = 'Appears twice on the slip: keep the right one';
    else if (def && parsed.value == null) attention = 'Expected a number';
    else if (!def && parsed.value != null) attention = 'Not a test the app knows: no app range, check the printed range';
    rows.push({
      id: `scan_${i}`,
      key: def?.key,
      name,
      // The number as read (unit and printed flag split off), or the text as printed.
      value: !readable ? '' : def && parsed.value != null ? `${parsed.comparator ?? ''}${parsed.value}` : (rawValue ?? ''),
      unit,
      referenceRange: str(r.reference_range ?? r.referenceRange ?? r.range),
      readable,
      printedFlag,
      attention,
    });
  });
  const unreadable = (Array.isArray(o.unreadable) ? o.unreadable : []).map(str).filter((s): s is string => !!s).slice(0, 10);
  const testName = str(o.test_name ?? o.testName);
  const panel = guessPanel(testName, rows.map(r => r.key).filter((k): k is string => !!k));
  return { testName, sampleDate: parseSlipDate(o.sample_date ?? o.sampleDate, now), panelId: panel?.id, rows, unreadable };
}
