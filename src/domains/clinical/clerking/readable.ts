/**
 * Turns a clerking write-up (the stored prose summary, the generated note, or
 * free text a clinician or Claude wrote) into sections the screen can show
 * readably: a bold caption per section, a bold lead-in for "Heading — …" or
 * "Heading: …" sentences, and every value in bold beside a plain label.
 *
 * Pure and forgiving: nothing is dropped. Text it cannot read as fields is
 * shown as an ordinary sentence with its numbers in bold.
 */

export interface Run { text: string; strong?: boolean }
export interface Field { label?: string; value: Run[] }
export type ReadableLine =
  | { kind: 'text'; runs: Run[]; bullet?: boolean }
  | { kind: 'fields'; lead?: string; fields: Field[]; bullet?: boolean };
export interface ReadableSection { title?: string; lines: ReadableLine[] }

/** Values longer than this read better unbolded (numbers stay bold). */
const BOLD_LIMIT = 90;
const MAX_HEADING = 60;

// Numbers with an optional unit: 92, 38.4 °C, 120/80 mmHg, 12%, 3 months.
const NUMBER = /\d+(?:[.,/:]\d+)*(?:\s?(?:%|°C|°|mmHg|bpm|\/min|kg\/m²|kg|g\/dL|mmol\/L|cm|mm|mL|ml|L|mg|g|hours?|hrs?|mins?|minutes?|days?|weeks?|months?|years?|yrs?)\b|%)?/g;

/** Bold the numbers (with their units) in a run of plain text. */
export function emphasiseNumbers(text: string): Run[] {
  const out: Run[] = [];
  let last = 0;
  for (const m of text.matchAll(NUMBER)) {
    const at = m.index ?? 0;
    // Skip digits inside words ("ICD10", "B12" stays as it is).
    if (at > 0 && /[A-Za-z]/.test(text[at - 1])) continue;
    if (at > last) out.push({ text: text.slice(last, at) });
    out.push({ text: m[0], strong: true });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}

/** Split on a separator, but never inside brackets. */
export function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    else if (depth === 0 && s.startsWith(sep, i)) {
      out.push(s.slice(start, i));
      start = i + sep.length;
      i += sep.length - 1;
    }
  }
  out.push(s.slice(start));
  return out.map(x => x.trim()).filter(Boolean);
}

/** The first top-level occurrence of any separator: [index, separator]. */
function firstTop(s: string, seps: string[]): [number, string] | null {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    else if (depth === 0) for (const sep of seps) if (s.startsWith(sep, i)) return [i, sep];
  }
  return null;
}

const ABBREV = /\b(Dr|Mr|Mrs|Ms|Prof|vs|approx|e\.g|i\.e|etc)\.\s/g;

/** Split prose into sentences without lookbehind (older phones lack it). */
export function splitSentences(text: string): string[] {
  const guarded = text.replace(ABBREV, (m) => m.replace('. ', '.\u0001'));
  const parts = guarded
    .replace(/([.!?])\s+(?=[A-Z(•])/g, '$1\u0000')
    .split('\u0000')
    .map(s => s.replace(/\u0001/g, ' ').trim())
    .filter(Boolean);
  // A list number ("1.") belongs to the sentence after it.
  const out: string[] = [];
  for (const s of parts) {
    if (out.length && /^\d{1,3}\.$/.test(out[out.length - 1])) out[out.length - 1] += ` ${s}`;
    else out.push(s);
  }
  return out;
}

function stripStop(s: string) { return s.replace(/\s*\.\s*$/, ''); }

function valueRuns(v: string): Run[] {
  return v.length <= BOLD_LIMIT ? [{ text: v, strong: true }] : emphasiseNumbers(v);
}

/** "label: value" (top-level colon, short label) or just a value. */
export function parseField(item: string): Field {
  const hit = firstTop(item, [': ']);
  if (hit) {
    const label = item.slice(0, hit[0]).trim();
    const value = item.slice(hit[0] + hit[1].length).trim();
    if (label && value && label.length <= 80) return { label, value: valueRuns(value) };
  }
  return { value: valueRuns(item) };
}

function plausibleHeading(heading: string): boolean {
  const h = heading.replace(/^\d{1,3}\.\s+/, ''); // "1. Leg ulcer — 2 weeks"
  if (h.length < 2 || h.length > MAX_HEADING) return false;
  if (/[;.]/.test(h)) return false;
  if (h.split(/\s+/).length > 9) return false;
  return /^[A-Z(]/.test(h);
}

/** One sentence (or line) as a field line when it has a lead-in, else text. */
export function sentenceLine(raw: string, bullet = false): ReadableLine {
  const s = stripStop(raw.trim());
  const hit = firstTop(s, [' — ', ': ']);
  if (hit) {
    const lead = s.slice(0, hit[0]).trim();
    const rest = s.slice(hit[0] + hit[1].length).trim();
    if (rest && plausibleHeading(lead)) {
      return { kind: 'fields', lead, fields: splitTop(rest, '; ').map(parseField), bullet };
    }
  }
  return { kind: 'text', runs: emphasiseNumbers(raw.trim()), bullet };
}

// ── Prose summaries ─────────────────────────────────────────────────────────

const PROSE_TITLES: Array<[RegExp, string]> = [
  [/\b(presented with|was clerked)\b/, 'Presentation'],
  [/^Follow-up review\b/, 'Follow-up review'],
  [/^On examination\b/, 'Examination'],
  [/^(Impression|Problem list|Risk assessments)\b/, 'Impression and problems'],
  [/^(The agreed plan|Plan progress|New problems|Added to the plan)\b/, 'Plan'],
];
const BACKGROUND = /\b(Past medical history|There is no history of|No regular medicines|Current medicines|medication history|No known drug allergies|Allergies:|Allergy status|allergy history|Surgical history|Social history|Family history)\b/;

function proseTitle(paragraph: string, first: string): string | undefined {
  for (const [re, title] of PROSE_TITLES) if (re.test(first)) return title;
  if (BACKGROUND.test(paragraph)) return 'Background history';
  if (/\b(improving|worsening|unchanged|resolved)\b/i.test(first) || /^Not reviewed at this visit/.test(first)) return 'Problems reviewed';
  if (/^(Next review|Complications found)\b/.test(first)) return 'Conditions';
  return undefined;
}

const LEAD_INS = /^(The agreed plan is as follows\.?|Added to the plan:?)$/;

function proseSections(text: string): ReadableSection[] {
  const paragraphs = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  return paragraphs.map(p => {
    const sentences = p.split('\n').flatMap(line => {
      const t = line.trim();
      if (!t) return [];
      if (/^[•\-*]\s+/.test(t)) return [{ s: t.replace(/^[•\-*]\s+/, ''), bullet: true }];
      return splitSentences(t).map(s => ({ s, bullet: false }));
    });
    const title = proseTitle(p, sentences[0]?.s ?? '');
    const kept = title === 'Plan' ? sentences.filter(x => !LEAD_INS.test(x.s)) : sentences;
    return { title, lines: kept.map(x => sentenceLine(x.s, x.bullet)) };
  }).filter(s => s.lines.length);
}

// ── The generated note (UPPER-CASE section lines) ──────────────────────────

function isTitleLine(line: string): boolean {
  const t = line.trim();
  return t.length >= 4 && /[A-Z]{3}/.test(t) && t === t.toUpperCase() && !/[a-z]/.test(t) && !/^[•\-*\d]/.test(t);
}

/** "PAST MEDICAL HISTORY" → "Past medical history". */
export function sentenceCase(t: string): string {
  const lower = t.trim().toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function noteSections(text: string): ReadableSection[] {
  const out: ReadableSection[] = [];
  let cur: ReadableSection = { lines: [] };
  const push = () => { if (cur.title || cur.lines.length) out.push(cur); };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const t = raw.trim();
    if (!t) continue;
    if (isTitleLine(t)) { push(); cur = { title: sentenceCase(t), lines: [] }; continue; }
    const bullet = /^[•\-*]\s+/.test(t);
    const body = bullet ? t.replace(/^[•\-*]\s+/, '') : t;
    if (body.includes(' · ')) {
      cur.lines.push({ kind: 'fields', fields: splitTop(body, ' · ').map(parseField), bullet });
    } else if (/:$/.test(body) && body.length <= 90) {
      cur.lines.push({ kind: 'fields', lead: body.replace(/:$/, ''), fields: [] });
    } else {
      for (const s of splitSentences(body)) cur.lines.push(sentenceLine(s, bullet));
    }
  }
  push();
  return out;
}

/** Sections of any clerking text, ready to render. */
export function readableClerking(text: string | null | undefined): ReadableSection[] {
  const t = String(text ?? '').trim();
  if (!t) return [];
  const lines = t.replace(/\r\n?/g, '\n').split('\n');
  const titled = lines.filter(isTitleLine).length;
  return titled >= 2 || (titled === 1 && isTitleLine(lines[0])) ? noteSections(t) : proseSections(t);
}

// ── Print ──────────────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const runsHtml = (runs: Run[]) => runs.map(r => (r.strong ? `<b>${esc(r.text)}</b>` : esc(r.text))).join('');

/** The same layout as HTML, for printing. */
export function readableHtml(sections: ReadableSection[]): string {
  return sections.map(sec => {
    const lines = sec.lines.map(l => {
      const cls = l.bullet ? ' class="b"' : '';
      if (l.kind === 'text') return `<p${cls}>${runsHtml(l.runs)}</p>`;
      const fields = l.fields.map(f => `<span class="f">${f.label ? `${esc(f.label)}: ` : ''}${runsHtml(f.value)}</span>`).join('<span class="s"> · </span>');
      return `<p${cls}>${l.lead ? `<b class="lead">${esc(l.lead)}</b>${fields ? ' — ' : ''}` : ''}${fields}</p>`;
    }).join('');
    return `<section>${sec.title ? `<h3>${esc(sec.title)}</h3>` : ''}${lines}</section>`;
  }).join('');
}

/** Print styles matching the screen layout. */
export const READABLE_PRINT_CSS =
  'body{font:13.2px/1.75 system-ui,sans-serif;margin:24px;color:#1f2937}h2{font-size:17px;margin:0 0 12px}'
  + 'h3{font-size:14.5px;margin:16px 0 4px;padding-left:8px;border-left:4px solid #10b981;color:#064e3b}'
  + 'p{margin:2px 0 6px}p.b{padding-left:14px;text-indent:-10px}p.b:before{content:"• ";color:#6b7280}'
  + 'b{color:#111827}b.lead{color:#065f46}.s{color:#9ca3af}';
