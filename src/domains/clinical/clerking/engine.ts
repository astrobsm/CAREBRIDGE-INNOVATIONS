/**
 * Clerking engine: turns a structured clerking into
 *   - rule-based suggestions (differentials, investigations, treatment),
 *   - red flags and risk factors,
 *   - a completeness check, and
 *   - a deterministic narrative clerking note.
 *
 * No numbers are presented as probabilities. Missing data is reported as
 * "not documented", never assumed normal.
 */
import type { ClerkingData, ComplaintEntry, DifferentialRule, Question, Suggestion } from './types';
import { MODULES } from './modules';
import { COMPLAINT_BY_ID } from './complaints';
import { COMORBIDITIES, FAMILY_QUESTIONS, GYN_QUESTIONS, PSH_QUESTIONS, ROS, SOCIAL_QUESTIONS } from './history';
import { EXAM_SECTIONS, VITALS, VITALS_CONTEXT } from './examination';
import { DIFFERENTIALS } from './differentials';
import { substanceScreenSuggestions } from '../../substance-use/services/clerkingScreen';
import { PAEDIATRIC_ADDON } from '../clerkingPlan/conditions';
import { conditionNarrativeLines, isPaediatricCtx, type ConditionReview, type NextReview } from './conditionFollowUp';
import type { ClerkingRiskScores } from '../../riskScores/clerkingRisk';
import { hasPriorTreatment, inSituText, priorKeyValues, priorSuggestionId, priorTreatmentLines, problemLabel } from '../stagedCare/priorTreatment';
import { pathwayNarrativeLines } from '../stagedCare/pathwayNarrative';
import type { PathwayReview } from '../stagedCare/pathwayEngine';
import { labText, labValues, steadyHbLower, whoAnaemiaHb, type PatientLabs } from './labs';
import { expandedValues } from './profiles';
import { woundRowsForPrint } from './woundSites';
import { readStatus, statusPhrase } from '../../investigations/fieldStatus';
import { examCopyTitle, examInstances, examSectionOf } from './examCopies';
import {
  combinationsFor, comboModule, complaintModules, isVisible, ownAnswers, sharedAnswers, sharedQuestionsFor, visibleOptions,
} from './smart';

export { isVisible, visibleOptions };

/** ageMonths, when known, is the exact age (an 8-month-old has ageYears 0). */
export interface PatientContext {
  ageYears?: number | null; ageMonths?: number | null; sex?: string | null;
  /**
   * The patient's entered results at the clerking time (clerking/labs.ts
   * labsFromInvestigations), read by the rules through `lab.<analyteKey>`.
   * Only for the rules and the note: never stored with a plan or encounter.
   */
  labs?: PatientLabs;
}

type Answer = string | string[] | number | undefined | null;

const isAnswered = (v: Answer) =>
  v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

/** Answered for the completeness counts: a value, or "Not available" / "Requested" pressed (never read as a value). */
const accountedFor = (answers: Record<string, unknown>, id: string) => isAnswered(answers[id] as Answer) || readStatus(answers, id) !== null;

const asList = (v: Answer): string[] =>
  !isAnswered(v) ? [] : Array.isArray(v) ? v.map(String) : [String(v)];

/**
 * Questions to show for a complaint: general analysis + its modules
 * (deduplicated), tailored to the complaint and ordered (smart.ts,
 * profiles.ts), then any Claude-drafted modules on a free-text complaint,
 * titled as AI-drafted so they are never mistaken for a template.
 * Patient-level questions are left out (asked once: sharedSections) unless
 * `shared: 'include'`. Pass the entry's answers so a hidden question that
 * already has an answer is still shown.
 */
export function questionsForComplaint(
  entry: Pick<ComplaintEntry, 'complaintId' | 'aiFields'> & { answers?: ComplaintEntry['answers'] },
  opts: { shared?: 'exclude' | 'include' } = {},
): Array<{ id?: string; title: string; questions: Question[]; aiDrafted?: boolean }> {
  return complaintModules(entry, opts);
}

export interface SharedSection {
  /** 'patient', or 'combo:<rule id>'. */
  id: string;
  title: string;
  /** Combination sections: what brought it in ("Leg ulcer + Fever"), why it matters, and whether it still applies. */
  because?: string;
  why?: string;
  applies?: boolean;
  questions: Question[];
  answers: Record<string, any>;
  /** Dismissed by the clinician (and holding no answers). */
  dismissed?: boolean;
}

/**
 * The sections asked once for the whole clerking: the patient-level
 * questions ("About the patient") and each combination section that applies
 * or holds answers, with the answers to read them against.
 */
export function sharedSections(complaints: ComplaintEntry[], vitals?: Record<string, unknown> | null): SharedSection[] {
  if (!complaints.length) return [];
  const answers = sharedAnswers(complaints);
  const out: SharedSection[] = [];
  const patient = sharedQuestionsFor(complaints);
  if (patient.length) out.push({ id: 'patient', title: 'About the patient (asked once for all complaints)', questions: patient, answers });
  for (const c of combinationsFor(complaints, vitals)) {
    const m = comboModule(c.rule.id);
    if (m) out.push({ id: `combo:${c.rule.id}`, title: c.rule.title, because: c.because, why: c.rule.why, applies: c.applies, questions: m.questions, answers, dismissed: c.dismissed && !c.answered });
  }
  return out;
}

/** Examination sections relevant to the chosen complaints (general first); the child additions for a child under 16. */
export function examSectionsFor(data: Pick<ClerkingData, 'complaints'>, ctx?: PatientContext | null): string[] {
  const focused = data.complaints.flatMap(c => COMPLAINT_BY_ID[c.complaintId]?.exams || []);
  const child = isPaediatricCtx(ctx) ? [PAEDIATRIC_ADDON.exam.id] : [];
  return [...new Set(['general', 'general_extra', 'cvs', 'resp', 'abdo', 'neuro', ...child, ...focused])].filter(id => EXAM_SECTIONS[id]);
}

/** The child history questions (paediatric add-on), shown for a child under 16; answers in history.paediatric. */
export const childHistoryQuestions = (ctx?: PatientContext | null): Question[] => (isPaediatricCtx(ctx) ? PAEDIATRIC_ADDON.history.questions : []);


export function showGynaecology(ctx: PatientContext): boolean {
  const sex = (ctx.sex || '').toLowerCase();
  if (!sex.startsWith('f')) return false;
  if (ctx.ageYears == null) return true;
  return ctx.ageYears >= 10 && ctx.ageYears <= 55;
}

const num = (v: any): number | null => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : null;
};

/**
 * Owner decision 2026-11-27: children's breathing rate is judged by age, with
 * the WHO IMCI fast-breathing thresholds (WHO Integrated Management of
 * Childhood Illness chart booklet): 60/min or more under 2 months, 50 or more
 * at 2–11 months, 40 or more at 1–4 years (IMCI itself stops at 5 years);
 * 30 or more at 5–11 years, as approved by the owner. From 12 years, and
 * when the age is not known, the adult rules apply unchanged.
 */
export const CHILD_FAST_BREATHING = [
  { belowMonths: 2, fromPerMin: 60, band: 'under 2 months', source: 'WHO IMCI' },
  { belowMonths: 12, fromPerMin: 50, band: '2–11 months', source: 'WHO IMCI' },
  { belowMonths: 60, fromPerMin: 40, band: '1–4 years', source: 'WHO IMCI' },
  { belowMonths: 144, fromPerMin: 30, band: '5–11 years', source: 'owner decision 2026-11-27' },
] as const;

/** The child's fast-breathing threshold, or null (12 years and over, or age unknown: adult rules). */
export function childFastBreathing(ctx: PatientContext): (typeof CHILD_FAST_BREATHING)[number] | null {
  // Whole years only (no months) and under 1: the 2–11 month band, the more sensitive of the two infant bands.
  const months = ctx.ageMonths != null ? ctx.ageMonths : ctx.ageYears != null ? (ctx.ageYears < 1 ? 2 : ctx.ageYears * 12) : null;
  if (months == null || !Number.isFinite(months)) return null;
  return CHILD_FAST_BREATHING.find(b => months < b.belowMonths) ?? null;
}

/** Flags derived from vitals and demographics (used by the rules). */
export function derivedFlags(data: ClerkingData, ctx: PatientContext): Record<string, boolean> {
  const v = data.vitals || {};
  const t = num(v.temperature), p = num(v.pulse), sbp = num(v.bp_systolic), dbp = num(v.bp_diastolic), rr = num(v.respiratory_rate), sp = num(v.spo2), g = num(v.glucose);
  const sex = (ctx.sex || '').toLowerCase();
  const consciousness = String(v.consciousness || '');
  const gcs = String(data.exam?.general?.consciousness || '');
  return {
    fever: t != null && t >= 38,
    tachycardia: p != null && p > 100,
    hypotension: sbp != null && sbp < 90,
    tachypnoea: rr != null && rr >= (childFastBreathing(ctx)?.fromPerMin ?? 22),
    hypoxia: sp != null && sp < 94,
    hyperglycaemia: g != null && g >= 11.1,
    very_high_glucose: g != null && g >= 14,
    hypoglycaemia: g != null && g < 4,
    bradycardia: p != null && p < 50,
    severe_hypertension: (sbp != null && sbp >= 180) || (dbp != null && dbp >= 120),
    altered_mentation: (!!consciousness && consciousness !== 'Alert') || ['Confused', 'Drowsy', 'Responds to pain only', 'Unresponsive'].includes(gcs),
    female_reproductive: showGynaecology(ctx) && !!ctx.sex,
    age_over_40: ctx.ageYears != null && ctx.ageYears > 40,
    age_under_16: ctx.ageYears != null && ctx.ageYears < 16,
    // Specialty audit batch 4b: under-5 (IMCI / NICE NG143) and infant bands, and the pregnancy BP thresholds (NICE NG133: 140/90 hypertension, 160/110 severe).
    age_under_5: ctx.ageYears != null && ctx.ageYears < 5,
    age_under_1: ctx.ageYears != null && ctx.ageYears < 1,
    bp_140_90: (sbp != null && sbp >= 140) || (dbp != null && dbp >= 90),
    bp_160_110: (sbp != null && sbp >= 160) || (dbp != null && dbp >= 110),
    age_under_40: ctx.ageYears != null && ctx.ageYears < 40,
    age_over_50: ctx.ageYears != null && ctx.ageYears > 50,
    age_over_60: ctx.ageYears != null && ctx.ageYears > 60,
    male: sex.startsWith('m'),
    female: sex.startsWith('f'),
  };
}

/** Derived lab keys and the result they are read from (for the reason text). */
const LAB_SOURCE: Record<string, string> = { hb_drop: 'hb', hb_who: 'hb' };
/** The entered result a `lab.` key shows in a reason, if any. */
export function labDetail(key: string, ctx?: PatientContext | null): string {
  if (!key.startsWith('lab.')) return '';
  const name = key.slice(4);
  const src = LAB_SOURCE[name] ?? name;
  return labText(src, ctx?.labs?.[src]);
}

/**
 * Entered results (`lab.<analyteKey>`), latest in the analyte's window
 * (clerking/labs.ts). Two derived keys need the clerking as well:
 * hb_drop — g/dL below the recorded steady-state band's lower limit (sickle
 * cell disease); hb_who — "yes" when Hb is under the WHO anaemia threshold for
 * age and sex (11 g/dL in pregnancy).
 */
function labKeyValues(name: string, data: ClerkingData, ctx?: PatientContext | null): string[] {
  const labs = ctx?.labs;
  if (!labs) return [];
  if (name === 'hb_drop') {
    const hb = labs.hb;
    const band = data.history?.pmh?.sickle_cell?.steady_hb ?? data.complaints.map(c => c.answers?.sk_steady_hb).find(Boolean);
    const lower = steadyHbLower(band);
    return hb && lower != null ? [String(Math.round((lower - hb.value) * 10) / 10)] : [];
  }
  if (name === 'hb_who') {
    const hb = labs.hb;
    if (!hb || !ctx) return [];
    const pregnant = asList(data.history?.gyn?.pregnancy_possible as Answer).includes('Pregnancy confirmed');
    const limit = pregnant ? 11 : whoAnaemiaHb(ctx.ageYears, ctx.ageMonths, ctx.sex);
    return limit != null && hb.value < limit ? ['yes'] : [];
  }
  return labValues(name, labs[name]);
}

/** Value(s) recorded for a rule key. `ctx` is needed only for entered results (`lab.*`). */
export function valuesForKey(key: string, data: ClerkingData, flags: Record<string, boolean>, ctx?: PatientContext | null): string[] {
  const [scope, ...rest] = key.split('.');
  const h = data.history || {};
  switch (scope) {
    // The patient's entered results (Results tab), in canonical units: objective, specific findings.
    case 'lab': return labKeyValues(rest.join('.'), data, ctx);
    // A complaint's answer, with the generic option a tailored one stands for ("Sacrum" → "Lower back / sacrum") and what other answers imply (profiles.ts).
    case 'c': return [...new Set(data.complaints.flatMap(c => expandedValues(rest[0], c.answers)))];
    case 'exam': return asList(data.exam?.[rest[0]]?.[rest[1]] as Answer);
    case 'pmh': return asList(h.pmh?.[rest[0]]?.status);
    // A comorbidity's detail (specialty audit batch 4a), e.g. pmhx.sickle_cell.genotype, pmhx.hiv.cd4_count: background history.
    case 'pmhx': return h.pmh?.[rest[0]]?.status === 'Yes' ? asList(h.pmh?.[rest[0]]?.[rest[1]]) : [];
    case 'social': return asList(h.social?.[rest[0]]);
    case 'gyn': return asList(h.gyn?.[rest[0]]);
    case 'psh': return asList(h.psh?.[rest[0]]);
    case 'd': return flags[rest[0]] ? ['yes'] : [];
    case 'complaint': return data.complaints.some(c => c.complaintId === rest[0]) ? ['yes'] : [];
    case 'ros': return asList(h.ros?.[rest.join('.')]);
    case 'hx': return asList(h[rest[0]]);
    // The child add-on's history (birth, immunisation, growth, safeguarding) for a child under 16 (specialty audit batch 4b): background.
    // Read only while the patient is a child (an adult's record never uses answers kept from childhood).
    case 'paed': return ctx && !isPaediatricCtx(ctx) ? [] : asList(h.paediatric?.[rest[0]]);
    // The complaint's own treatment history (stagedCare/priorTreatment.ts): site-specific evidence.
    case 'prior': return priorKeyValues(data.complaints.map(c => c.priorTreatment), rest[0]);
    default: return [];
  }
}

function matches(values: string[], any: string[]): boolean {
  return any.some(want => {
    const m = /^(>=|<=|[<>])(\d+(?:\.\d+)?)$/.exec(want);
    if (m) {
      const limit = parseFloat(m[2]);
      return values.some(v => {
        const n = num(v);
        if (n == null) return false;
        return m[1] === '>' ? n > limit : m[1] === '<' ? n < limit : m[1] === '>=' ? n >= limit : n <= limit;
      });
    }
    return values.includes(want);
  });
}

export interface RankedDifferential {
  rule: DifferentialRule;
  score: number;
  reasons: string[];
  against: string[];
  /** Features that would support the diagnosis but are not documented yet. */
  undocumented: string[];
  forComplaints: string[];
}

/**
 * Findings that say nothing about WHERE or WHICH SYSTEM the problem is: the
 * general symptom analysis (onset, course, severity…), age and sex, and
 * background history. (Abnormal vital signs — fever, hypotension, low glucose —
 * are real findings: they may bring in sepsis or hypoglycaemia on their own.) They can rank a diagnosis but
 * can never by themselves bring in one unrelated to the chosen complaints:
 * "sudden onset" + "age under 40" must not suggest testicular torsion for a
 * child's facial laceration.
 */
const GENERAL_COMPLAINT_KEYS = new Set((MODULES.general?.questions ?? []).map(q => `c.${q.id}`));
export function isGenericKey(key: string): boolean {
  return GENERAL_COMPLAINT_KEYS.has(key) || /^(pmh|pmhx|social|psh|hx|paed)\./.test(key) || /^d\.(age_|male$|female$|female_reproductive$)/.test(key);
}
/** Strong specific support needed for a diagnosis NOT linked to a chosen complaint. */
export const UNLINKED_MIN_SCORE = 4;
export const UNLINKED_MIN_SPECIFIC = 3;

/** Is the rule possible for this patient's sex and age? Unknown sex: only when linked to a chosen complaint. */
export function ruleFitsPatient(rule: Pick<DifferentialRule, 'sex' | 'minAgeYears' | 'maxAgeYears'>, ctx: PatientContext, linked: boolean): boolean {
  if (rule.sex) {
    const sex = (ctx.sex || '').toLowerCase();
    const known = sex.startsWith('m') ? 'male' : sex.startsWith('f') ? 'female' : null;
    if (known ? known !== rule.sex : !linked) return false;
  }
  const age = ctx.ageYears;
  if (age != null && ((rule.minAgeYears != null && age < rule.minAgeYears) || (rule.maxAgeYears != null && age > rule.maxAgeYears))) return false;
  return true;
}

/**
 * Score the differential rules. Candidates are the diagnoses linked to the
 * chosen complaints (listed even before any supporting finding is documented,
 * so the clinician sees what to confirm or exclude), plus any other rule with
 * strong documented support (score ≥ 4) of which at least 3 comes from
 * findings specific to a site or system (not onset, age, vitals or background).
 * A rule for one sex or an age range is never offered outside it.
 */
export function rankDifferentials(data: ClerkingData, ctx: PatientContext): RankedDifferential[] {
  const flags = derivedFlags(data, ctx);
  const linked = new Map<string, string[]>();
  for (const c of data.complaints) {
    for (const id of COMPLAINT_BY_ID[c.complaintId]?.differentials || []) {
      linked.set(id, [...(linked.get(id) || []), c.label]);
    }
  }
  const out: RankedDifferential[] = [];
  for (const rule of Object.values(DIFFERENTIALS)) {
    const forComplaints = linked.get(rule.id) || [];
    if (!ruleFitsPatient(rule, ctx, forComplaints.length > 0)) continue;
    let score = 0, specific = 0;
    const reasons: string[] = [], against: string[] = [], undocumented: string[] = [];
    // An entered result is specific evidence; for a rule where labs are not diagnostic on their own it
    // counts only towards the score, so a high CRP alone never brings in an unrelated diagnosis.
    const isSpecific = (key: string) => !isGenericKey(key) && (!key.startsWith('lab.') || !!rule.labDiagnostic || forComplaints.length > 0);
    const evaluated = rule.supports.map(s => { const vals = valuesForKey(s.key, data, flags, ctx); return { s, vals, hit: matches(vals, s.any) }; });
    // Supports sharing a group (the same fact from the history and from Results) score once: the best of them.
    const groupBest = new Map<string, { weight: number; specific: boolean }>();
    const satisfied = new Set(evaluated.filter(e => e.hit && e.s.group).map(e => e.s.group as string));
    for (const { s, vals, hit } of evaluated) {
      if (hit) {
        if (s.group) {
          const prev = groupBest.get(s.group);
          if (!prev || s.weight > prev.weight || (s.weight === prev.weight && isSpecific(s.key) && !prev.specific)) groupBest.set(s.group, { weight: s.weight, specific: isSpecific(s.key) });
        } else { score += s.weight; if (isSpecific(s.key)) specific += s.weight; }
        const detail = labDetail(s.key, ctx);
        const reason = detail ? `${s.reason} — ${detail}` : s.reason;
        if (!reasons.includes(reason)) reasons.push(reason);
      } else if (vals.length === 0 && !/^(d|complaint|lab)\./.test(s.key) && !(s.group && satisfied.has(s.group)) && !undocumented.includes(s.reason)) undocumented.push(s.reason);
    }
    for (const g of groupBest.values()) { score += g.weight; if (g.specific) specific += g.weight; }
    const againstGroups = new Set<string>();
    for (const a of rule.against || []) {
      if (!matches(valuesForKey(a.key, data, flags, ctx), a.any)) continue;
      const detail = labDetail(a.key, ctx);
      const reason = detail ? `${a.reason} — ${detail}` : a.reason;
      if (a.group && againstGroups.has(a.group)) { if (!against.includes(reason)) against.push(reason); continue; }
      if (a.group) againstGroups.add(a.group);
      score -= a.weight; if (!against.includes(reason)) against.push(reason);
    }
    const include = forComplaints.length > 0 || (score >= UNLINKED_MIN_SCORE && specific >= UNLINKED_MIN_SPECIFIC);
    if (include) out.push({ rule, score, reasons, against, undocumented, forComplaints });
  }
  return out.sort((a, b) => b.score - a.score || Number(!!b.rule.dangerous) - Number(!!a.rule.dangerous));
}

/** Rule-based suggestions in the shape the review UI uses. */
export function ruleSuggestions(data: ClerkingData, ctx: PatientContext, maxDifferentials = 8): Suggestion[] {
  const ranked = rankDifferentials(data, ctx).slice(0, maxDifferentials);
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  // A complaint treated before: the problem as a consultant would title it, from its history.
  for (const s of priorTreatmentSuggestions(data)) out.push(s);
  for (const d of ranked) {
    const forWhat = d.forComplaints.join(', ') || 'this presentation';
    const reasons = d.reasons.length ? [...d.reasons]
      : [d.rule.dangerous ? `Can't-miss diagnosis for ${forWhat} — no supporting features documented yet` : `Consider for ${forWhat} — no supporting features documented yet`];
    if (d.reasons.length === 0 && d.undocumented.length) reasons.push(`To support or exclude, document: ${d.undocumented.slice(0, 4).join('; ')}`);
    out.push({
      id: `rules:dx:${d.rule.id}`, kind: 'differential', text: d.rule.label + (d.rule.icd10 ? ` (${d.rule.icd10})` : ''),
      reasons, against: d.against, source: 'rules', dangerous: d.rule.dangerous,
      priority: d.rule.dangerous && d.score >= 4 ? 'urgent' : 'routine', decision: 'pending',
    });
    if (d.score <= 0) continue; // don't propose work-up for an unsupported diagnosis
    for (const inv of d.rule.investigations) {
      const id = `rules:inv:${inv.toLowerCase()}`;
      if (seen.has(id)) continue; seen.add(id);
      out.push({ id, kind: 'investigation', text: inv, reasons: [`For ${d.rule.label}`], source: 'rules', decision: 'pending', priority: d.rule.dangerous ? 'urgent' : 'routine' });
    }
    for (const m of d.rule.management) {
      const id = `rules:tx:${m.toLowerCase()}`;
      if (seen.has(id)) continue; seen.add(id);
      out.push({ id, kind: 'treatment', text: m, reasons: [`For ${d.rule.label}`], source: 'rules', decision: 'pending', priority: d.rule.dangerous ? 'urgent' : 'routine' });
    }
  }
  // Positive social history (heavy alcohol, tobacco, other substances): offer a
  // substance-use screen, and cessation advice for a current smoker.
  for (const s of substanceScreenSuggestions(data.history?.social)) {
    if (seen.has(s.id)) continue; seen.add(s.id);
    out.push(s);
  }
  return out;
}

/**
 * One problem per complaint with a treatment history, titled from it
 * ("Infected failed fixation of a periprosthetic distal femoral fracture,
 * left TKA — after implant removal and antibiotic cement spacer; awaiting
 * infection control before definitive surgery"). Accepting it makes it the
 * tracked problem; a pathway proposed on the complaint starts on it at signing.
 */
export function priorTreatmentSuggestions(data: Pick<ClerkingData, 'complaints'>): Suggestion[] {
  const out: Suggestion[] = [];
  for (const c of data.complaints) {
    const pt = c.priorTreatment;
    if (!hasPriorTreatment(pt) || !pt.interventions.length) continue;
    const lines = priorTreatmentLines(pt, { withBy: false });
    out.push({
      id: priorSuggestionId(c.uid), kind: 'differential', text: problemLabel(pt, c.label),
      reasons: [`From the treatment history of "${c.label}"`, ...lines.slice(1, 4)], source: 'rules', priority: 'routine', decision: 'pending',
    });
  }
  return out;
}

/** Merge freshly generated suggestions with earlier decisions (decisions win). */
export function mergeSuggestions(previous: Suggestion[], fresh: Suggestion[]): Suggestion[] {
  const prevById = new Map(previous.map(s => [s.id, s]));
  const merged = fresh.map(s => {
    const p = prevById.get(s.id);
    return p && p.decision !== 'pending' ? { ...s, decision: p.decision, edited: p.edited } : s;
  });
  const freshIds = new Set(fresh.map(s => s.id));
  // keep anything the clinician already decided on, plus manual entries
  for (const p of previous) if (!freshIds.has(p.id) && (p.decision !== 'pending' || p.id.startsWith('manual:'))) merged.push(p);
  return merged;
}

// ── Red flags, risk factors, completeness ───────────────────────────────────

export interface Flag { text: string; where: string }

export function redFlags(data: ClerkingData, ctx: PatientContext): Flag[] {
  const flags: Flag[] = [];
  const check = (qs: Question[], answers: Record<string, any> | undefined, where: string) => {
    for (const q of qs) {
      if (!q.redFlags || !answers) continue;
      const hit = asList(answers[q.id]).filter(a => q.redFlags!.includes(a));
      if (hit.length) flags.push({ text: `${q.label}: ${hit.join(', ')}`, where });
    }
  };
  for (const c of data.complaints) for (const m of questionsForComplaint(c)) check(m.questions, c.answers, c.label);
  for (const s of sharedSections(data.complaints, data.vitals)) if (!s.dismissed) check(s.questions.filter(q => isVisible(q, s.answers)), s.answers, s.id === 'patient' ? 'Patient' : s.title);
  for (const [key, answers] of Object.entries(data.exam || {})) { const s = examSectionOf(key); if (s) check(s.questions, answers, examCopyTitle(key, undefined, answers)); }
  check(VITALS_CONTEXT, data.vitals as any, 'Vitals');
  if (showGynaecology(ctx)) check(GYN_QUESTIONS, data.history?.gyn, 'Gynaecological history');
  check(childHistoryQuestions(ctx), data.history?.paediatric, 'Child history');
  const d = derivedFlags(data, ctx);
  if (d.hypotension) flags.push({ text: `Systolic BP ${data.vitals.bp_systolic} mmHg`, where: 'Vitals' });
  if (d.hypoxia) flags.push({ text: `SpO₂ ${data.vitals.spo2} %`, where: 'Vitals' });
  if (num(data.vitals.pulse) != null && num(data.vitals.pulse)! > 130) flags.push({ text: `Pulse ${data.vitals.pulse}/min`, where: 'Vitals' });
  const fast = childFastBreathing(ctx);
  if (num(data.vitals.respiratory_rate) != null && num(data.vitals.respiratory_rate)! >= (fast?.fromPerMin ?? 25)) flags.push({ text: `Respiratory rate ${data.vitals.respiratory_rate}/min${fast ? ` (fast breathing for age: ${fast.fromPerMin} or more at ${fast.band}, ${fast.source})` : ''}`, where: 'Vitals' });
  if (num(data.vitals.temperature) != null && (num(data.vitals.temperature)! >= 39 || num(data.vitals.temperature)! < 35)) flags.push({ text: `Temperature ${data.vitals.temperature} °C`, where: 'Vitals' });
  if (data.allergies.some(a => a.severity === 'Severe / life-threatening')) flags.push({ text: 'Severe drug allergy recorded', where: 'Allergies' });
  return flags;
}

export function riskFactors(data: ClerkingData): string[] {
  const h = data.history || {};
  const out: string[] = [];
  for (const c of COMORBIDITIES) {
    if (h.pmh?.[c.id]?.status === 'Yes') {
      const control = h.pmh[c.id].control ? ` (${String(h.pmh[c.id].control).toLowerCase()} control)` : '';
      out.push(`${c.label}${control}${c.riskFactor ? ` — ${c.riskFactor}` : ''}`);
    }
  }
  const s = h.social || {};
  if (['Current smoker', 'Ex-smoker'].includes(s.smoking)) out.push(`${s.smoking} — impaired healing, flap / graft risk`);
  if (s.alcohol === 'Heavy') out.push('Heavy alcohol use — withdrawal, nutrition, bleeding risk');
  if (['Bed-bound', 'Wheelchair'].includes(s.mobility)) out.push(`${s.mobility} — pressure injury and VTE risk`);
  if (s.diet === 'Poor intake') out.push('Poor nutritional intake — impaired healing');
  if (h.gyn?.contraception === 'Combined pill (oestrogen — VTE risk)') out.push('Oestrogen contraception — VTE risk');
  if (h.gyn?.pregnancy_possible === 'Pregnancy confirmed') out.push('Pregnancy — drug, imaging and VTE considerations');
  const bmi = bmiOf(data);
  if (bmi != null && bmi >= 30 && h.pmh?.obesity?.status !== 'Yes') out.push(`BMI ${bmi.toFixed(1)} — wound complications, VTE`);
  for (const m of data.medications) {
    const t = `${m.name} ${m.indication || ''}`.toLowerCase();
    if (/warfarin|rivaroxaban|apixaban|heparin|enoxaparin|clopidogrel|aspirin/.test(t)) out.push(`${m.name} — bleeding risk; plan peri-operative management`);
    if (/prednis|dexameth|hydrocort|steroid/.test(t)) out.push(`${m.name} — impaired healing; steroid cover may be needed`);
  }
  return [...new Set(out)];
}

export function bmiOf(data: ClerkingData): number | null {
  const w = num(data.vitals?.weight), h = num(data.vitals?.height);
  return w && h ? w / ((h / 100) ** 2) : null;
}

export interface CompletenessItem { section: string; missing: string; essential: boolean }

/** What is still undocumented — essentials block "submit", others are prompts. */
export function completeness(data: ClerkingData, ctx: PatientContext): CompletenessItem[] {
  const out: CompletenessItem[] = [];
  if (data.complaints.length === 0) out.push({ section: 'Presenting complaints', missing: 'At least one presenting complaint', essential: true });
  for (const c of data.complaints) {
    if (!c.duration?.value) out.push({ section: c.label, missing: 'Duration', essential: true });
    const unanswered = questionsForComplaint(c).flatMap(m => m.questions).filter(q => isVisible(q, c.answers) && !accountedFor(c.answers, q.id));
    if (unanswered.length) out.push({ section: c.label, missing: `${unanswered.length} question(s) not answered`, essential: false });
  }
  for (const s of sharedSections(data.complaints, data.vitals)) {
    if (s.dismissed) continue;
    const left = s.questions.filter(q => isVisible(q, s.answers) && !accountedFor(s.answers, q.id)).length;
    if (left) out.push({ section: s.id === 'patient' ? 'About the patient' : s.title, missing: `${left} question(s) not answered`, essential: false });
  }
  if (!data.allergyStatus || data.allergyStatus === 'not_asked') out.push({ section: 'Allergies', missing: 'Allergy status (state NKDA explicitly if none)', essential: true });
  if (!data.medicationStatus) out.push({ section: 'Drug history', missing: 'Medication status', essential: true });
  const pmh = data.history?.pmh || {};
  const notAsked = COMORBIDITIES.filter(c => !pmh[c.id]?.status);
  if (notAsked.length) out.push({ section: 'Past medical history', missing: `${notAsked.length} comorbidities not asked`, essential: notAsked.some(c => ['diabetes', 'hypertension', 'sickle_cell', 'hiv'].includes(c.id)) });
  if (showGynaecology(ctx) && !data.history?.gyn?.pregnancy_possible) out.push({ section: 'Gynaecological history', missing: 'Pregnancy status', essential: true });
  for (const v of ['temperature', 'pulse', 'bp_systolic', 'respiratory_rate', 'spo2']) {
    if (!isAnswered(data.vitals?.[v] as Answer)) out.push({ section: 'Vitals', missing: VITALS.find(x => x.id === v)!.label, essential: true });
  }
  for (const sid of examSectionsFor(data, ctx)) {
    const answered = Object.values(data.exam?.[sid] || {}).filter(v => isAnswered(v as Answer)).length;
    if (answered === 0) out.push({ section: 'Examination', missing: `${EXAM_SECTIONS[sid].title} not documented`, essential: sid === 'general' || !['general_extra', 'cvs', 'resp', 'abdo', 'neuro', PAEDIATRIC_ADDON.exam.id].includes(sid) });
  }
  // A child: the add-on's history is prompted (weight first: every dose is by weight).
  if (isPaediatricCtx(ctx)) {
    const child = data.history?.paediatric || {};
    if (!isAnswered(child.paed_weight as Answer) && !isAnswered(data.vitals?.weight as Answer)) out.push({ section: 'Child history', missing: 'Weight today (every dose is by weight)', essential: false });
    if (!isAnswered(child.paed_imm_status as Answer)) out.push({ section: 'Child history', missing: 'Immunisation status (NPI)', essential: false });
    const left = PAEDIATRIC_ADDON.history.questions.filter(q => isVisible(q, child) && !accountedFor(child, q.id)).length;
    if (left) out.push({ section: 'Child history', missing: `${left} child history question(s) not answered`, essential: false });
  }
  return out;
}

// ── Narrative ──────────────────────────────────────────────────────────────

const ND = 'not documented';

function answeredLines(qs: Question[], answers: Record<string, any> | undefined): string[] {
  if (!answers) return [];
  // "Not available" / "Request" pressed on an unanswered value (investigations/fieldStatus): said, never guessed.
  const status = (q: Question) => (isAnswered(answers[q.id]) ? null : statusPhrase(readStatus(answers, q.id)));
  return qs.filter(q => isVisible(q, answers) && (isAnswered(answers[q.id]) || status(q))).flatMap(q => {
    const v = answers[q.id];
    const phrase = status(q);
    if (phrase) return [`${q.label}: ${phrase}`];
    if (q.type === 'wound_rows') {
      const w = woundRowsForPrint(v, answers);
      return w ? [`${q.label}: ${w}`] : [];
    }
    return [`${q.label}: ${Array.isArray(v) ? v.join(', ') : v}${q.unit ? ` ${q.unit}` : ''}`];
  });
}

/**
 * The answered patient-level and combination questions, once:
 * "About the patient:" then each combination section ("Infection and sepsis
 * screen (Leg ulcer + Fever):"). Empty when nothing is answered.
 */
export function sharedNarrativeLines(complaints: ComplaintEntry[], vitals?: Record<string, unknown> | null): string[] {
  const L: string[] = [];
  for (const s of sharedSections(complaints, vitals)) {
    const lines = answeredLines(s.questions, s.answers);
    if (!lines.length) continue;
    L.push(s.id === 'patient' ? 'About the patient (all complaints):' : `${s.title} (${s.because}):`);
    L.push(...lines.map(l => `  • ${l}`));
  }
  return L;
}

/** "1 day", "3 days", "1 week": the unit agrees with the number. Null when no value. */
export function formatDuration(d?: { value: number | null; unit: string } | null): string | null {
  if (!d?.value) return null;
  const unit = String(d.unit || '').trim();
  const singular = unit.replace(/s$/i, '');
  return `${d.value} ${Number(d.value) === 1 ? singular : singular ? `${singular}s` : ''}`.trim();
}

export function durationText(c: ComplaintEntry): string {
  return formatDuration(c.duration) ?? `duration ${ND}`;
}

export interface NarrativeInput {
  patientLabel?: string;
  ctx: PatientContext;
  data: ClerkingData;
  suggestions?: Suggestion[];
  author?: string;
}

/** Plain-text clerking note. Every section appears; empty ones say "not documented". */
export function generateNarrative({ patientLabel, ctx, data, suggestions = [], author }: NarrativeInput): string {
  const L: string[] = [];
  const h = data.history || {};
  const sec = (title: string) => { L.push(''); L.push(title.toUpperCase()); };

  L.push(`INITIAL PATIENT ENCOUNTER — STRUCTURED CLERKING`);
  if (patientLabel) L.push(patientLabel);
  L.push(`Age: ${ctx.ageYears ?? ND} · Sex: ${ctx.sex || ND}`);
  L.push(`Informant: ${data.source?.informant || ND} · Reliability: ${data.source?.reliability || ND}`);

  sec('Presenting complaints');
  if (!data.complaints.length) L.push(ND);
  data.complaints.forEach((c, i) => L.push(`${i + 1}. ${c.label} — ${durationText(c)}`));

  sec('History of presenting complaints');
  if (!data.complaints.length) L.push(ND);
  for (const c of data.complaints) {
    L.push(`${c.label} (${durationText(c)}):`);
    const lines = questionsForComplaint(c).flatMap(m => answeredLines(m.questions, c.answers));
    if (c.answers?.free_text) lines.push(`In the patient's words: ${c.answers.free_text}`);
    // Treatment so far ("Previous treatment: …", each intervention, implants in situ, current position).
    lines.push(...priorTreatmentLines(c.priorTreatment));
    L.push(...(lines.length ? lines.map(l => `  • ${l}`) : [`  • details ${ND}`]));
  }
  L.push(...sharedNarrativeLines(data.complaints, data.vitals));

  sec('Review of systems');
  const ros = h.ros || {};
  const present = Object.entries(ros).filter(([, v]) => v === 'present').map(([k]) => k);
  const absent = Object.entries(ros).filter(([, v]) => v === 'absent').map(([k]) => k);
  const asked = present.length + absent.length;
  const total = ROS.reduce((n, s) => n + s.symptoms.length, 0);
  L.push(asked ? `Positive: ${present.join(', ') || 'none'}. Negative: ${absent.join(', ') || 'none'}. ${total - asked} not asked.` : ND);

  sec('Past medical history');
  const pmh = h.pmh || {};
  const yes = COMORBIDITIES.filter(c => pmh[c.id]?.status === 'Yes');
  const no = COMORBIDITIES.filter(c => pmh[c.id]?.status === 'No');
  const unk = COMORBIDITIES.filter(c => pmh[c.id]?.status === 'Unknown');
  const notAsked = COMORBIDITIES.length - yes.length - no.length - unk.length;
  for (const c of yes) {
    const details = answeredLines(c.details || [], pmh[c.id]).join('; ');
    L.push(`• ${c.label}${details ? ` — ${details}` : ''}`);
  }
  if (no.length) L.push(`Denies: ${no.map(c => c.label).join(', ')}.`);
  if (unk.length) L.push(`Unknown: ${unk.map(c => c.label).join(', ')}.`);
  if (notAsked) L.push(`${notAsked} conditions not asked.`);
  if (pmh.other) L.push(`Other: ${pmh.other}`);

  sec('Past surgical history');
  const psh = answeredLines(PSH_QUESTIONS, h.psh);
  // Implants still in situ from the complaints' treatment histories.
  const implantsNow = data.complaints.flatMap(c => (c.priorTreatment ? inSituText(c.priorTreatment) : []));
  if (implantsNow.length) psh.push(`Implants in situ (from the treatment history): ${implantsNow.join('; ')}`);
  L.push(...(psh.length ? psh : [ND]));

  sec('Drug history');
  if (data.medicationStatus === 'none') L.push('No regular medications.');
  else if (data.medicationStatus === 'unknown' || !data.medicationStatus) L.push(data.medicationStatus === 'unknown' ? 'Medications unknown — to be confirmed.' : ND);
  for (const m of data.medications) L.push(`• ${[m.name, m.dose, m.route, m.frequency].filter(Boolean).join(' ')}${m.indication ? ` — for ${m.indication}` : ''}${m.adherence ? ` (${m.adherence})` : ''}`);
  if (h.drug_high_risk?.length) L.push(`High-risk medicines: ${h.drug_high_risk.join(', ')}`);

  sec('Allergies');
  if (data.allergyStatus === 'nkda') L.push('No known drug allergies (asked).');
  else if (data.allergyStatus === 'unable') L.push('Unable to obtain allergy history — treat as unknown.');
  else if (data.allergyStatus === 'has_allergies') data.allergies.forEach(a => L.push(`• ${a.substance.trim() || 'substance not named'}${a.reaction ? ` — ${a.reaction}` : ''}${a.severity ? `, ${a.severity}` : ''}${a.certainty ? ` (${a.certainty})` : ''}`));
  else L.push(`${ND} — ALLERGY STATUS NOT ASKED`);

  if (showGynaecology(ctx)) {
    sec('Gynaecological / obstetric history');
    const g = answeredLines(GYN_QUESTIONS, h.gyn);
    L.push(...(g.length ? g : [ND]));
  }

  sec('Family history');
  const f = answeredLines(FAMILY_QUESTIONS, h.family);
  L.push(...(f.length ? f : [ND]));

  sec('Social history');
  const s = answeredLines(SOCIAL_QUESTIONS, h.social);
  L.push(...(s.length ? s : [ND]));

  if (isPaediatricCtx(ctx)) {
    sec(PAEDIATRIC_ADDON.history.title);
    const ch = answeredLines(PAEDIATRIC_ADDON.history.questions, h.paediatric);
    L.push(...(ch.length ? ch : [ND]));
  }

  sec('Examination');
  const vitals = VITALS.filter(v => isAnswered(data.vitals?.[v.id] as Answer)).map(v => `${v.label} ${data.vitals[v.id]}${v.unit ? ` ${v.unit}` : ''}`);
  const vctx = answeredLines(VITALS_CONTEXT, data.vitals as any);
  L.push(`Vitals: ${vitals.length ? [...vitals, ...vctx].join(', ') : ND}`);
  const bmi = bmiOf(data);
  if (bmi) L.push(`BMI: ${bmi.toFixed(1)} kg/m²`);
  for (const sid of examSectionsFor(data, ctx)) {
    // A wound section examined once per wound (examCopies.ts): the section, then each copy that holds findings.
    examInstances(data.exam, sid).forEach((key, i) => {
      const lines = answeredLines(EXAM_SECTIONS[sid].questions, data.exam?.[key]);
      if (data.exam?.[key]?.other_findings) lines.push(`Other: ${data.exam[key].other_findings}`);
      if (i > 0 && !lines.length) return;
      L.push(`${examCopyTitle(key, i + 1, data.exam?.[key])}: ${lines.length ? lines.join('; ') : ND}`);
    });
  }

  const flags = redFlags(data, ctx);
  if (flags.length) { sec('Red flags'); flags.forEach(fl => L.push(`⚠ ${fl.text} (${fl.where})`)); }
  const risks = riskFactors(data);
  if (risks.length) { sec('Risk factors / comorbidities'); risks.forEach(r => L.push(`• ${r}`)); }

  if (data.impression) { sec('Clinical impression'); L.push(data.impression); }

  const accepted = (k: Suggestion['kind']) => suggestions.filter(x => x.kind === k && x.decision === 'accepted');
  sec('Differential diagnoses (clinician-accepted)');
  const dx = accepted('differential');
  L.push(...(dx.length ? dx.map((d, i) => `${i + 1}. ${d.edited || d.text}${d.reasons.length ? ` — ${d.reasons.join('; ')}` : ''}`) : ['None accepted yet']));
  sec('Investigations (clinician-accepted)');
  const used = labsUsedByRules(ctx);
  if (used.length) L.push(`Recent results read by the rules (Results tab): ${used.join('; ')}`);
  const inv = accepted('investigation');
  L.push(...(inv.length ? inv.map(x => `• ${x.edited || x.text}`) : ['None accepted yet']));
  sec('Management plan (clinician-accepted)');
  const tx = accepted('treatment');
  L.push(...(tx.length ? tx.map(x => `• ${x.edited || x.text}`) : ['None accepted yet']));

  if (author) { L.push(''); L.push(`Clerked by: ${author}`); }
  return L.join('\n');
}

// ── Follow-up ──────────────────────────────────────────────────────────────

export interface FollowUpData {
  version: 1;
  problems: Array<{ problemId: string; label: string; status: string; note?: string }>;
  plan: Array<{ itemId: string; text: string; kind?: string; status: string; note?: string }>;
  newComplaints: ComplaintEntry[];
  vitals: Record<string, number | string>;
  exam: Record<string, Record<string, any>>;
  symptoms?: string;
  impression?: string;
  /** When the visit was opened (ISO): the date of this visit's measurements. */
  visitAt?: string;
  /** Per active condition: follow-up items, complication screen, discharge criteria (clerking/conditionFollowUp.ts). */
  conditions?: ConditionReview[];
  /** The next review, suggested from the conditions' review intervals (editable). */
  nextReview?: NextReview;
  /** Caprini and Braden re-scored at this visit (riskScores/clerkingRisk.ts); rows are written at signing. */
  riskScores?: ClerkingRiskScores;
  /** Staged pathways reviewed at this visit (stagedCare/pathwayEngine.ts): applied only when the follow-up is signed. */
  pathways?: PathwayReview[];
}

export function generateFollowUpNarrative(fu: FollowUpData, author?: string, at?: string): string {
  const L: string[] = ['FOLLOW-UP ENCOUNTER'];
  L.push('', 'PROBLEM REVIEW');
  if (!fu.problems.length) L.push('No tracked problems.');
  for (const p of fu.problems) L.push(`• ${p.label}: ${p.status === 'not_reviewed' ? 'NOT REVIEWED' : p.status.replace('_', ' ')}${p.note ? ` — ${p.note}` : ''}`);
  L.push('', 'PLAN ITEMS');
  if (!fu.plan.length) L.push('No outstanding plan items.');
  for (const i of fu.plan) L.push(`• ${i.text}: ${i.status === 'not_reviewed' ? 'NOT REVIEWED' : i.status.replace('_', ' ')}${i.note ? ` — ${i.note}` : ''}`);
  L.push(...conditionNarrativeLines(fu, at));
  L.push(...pathwayNarrativeLines(fu.pathways));
  L.push('', 'NEW COMPLAINTS');
  if (!fu.newComplaints.length) L.push('None reported.');
  for (const c of fu.newComplaints) {
    L.push(`• ${c.label} — ${durationText(c)}`);
    for (const m of questionsForComplaint(c)) for (const l of answeredLines(m.questions, c.answers)) L.push(`    ${l}`);
  }
  L.push(...sharedNarrativeLines(fu.newComplaints, fu.vitals).map(l => (l.startsWith('  ') ? `  ${l}` : l)));
  if (fu.symptoms) L.push('', 'INTERVAL HISTORY', fu.symptoms);
  const vitals = VITALS.filter(v => isAnswered(fu.vitals?.[v.id] as Answer)).map(v => `${v.label} ${fu.vitals[v.id]}${v.unit ? ` ${v.unit}` : ''}`);
  L.push('', `VITALS: ${vitals.length ? vitals.join(', ') : ND}`);
  for (const [sid, ans] of Object.entries(fu.exam || {})) {
    if (!EXAM_SECTIONS[sid]) continue;
    const lines = answeredLines(EXAM_SECTIONS[sid].questions, ans);
    if (ans?.other_findings) lines.push(`Other: ${ans.other_findings}`);
    if (lines.length) L.push(`${EXAM_SECTIONS[sid].title}: ${lines.join('; ')}`);
  }
  if (fu.impression) L.push('', 'IMPRESSION / PLAN', fu.impression);
  if (author) L.push('', `Reviewed by: ${author}`);
  return L.join('\n');
}

export function emptyClerking(): ClerkingData {
  return {
    version: 1, source: { informant: '', reliability: '' }, complaints: [], history: { pmh: {}, psh: {}, family: {}, social: {}, gyn: {}, ros: {} },
    medications: [], allergies: [], exam: {}, vitals: {},
  };
}

export function emptyFollowUp(): FollowUpData {
  return { version: 1, problems: [], plan: [], newComplaints: [], vitals: {}, exam: {} };
}

/** Compact, de-identified payload for the AI suggestion request. */
let RULE_LAB_KEYS: string[] | null = null;
/** The entered results the differential rules read, as "CRP 86 mg/L (24 Nov)", in a fixed order. */
export function labsUsedByRules(ctx?: PatientContext | null): string[] {
  if (!ctx?.labs) return [];
  if (!RULE_LAB_KEYS) {
    const keys = new Set<string>();
    for (const r of Object.values(DIFFERENTIALS)) for (const s of [...r.supports, ...(r.against || [])]) if (s.key.startsWith('lab.')) { const n = s.key.slice(4); keys.add(LAB_SOURCE[n] ?? n); }
    RULE_LAB_KEYS = [...keys].sort();
  }
  return RULE_LAB_KEYS.filter(k => ctx.labs?.[k]).map(k => labText(k, ctx.labs![k]));
}

/** The child add-on's answers for Claude: labelled, answered, safeguarding (paed_sg_*) left out. */
function childPayload(answers?: Record<string, any>): Record<string, unknown> | undefined {
  if (!answers) return undefined;
  const out: Record<string, unknown> = {};
  for (const q of PAEDIATRIC_ADDON.history.questions) {
    if (q.id.startsWith('paed_sg_') || q.type === 'text' || q.type === 'textarea') continue;
    const v = answers[q.id] as Answer;
    if (isAnswered(v) && isVisible(q, answers)) out[q.label] = q.unit && !Array.isArray(v) ? `${v} ${q.unit}` : v;
  }
  return Object.keys(out).length ? out : undefined;
}

export function aiPayload(data: ClerkingData, ctx: PatientContext) {
  const strip = (o: Record<string, any> = {}) => Object.fromEntries(Object.entries(o).filter(([, v]) => isAnswered(v)));
  return {
    age: ctx.ageYears ?? null,
    sex: ctx.sex || null,
    complaints: data.complaints.map(c => ({
      complaint: c.label, duration: formatDuration(c.duration), answers: strip(ownAnswers(c.answers)),
      // Who operated is never sent; what was done, where and with what outcome is.
      ...(c.priorTreatment && hasPriorTreatment(c.priorTreatment) ? { previous_treatment: priorTreatmentLines(c.priorTreatment, { withBy: false }) } : {}),
    })),
    // Patient-level and combination answers, once (they are kept on every complaint).
    shared_answers: (() => { const sh = strip(sharedAnswers(data.complaints)); return Object.keys(sh).length ? sh : undefined; })(),
    comorbidities: Object.fromEntries(Object.entries(data.history?.pmh || {}).filter(([, v]: any) => v?.status).map(([k, v]: any) => [k, v.status])),
    social: strip(data.history?.social),
    gyn: showGynaecology(ctx) ? strip(data.history?.gyn) : undefined,
    // The child add-on (under 16): structured choices and numbers only, no free text. The safeguarding
    // answers stay in the clinical record and are not sent.
    child: isPaediatricCtx(ctx) ? childPayload(data.history?.paediatric) : undefined,
    // Entered results the rules read (value, unit, date): no names or numbers that identify the patient.
    recent_results: ctx.labs && Object.keys(ctx.labs).length ? Object.fromEntries(Object.entries(ctx.labs).map(([k, v]) => [k, labText(k, v)])) : undefined,
    medications: data.medications.map(m => m.name),
    allergyStatus: data.allergyStatus || 'not_asked',
    allergies: data.allergies.map(a => a.substance.trim()).filter(Boolean),
    vitals: strip(data.vitals as any),
    exam: Object.fromEntries(Object.entries(data.exam || {}).map(([k, v]) => [k, strip(v as any)]).filter(([, v]) => Object.keys(v as any).length)),
    redFlags: redFlags(data, ctx).map(f => f.text),
  };
}
