/**
 * Patient-facing text from two sources — a procedure module's ConsentSpec
 * (primary, written for this app) and the education records (secondary,
 * American spelling, often the same point in other words) — merged without
 * saying anything twice. Pure.
 *
 *   britishSpelling   minimise, hospitalisation, haematoma, anaesthesia, colour…
 *   concepts          the meaning-bearing words of a line, with synonyms
 *                     folded (infected / sepsis -> infection, stitches ->
 *                     sutures, tight / shrink -> contracture, faster /
 *                     accelerate -> fast…), stop words, numbers and dates dropped
 *   nearDuplicate     two lines that make the same point
 *   dedupeNear        keep the first of each group of near duplicates
 *   mergeRiskLines    "Name: description (frequency)" lines: primary wording
 *                     kept; a secondary line on the same risk is dropped, its
 *                     frequency carried onto the primary line when it has none
 */

// ── British spelling ────────────────────────────────────────────────────────

const WORDS: Record<string, string> = {
  color: 'colour', colors: 'colours', colored: 'coloured', discolored: 'discoloured', discoloration: 'discolouration',
  hematoma: 'haematoma', hematomas: 'haematomas', hemorrhage: 'haemorrhage', hemoglobin: 'haemoglobin', anemia: 'anaemia',
  anesthesia: 'anaesthesia', anesthetic: 'anaesthetic', anesthetist: 'anaesthetist', anesthesiologist: 'anaesthetist',
  edema: 'oedema', ischemia: 'ischaemia', tumor: 'tumour', tumors: 'tumours', pediatric: 'paediatric', orthopedic: 'orthopaedic',
  behavior: 'behaviour', favorable: 'favourable', center: 'centre', fiber: 'fibre', labeled: 'labelled', counseling: 'counselling',
  leukocytes: 'leucocytes', esophagus: 'oesophagus', fetus: 'foetus', gray: 'grey', ameliorate: 'ameliorate',
};
/** -ize words that are not the -ise suffix. */
const IZE_KEEP = new Set(['size', 'sizes', 'sized', 'seize', 'seized', 'prize', 'capsize', 'resize', 'downsize', 'oversized', 'undersized']);

const matchCase = (src: string, out: string) =>
  src === src.toUpperCase() && src.length > 1 ? out.toUpperCase() : src[0] === src[0].toUpperCase() ? out[0].toUpperCase() + out.slice(1) : out;

export function britishSpelling(text: string): string {
  return text.replace(/[A-Za-z]+/g, w => {
    const lower = w.toLowerCase();
    if (WORDS[lower]) return matchCase(w, WORDS[lower]);
    if (IZE_KEEP.has(lower)) return w;
    const m = lower.match(/^(.{3,})(iz|yz)(e|es|ed|ing|ation|ations|er|ers)$/);
    if (m) return matchCase(w, `${m[1]}${m[2] === 'iz' ? 'is' : 'ys'}${m[3]}`);
    return w;
  });
}

// ── Concepts ────────────────────────────────────────────────────────────────

const STOP = new Set([
  'a', 'an', 'the', 'of', 'and', 'or', 'to', 'with', 'your', 'you', 'so', 'it', 'its', 'for', 'in', 'on', 'at', 'by', 'from',
  'may', 'can', 'be', 'is', 'are', 'was', 'will', 'which', 'that', 'this', 'as', 'if', 'not', 'any', 'some', 'more', 'less',
  'risk', 'risks', 'reduce', 'reduced', 'reducing', 'lower', 'minimise', 'decrease', 'possible', 'problem', 'problems', 'about',
  'after', 'before', 'around', 'day', 'days', 'week', 'weeks', 'month', 'months', 'year', 'years', 'also', 'own', 'need', 'needs',
  'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
]);

/** Synonyms folded to one concept, matched on the start of a word. */
const SYNONYMS: [RegExp, string][] = [
  [/^(infect|sepsis|septic)/, 'infection'],
  [/^donor/, 'donorsite'],
  [/^(fail|loss|lose|lost)/, 'fail'],
  [/^(scar|keloid|hypertroph)/, 'scar'],
  [/^(contract|tight|shrink)/, 'contracture'],
  [/^heal/, 'heal'],
  [/^(fast|quick|accelerat|speed|sooner)/, 'fast'],
  [/^(haematoma|hematoma|seroma|collection)/, 'collection'],
  [/^(bleed|haemorrhag|hemorrhag)/, 'bleed'],
  [/^(colour|color|pigment|mismatch)/, 'colour'],
  [/^(cosmetic|appearance|aesthetic|look)/, 'appearance'],
  [/^(cover|clos)/, 'cover'],
  [/^(hospital|admission|inpatient)/, 'hospital'],
  [/^(stitch|suture|staple)/, 'suture'],
  [/^(pain|sore|discomfort)/, 'pain'],
  [/^(numb|sensation|sensory)/, 'sensation'],
  [/^(swell|oedema|edema)/, 'swelling'],
  [/^(clot|thromb|embol|dvt)/, 'clot'],
  [/^(itch|pruritus)/, 'itch'],
  [/^(dry|dryness)/, 'dry'],
];

const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '') || w;

/** The concepts a line is about. */
export function concepts(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of britishSpelling(text).toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/)) {
    if (!raw || raw.length < 3 || STOP.has(raw)) continue;
    const syn = SYNONYMS.find(([re]) => re.test(raw));
    out.add(syn ? syn[1] : stem(raw));
  }
  return out;
}

const FOLDED = new Set(SYNONYMS.map(([, c]) => c));

/**
 * The same point in other words: most of the shorter line's concepts are in
 * the longer one (60%), sharing at least two — or the shorter line is a
 * single folded concept ("Reduce infection risk") that the other contains.
 */
export function nearDuplicate(a: string, b: string): boolean {
  const A = concepts(a), B = concepts(b);
  if (!A.size || !B.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  const shared = [...small].filter(x => big.has(x)).length;
  if (small.size === 1) return shared === 1 && FOLDED.has([...small][0]);
  return shared >= 2 && shared / small.size >= 0.6;
}

/** Keep the first line of each group of near duplicates (compared on `key`, default the line). */
export function dedupeNear<T>(items: T[], key: (t: T) => string = t => String(t)): T[] {
  const kept: T[] = [];
  for (const it of items) if (!kept.some(k => nearDuplicate(key(k), key(it)))) kept.push(it);
  return kept;
}

/** A line without its lead-in label ("A possible risk: ", "Smoking: "), for comparison. */
export const stripLead = (t: string) => t.replace(/^[^:]{1,40}:\s*/, '');

// ── Risk lines ──────────────────────────────────────────────────────────────

const FREQ = /\s*\(((?:about |around |approximately |up to |under |over |less than |more than )?[<>~]?\s*\d[^)]*(?:%|in \d+)[^)]*)\)\s*$/i;

export function splitRisk(line: string): { name: string; body: string; frequency?: string } {
  const m = line.match(FREQ);
  const body = m ? line.slice(0, m.index).trim() : line.trim();
  const name = body.split(/:|\(/)[0].trim();
  return { name, body, frequency: m?.[1] };
}

/**
 * Same risk: every concept of the shorter risk NAME is in the other's
 * ("Graft Failure" / "Graft failure", "Donor Site Problems" / "Donor-site
 * problems", "Contracture" / "Graft contracture"). Stricter than
 * nearDuplicate, so "Seroma after sentinel node biopsy" and "Lymphoedema
 * after sentinel node biopsy" stay two risks.
 */
export function sameRisk(a: string, b: string): boolean {
  const A = concepts(splitRisk(a).name), B = concepts(splitRisk(b).name);
  if (!A.size || !B.size) return splitRisk(a).name.toLowerCase() === splitRisk(b).name.toLowerCase();
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  return [...small].every(x => big.has(x));
}

/**
 * Primary lines first, then each secondary line only when no line already
 * states that risk; a dropped line's frequency moves onto the kept line when
 * the kept line has none.
 */
export function mergeRiskLines(primary: string[], secondary: string[]): string[] {
  const out: string[] = [];
  for (const line of [...primary, ...secondary]) {
    const i = out.findIndex(o => sameRisk(o, line));
    if (i < 0) { out.push(line); continue; }
    const kept = splitRisk(out[i]), drop = splitRisk(line);
    if (!kept.frequency && drop.frequency) out[i] = `${kept.body} (${drop.frequency})`;
  }
  return out;
}
