/**
 * Smart clerking engine: the questions a complaint actually shows.
 *
 *  - Tailoring (profiles.ts): each complaint's options, labels, hints and
 *    hidden questions, applied to the shared modules.
 *  - Answer-driven follow-ups (Question.showIf: in / notIn / gte / lte /
 *    answered / anyOf).
 *  - Ordering: the complaint's key questions first, each follow-up straight
 *    after the question that opens it.
 *  - Patient-level questions, asked once for all the complaints. Their answer
 *    is written to EVERY complaint's answers, so the differential rules,
 *    condition templates, risk scores and older readers (which read a
 *    complaint's answers) keep working unchanged, and a record saved before
 *    this change — with the answer on one complaint only — loads correctly:
 *    sharedAnswers() takes it from whichever complaint holds it.
 *  - Combination sections (combinations.ts), stored the same way.
 *
 * Never drops a saved answer: a hidden question with an answer is shown, and
 * an answer outside a tailored option list is offered with the list.
 */
import type { ComplaintEntry, Question, QuestionModule, QuestionTailor, ShowIf, ShowIfCond } from './types';
import { MODULES } from './modules';
import { COMPLAINT_BY_ID } from './complaints';
import { DUPLICATE_OF, PATIENT_LEVEL_IDS, SHARED_GROUPS, SHARED_GROUP_SUPERSEDED, profileFor } from './profiles';
import { COMBINATION_BY_ID, COMBINATION_QUESTION_IDS, activeCombinations, type ActiveCombination } from './combinations';
import { STATUS_PREFIX } from '../../investigations/fieldStatus';

type Answer = string | string[] | number | undefined | null;
type Answers = Record<string, any>;

export const isAnswered = (v: Answer) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
const asList = (v: Answer): string[] => (!isAnswered(v) ? [] : Array.isArray(v) ? v.map(String) : [String(v)]);
const num = (v: unknown): number | null => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : null; };

// ── showIf ─────────────────────────────────────────────────────────────────

/** The conditions of a showIf. */
export function showIfConds(s: ShowIf | undefined): ShowIfCond[] {
  if (!s) return [];
  return 'anyOf' in s ? s.anyOf : [s];
}
/** The question ids a showIf reads. */
export const showIfTargets = (s: ShowIf | undefined): string[] => showIfConds(s).map(c => c.q);

function condHolds(c: ShowIfCond, answers: Answers): boolean {
  const vals = asList(answers[c.q]);
  if (!vals.length) return false;
  if (c.in && !vals.some(v => c.in!.includes(v))) return false;
  if (c.notIn && !vals.some(v => !c.notIn!.includes(v))) return false;
  if (c.gte != null && !vals.some(v => (num(v) ?? -Infinity) >= c.gte!)) return false;
  if (c.lte != null && !vals.some(v => (num(v) ?? Infinity) <= c.lte!)) return false;
  return true;
}

export function isVisible(q: Question, answers: Answers): boolean {
  if (!q.showIf) return true;
  const s = q.showIf;
  return 'anyOf' in s ? s.anyOf.some(c => condHolds(c, answers)) : condHolds(s, answers);
}

/**
 * The options offered for a question, given the answers so far
 * (Question.optionsIf), plus any saved answer that is not in the list (a
 * tailored list never hides what was recorded).
 */
export function visibleOptions(q: Question, answers: Answers): string[] {
  const all = q.options ?? [];
  const saved = asList(answers[q.id]).filter(v => !all.includes(v));
  if (!q.optionsIf) return saved.length ? [...all, ...saved] : all;
  const allowed = asList(answers[q.optionsIf.q]).map(k => q.optionsIf!.options[k]).find(Boolean);
  if (!allowed) return saved.length ? [...all, ...saved] : all;
  const keep = new Set([...allowed, ...asList(answers[q.id])]);
  return [...all.filter(o => keep.has(o)), ...saved];
}

// ── Tailoring ──────────────────────────────────────────────────────────────

const TAIL = new Set(['None', 'None known', 'None identified', 'Nothing relieves it', 'Unknown', 'Other', 'Not discussed', 'Not applicable', 'Not examined']);

/** A question as one complaint asks it. */
export function applyTailor(q: Question, t: QuestionTailor | undefined): Question {
  if (!t) return q;
  const out: Question = { ...q };
  if (t.label) out.label = t.label;
  if (t.hint) out.hint = t.hint;
  if (t.showIf) out.showIf = t.showIf;
  if (q.options || t.options) {
    let opts = [...(t.options ?? q.options ?? [])];
    if (t.removeOptions?.length) opts = opts.filter(o => !t.removeOptions!.includes(o));
    const add = (t.addOptions ?? []).filter(o => !opts.includes(o));
    if (add.length) {
      let at = opts.length;
      while (at > 0 && TAIL.has(opts[at - 1])) at--;
      opts.splice(at, 0, ...add);
    }
    out.options = opts;
  }
  if (t.redFlags?.length) out.redFlags = [...new Set([...(q.redFlags ?? []), ...t.redFlags])];
  return out;
}

export const isPatientLevel = (q: Pick<Question, 'id' | 'scope'>) => q.scope === 'patient' || PATIENT_LEVEL_IDS.has(q.id) || COMBINATION_QUESTION_IDS.has(q.id);

/**
 * Key questions first (in the profile's order), then the module's own order;
 * every follow-up straight after the question that opens it.
 */
export function orderQuestions(qs: Question[], first: string[] = []): Question[] {
  const rank = new Map(first.map((id, i) => [id, i]));
  const sorted = qs.map((q, i) => ({ q, i })).sort((a, b) => (rank.get(a.q.id) ?? 1e4 + a.i) - (rank.get(b.q.id) ?? 1e4 + b.i)).map(x => x.q);
  const ids = new Set(sorted.map(q => q.id));
  const children = new Map<string, Question[]>();
  const roots: Question[] = [];
  for (const q of sorted) {
    const parent = showIfTargets(q.showIf).find(p => ids.has(p) && p !== q.id);
    if (parent) children.set(parent, [...(children.get(parent) ?? []), q]); else roots.push(q);
  }
  const out: Question[] = [];
  const seen = new Set<string>();
  const visit = (q: Question) => { if (seen.has(q.id)) return; seen.add(q.id); out.push(q); for (const c of children.get(q.id) ?? []) visit(c); };
  roots.forEach(visit);
  for (const q of sorted) visit(q); // anything in a showIf loop
  return out;
}

export interface ComplaintModuleView { id: string; title: string; questions: Question[]; aiDrafted?: boolean }

type EntryLike = Pick<ComplaintEntry, 'complaintId' | 'aiFields'> & { answers?: ComplaintEntry['answers'] };

/**
 * The modules of a complaint as it is asked: general analysis + its modules
 * (deduplicated), tailored, ordered; hidden questions dropped unless already
 * answered; patient-level questions left out unless `shared: 'include'`
 * (they are asked once, in sharedQuestionsFor). Then any Claude-drafted
 * modules, titled as AI-drafted.
 */
export function complaintModules(entry: EntryLike, opts: { shared?: 'exclude' | 'include' } = {}): ComplaintModuleView[] {
  const complaint = COMPLAINT_BY_ID[entry.complaintId];
  const profile = profileFor(complaint);
  const answers = entry.answers ?? {};
  const ids = [...new Set(['general', ...(complaint?.modules || [])])];
  const fixed: ComplaintModuleView[] = [];
  for (const id of ids) {
    const m = MODULES[id];
    if (!m) continue;
    const qs = m.questions
      .filter(q => opts.shared === 'include' || !isPatientLevel(q))
      .map(q => ({ q: applyTailor(q, profile.tailor[q.id]), hidden: !!profile.tailor[q.id]?.hide }))
      .filter(x => !x.hidden || isAnswered(answers[x.q.id]))
      .map(x => x.q);
    if (qs.length) fixed.push({ id: m.id, title: m.title, questions: orderQuestions(qs, profile.first) });
  }
  // A question the complaint asks elsewhere in more detail (profiles.ts DUPLICATE_OF) is dropped, unless answered.
  const present = new Set(fixed.flatMap(m => m.questions.map(q => q.id)));
  for (const m of fixed) m.questions = m.questions.filter(q => !(DUPLICATE_OF[q.id] ?? []).some(d => present.has(d)) || isAnswered(answers[q.id]));
  // A follow-up whose opening question this complaint does not ask (hidden here, or asked once in the
  // patient section) is dropped, unless it already holds an answer.
  const asked = new Set(fixed.flatMap(m => m.questions.map(q => q.id)));
  for (const m of Object.values(MODULES)) for (const q of m.questions) if (isPatientLevel(q)) asked.add(q.id);
  for (const m of fixed) m.questions = m.questions.filter(q => !q.showIf || showIfTargets(q.showIf).some(t => asked.has(t)) || isAnswered(answers[q.id]));
  const ai = (entry.aiFields?.modules || []).map(m => ({
    id: m.id, title: `${m.title} — assisted-draft fields${entry.aiFields!.status === 'approved' ? ' (approved)' : ''}`, questions: m.questions, aiDrafted: true,
  }));
  return [...fixed.filter(m => m.questions.length), ...ai];
}

// ── Patient-level questions, asked once ────────────────────────────────────

const GROUP_OF = new Map<string, number>(SHARED_GROUPS.flatMap((g, i) => g.map(id => [id, i] as [string, number])));
/** The questions that record the same fact as this one (itself included). */
export const sharedGroup = (id: string): string[] => (GROUP_OF.has(id) ? SHARED_GROUPS[GROUP_OF.get(id)!] : [id]);

/** Every complaint's answers merged (first answer of each question wins; a non-"Unknown" answer wins over "Unknown"). */
export function mergedAnswers(entries: Array<{ answers?: ComplaintEntry['answers'] }>): Answers {
  const out: Answers = {};
  for (const e of entries) for (const [k, v] of Object.entries(e.answers || {})) {
    if (!isAnswered(v as Answer)) continue;
    if (!isAnswered(out[k]) || (out[k] === 'Unknown' && v !== 'Unknown')) out[k] = v;
  }
  return out;
}

/** The patient-level and combination answers, from whichever complaint holds them (old records keep it on one). */
export function sharedAnswers(entries: Array<{ answers?: ComplaintEntry['answers'] }>): Answers {
  const merged = mergedAnswers(entries);
  const out: Answers = {};
  for (const [k, v] of Object.entries(merged)) if (isSharedId(k)) out[k] = v;
  // A group answers as one: any member's answer stands for the others.
  for (const g of SHARED_GROUPS) {
    const v = g.map(id => merged[id]).find(x => isAnswered(x) && x !== 'Unknown') ?? g.map(id => merged[id]).find(x => isAnswered(x));
    if (v !== undefined) for (const id of g) if (!isAnswered(out[id])) out[id] = v;
  }
  return out;
}

let SHARED_IDS: Set<string> | null = null;
/** Is this answer key a patient-level or combination question's? */
export function isSharedId(id: string): boolean {
  // A "Not available" / "Request" mark (investigations/fieldStatus) goes with its question.
  if (id.startsWith(STATUS_PREFIX)) return isSharedId(id.slice(STATUS_PREFIX.length));
  if (!SHARED_IDS) {
    SHARED_IDS = new Set([...PATIENT_LEVEL_IDS, ...COMBINATION_QUESTION_IDS]);
    for (const m of Object.values(MODULES)) for (const q of m.questions) if (q.scope === 'patient') SHARED_IDS.add(q.id);
  }
  return SHARED_IDS.has(id);
}

/**
 * The patient-level questions of the chosen complaints, asked once:
 * tailored as the first complaint that asks them, hidden only if every
 * complaint hides them (and unanswered), one question per SHARED_GROUP.
 */
export function sharedQuestionsFor(entries: EntryLike[]): Question[] {
  const answers = mergedAnswers(entries);
  const byId = new Map<string, { q: Question; hidden: boolean }>();
  for (const e of entries) {
    const complaint = COMPLAINT_BY_ID[e.complaintId];
    const profile = profileFor(complaint);
    for (const id of [...new Set(['general', ...(complaint?.modules || [])])]) {
      for (const q of MODULES[id]?.questions ?? []) {
        if (!isPatientLevel(q)) continue;
        const hidden = !!profile.tailor[q.id]?.hide;
        const prev = byId.get(q.id);
        if (!prev) byId.set(q.id, { q: applyTailor(q, profile.tailor[q.id]), hidden });
        else if (prev.hidden && !hidden) byId.set(q.id, { q: applyTailor(q, profile.tailor[q.id]), hidden: false });
      }
    }
  }
  let qs = [...byId.values()].filter(x => !x.hidden || isAnswered(answers[x.q.id])).map(x => x.q);
  // One question per group; a precise group supersedes the generic one.
  const present = new Set(qs.map(q => GROUP_OF.get(q.id)).filter((g): g is number => g !== undefined));
  const superseded = new Set(SHARED_GROUP_SUPERSEDED.filter(s => s.by.some(b => present.has(b))).map(s => s.generic));
  const usedGroups = new Set<number>();
  qs = qs.filter(q => {
    const g = GROUP_OF.get(q.id);
    if (g === undefined) return true;
    // A superseded generic question stays only when it already holds an answer.
    if (superseded.has(g) && !SHARED_GROUPS[g].some(id => isAnswered(answers[id]))) return false;
    if (usedGroups.has(g)) return false;
    usedGroups.add(g);
    return true;
  });
  return orderQuestions(qs, ['wound_contact_sickle', 'wh_glucose', 'wh_nutrition']);
}

/** Write a patient-level / combination answer to every complaint (and to every question of its group). */
export function setSharedAnswer<T extends Pick<ComplaintEntry, 'answers'>>(entries: T[], id: string, value: Answer): T[] {
  const ids = sharedGroup(id);
  return entries.map(e => {
    const answers = { ...(e.answers || {}) } as Record<string, any>;
    for (const k of ids) { if (isAnswered(value)) answers[k] = value; else delete answers[k]; }
    return { ...e, answers };
  });
}

/**
 * Copy the shared answers and dismissed combinations to every complaint:
 * after adding a complaint (it inherits them) or before removing one (the
 * others keep them).
 */
export function syncShared<T extends Pick<ComplaintEntry, 'answers' | 'dismissedCombos'>>(entries: T[]): T[] {
  const shared = sharedAnswers(entries);
  const dismissed = [...new Set(entries.flatMap(e => e.dismissedCombos ?? []))];
  return entries.map(e => {
    const answers = { ...(e.answers || {}) } as Record<string, any>;
    for (const [k, v] of Object.entries(shared)) answers[k] = v;
    return { ...e, answers, ...(dismissed.length ? { dismissedCombos: dismissed } : {}) };
  });
}

/** Dismiss (or restore) a combination section on every complaint. */
export function setComboDismissed<T extends Pick<ComplaintEntry, 'dismissedCombos'>>(entries: T[], comboId: string, dismissed: boolean): T[] {
  const all = new Set(entries.flatMap(e => e.dismissedCombos ?? []));
  if (dismissed) all.add(comboId); else all.delete(comboId);
  return entries.map(e => ({ ...e, dismissedCombos: [...all] }));
}

/** Answer keys that belong to the complaint itself (patient-level and combination keys removed). */
export function ownAnswers(answers: Answers | undefined): Answers {
  return Object.fromEntries(Object.entries(answers || {}).filter(([k]) => !isSharedId(k)));
}

export { activeCombinations, COMBINATION_BY_ID, type ActiveCombination };

/** The combination sections to show for these complaints (applying, or holding answers). */
export function combinationsFor(entries: Array<Pick<ComplaintEntry, 'complaintId' | 'label' | 'answers' | 'dismissedCombos'>>, vitals?: Record<string, unknown> | null): ActiveCombination[] {
  return activeCombinations(entries, { vitals });
}

/** A combination's module, ordered. */
export const comboModule = (id: string): QuestionModule | undefined => {
  const m = COMBINATION_BY_ID[id]?.module;
  return m && { ...m, questions: orderQuestions(m.questions) };
};
