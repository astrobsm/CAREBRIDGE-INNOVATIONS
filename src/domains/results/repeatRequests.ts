/**
 * Repeat tests from the results review and the trend alerts (owner, 30 Dec
 * 2026): a check-and-act line that says to repeat a test ("Repeat the
 * potassium within 4–6 hours", "Repeat the INR the day before theatre") gets
 * a "Request" button. Tapping it pre-fills a request (tests, due time from
 * the line, reason = the alert); staff confirm, and it becomes a real
 * investigation request through the existing request path
 * (investigations/reviewRequests.ts → the request bundle + A4 request PDF).
 *
 * The due time travels inside the request item's modifiers (items JSON, no
 * new column): `due` is printed on the PDF, `_dueAt` (ISO) drives the
 * due/overdue chip and is never printed. A pending repeat clears by itself
 * when a matching result is saved after the request was made.
 *
 * Wording DRAFT until the owner confirms it (REPEAT_WORDING_CONFIRMED).
 * Pure: no database here.
 */
import type { Investigation, InvestigationRequestBundle } from '../../types';
import { allSeries, buildSeries } from './series';

/** Not yet confirmed by the owner: the Request sheet and the chips show "Draft wording". */
export const REPEAT_WORDING_CONFIRMED = false;

/** Source key prefix of the request bundles made here (bundle.sourceAssessmentId). */
export const REPEAT_SOURCE_PREFIX = 'repeat:';

export const REPEAT_RULES = {
  /** A line that names no time: due this many hours after the request (critical or warning). */
  defaultHours: 24,
  /** …and for an information-only line (e.g. "repeat when hydrated"). */
  defaultInfoHours: 7 * 24,
  /** Due within this many hours = urgent request. */
  urgentWithinHours: 24,
  /** Rechecks sooner than this are bedside (capillary glucose, a repeat gas): no lab request offered. */
  minHours: 1,
  /** "The day before theatre": due at this hour on that day. */
  dayBeforeTheatreHour: 8,
} as const;

const H = 3_600_000;
const D = 24 * H;

/** Words naming a test → catalogue codes (investigationRequestService catalogue). Longest first. */
const TEST_WORDS: Array<[RegExp, string[]]> = [
  [/\bliver tests?\b|\bLFTs?\b/i, ['alt', 'ast', 'alp', 'ggt', 'tbil', 'albumin']],
  [/\bblood film\b|\bfilm\b/i, ['pbf']],
  [/\bfasting glucose\b/i, ['fbg']],
  [/\bHbA1c\b/i, ['hba1c']],
  [/\bfull blood count\b|\bFBC\b|\bHb\b|\bhaemoglobin\b|\bplatelets?\b/i, ['fbc']],
  [/\bsodium\b|\bpotassium\b|\belectrolytes?\b|\bU&E\b/i, ['electrolytes']],
  [/\burea\b/i, ['urea']],
  [/\bcreatinine\b/i, ['creatinine']],
  [/\bINR\b/i, ['inr']],
  [/\bAPTT\b/i, ['aptt']],
  [/\bfibrinogen\b/i, ['fibrinogen']],
  [/\bclotting\b/i, ['inr', 'aptt']],
  [/\blactate\b/i, ['lactate']],
  [/\bglucose\b/i, ['rbg']],
  [/\bmagnesium\b/i, ['magnesium']],
  [/\bcalcium\b/i, ['calcium']],
  [/\bphosphate\b/i, ['phosphate']],
  [/\balbumin\b/i, ['albumin']],
];

/** A line about a test with no lab request in the catalogue (a blood gas, ketones): no button. */
const NOT_REQUESTABLE = /\b(gas|ketones?)\b/i;

/** Catalogue code → the result keys that, saved later, clear the repeat. */
export const CODE_RESULT_KEYS: Record<string, string[]> = {
  electrolytes: ['na', 'k'], urea: ['urea'], creatinine: ['creatinine'], fbc: ['hb', 'plt', 'wbc'],
  inr: ['inr'], aptt: ['aptt'], fibrinogen: ['fibrinogen'], lactate: ['lactate'], rbg: ['glucose'], fbg: ['glucose'],
  hba1c: ['hba1c'], magnesium: ['magnesium'], calcium: ['calcium'], phosphate: ['phosphate'], albumin: ['albumin'],
  alt: ['alt'], ast: ['ast'], alp: ['alp'], ggt: ['ggt'], tbil: [], pbf: [],
};

/** Plain names for the sheet and the chips. */
export const CODE_LABEL: Record<string, string> = {
  electrolytes: 'Electrolytes', urea: 'Urea', creatinine: 'Creatinine', fbc: 'Full blood count', pbf: 'Blood film',
  inr: 'INR', aptt: 'APTT', fibrinogen: 'Fibrinogen', lactate: 'Lactate', rbg: 'Glucose', fbg: 'Fasting glucose',
  hba1c: 'HbA1c', magnesium: 'Magnesium', calcium: 'Calcium', phosphate: 'Phosphate', albumin: 'Albumin',
  alt: 'ALT', ast: 'AST', alp: 'ALP', ggt: 'GGT', tbil: 'Bilirubin',
};

export interface RepeatContext {
  /** The alert or review action the line belongs to (becomes the reason). */
  title: string;
  /** Tests meant when the line says "repeat" without naming one (the alert's own test). */
  contextCodes?: string[];
  /** The alert's severity: sets the default due time when the line names none. */
  severity?: 'critical' | 'warning' | 'info';
  /** The next booked operation (ms), for "the day before theatre". */
  nextOperationAt?: number | null;
  now?: Date;
}

export interface RepeatSuggestion {
  /** The tests, in order; `ticked` = pre-ticked on the sheet ("A or B": only A). */
  tests: Array<{ code: string; label: string; ticked: boolean }>;
  dueAt: Date;
  /** "within 6 hours", "the day before theatre", "no time given (24 hours)". */
  dueText: string;
  /** No time in the line: the default was used. */
  dueDefaulted: boolean;
  priority: 'urgent' | 'routine';
  reason: string;
  line: string;
}

/** The first time phrase in a line, in hours from now (null = none found). */
export function dueHoursFromLine(line: string, nextOperationAt?: number | null, now: Date = new Date()): { hours: number; text: string } | 'theatre-unknown' | null {
  if (/day before (theatre|surgery|the operation)/i.test(line)) {
    if (!nextOperationAt) return 'theatre-unknown';
    const day = new Date(nextOperationAt - D);
    day.setHours(REPEAT_RULES.dayBeforeTheatreHour, 0, 0, 0);
    return { hours: Math.max(0, (day.getTime() - now.getTime()) / H), text: 'the day before theatre' };
  }
  const range = '(\\d+(?:\\.\\d+)?)(?:\\s*[–-]\\s*(\\d+(?:\\.\\d+)?))?';
  const m = new RegExp(`\\b(?:within|in|after)\\s+${range}\\s*(minutes?|mins?|hours?|h|days?|weeks?)\\b`, 'i').exec(line);
  if (m) {
    const n = Number(m[2] ?? m[1]);
    const u = m[3].toLowerCase();
    const per = u.startsWith('min') ? 1 / 60 : u.startsWith('h') ? 1 : u.startsWith('d') ? 24 : 24 * 7;
    const hours = n * per;
    return { hours, text: `within ${m[2] ? `${m[1]}–${m[2]}` : m[1]} ${u}` };
  }
  if (/\bdaily\b|\bevery day\b|\btomorrow\b/i.test(line)) return { hours: 24, text: 'within 24 hours (daily)' };
  if (/\bweekly\b/i.test(line)) return { hours: 7 * 24, text: 'within a week' };
  if (/\byearly\b|\bin a year\b/i.test(line)) return { hours: 365 * 24, text: 'in a year' };
  return null;
}

/** Does this line ask for a repeat test? */
export const isRepeatLine = (line: string) => /\b(repeat|recheck)\b/i.test(line);

/**
 * The request a line suggests, or null when it asks for no repeat, names a
 * test there is no lab request for, or is a bedside recheck (under an hour).
 */
export function repeatFromLine(line: string, ctx: RepeatContext): RepeatSuggestion | null {
  if (!isRepeatLine(line)) return null;
  const now = ctx.now ?? new Date();
  // Only the part from the word "repeat"/"recheck" on names what to repeat
  // ("Consider dilution …; repeat the Hb." → Hb), unless nothing is named there.
  const from = line.search(/\b(repeat|recheck)\b/i);
  const tail = line.slice(from);
  const named = (text: string) => {
    const out: string[] = [];
    const hits: Array<{ at: number; codes: string[] }> = [];
    let rest = text;
    for (const [re, codes] of TEST_WORDS) {
      const g = new RegExp(re.source, 'gi');
      let mm: RegExpExecArray | null;
      while ((mm = g.exec(rest))) {
        hits.push({ at: mm.index, codes });
        // Blank the match so a shorter word ("glucose" in "fasting glucose") is not counted twice.
        rest = rest.slice(0, mm.index) + ' '.repeat(mm[0].length) + rest.slice(mm.index + mm[0].length);
        g.lastIndex = mm.index + mm[0].length;
      }
    }
    hits.sort((a, b) => a.at - b.at);
    for (const h of hits) for (const c of h.codes) if (!out.includes(c)) out.push(c);
    return out;
  };
  let codes = named(tail);
  if (!codes.length && NOT_REQUESTABLE.test(tail)) return null;
  if (!codes.length) codes = named(line.slice(0, from)).length && /\ba repeat\b/i.test(tail) ? named(line.slice(0, from)) : [...(ctx.contextCodes ?? [])];
  if (!codes.length) return null;
  // A blood film is looked at with a full blood count.
  if (codes.includes('pbf') && (codes.includes('fbc') || (ctx.contextCodes ?? []).includes('fbc'))) codes = ['fbc', ...codes.filter(c => c !== 'fbc')];
  const due = dueHoursFromLine(line, ctx.nextOperationAt, now);
  if (due === 'theatre-unknown') return null;
  if (due && due.hours < REPEAT_RULES.minHours) return null;
  const fallback = ctx.severity === 'info' ? REPEAT_RULES.defaultInfoHours : REPEAT_RULES.defaultHours;
  const hours = due ? due.hours : fallback;
  // "A or B": pre-tick only the first named test.
  const orIdx = / or (an? )?(repeat )?/i.exec(tail)?.index ?? -1;
  const firstAfterOr = orIdx >= 0 ? named(tail.slice(orIdx))[0] : undefined;
  const tests = codes.map(code => ({ code, label: CODE_LABEL[code] ?? code, ticked: !(firstAfterOr && code === firstAfterOr && codes.length > 1) }));
  return {
    tests, dueAt: new Date(now.getTime() + hours * H), dueText: due ? due.text : `no time in the line: ${fallback < 48 ? `${fallback} hours` : `${fallback / 24} days`} (change it if needed)`,
    dueDefaulted: !due, priority: hours <= REPEAT_RULES.urgentWithinHours ? 'urgent' : 'routine', reason: ctx.title, line,
  };
}

/** The tests a trend alert is about (used when its line names none). */
export const TREND_CONTEXT_CODES: Record<string, string[]> = {
  'na-fast': ['electrolytes'], 'cr-rise': ['creatinine', 'urea', 'electrolytes'], 'hb-fall': ['fbc'],
  'k-change': ['electrolytes'], 'plt-fall': ['fbc'], 'inr-surgery': ['inr'],
};

/** The tests a results-review action is about, from its panel and id. */
export function reviewContextCodes(panel: string, actionId: string): string[] {
  const id = actionId.toLowerCase();
  if (panel === 'fbc') return ['fbc'];
  if (panel === 'eucr') return id.startsWith('aki') || id.includes('cr') || id.includes('egfr') || id.includes('urea') ? ['creatinine', 'urea', 'electrolytes'] : ['electrolytes'];
  if (panel === 'lft') return ['alt', 'ast', 'alp', 'ggt', 'tbil', 'albumin'];
  if (panel === 'coag') return id.includes('fib') ? ['fibrinogen'] : id.includes('aptt') ? ['aptt'] : ['inr'];
  if (panel === 'glucose') return id.includes('hba1c') || id.includes('a1c') ? ['hba1c'] : id.includes('ifg') || id.includes('fast') ? ['fbg'] : ['rbg'];
  if (panel === 'bone') return id.startsWith('mg') || id.includes('mag') ? ['magnesium'] : id.startsWith('po4') || id.includes('phos') ? ['phosphate'] : ['calcium', 'albumin'];
  if (panel === 'abg') return id.includes('lact') ? ['lactate'] : [];
  return [];
}

/** The due wording printed on the request PDF. */
export const dueLabel = (d: Date) => `by ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;

export interface PendingRepeat {
  patientId: string;
  bundleId: string;
  code: string;
  label: string;
  requestedAt: number;
  dueAt: number;
  overdue: boolean;
  reason?: string;
}

const OPEN = new Set(['requested', 'sample_collected', 'processing']);
const ms = (d: unknown) => (d instanceof Date ? d.getTime() : new Date(String(d)).getTime());

/**
 * Repeats requested from here that are still waiting: the request is open
 * and no matching result has been saved since it was made. Soonest due first.
 */
export function pendingRepeats(bundles: InvestigationRequestBundle[], investigations: Investigation[], now: Date = new Date()): PendingRepeat[] {
  const mine = bundles.filter(b => b.sourceAssessmentId?.startsWith(REPEAT_SOURCE_PREFIX) && b.status !== 'draft' && b.status !== 'cancelled');
  if (!mine.length) return [];
  const byPatient = new Map<string, Investigation[]>();
  for (const i of investigations) (byPatient.get(i.patientId) ?? byPatient.set(i.patientId, []).get(i.patientId)!).push(i);
  const seriesCache = new Map<string, ReturnType<typeof allSeries>>();
  const seriesOf = (pid: string) => {
    if (!seriesCache.has(pid)) seriesCache.set(pid, allSeries(buildSeries(byPatient.get(pid) ?? [])));
    return seriesCache.get(pid)!;
  };
  const invById = new Map(investigations.map(i => [i.id, i]));
  const out: PendingRepeat[] = [];
  for (const b of mine) {
    const requestedAt = ms(b.requestDate ?? b.createdAt);
    for (const it of b.items) {
      if (!it.ticked) continue;
      const dueAt = ms(it.modifiers?._dueAt);
      if (!Number.isFinite(dueAt)) continue;
      const row = it.investigationId ? invById.get(it.investigationId) : undefined;
      const open = row ? OPEN.has(row.status) : !['completed', 'cancelled'].includes(it.resultStatus ?? 'pending');
      if (!open) continue;
      const keys = CODE_RESULT_KEYS[it.code] ?? [];
      const answered = keys.some(k => seriesOf(b.patientId).find(s => s.key === k)?.points.some(p => p.t > requestedAt));
      if (answered) continue;
      out.push({
        patientId: b.patientId, bundleId: b.id, code: it.code, label: CODE_LABEL[it.code] ?? it.name, requestedAt, dueAt,
        overdue: now.getTime() > dueAt, reason: b.clinicalNotes,
      });
    }
  }
  return out.sort((a, b) => a.dueAt - b.dueAt);
}

/** "Potassium due in 3 h" / "INR overdue by 5 h". */
export function pendingText(p: PendingRepeat, now: Date = new Date()): string {
  const diff = p.dueAt - now.getTime();
  const span = (x: number) => { const h = Math.round(Math.abs(x) / H); return h < 48 ? `${h} h` : `${Math.round(Math.abs(x) / D)} days`; };
  return diff < 0 ? `${p.label} overdue by ${span(diff)}` : `${p.label} due in ${span(diff)}`;
}
