/**
 * Lab results entry on the patient page. Pure, so it is tested without a
 * database or a browser.
 *
 *   LAB_PANELS          the common panels a clinician types in (FBC, E/U/Cr,
 *                       LFT, glucose/HbA1c, CRP/ESR, albumin, clotting,
 *                       urinalysis, wound MCS), each with its components
 *   resolveAnalyte      a printed or typed test name → the analyte dictionary
 *   parseLabValue       "4.5 x10^9/L", "<5", "12.3 H", "1,250" → number, unit, flag
 *   gradeValue          a value against the printed range (the lab's own) or,
 *                       failing that, the dictionary range; criticals always
 *                       from the dictionary
 *   buildResultRows     entry rows (typed or read from a slip) → the
 *                       InvestigationResult rows saved on db.investigations
 *
 * Ranges, critical limits and unit conversion come from ONE source: the
 * clinician-assistant analyte dictionary (engine/referenceRanges.ts), the same
 * one the clerking plan's results are graded with. investigationLabService's
 * older `referenceRanges` map is a 16-entry subset of it without sex-specific
 * intervals, so it is not used here.
 */
import { ANALYTE_BY_KEY, SYNONYM_INDEX, isCompositeProteinName, refFor, describeRange, type AnalyteDef, type Range } from '../clinician-assistant/services/engine/referenceRanges';
import { UNIT_RULES, normaliseUnitToken, round, unitRuleFor, isBunName } from '../clinician-assistant/services/engine/units';
import type { Investigation, InvestigationResult } from '../../types';

export type Sex = 'male' | 'female' | 'unspecified';

/** A qualitative component (urinalysis dipstick, culture report). */
export interface QualitativeDef { key: string; label: string; options?: string[]; multiline?: boolean }

export interface LabPanel {
  id: string;
  label: string;
  /** INVESTIGATION_CATALOG codes this panel answers. */
  catalogCodes: string[];
  category: Investigation['category'];
  /** Numeric components: analyte dictionary keys. */
  analytes: string[];
  qualitative?: QualitativeDef[];
}

const DIP = ['Negative', 'Trace', '+', '++', '+++', '++++'];

export const LAB_PANELS: LabPanel[] = [
  { id: 'fbc', label: 'Full blood count (FBC)', catalogCodes: ['fbc', 'hb', 'pcv', 'platelets', 'wbc', 'rci'], category: 'haematology',
    analytes: ['hb', 'hct', 'wbc', 'neut', 'lymph', 'plt', 'mcv', 'mch', 'mchc'] },
  { id: 'eucr', label: 'Electrolytes, urea and creatinine (E/U/Cr)', catalogCodes: ['eucr', 'eu', 'electrolytes', 'urea', 'creatinine', 'rft'], category: 'biochemistry',
    analytes: ['na', 'k', 'cl', 'hco3', 'urea', 'creatinine'] },
  { id: 'lft', label: 'Liver function tests (LFT)', catalogCodes: ['lft'], category: 'biochemistry',
    analytes: ['alt', 'ast', 'alp', 'ggt', 'bilirubinTotal', 'bilirubinDirect', 'albumin', 'totalProtein'] },
  { id: 'glucose', label: 'Glucose / HbA1c', catalogCodes: ['fbs', 'rbs', 'glucose', 'hba1c'], category: 'biochemistry',
    analytes: ['glucose', 'hba1c'] },
  { id: 'inflammatory', label: 'CRP / ESR', catalogCodes: ['crp', 'esr'], category: 'biochemistry',
    analytes: ['crp', 'esr'] },
  { id: 'albumin', label: 'Serum albumin / total protein', catalogCodes: ['albumin', 'protein'], category: 'biochemistry',
    analytes: ['albumin', 'totalProtein'] },
  { id: 'coag', label: 'Clotting (PT / INR / aPTT)', catalogCodes: ['pt', 'inr', 'aptt'], category: 'haematology',
    analytes: ['pt', 'inr', 'aptt'] },
  { id: 'urinalysis', label: 'Urinalysis (dipstick)', catalogCodes: ['urinalysis', 'urine'], category: 'laboratory',
    analytes: ['uPh', 'uSg'],
    qualitative: [
      { key: 'u_protein', label: 'Protein', options: DIP }, { key: 'u_glucose', label: 'Glucose', options: DIP },
      { key: 'u_blood', label: 'Blood', options: DIP }, { key: 'u_ketones', label: 'Ketones', options: DIP },
      { key: 'u_leucocytes', label: 'Leucocytes', options: DIP }, { key: 'u_nitrite', label: 'Nitrite', options: ['Negative', 'Positive'] },
    ] },
  { id: 'wound_mcs', label: 'Wound swab MCS', catalogCodes: ['wound_mcs', 'mcs', 'wound_swab'], category: 'microbiology',
    analytes: [],
    qualitative: [
      { key: 'mcs_gram', label: 'Gram stain / microscopy', multiline: true },
      { key: 'mcs_organism', label: 'Organism(s) isolated', multiline: true },
      { key: 'mcs_sensitive', label: 'Sensitive to', multiline: true },
      { key: 'mcs_resistant', label: 'Resistant to', multiline: true },
    ] },
];

export const PANEL_BY_ID: Record<string, LabPanel> = Object.fromEntries(LAB_PANELS.map(p => [p.id, p]));

const QUAL_BY_KEY: Record<string, QualitativeDef> = Object.fromEntries(
  LAB_PANELS.flatMap(p => p.qualitative ?? []).map(q => [q.key, q]),
);

/** Display spellings of the dictionary's unit tokens. */
const PRETTY_UNIT: Record<string, string> = {
  'g/dl': 'g/dL', 'g/l': 'g/L', 'bunmg/dl': 'BUN mg/dL', 'mg/dl': 'mg/dL', 'mg/l': 'mg/L', 'umol/l': 'µmol/L', 'mmol/l': 'mmol/L', 'meq/l': 'mEq/L',
  '10^9/l': 'x10^9/L', '10^3/ul': 'x10^3/µL', '10^12/l': 'x10^12/L', 'iu/l': 'IU/L', 'u/l': 'U/L', 'mmol/mol': 'mmol/mol',
};
const pretty = (u: string) => (u === 'umol/L' ? 'µmol/L' : u);

/** Units offered for typing an analyte: the canonical one first, then the common alternatives. */
export function unitsFor(key: string): string[] {
  const def = ANALYTE_BY_KEY[key];
  if (!def) return [];
  const rule = UNIT_RULES[def.unitRule];
  const extra = Object.keys(rule?.convert ?? {}).map(k => PRETTY_UNIT[k]).filter((u): u is string => !!u);
  const out = [pretty(def.unit), ...extra];
  if (key === 'hba1c') out.push('mmol/mol');
  return [...new Set(out)].filter(u => u !== '' || def.unit === '');
}

const norm = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9%+\-/ ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * The analyte a printed or typed name means, or null. Exact key / label /
 * synonym first, then the longest synonym found as whole words in the name.
 * A urine test never resolves to its blood namesake ("Urine glucose").
 */
export function resolveAnalyte(name: string): AnalyteDef | null {
  const raw = String(name || '').trim();
  if (!raw) return null;
  if (ANALYTE_BY_KEY[raw]) return ANALYTE_BY_KEY[raw];
  const n = norm(raw);
  if (!n) return null;
  const urine = /\burine\b|\burinary\b/.test(n);
  const ok = (d: AnalyteDef) => !urine || d.module === 'urinalysis';
  for (const d of Object.values(ANALYTE_BY_KEY)) if (norm(d.label) === n && ok(d)) return d;
  for (const { phrase, def } of SYNONYM_INDEX) if (norm(phrase) === n && ok(def)) return def;
  // "ALT/SGPT", "PCV/Haematocrit": two names for one test, each an exact name.
  if (n.includes('/')) {
    const exact = (s: string) => Object.values(ANALYTE_BY_KEY).find(d => norm(d.label) === s && ok(d))
      ?? SYNONYM_INDEX.find(x => norm(x.phrase) === s && ok(x.def))?.def ?? null;
    const defs = n.split('/').map(s => s.trim()).filter(Boolean).map(exact);
    if (defs.length > 1 && defs[0] && defs.every(d => d === defs[0])) return defs[0];
  }
  // "Serum albumin / total protein": one value under it is not the albumin.
  if (isCompositeProteinName(n)) return null;
  const hay = ` ${n} `;
  for (const { phrase, def } of SYNONYM_INDEX) {
    const p = norm(phrase);
    if (p.length < 2 || !ok(def)) continue;
    if (p.length <= 3 && n.split(' ').length > 3) continue; // "hb" inside a sentence is not a result name
    if (hay.includes(` ${p} `)) return def;
  }
  return null;
}

export interface ParsedValue {
  /** The number in the text, when there is one. */
  value?: number;
  /** "<" / ">" when the lab reported a bound rather than a value. */
  comparator?: '<' | '>' | '<=' | '>=';
  /** A unit written after the number. */
  unit?: string;
  /** A flag printed beside the value (H, L, HH, LL, *). */
  printedFlag?: 'H' | 'L' | 'HH' | 'LL';
  /** The text as given, trimmed. */
  text: string;
}

const SUPERSCRIPT: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };

/** "4.5 x10^9/L" → 4.5 + "x10^9/L"; "<5" → 5 with "<"; "12.3 H" → 12.3 flagged H; "Negative" → text only. */
export function parseLabValue(input: unknown): ParsedValue {
  if (typeof input === 'number') return Number.isFinite(input) ? { value: input, text: String(input) } : { text: '' };
  let s = String(input ?? '').trim();
  const text = s;
  if (!s) return { text: '' };
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, m => `^${[...m].map(c => SUPERSCRIPT[c]).join('')}`).replace(/\^\^/g, '^');
  let printedFlag: ParsedValue['printedFlag'];
  const flagM = s.match(/(?:^|\s|\()(HH|LL|H|L|\*{1,2})\)?\s*$/);
  if (flagM && /\d/.test(s.slice(0, flagM.index))) {
    printedFlag = flagM[1] === '*' ? 'H' : flagM[1] === '**' ? 'HH' : flagM[1] as ParsedValue['printedFlag'];
    s = s.slice(0, flagM.index).trim();
  }
  const m = s.match(/^(<=|>=|≤|≥|<|>)?\s*([-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:[.,]\d+)?)\s*(.*)$/);
  if (!m) return { text, printedFlag: undefined };
  let numText = m[2];
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(numText)) numText = numText.replace(/,/g, ''); // 1,250 thousands
  else numText = numText.replace(',', '.'); // 4,5 decimal comma
  const value = Number(numText);
  if (!Number.isFinite(value)) return { text };
  const cmpRaw = m[1];
  const comparator = cmpRaw === '≤' ? '<=' : cmpRaw === '≥' ? '>=' : (cmpRaw as ParsedValue['comparator']);
  const unit = m[3].replace(/^[([]|[)\]]$/g, '').trim() || undefined;
  // "x10^9/L" written as "x 10^9/L" stays readable; a bare word after the number is not a unit.
  return { value, comparator, unit, printedFlag, text };
}

/** A printed reference range ("3.5 - 5.0", "3.5–5.0 mmol/L", "<5", "> 60") → numbers, or undefined. */
export function parseRange(text?: string | null): Range | undefined {
  const s = String(text ?? '').trim().replace(/[–—]/g, '-');
  if (!s) return undefined;
  const between = s.match(/(-?\d+(?:\.\d+)?)\s*(?:-|to)\s*(-?\d+(?:\.\d+)?)/i);
  if (between) {
    const low = Number(between[1]), high = Number(between[2]);
    return Number.isFinite(low) && Number.isFinite(high) && low <= high ? { low, high } : undefined;
  }
  const upper = s.match(/^(?:<|≤|<=|up to|below)\s*(\d+(?:\.\d+)?)/i);
  if (upper) return { high: Number(upper[1]) };
  const lower = s.match(/^(?:>|≥|>=|above)\s*(\d+(?:\.\d+)?)/i);
  if (lower) return { low: Number(lower[1]) };
  return undefined;
}

/**
 * The multiplier that converts `unit` into the analyte's canonical unit; null when the unit is unknown.
 * `name` is the result's printed name: a urea row named "BUN" converts mg/dL as BUN (unitRuleFor).
 */
export function unitFactor(def: AnalyteDef, unit?: string, name?: string): number | null {
  if (!unit || !unit.trim()) return 1;
  const rule = UNIT_RULES[unitRuleFor(def, name)];
  if (!rule) return 1;
  const token = normaliseUnitToken(unit);
  if (normaliseUnitToken(def.unit) === token) return 1;
  if (rule.convert[token] !== undefined) return rule.convert[token];
  for (const [k, mult] of Object.entries(rule.convert)) if (k && token.includes(k)) return mult;
  return null;
}

export type Flag = 'normal' | 'low' | 'high' | 'critical_low' | 'critical_high';

export interface Grade {
  flag?: Flag;
  /** The interval graded against, and where it came from. */
  range?: Range;
  rangeSource?: 'printed' | 'dictionary';
  rangeText?: string;
  crit?: Range;
}

/**
 * A canonical value against the printed range when there is a usable one (the
 * lab's own interval) and otherwise the dictionary's sex-appropriate range.
 * Critical limits always come from the dictionary.
 */
export function gradeValue(def: AnalyteDef, value: number, opts: { sex?: Sex; printed?: Range; comparator?: ParsedValue['comparator'] } = {}): Grade {
  const dict = refFor(def, opts.sex ?? 'unspecified');
  const range = opts.printed && (opts.printed.low != null || opts.printed.high != null) ? opts.printed : dict;
  const rangeSource = range ? (range === opts.printed ? 'printed' : 'dictionary') : undefined;
  const crit = def.crit;
  // A reported bound ("<5") is only as abnormal as the bound proves.
  const below = opts.comparator === '<' || opts.comparator === '<=';
  const above = opts.comparator === '>' || opts.comparator === '>=';
  let flag: Flag | undefined;
  if (crit?.low != null && value < crit.low && !above) flag = 'critical_low';
  // Potassium is critical AT 6.0 mmol/L (K ≥ 6.0), the others above their limit.
  else if (crit?.high != null && !below && (value > crit.high || (def.key === 'k' && value >= crit.high))) flag = 'critical_high';
  else if (range) {
    if (range.low != null && value < range.low && !above) flag = 'low';
    else if (range.high != null && (value > range.high || (above && value >= range.high))) flag = 'high';
    else flag = 'normal';
  }
  return { flag, range, rangeSource, rangeText: range ? describeRange(range, def.decimals ?? 1) : undefined, crit };
}

const RESULT_FLAG: Record<Flag, InvestigationResult['flag']> = { normal: 'normal', low: 'L', high: 'H', critical_low: 'LL', critical_high: 'HH' };
const RESULT_STATUS: Record<Flag, InvestigationResult['status']> = { normal: 'normal', low: 'low', high: 'high', critical_low: 'critical', critical_high: 'critical' };

/** A flag stored on an InvestigationResult (by any path) read back as a Flag. */
export function flagOfResult(r: Pick<InvestigationResult, 'flag' | 'abnormalityType' | 'status'>): Flag | undefined {
  if (r.abnormalityType) return r.abnormalityType;
  switch (r.flag) {
    case 'LL': return 'critical_low';
    case 'HH': return 'critical_high';
    case 'L': case 'low': return 'low';
    case 'H': case 'high': return 'high';
    case 'normal': return 'normal';
    default: return undefined;
  }
}

/** One row of the entry form or the scan table. */
export interface EntryRow {
  /** Analyte dictionary key, or a qualitative key (u_protein…), when known. */
  key?: string;
  /** The name as printed or typed. */
  name: string;
  /** The value as typed or read ("4.5", "<5", "12.3 H", "Negative"). */
  value: string;
  unit?: string;
  /** The reference range printed on the slip or typed by the clinician. */
  referenceRange?: string;
}

export interface BuiltResults {
  results: InvestigationResult[];
  /** Rows that could not be saved as entered, with the reason. */
  problems: { name: string; problem: string }[];
}

/**
 * Entry rows → the InvestigationResult rows saved on the investigation.
 * Numeric values are converted to the dictionary's canonical unit (so every
 * result of an analyte charts on one scale), checked for plausibility and
 * graded; text stays text. Empty rows are skipped.
 */
export function buildResultRows(rows: EntryRow[], opts: { sex?: Sex; at: Date; idOf?: (i: number) => string }): BuiltResults {
  const results: InvestigationResult[] = [];
  const problems: BuiltResults['problems'] = [];
  rows.forEach((row, i) => {
    const valueText = String(row.value ?? '').trim();
    if (!valueText) return;
    const id = opts.idOf ? opts.idOf(i) : `res_${opts.at.getTime()}_${i}`;
    const qual = row.key ? QUAL_BY_KEY[row.key] : undefined;
    const def = qual ? null : (row.key && ANALYTE_BY_KEY[row.key]) || resolveAnalyte(row.name);
    const label = qual?.label ?? def?.label ?? (row.name.trim() || 'Result');
    const base: InvestigationResult = { id, parameter: label, parameterName: label, value: valueText, resultDate: opts.at, recordedAt: opts.at };
    if (qual || !def) {
      const parsed = parseLabValue(valueText);
      const printed = parseRange(row.referenceRange);
      const out: InvestigationResult = { ...base, unit: row.unit?.trim() || parsed.unit, referenceRange: row.referenceRange?.trim() || undefined };
      if (!qual && parsed.value != null && !parsed.comparator) {
        out.value = parsed.value;
        // No dictionary entry: graded only against the printed range, else the printed flag.
        const f: Flag | undefined = printed
          ? (printed.low != null && parsed.value < printed.low ? 'low' : printed.high != null && parsed.value > printed.high ? 'high' : 'normal')
          : parsed.printedFlag === 'H' ? 'high' : parsed.printedFlag === 'L' ? 'low' : parsed.printedFlag === 'HH' ? 'critical_high' : parsed.printedFlag === 'LL' ? 'critical_low' : undefined;
        if (f) Object.assign(out, { flag: RESULT_FLAG[f], status: RESULT_STATUS[f], isAbnormal: f !== 'normal', abnormalityType: f === 'normal' ? undefined : f });
      }
      if (qual && /positive|\+/i.test(valueText) && !/negative/i.test(valueText) && qual.options) Object.assign(out, { isAbnormal: true, flag: 'A', status: 'abnormal' });
      results.push(stripUndefined(out));
      return;
    }
    const parsed = parseLabValue(valueText);
    if (parsed.value == null) {
      problems.push({ name: label, problem: `"${valueText}" is not a number` });
      return;
    }
    let raw = parsed.value;
    let unit = row.unit?.trim() || parsed.unit;
    let note: string | undefined;
    if (def.key === 'hba1c' && unit && /mmol\/mol/i.test(unit)) {
      raw = round(0.09148 * raw + 2.152, 1); // IFCC → NGSP master equation
      note = `entered as ${parsed.value} mmol/mol`;
      unit = '%';
    }
    const factor = unitFactor(def, unit, row.name);
    if (factor == null) {
      problems.push({ name: label, problem: `unit "${unit}" is not one the app can convert for ${def.label}; use ${pretty(def.unit) || 'no unit'}` });
      return;
    }
    const value = round(raw * factor, def.decimals != null ? Math.max(def.decimals, 2) : 3);
    if (factor !== 1) note = `entered as ${parsed.value} ${isBunName(row.name) && unit && !/bun/i.test(unit) ? `BUN ${unit}` : unit}`;
    if (def.plausible && ((def.plausible.low != null && value < def.plausible.low) || (def.plausible.high != null && value > def.plausible.high))) {
      problems.push({ name: label, problem: `${value} ${pretty(def.unit)} is outside what is possible for ${def.label}: check the value and the unit` });
      return;
    }
    const printedRaw = parseRange(row.referenceRange);
    const printed = printedRaw && factor !== 1
      ? { low: printedRaw.low != null ? round(printedRaw.low * factor, 3) : undefined, high: printedRaw.high != null ? round(printedRaw.high * factor, 3) : undefined }
      : printedRaw;
    const g = gradeValue(def, value, { sex: opts.sex, printed, comparator: parsed.comparator });
    const out: InvestigationResult = {
      ...base,
      parameterId: def.key,
      value: parsed.comparator ? `${parsed.comparator}${value}` : value,
      unit: pretty(def.unit) || undefined,
      referenceRange: g.range ? `${g.rangeText}${g.rangeSource === 'printed' ? '' : ' (app reference)'}` : undefined,
      flag: g.flag ? RESULT_FLAG[g.flag] : undefined,
      status: g.flag ? RESULT_STATUS[g.flag] : undefined,
      isAbnormal: g.flag ? g.flag !== 'normal' : undefined,
      abnormalityType: g.flag && g.flag !== 'normal' ? g.flag : undefined,
      interpretation: note,
    };
    results.push(stripUndefined(out));
  });
  return { results, problems };
}

function stripUndefined<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

/** The rows of a panel's form (empty values), qualitative rows after numeric ones. */
export function panelRows(panelId: string): Array<EntryRow & { units: string[]; rangeText?: string; hasRange: boolean; options?: string[]; multiline?: boolean }> {
  const p = PANEL_BY_ID[panelId];
  if (!p) return [];
  return [
    ...p.analytes.map(k => ANALYTE_BY_KEY[k]).filter(Boolean).map(d => {
      const r = refFor(d, 'unspecified');
      return { key: d.key, name: d.label, value: '', unit: pretty(d.unit), units: unitsFor(d.key), rangeText: r ? describeRange(r, d.decimals ?? 1) : undefined, hasRange: !!r };
    }),
    ...(p.qualitative ?? []).map(q => ({ key: q.key, name: q.label, value: '', unit: '', units: [], hasRange: false, options: q.options, multiline: q.multiline })),
  ];
}

/** The panel a printed test name most likely is (for a scanned slip), or undefined. */
export function guessPanel(testName: string | undefined, analyteKeys: string[]): LabPanel | undefined {
  const n = norm(testName || '');
  const byName: Array<[RegExp, string]> = [
    [/full blood|fbc|cbc|haemogram|hemogram|blood count/, 'fbc'], [/electrolyte|e\/?u\/?cr|urea|creatinine|renal|kidney/, 'eucr'],
    [/liver|lft/, 'lft'], [/glucose|sugar|hba1c|glycated/, 'glucose'], [/crp|c reactive|esr|sedimentation/, 'inflammatory'],
    [/clotting|coag|prothrombin|inr|aptt/, 'coag'], [/urinalysis|urine/, 'urinalysis'], [/mcs|culture|swab/, 'wound_mcs'], [/albumin|protein/, 'albumin'],
  ];
  for (const [re, id] of byName) if (re.test(n)) return PANEL_BY_ID[id];
  let best: LabPanel | undefined, score = 0;
  for (const p of LAB_PANELS) {
    const s = analyteKeys.filter(k => p.analytes.includes(k)).length;
    if (s > score) { best = p; score = s; }
  }
  return best;
}
