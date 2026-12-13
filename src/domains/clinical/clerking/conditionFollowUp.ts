/**
 * Condition-aware follow-up: which condition templates apply to the patient
 * now, what to record for each at this visit (follow-up items, prefilled
 * with the last value), the complication screen, discharge criteria and the
 * next review date, and how a signed follow-up turns into progress entries
 * and per-problem trends. Pure, so it is tested without a database.
 *
 *   activeConditions      the patient's conditions: from the initial
 *                         clerking's complaints, later follow-ups' new
 *                         complaints, the plan's chosen templates and the
 *                         open tracked problems; plus the paediatric add-on
 *                         for a child under 16. Each linked to its problem.
 *   conditionPanels       per condition: items, complications, interval,
 *                         discharge criteria (shared ids shown once)
 *   valueHistory / lastValues / describeChange
 *                         the time series of each item, the prefill, and
 *                         "Wound area 12.4 → 9.8 cm² (−21% in 14 days)"
 *   positiveComplications / conditionProgressEntries
 *                         a "yes" on any watch-for sign → a complication
 *                         entry (anticipated, severity, problem, red flag)
 *   suggestNextReview     the shortest review interval of the conditions
 *
 * Everything recorded lives in the follow-up's own data (FollowUpData.
 * conditions), on the encounter row: no new table. Progress entries are made
 * only when the follow-up is SIGNED (clerkingService.submitClerking), so a
 * nurse's follow-up creates nothing active until a doctor approves it.
 */
import type { ClerkingData, ComplaintEntry } from './types';
import type { FollowUpData, PatientContext } from './engine';
import type { ClinicalProblem, ComplicationSeverity as ProgressSeverity, ProblemProgressEntry } from './records';
import {
  CONDITIONS, CONDITION_BY_ID, PAEDIATRIC_ADDON, anticipatedComplicationsFor, conditionsIn, findCondition, followUpItemsFor, isPaediatric,
  type AnticipatedComplication, type FollowUpItem,
} from '../clerkingPlan/conditions';
import { hsBaselineFrom } from '../clerkingPlan/conditions/hidradenitis';

// ── Who is a child ─────────────────────────────────────────────────────────

/** Under 16: by whole years when known, else by months (an infant with only months recorded). */
export function isPaediatricCtx(ctx?: PatientContext | null): boolean {
  if (!ctx) return false;
  if (typeof ctx.ageYears === 'number' && Number.isFinite(ctx.ageYears)) return isPaediatric(ctx.ageYears);
  if (typeof ctx.ageMonths === 'number' && Number.isFinite(ctx.ageMonths)) return ctx.ageMonths >= 0 && ctx.ageMonths < 16 * 12;
  return false;
}

// ── Sources ────────────────────────────────────────────────────────────────

const PAED = PAEDIATRIC_ADDON.id;
const sourceOf = (id: string) => (id === PAED ? PAEDIATRIC_ADDON : CONDITION_BY_ID[id]);
export const conditionLabel = (id: string) => sourceOf(id)?.label ?? id;

const ALL_IDS = [...CONDITIONS.map(t => t.id), PAED];
const ITEM_BY_ID: Record<string, FollowUpItem> = Object.fromEntries(followUpItemsFor(ALL_IDS).map(i => [i.id, i]));
const COMPLICATION_BY_ID: Record<string, AnticipatedComplication> = Object.fromEntries(anticipatedComplicationsFor(ALL_IDS).map(c => [c.id, c]));
export const followUpItem = (id: string): FollowUpItem | undefined => ITEM_BY_ID[id];
export const anticipatedComplication = (id: string): AnticipatedComplication | undefined => COMPLICATION_BY_ID[id];

// ── Active conditions ──────────────────────────────────────────────────────

export type ConditionOrigin = 'clerking' | 'plan' | 'problem' | 'age';

export interface ActiveCondition {
  id: string;
  label: string;
  /** The tracked problem this condition's entries go to, when one is unambiguous. */
  problemId?: string;
  from: ConditionOrigin[];
}

export interface ActiveConditionInput {
  initial?: Pick<ClerkingData, 'complaints'> | null;
  /** Complaints added at earlier follow-ups. */
  laterComplaints?: ComplaintEntry[];
  /** Templates chosen in the patient's clerking plans (working diagnosis). */
  planConditionIds?: string[];
  problems?: Array<Pick<ClinicalProblem, 'id' | 'label' | 'status'>>;
  ctx?: PatientContext | null;
}

const CLOSED = new Set(['resolved', 'ruled_out', 'withdrawn']);
const ICD = /\s*\([A-Z]\d{2}(?:\.\d+)?\)\s*$/;
/** The condition template a problem's label names, if any. */
export const problemConditionId = (label: string): string | undefined => findCondition(String(label || '').replace(ICD, ''))?.id;

/**
 * The conditions to follow up now, in order (clerking, plan, problems; the
 * child add-on last). A condition whose problems are all resolved or ruled
 * out is no longer active. Problem link: the open problem whose label names
 * the condition; else, when there is exactly one open problem and it names no
 * other condition, that one; else none (entries go to the general log).
 */
export function activeConditions(input: ActiveConditionInput): ActiveCondition[] {
  const problems = input.problems ?? [];
  const open = problems.filter(p => !CLOSED.has(p.status));
  const condOf = new Map(problems.map(p => [p.id, problemConditionId(p.label)]));
  const order: string[] = [];
  const from = new Map<string, Set<ConditionOrigin>>();
  const add = (id: string, o: ConditionOrigin) => {
    if (!CONDITION_BY_ID[id]) return;
    if (!from.has(id)) { from.set(id, new Set()); order.push(id); }
    from.get(id)!.add(o);
  };
  for (const t of conditionsIn({ complaints: [...(input.initial?.complaints ?? []), ...(input.laterComplaints ?? [])] })) add(t.id, 'clerking');
  for (const id of input.planConditionIds ?? []) add(id, 'plan');
  for (const p of open) { const id = condOf.get(p.id); if (id) add(id, 'problem'); }

  const out: ActiveCondition[] = [];
  for (const id of order) {
    const named = problems.filter(p => condOf.get(p.id) === id);
    const openNamed = named.filter(p => !CLOSED.has(p.status));
    if (named.length && !openNamed.length) continue; // resolved / ruled out
    let problemId = openNamed[0]?.id;
    if (!problemId && open.length === 1 && !condOf.get(open[0].id)) problemId = open[0].id;
    out.push({ id, label: CONDITION_BY_ID[id].label, problemId, from: [...from.get(id)!] });
  }
  if (isPaediatricCtx(input.ctx)) out.push({ id: PAED, label: PAEDIATRIC_ADDON.label, from: ['age'] });
  return out;
}

// ── What to record ─────────────────────────────────────────────────────────

export interface ConditionPanel {
  conditionId: string;
  label: string;
  /** Shown here (an item or complication shared with an earlier condition is shown there). */
  items: FollowUpItem[];
  complications: AnticipatedComplication[];
  reviewIntervalDays?: number;
  dischargeCriteria: string[];
}

export function conditionPanels(conditionIds: string[]): ConditionPanel[] {
  const seenItems = new Set<string>(), seenComps = new Set<string>();
  return conditionIds.filter(id => sourceOf(id)).map(id => {
    const s = sourceOf(id)!;
    const items = (s.followUp?.items ?? []).filter(i => !seenItems.has(i.id));
    const complications = (s.anticipatedComplications ?? []).filter(c => !seenComps.has(c.id));
    items.forEach(i => seenItems.add(i.id));
    complications.forEach(c => seenComps.add(c.id));
    return { conditionId: id, label: s.label, items, complications, reviewIntervalDays: s.followUp?.reviewIntervalDays, dischargeCriteria: s.followUp?.dischargeCriteria ?? [] };
  });
}

// ── What was recorded ──────────────────────────────────────────────────────

export type ItemValue = number | string;
export interface RecordedValue { value: ItemValue; at: string }
export type SignAnswer = 'yes' | 'no';

/** One condition's review at a follow-up (inside FollowUpData.conditions). */
export interface ConditionReview {
  conditionId: string;
  label: string;
  problemId?: string;
  /** Follow-up item id → this visit's value. */
  values: Record<string, ItemValue>;
  /** The last value of each item when the visit was opened (for the change). */
  previous?: Record<string, RecordedValue>;
  /** Complication id → watch-for sign → yes / no. Unanswered signs are absent. */
  screen: Record<string, Record<string, SignAnswer>>;
  /** Complications not on the list. */
  newComplications?: Array<{ name: string; severity: ProgressSeverity; note?: string }>;
  /** Discharge criterion → met. */
  discharge?: Record<string, boolean>;
}

export interface NextReview {
  days: number;
  /** yyyy-MM-dd, local. */
  date: string;
  /** Which condition's interval set it. */
  basis: string;
  /** The clinician changed the suggested date. */
  edited?: boolean;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const numOf = (v: unknown): number | null => {
  if (isNum(v)) return v;
  if (typeof v === 'string' && v.trim() && /^-?\d+(\.\d+)?$/.test(v.trim())) return parseFloat(v);
  return null;
};
const answered = (v: unknown) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

/**
 * Item values readable from the initial clerking (the baseline): an answer or
 * vital whose id is the item's, wound area from length × width, depth, ABPI,
 * and the child's growth answers.
 */
export function baselineValues(data: ClerkingData): Record<string, ItemValue> {
  const all: Record<string, unknown> = {};
  for (const c of data.complaints || []) for (const [k, v] of Object.entries(c.answers || {})) if (all[k] === undefined) all[k] = v;
  for (const sec of Object.values(data.exam || {})) for (const [k, v] of Object.entries(sec || {})) if (all[k] === undefined) all[k] = v;
  for (const [k, v] of Object.entries(data.history?.paediatric || {})) if (all[k] === undefined) all[k] = v;
  const vit = data.vitals || {};
  const out: Record<string, ItemValue> = {};
  for (const id of Object.keys(ITEM_BY_ID)) {
    const v = all[id] ?? (vit as Record<string, unknown>)[id];
    if (answered(v) && !Array.isArray(v)) out[id] = numOf(v) ?? String(v);
  }
  const first = (keys: string[]) => { for (const k of keys) { const n = numOf(all[k]); if (n != null) return n; } return null; };
  for (const k of Object.keys(all)) {
    if (!k.endsWith('length') || out.wound_area != null) continue;
    const l = numOf(all[k]), w = numOf(all[`${k.slice(0, -'length'.length)}width`]);
    if (l != null && w != null && l > 0 && w > 0) out.wound_area = Math.round(l * w * 10) / 10;
  }
  if (out.wound_depth == null) { const d = first(Object.keys(all).filter(k => k.endsWith('depth'))); if (d != null) out.wound_depth = d; }
  if (out.abpi == null) { const a = first(Object.keys(all).filter(k => k.endsWith('_abpi'))); if (a != null) out.abpi = a; }
  const map: Array<[string, unknown]> = [
    ['weight', vit.weight ?? all.paed_weight], ['height', vit.height ?? all.paed_height], ['capillary_glucose', vit.glucose],
    ['head_circumference', all.paed_hc], ['muac', all.paed_muac], ['pain_score', vit.pain_score ?? all.pain_score],
  ];
  for (const [id, v] of map) { const n = numOf(v); if (out[id] == null && n != null) out[id] = n; }
  // Hidradenitis: the per-area counts and stages, totalled (IHS4, AN count, worst Hurley).
  for (const [id, v] of Object.entries(hsBaselineFrom(all))) if (out[id] == null) out[id] = v;
  return out;
}

/** A dated follow-up (signed) as the history reads it. */
export interface DatedFollowUp { at: string; data: FollowUpData; encounterId?: string }

/** Every recorded value of every item, oldest first: the initial clerking's baseline, then each follow-up. */
export function valueHistory(followUps: DatedFollowUp[], baseline?: { at: string; data: ClerkingData } | null): Record<string, RecordedValue[]> {
  const out: Record<string, RecordedValue[]> = {};
  const push = (id: string, value: ItemValue, at: string) => { (out[id] ||= []).push({ value, at }); };
  if (baseline) for (const [id, v] of Object.entries(baselineValues(baseline.data))) push(id, v, baseline.at);
  for (const f of [...followUps].sort((a, b) => a.at.localeCompare(b.at))) {
    const seen = new Set<string>();
    for (const r of f.data.conditions || []) {
      for (const [id, v] of Object.entries(r.values || {})) {
        if (seen.has(id) || !answered(v)) continue;
        seen.add(id);
        push(id, v, f.data.visitAt || f.at);
      }
    }
  }
  return out;
}

/** The oldest value of each item (the baseline: usually the initial clerking). */
export function firstValues(history: Record<string, RecordedValue[]>): Record<string, RecordedValue> {
  const out: Record<string, RecordedValue> = {};
  for (const [id, xs] of Object.entries(history)) if (xs.length) out[id] = xs[0];
  return out;
}

/** The newest value of each item (the prefill for this visit). */
export function lastValues(history: Record<string, RecordedValue[]>): Record<string, RecordedValue> {
  const out: Record<string, RecordedValue> = {};
  for (const [id, xs] of Object.entries(history)) if (xs.length) out[id] = xs[xs.length - 1];
  return out;
}

// ── Change ─────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const MINUS = '−';
/** "Wound area (length × width)" → "Wound area". */
export const shortLabel = (l: string) => l.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
const fmtNum = (n: number) => String(Math.round(n * 10) / 10);
/** "9.8 cm²", "5/10", "70%", "90°", "37.2 °C". */
export function withUnit(v: ItemValue, unit?: string): string {
  const s = typeof v === 'number' ? fmtNum(v) : String(v);
  if (!unit) return s;
  return unit.startsWith('/') || unit === '%' || unit === '°' ? `${s}${unit}` : `${s} ${unit}`;
}
const signed = (n: number, suffix = '') => `${n > 0 ? '+' : n < 0 ? MINUS : ''}${fmtNum(Math.abs(n))}${suffix}`;
const span = (days: number) => (days < 1 ? 'the same day' : `${days} day${days === 1 ? '' : 's'}`);

export interface Change {
  line: string;
  delta?: number;
  /** Percentage change (measures other than percentages). */
  pct?: number;
  days: number;
  direction: 'up' | 'down' | 'same' | 'changed';
}

/** The change in one item since its previous value, phrased for the note. */
export function describeChange(item: Pick<FollowUpItem, 'label' | 'kind' | 'unit'>, previous: RecordedValue, current: ItemValue, at: string): Change {
  const label = shortLabel(item.label);
  const days = Math.max(0, Math.round((new Date(at).getTime() - new Date(previous.at).getTime()) / DAY));
  const p = numOf(previous.value), c = numOf(current);
  if (p != null && c != null) {
    const delta = c - p;
    const direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'same';
    const head = `${label} ${fmtNum(p)} → ${withUnit(c, item.unit)}`;
    if (delta === 0) return { line: `${head} (unchanged over ${span(days)})`, delta, days, direction };
    const inWhen = days < 1 ? 'the same day' : `in ${span(days)}`;
    if (item.unit === '%') return { line: `${head} (${signed(delta, ' points')} ${inWhen})`, delta, days, direction };
    if (item.kind === 'score' || p === 0) return { line: `${head} (${signed(delta)} ${inWhen})`, delta, days, direction };
    const pct = Math.round((delta / Math.abs(p)) * 100);
    return { line: `${head} (${signed(pct, '%')} ${inWhen})`, delta, pct, days, direction };
  }
  const prev = String(previous.value), cur = String(current);
  return prev === cur
    ? { line: `${label}: ${cur} (unchanged)`, days, direction: 'same' }
    : { line: `${label}: ${prev} → ${cur}`, days, direction: 'changed' };
}

/** The lines a condition review writes: each value, with its change when there was a previous one. */
export function conditionChangeLines(r: Pick<ConditionReview, 'values' | 'previous'>, at: string): string[] {
  const out: string[] = [];
  for (const [id, v] of Object.entries(r.values || {})) {
    if (!answered(v)) continue;
    const item = ITEM_BY_ID[id] ?? { label: id, kind: 'measure' as const };
    const prev = r.previous?.[id];
    out.push(prev && answered(prev.value) ? describeChange(item, prev, v, at).line : `${shortLabel(item.label)}: ${withUnit(v, item.unit)}`);
  }
  return out;
}

// ── Complications ──────────────────────────────────────────────────────────

/** Template severity → the progress log's severity. */
export const SEVERITY_FOR: Record<AnticipatedComplication['severity'], ProgressSeverity> = { routine: 'mild', urgent: 'moderate', emergency: 'severe' };
/** Urgent and emergency complications are red flags (shown with the template's action). */
export const isRedFlagSeverity = (s: AnticipatedComplication['severity']) => s !== 'routine';

export interface PositiveComplication {
  complication: AnticipatedComplication;
  signs: string[];
  severity: ProgressSeverity;
  redFlag: boolean;
}

/** The screened complications with any watch-for sign answered "yes". */
export function positiveComplications(r: Pick<ConditionReview, 'screen'>): PositiveComplication[] {
  const out: PositiveComplication[] = [];
  for (const [id, answers] of Object.entries(r.screen || {})) {
    const c = COMPLICATION_BY_ID[id];
    const signs = Object.entries(answers || {}).filter(([, a]) => a === 'yes').map(([s]) => s);
    if (!c || !signs.length) continue;
    out.push({ complication: c, signs, severity: SEVERITY_FOR[c.severity], redFlag: isRedFlagSeverity(c.severity) });
  }
  return out;
}

/** Signs screened and found absent (for "screened, none positive"). */
export const screenedCount = (r: Pick<ConditionReview, 'screen'>) =>
  Object.values(r.screen || {}).reduce((n, a) => n + Object.keys(a || {}).length, 0);

export interface ComplicationFlag { text: string; where: string; action?: string; severity: ProgressSeverity }

/** Red flags from the complication screen and new severe complications. */
export function complicationFlags(fu: Pick<FollowUpData, 'conditions'>): ComplicationFlag[] {
  const out: ComplicationFlag[] = [];
  for (const r of fu.conditions || []) {
    for (const p of positiveComplications(r)) {
      if (p.redFlag) out.push({ text: `${p.complication.name} (${p.complication.severity}): ${p.signs.join('; ')}`, where: r.label, action: p.complication.action, severity: p.severity });
    }
    for (const n of r.newComplications || []) if (n.name.trim() && n.severity === 'severe') out.push({ text: `${n.name.trim()} (severe, new)`, where: r.label, severity: 'severe' });
  }
  return out;
}

/**
 * The progress entries a SIGNED follow-up writes for its condition reviews:
 * one 'complication' entry per positive complication (anticipated, its
 * severity, the template's action, red flag) and per new complication, on the
 * condition's problem (when it is this patient's and not withdrawn), else a
 * general entry. Ids derive from (encounter, condition, complication), so
 * signing twice writes each once.
 */
export function conditionProgressEntries(
  enc: { id: string; patientId: string; hospitalId?: string; data: FollowUpData },
  problems: Array<Pick<ClinicalProblem, 'id' | 'patientId' | 'status' | 'hospitalId'>>,
  author: { id: string; name?: string; role?: string },
  now: string,
): ProblemProgressEntry[] {
  const byId = new Map(problems.map(p => [String(p.id), p]));
  const out: ProblemProgressEntry[] = [];
  const base = (r: ConditionReview) => {
    const p = r.problemId ? byId.get(String(r.problemId)) : undefined;
    const ok = p && p.patientId === enc.patientId && p.status !== 'withdrawn';
    return {
      patientId: enc.patientId, hospitalId: enc.hospitalId || (ok ? p!.hospitalId : undefined), problemId: ok ? p!.id : undefined, encounterId: enc.id,
      at: now, kind: 'complication' as const, authorId: author.id, authorName: author.name, authorRole: author.role, createdAt: now, updatedAt: now,
    };
  };
  for (const r of enc.data.conditions || []) {
    for (const p of positiveComplications(r)) {
      out.push({
        ...base(r), id: `${enc.id}|complication|${r.conditionId}|${p.complication.id}`,
        complication: { name: p.complication.name, anticipated: true, severity: p.severity, templateId: p.complication.id, conditionId: r.conditionId, redFlag: p.redFlag, action: p.complication.action },
        note: `Signs: ${p.signs.join('; ')}. Action: ${p.complication.action}`,
      });
    }
    (r.newComplications || []).forEach((n, i) => {
      if (!n.name?.trim()) return;
      out.push({
        ...base(r), id: `${enc.id}|complication|${r.conditionId}|new${i}`,
        complication: { name: n.name.trim(), anticipated: false, severity: n.severity, conditionId: r.conditionId, redFlag: n.severity === 'severe' },
        note: n.note?.trim() || undefined,
      });
    });
  }
  return out;
}

/** Each problem's measurement lines from this follow-up (for its review entry). */
export function measureNotesByProblem(fu: FollowUpData, at: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of fu.conditions || []) {
    if (!r.problemId) continue;
    const lines = conditionChangeLines(r, fu.visitAt || at);
    if (lines.length) out.set(String(r.problemId), [...(out.get(String(r.problemId)) ?? []), ...lines]);
  }
  return out;
}

// ── Next review ────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');
export const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The next review from the shortest review interval of the conditions, or null when none has one. */
export function suggestNextReview(conditionIds: string[], from: Date): NextReview | null {
  let best: { days: number; id: string } | null = null;
  for (const id of conditionIds) {
    const d = sourceOf(id)?.followUp?.reviewIntervalDays;
    if (isNum(d) && d > 0 && (!best || d < best.days)) best = { days: d, id };
  }
  if (!best) return null;
  const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + best.days);
  return { days: best.days, date: localDay(date), basis: conditionLabel(best.id) };
}

// ── The note ───────────────────────────────────────────────────────────────

const fmtDate = (day: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : day;
};

/** The condition-review part of the follow-up note. Empty when nothing was recorded. */
export function conditionNarrativeLines(fu: FollowUpData, at = new Date().toISOString()): string[] {
  const L: string[] = [];
  const when = fu.visitAt || at;
  for (const r of fu.conditions || []) {
    const lines = conditionChangeLines(r, when);
    const pos = positiveComplications(r);
    const fresh = (r.newComplications || []).filter(n => n.name?.trim());
    const screened = screenedCount(r);
    const crit = Object.entries(r.discharge || {});
    if (!lines.length && !pos.length && !fresh.length && !screened && !crit.some(([, v]) => v)) continue;
    L.push(`${r.label}:`);
    for (const l of lines) L.push(`  • ${l}`);
    if (pos.length) for (const p of pos) L.push(`  ${p.redFlag ? '⚠ ' : '• '}Complication (anticipated, ${p.complication.severity}): ${p.complication.name} — ${p.signs.join('; ')}. Action: ${p.complication.action}`);
    else if (screened) L.push(`  • Complication screen: ${screened} sign${screened === 1 ? '' : 's'} checked, none present`);
    for (const n of fresh) L.push(`  ${n.severity === 'severe' ? '⚠ ' : '• '}New complication (${n.severity}): ${n.name.trim()}${n.note?.trim() ? ` — ${n.note.trim()}` : ''}`);
    const met = crit.filter(([, v]) => v).map(([k]) => k);
    if (met.length) L.push(`  • Discharge criteria met (${met.length}/${(sourceOf(r.conditionId)?.followUp?.dischargeCriteria ?? []).length || crit.length}): ${met.join('; ')}`);
  }
  if (!L.length && !fu.nextReview) return [];
  const out = L.length ? ['', 'CONDITION REVIEW', ...L] : [];
  if (fu.nextReview) out.push('', `NEXT REVIEW: in ${fu.nextReview.days} day${fu.nextReview.days === 1 ? '' : 's'} (${fmtDate(fu.nextReview.date)})${fu.nextReview.edited ? '' : ` — ${fu.nextReview.basis} review interval`}`);
  return out;
}

// ── Trends ─────────────────────────────────────────────────────────────────

export interface TrendSeries { itemId: string; label: string; unit?: string; points: Array<{ at: string; value: number }> }

/**
 * A problem's numeric series: the items of its conditions (the one its label
 * names, and those its follow-up reviews were recorded under), from each
 * signed follow-up (values recorded on the problem's own review first, then
 * any review of the same visit), plus the initial clerking's baseline.
 */
export function problemTrends(
  problem: Pick<ClinicalProblem, 'id' | 'label'>,
  followUps: DatedFollowUp[],
  baseline?: { at: string; data: ClerkingData } | null,
): TrendSeries[] {
  const conds = new Set<string>();
  const named = problemConditionId(problem.label);
  if (named) conds.add(named);
  for (const f of followUps) for (const r of f.data.conditions || []) if (String(r.problemId) === String(problem.id)) conds.add(r.conditionId);
  if (!conds.size) return [];
  const items = followUpItemsFor([...conds]).filter(i => i.kind === 'measure' || i.kind === 'score');
  const wanted = new Set(items.map(i => i.id));
  const points = new Map<string, Array<{ at: string; value: number }>>();
  const push = (id: string, at: string, v: unknown) => { const n = numOf(v); if (n != null && wanted.has(id)) (points.get(id) ?? points.set(id, []).get(id)!).push({ at, value: n }); };
  if (baseline) for (const [id, v] of Object.entries(baselineValues(baseline.data))) push(id, baseline.at, v);
  for (const f of [...followUps].sort((a, b) => a.at.localeCompare(b.at))) {
    const at = f.data.visitAt || f.at;
    const reviews = [...(f.data.conditions || [])].sort((a, b) => Number(String(b.problemId) === String(problem.id) || conds.has(b.conditionId)) - Number(String(a.problemId) === String(problem.id) || conds.has(a.conditionId)));
    const seen = new Set<string>();
    for (const r of reviews) for (const [id, v] of Object.entries(r.values || {})) { if (seen.has(id)) continue; seen.add(id); push(id, at, v); }
  }
  return items.filter(i => points.get(i.id)?.length).map(i => ({ itemId: i.id, label: shortLabel(i.label), unit: i.unit, points: points.get(i.id)! }));
}

/** "Wound area 12.4 → 9.8 cm² (−21% in 14 days)" between the first and last points of a series. */
export function trendLine(s: TrendSeries): string | null {
  if (s.points.length < 2) return null;
  const a = s.points[0], b = s.points[s.points.length - 1];
  return describeChange({ label: s.label, kind: ITEM_BY_ID[s.itemId]?.kind ?? 'measure', unit: s.unit }, { value: a.value, at: a.at }, b.value, b.at).line;
}
