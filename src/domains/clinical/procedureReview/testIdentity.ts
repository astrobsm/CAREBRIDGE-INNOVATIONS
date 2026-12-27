/**
 * Which laboratory test a plan line (or part of one) names, so a test is
 * listed once (owner 27 Dec 2026: HbA1c appeared on its own line and again
 * inside "FBC, CRP, urea and electrolytes, HbA1c …, albumin").
 *
 * Plan lines are free text, so the identity is a small alias table over the
 * usual names (HbA1c / glycated haemoglobin, FBC / full blood count, U&E /
 * urea and electrolytes …). A part that names no known test, or more than
 * one, has no identity and is never removed.
 */
import type { PlanLine } from '../scribe/scribePlan';

const TESTS: [id: string, re: RegExp][] = [
  ['hba1c', /\bhba1c\b|\bglyc(?:osyl)?ated ha?emoglobin\b/i],
  ['fbc', /\bfbc\b|\bfull blood count\b|\bcomplete blood count\b|\bcbc\b/i],
  ['haemoglobin', /\bha?emoglobin\b|\bhb\b/i],
  ['platelets', /\bplatelets?\b/i],
  ['crp', /\bcrp\b|\bc-reactive protein\b/i],
  ['esr', /\besr\b|\berythrocyte sedimentation rate\b/i],
  ['ue', /\bu ?& ?e\b|\burea and electrolytes\b/i],
  ['creatinine', /\bcreatinine\b/i],
  ['albumin', /\balbumin\b/i],
  ['prealbumin', /\bprealbumin\b|\btransthyretin\b/i],
  ['glucose', /\bglucose\b/i],
  ['lft', /\blfts?\b|\bliver function\b/i],
  ['lipids', /\blipid profile\b|\blipids\b/i],
  ['blood_culture', /\bblood cultures?\b/i],
];

/** Names that contain another test's name without being that test. */
const SUPPRESSES: Record<string, string[]> = {
  hba1c: ['haemoglobin'],
  fbc: ['haemoglobin', 'platelets'],
};

/** The tests a piece of text names (aliases folded together). */
export function testIds(text: string): string[] {
  const hits = new Set(TESTS.filter(([, re]) => re.test(text)).map(([id]) => id));
  for (const [id, hidden] of Object.entries(SUPPRESSES)) if (hits.has(id)) for (const h of hidden) hits.delete(h);
  return [...hits];
}

/** The one test a piece of text names, else null (none, or several). */
export function singleTestId(text: string): string | null {
  const ids = testIds(text);
  return ids.length === 1 ? ids[0] : null;
}

export interface LinePart { sep: string; text: string; id: string | null }

/** Split a line on commas and semicolons outside brackets, keeping each separator. */
export function splitTests(text: string): LinePart[] {
  const parts: LinePart[] = [];
  let depth = 0;
  let cur = '';
  let sep = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === ',' || ch === ';')) {
      parts.push({ sep, text: cur.trim(), id: null });
      sep = ch;
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push({ sep, text: cur.trim(), id: null });
  return parts.filter(p => p.text).map(p => ({ ...p, id: singleTestId(p.text) }));
}

/** Join parts back, with each part's own separator ("A, B; C"). */
export function joinTests(parts: LinePart[]): string {
  return parts.map((p, i) => (i === 0 ? p.text : `${p.sep === ';' ? ';' : ','} ${p.text}`)).join('');
}

/** A line naming two or more known tests (a panel written as one line). */
const isCombined = (parts: LinePart[]) => parts.length >= 2 && parts.filter(p => p.id).length >= 2;

/**
 * Remove from combined investigation lines every test that already has its
 * own line. The own line keeps the more urgent priority; a combined line left
 * with nothing is dropped. Mutates the lists in place.
 */
export function dedupeInvestigationLines(lists: PlanLine[][]): void {
  const own = new Map<string, PlanLine>();
  for (const list of lists) for (const l of list) {
    const parts = splitTests(l.text);
    if (parts.length === 1 && parts[0].id && !own.has(parts[0].id)) own.set(parts[0].id, l);
  }
  if (!own.size) return;
  for (const list of lists) {
    for (let i = list.length - 1; i >= 0; i--) {
      const l = list[i];
      const parts = splitTests(l.text);
      if (!isCombined(parts)) continue;
      const kept = parts.filter(p => !p.id || !own.has(p.id));
      if (kept.length === parts.length) continue;
      for (const p of parts) if (p.id && own.has(p.id) && l.priority === 'urgent') own.get(p.id)!.priority = 'urgent';
      if (!kept.length) { list.splice(i, 1); continue; }
      list[i] = { ...l, text: joinTests(kept) };
    }
  }
}
