/**
 * Review governance (owner, 28 Dec 2026): a review is a total assessment of
 * the patient for the complaint, with no missed diagnosis and no missed
 * treatment. Generic, opt-in per module (`ProcedureModule.governance`), so a
 * review without it is unchanged.
 *
 *   1. Must-review items. Each must be answered, or marked "Not applicable"
 *      or "Not available" with a reason, before the review is signed. A
 *      draft can always be saved, and a junior may submit it for consultant
 *      approval with items still open: the open list is saved with the
 *      submission and shown to the approving consultant (owner, 29 Dec 2026). Items inside a closed "More
 *      detail" section are listed too, so nothing hides there.
 *   2. Must-not-miss diagnoses: the dangerous alternatives the review rules
 *      in or out, each with the question that does it. They are must-review.
 *   3. The whole-patient screen: nutrition, pain, glycaemia, anaemia, VTE,
 *      pressure areas, infection elsewhere, mental health, social support
 *      and medicines. Filled from the record where the review's core
 *      answers allow (blank otherwise — never assumed normal); every item is
 *      must-review, and an abnormal answer adds its plan line.
 *   4. The missed-treatment check: before signing, the plan is checked for
 *      gaps (diabetes with no glucose plan, infection with no antibiotic
 *      decision, tetanus, analgesia, VTE, nutrition…). Each gap must be
 *      fixed in the plan or declined with a reason.
 *
 * The marks live in the answers map beside the values (like the "Not
 * available" status of a lab field), so no table changes:
 *   `__mr:<field id>`  = "not_applicable|<reason>" or "not_available|<reason>"
 *   `__tx:<gap id>`    = the reason a treatment gap was declined
 *
 * Owner-confirmed 29 Dec 2026 (GOVERNANCE_CONFIRMED): the reason marks, the
 * whole-patient thresholds and plan lines, and the missed-treatment list.
 */
import type { EncounterAnswers, EncounterField, EncounterSection } from '../data/encounterModel';
import { isVisible } from '../services/templateEngine';
import type { ScribePlan, PlanLine } from '../scribe/scribePlan';
import type { PlanContext, PlanRule, ProcedureModule, ReviewPhase } from './types';
import { answered, isOneOf, numOf } from './core/answers';
import { G, L, merge } from './ruleKit';

/** Owner sign-off of the governance wording and checks (confirmed 29 Dec 2026). */
export const GOVERNANCE_CONFIRMED = true;

const BASIS = 'Whole-patient review (practice standard)';

// ── Declarations ────────────────────────────────────────────────────────────

/** A dangerous alternative diagnosis the review must rule in or out. */
export interface MustNotMiss {
  /** Short id, unique within the module. */
  id: string;
  /** "Squamous cell carcinoma in long-standing HS (Marjolin)". */
  diagnosis: string;
  /** How it is ruled in or out: "any non-healing ulcer or growth over 3 months? Biopsy if yes". */
  ask: string;
  /** The plan line when it is suspected. */
  ifSuspected: string;
}

export interface ReviewGovernance {
  /** The phases the governance applies to. */
  phases: ReviewPhase[];
  /** Field ids (module, core or condition inputs) that must be answered or marked. */
  mustReview: Partial<Record<ReviewPhase, string[]>>;
  /** Must-not-miss diagnoses, per phase. */
  mustNotMiss?: Partial<Record<ReviewPhase, MustNotMiss[]>>;
  /** Add the whole-patient screen at the governed phases. */
  wholePatient?: boolean;
  /** Wounds and trauma: tetanus must be addressed before signing. */
  tetanus?: boolean;
  /**
   * The review's own missed-treatment checks (owner-confirmed 29 Dec 2026),
   * run beside the generic ones. Each gap blocks signing until the plan
   * holds it or it is declined with a reason.
   */
  treatmentChecks?: (c: TreatmentCheckContext) => TreatmentGap[];
}

/** What a review's own missed-treatment check can see. */
export interface TreatmentCheckContext {
  phase: ReviewPhase;
  answers: EncounterAnswers;
  /** A minimal plan context (no patient), for the review's own rule helpers. */
  ctx: PlanContext;
  /** True when a live plan line (or its heading) matches. Removed or declined lines do not count. */
  any: (re: RegExp) => boolean;
  /** True when a live line sits under this general heading. */
  under: (heading: string) => boolean;
}


// ── Marks kept in the answers ───────────────────────────────────────────────

export const SKIP_PREFIX = '__mr:';
export const GAP_PREFIX = '__tx:';
export type SkipKind = 'not_applicable' | 'not_available';
export interface SkipMark { kind: SkipKind; reason: string }
export const SKIP_LABEL: Record<SkipKind, string> = { not_applicable: 'Not applicable', not_available: 'Not available' };

export function readSkip(a: EncounterAnswers | null | undefined, fieldId: string): SkipMark | null {
  const raw = a?.[`${SKIP_PREFIX}${fieldId}`];
  if (typeof raw !== 'string') return null;
  const bar = raw.indexOf('|');
  const kind = (bar < 0 ? raw : raw.slice(0, bar)) as SkipKind;
  if (kind !== 'not_applicable' && kind !== 'not_available') return null;
  const reason = bar < 0 ? '' : raw.slice(bar + 1).trim();
  return reason ? { kind, reason } : null;
}

/** Mark (or unmark, with null) a must-review item. A mark clears the field's value: it was not recorded. */
export function withSkip(a: EncounterAnswers, fieldId: string, mark: SkipMark | null): EncounterAnswers {
  const next: EncounterAnswers = { ...a };
  const key = `${SKIP_PREFIX}${fieldId}`;
  if (!mark || !mark.reason.trim()) { delete next[key]; return next; }
  next[key] = `${mark.kind}|${mark.reason.trim()}`;
  delete next[fieldId];
  return next;
}

export function readGapDecline(a: EncounterAnswers | null | undefined, gapId: string): string | null {
  const raw = a?.[`${GAP_PREFIX}${gapId}`];
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

export function withGapDecline(a: EncounterAnswers, gapId: string, reason: string | null): EncounterAnswers {
  const next: EncounterAnswers = { ...a };
  const key = `${GAP_PREFIX}${gapId}`;
  if (!reason || !reason.trim()) delete next[key];
  else next[key] = reason.trim();
  return next;
}

/** Keys that carry governance marks (left out wherever answers are listed). */
export const isGovernanceKey = (key: string) => key.startsWith(SKIP_PREFIX) || key.startsWith(GAP_PREFIX);

// ── The whole-patient screen ────────────────────────────────────────────────

export const WHOLE_PATIENT_ITEMS = ['wp_nutrition', 'wp_pain', 'wp_glycaemia', 'wp_anaemia', 'wp_vte', 'wp_pressure', 'wp_infection', 'wp_mental', 'wp_social', 'wp_medicines'] as const;

const DIABETIC = ['diet', 'oral', 'insulin'];

/** Glycaemia from the core diabetes, glucose and HbA1c answers; undefined when they do not settle it. */
export function deriveGlycaemia(a: EncounterAnswers): string | undefined {
  const glucose = numOf(a, 'core.glucose');
  const hba1c = numOf(a, 'core.hba1c');
  if (glucose != null && glucose < 4) return 'low';
  if ((glucose != null && glucose > 12) || (hba1c != null && hba1c > 8.5)) return 'high';
  const dm = typeof a['core.diabetes'] === 'string' ? String(a['core.diabetes']) : null;
  if (dm && DIABETIC.includes(dm) && (glucose != null || hba1c != null)) return 'diabetes_controlled';
  if (dm === 'none' && glucose != null) return 'no_diabetes';
  return undefined;
}

/** Anaemia from the core haemoglobin (g/dL) and sex (WHO: under 12 women, under 13 men). */
export function deriveAnaemia(a: EncounterAnswers, sex: string | null | undefined): string | undefined {
  const hb = numOf(a, 'core.hb');
  if (hb == null) return undefined;
  if (hb < 8) return 'significant';
  const limit = sex === 'female' ? 12 : sex === 'male' ? 13 : null;
  if (limit == null) return hb < 12 ? 'mild' : hb >= 13 ? 'none' : undefined;
  return hb < limit ? 'mild' : 'none';
}

/** Nutrition from the core MUST weight-loss answer. */
export function deriveNutrition(a: EncounterAnswers): string | undefined {
  const w = a['core.weight_loss'];
  return w === '2' ? 'malnourished' : w === '1' ? 'at_risk' : w === '0' ? 'well' : undefined;
}

/** Pressure areas from the core existing-pressure-injury answer (an injury only; no injury does not mean low risk). */
export function derivePressure(a: EncounterAnswers): string | undefined {
  const pi = a['core.existing_pi'];
  return typeof pi === 'string' && pi && pi !== 'none' ? 'injury' : undefined;
}

export function wholePatientSection(moduleId: string): EncounterSection {
  const f = (id: string) => `${moduleId}.${id}`;
  const sel = (id: string, label: string, options: EncounterField['options'], derive?: EncounterField['derive']): EncounterField => ({
    id: f(id), label, kind: 'select', important: true, options, ...(derive ? { derive } : {}),
  });
  return {
    id: f('whole_patient'),
    title: 'Whole-patient screen',
    intent: 'The rest of the patient, not only the complaint. Filled from this review\'s answers and the record where it can be; a blank is never taken as normal. Each item must be answered, or marked not applicable / not available with a reason, before signing.',
    fields: [
      sel('wp_nutrition', 'Nutrition', [
        { value: 'well', label: 'Eating well; no unplanned weight loss' },
        { value: 'at_risk', label: 'At risk: eating less, or 5–10% weight loss', flag: 'amber', flagReason: 'Nutrition risk: dietitian review and weekly weight.' },
        { value: 'malnourished', label: 'Malnourished: over 10% weight loss, BMI under 18.5, or wasting', flag: 'red', flagReason: 'Malnutrition: dietitian today; it slows healing and raises infection risk.' },
      ], deriveNutrition),
      sel('wp_pain', 'Pain', [
        { value: 'none', label: 'No pain' },
        { value: 'controlled', label: 'Pain controlled on the current treatment' },
        { value: 'uncontrolled', label: 'Pain not controlled', flag: 'amber', flagReason: 'Uncontrolled pain: step up analgesia and review within 24 hours.' },
      ]),
      sel('wp_glycaemia', 'Glycaemia', [
        { value: 'no_diabetes', label: 'No diabetes; glucose normal' },
        { value: 'diabetes_controlled', label: 'Diabetes, controlled (glucose 4–12 mmol/L, HbA1c 8.5% or less)' },
        { value: 'high', label: 'High glucose or poorly controlled diabetes', flag: 'amber', flagReason: 'Hyperglycaemia slows healing and feeds infection: glucose plan with the medical team.' },
        { value: 'low', label: 'Low glucose (under 4 mmol/L)', flag: 'red', flagReason: 'Hypoglycaemia: treat now.' },
      ], deriveGlycaemia),
      sel('wp_anaemia', 'Anaemia', [
        { value: 'none', label: 'Haemoglobin normal' },
        { value: 'mild', label: 'Anaemia (below the normal range, 8 g/dL or more)', flag: 'amber', flagReason: 'Anaemia: find the cause (FBC, ferritin, B12 / folate) and treat.' },
        { value: 'significant', label: 'Haemoglobin under 8 g/dL', flag: 'red', flagReason: 'Severe anaemia: same-day review; transfusion by symptoms and threshold.' },
      ], (a, ctx) => deriveAnaemia(a, ctx?.sex)),
      sel('wp_vte', 'Blood clot (VTE) risk', [
        { value: 'low', label: 'Low: mobile, not admitted' },
        { value: 'raised', label: 'Raised: admitted, immobile, surgery or cancer (prophylaxis from the Caprini score)', flag: 'amber', flagReason: 'Raised VTE risk: decide prophylaxis from the Caprini score in this review.' },
        { value: 'anticoagulated', label: 'Already on treatment-dose anticoagulation' },
      ]),
      sel('wp_pressure', 'Pressure areas', [
        { value: 'intact', label: 'Skin intact; mobile' },
        { value: 'at_risk', label: 'At risk: in bed or a chair most of the day, or Braden 18 or less', flag: 'amber', flagReason: 'Pressure injury risk: repositioning and a pressure-redistributing surface.' },
        { value: 'injury', label: 'A pressure injury is present', flag: 'red', flagReason: 'Pressure injury present: stage and treat it (pressure sore review).' },
      ], derivePressure),
      sel('wp_infection', 'Infection elsewhere', [
        { value: 'none', label: 'No other infection found' },
        { value: 'present', label: 'Another infection (chest, urine, a line, another wound)', flag: 'amber', flagReason: 'Infection elsewhere: find and treat the source.' },
      ]),
      sel('wp_mental', 'Mental health', [
        { value: 'ok', label: 'Mood and coping are OK' },
        { value: 'concern', label: 'Low mood, anxiety or not coping', flag: 'amber', flagReason: 'Low mood or anxiety: screen (PHQ-9) and offer support.' },
        { value: 'risk', label: 'Thoughts of self-harm', flag: 'red', flagReason: 'Self-harm thoughts: same-day mental health safety assessment.' },
      ]),
      sel('wp_social', 'Social support', [
        { value: 'supported', label: 'Has support at home and can afford the care' },
        { value: 'concern', label: 'No carer, cannot afford treatment, or cannot travel to clinic', flag: 'amber', flagReason: 'Social or financial barrier: social worker / welfare before the plan fails.' },
      ]),
      sel('wp_medicines', 'Medicines review', [
        { value: 'none_taken', label: 'Takes no regular medicines' },
        { value: 'reviewed', label: 'Reviewed: none to stop or adjust' },
        { value: 'changes', label: 'Some to stop, adjust or check for interactions', flag: 'amber', flagReason: 'Medicines to change: reconcile them in the plan.' },
      ]),
    ],
  };
}

/** Plan lines for an abnormal whole-patient answer, so the screen leads to treatment. */
export function wholePatientRule(moduleId: string): PlanRule {
  const f = (id: string) => `${moduleId}.${id}`;
  return ctx => {
    const a = ctx.answers;
    const is = (id: string, ...v: string[]) => isOneOf(a, f(id), ...v);
    return merge(
      is('wp_nutrition', 'at_risk', 'malnourished') && { general: [G('Nutrition', L(
        is('wp_nutrition', 'malnourished') ? 'Dietitian review today; energy- and protein-rich food with supplements; weigh weekly' : 'Dietitian review; food fortification and protein supplements; weigh weekly',
        `Whole-patient screen: ${is('wp_nutrition', 'malnourished') ? 'malnourished' : 'nutrition risk'} (${BASIS})`, is('wp_nutrition', 'malnourished') ? 'urgent' : undefined))] },
      is('wp_pain', 'uncontrolled') && { general: [G('Analgesia', L('Pain not controlled: step up the analgesia (WHO ladder), give it before dressing changes, and review within 24 hours', `Whole-patient screen: uncontrolled pain (${BASIS})`))] },
      is('wp_glycaemia', 'low') && { comorbidities: [{ condition: 'Glucose', actions: [L('Treat hypoglycaemia now (15–20 g fast-acting glucose by mouth, or IV glucose if unable to swallow), recheck in 15 minutes, then find the cause', `Whole-patient screen: glucose under 4 mmol/L (${BASIS})`, 'urgent')] }] },
      is('wp_glycaemia', 'high') && { comorbidities: [{ condition: 'Glucose', actions: [L('Capillary glucose before meals and at bedtime; aim for 6–10 mmol/L; HbA1c if none in 3 months; adjust the diabetes treatment with the medical team', `Whole-patient screen: high glucose (${BASIS})`)] }] },
      is('wp_glycaemia', 'diabetes_controlled') && { comorbidities: [{ condition: 'Glucose', actions: [L('Continue the diabetes treatment; capillary glucose checks while the wound heals; HbA1c every 3 months', `Whole-patient screen: diabetes (${BASIS})`)] }] },
      is('wp_anaemia', 'mild', 'significant') && { problems: [{ problem: 'Anaemia', lines: { investigations: [L(
        is('wp_anaemia', 'significant') ? 'FBC, ferritin, B12 and folate, reticulocytes today; transfuse by symptoms and threshold (7 g/dL; 8 g/dL with heart disease)' : 'FBC, ferritin, B12 and folate; treat the cause (iron, deworming, nutrition)',
        `Whole-patient screen: anaemia (${BASIS})`, is('wp_anaemia', 'significant') ? 'urgent' : undefined)] } }] },
      is('wp_pressure', 'at_risk', 'injury') && { general: [G('Pressure care', L(
        is('wp_pressure', 'injury') ? 'Stage and treat the pressure injury (pressure sore review); turn every 2–4 hours on a pressure-redistributing surface' : 'Turn every 2–4 hours; pressure-redistributing mattress or cushion; check heels and sacrum every shift',
        `Whole-patient screen: pressure areas (${BASIS})`))] },
      is('wp_infection', 'present') && { problems: [{ problem: 'Infection elsewhere', lines: { investigations: [L('Find the source: examine, urine dipstick and culture, chest X-ray or line review as indicated; cultures before antibiotics', `Whole-patient screen: infection elsewhere (${BASIS})`)] } }] },
      is('wp_mental', 'concern') && { general: [G('Psychology and wellbeing', L('Screen with PHQ-9 and GAD-7; offer counselling or a psychology referral', `Whole-patient screen: low mood or anxiety (${BASIS})`))] },
      is('wp_mental', 'risk') && { general: [G('Psychology and wellbeing', L('Same-day mental health safety assessment; do not leave the patient alone if at immediate risk', `Whole-patient screen: thoughts of self-harm (${BASIS})`, 'urgent'))] },
      is('wp_social', 'concern') && { general: [G('Social and financial support', L('Social worker / welfare: carer support, the cost of treatment, transport to clinic', `Whole-patient screen: social or financial barrier (${BASIS})`))] },
      is('wp_medicines', 'changes') && { comorbidities: [{ condition: 'Medicines review', actions: [L('Reconcile every regular medicine: stop or adjust those that harm healing or interact with the new prescriptions, and record why', `Whole-patient screen: medicines to change (${BASIS})`)] }] },
    );
  };
}

// ── Must-not-miss diagnoses ─────────────────────────────────────────────────

export const mustNotMissId = (moduleId: string, id: string) => `${moduleId}.mnm_${id}`;

export function mustNotMissSection(moduleId: string, items: MustNotMiss[]): EncounterSection {
  return {
    id: `${moduleId}.must_not_miss`,
    title: 'Must not miss',
    intent: `The dangerous alternatives and complications to rule in or out. Each must be answered, or marked not applicable / not available with a reason, before signing.`,
    fields: items.map(m => ({
      id: mustNotMissId(moduleId, m.id), label: `${m.diagnosis} — ${m.ask}`, kind: 'select' as const, important: true,
      options: [
        { value: 'ruled_out', label: 'Looked for: not present' },
        { value: 'suspected', label: 'Suspected or present', flag: 'red' as const, flagReason: `${m.diagnosis}: ${m.ifSuspected}` },
      ],
    })),
  };
}

export function mustNotMissRule(moduleId: string, items: MustNotMiss[]): PlanRule {
  return ctx => {
    const hits = items.filter(m => isOneOf(ctx.answers, mustNotMissId(moduleId, m.id), 'suspected'));
    if (!hits.length) return null;
    return { problems: hits.map(m => ({ problem: `Possible ${m.diagnosis.charAt(0).toLowerCase()}${m.diagnosis.slice(1)}`, lines: {
      investigations: [L(m.ifSuspected, `Must-not-miss diagnosis suspected (${BASIS})`, 'urgent')],
    } })) };
  };
}

// ── Applying it to a module ─────────────────────────────────────────────────

/** Add the whole-patient screen and must-not-miss sections and their rules at the governed phases. */
export function withGovernance(module: ProcedureModule, g: ReviewGovernance): ProcedureModule {
  const sections = { ...module.sections };
  const rules: PlanRule[] = [];
  const wp = g.wholePatient ? wholePatientSection(module.id) : null;
  for (const ph of g.phases) {
    const mnm = g.mustNotMiss?.[ph] ?? [];
    sections[ph] = [
      ...(sections[ph] ?? []),
      ...(mnm.length ? [mustNotMissSection(module.id, mnm)] : []),
      ...(wp ? [wp] : []),
    ];
  }
  const all = g.phases.flatMap(ph => g.mustNotMiss?.[ph] ?? []);
  const unique = all.filter((m, i) => all.findIndex(x => x.id === m.id) === i);
  if (unique.length) rules.push(phaseOnly(g.phases, mustNotMissRule(module.id, unique)));
  if (wp) rules.push(phaseOnly(g.phases, wholePatientRule(module.id)));
  return { ...module, sections, planRules: [...module.planRules, ...rules], governance: g };
}

const phaseOnly = (phases: ReviewPhase[], r: PlanRule): PlanRule => ctx => (phases.includes(ctx.phase) ? r(ctx) : null);

// ── The gate ────────────────────────────────────────────────────────────────

export interface GateItem {
  kind: 'must_review' | 'treatment_gap';
  /** Field id (must-review) or gap id (treatment gap). */
  id: string;
  label: string;
  /** Must-review: where the field is, so the form can open and scroll to it. */
  sectionId?: string;
  sectionTitle?: string;
}

/** Every must-review field id at this phase (declared, must-not-miss, whole-patient). */
export function mustReviewIds(module: ProcedureModule, phase: ReviewPhase): string[] {
  const g = module.governance;
  if (!g || !g.phases.includes(phase)) return [];
  return [...new Set([
    ...(g.mustReview[phase] ?? []),
    ...(g.mustNotMiss?.[phase] ?? []).map(m => mustNotMissId(module.id, m.id)),
    ...(g.wholePatient ? WHOLE_PATIENT_ITEMS.map(x => `${module.id}.${x}`) : []),
    ...(g.tetanus ? ['core.tetanus'] : []),
  ])];
}

interface PlanText { heading: string | null; text: string }

function planLines(plan: ScribePlan): PlanText[] {
  const live = (l: PlanLine) => !l.declined;
  const out: PlanText[] = [];
  for (const p of plan.problems) {
    for (const k of ['goals', 'investigations', 'treatment', 'monitoring', 'referrals'] as const) {
      for (const l of p[k]) if (live(l)) out.push({ heading: null, text: `${p.problem}: ${l.text}` });
    }
  }
  for (const c of plan.comorbidities) for (const l of c.actions) if (live(l)) out.push({ heading: null, text: `${c.condition}: ${l.text}` });
  for (const g of plan.general) for (const l of g.items) if (live(l)) out.push({ heading: g.heading, text: l.text });
  return out;
}

export interface TreatmentGap { id: string; label: string }

/**
 * Treatment the answers call for that the plan does not contain. A line the
 * clinician removed or declined does not count. Pure.
 */
export function treatmentGaps(module: ProcedureModule, phase: ReviewPhase, answers: EncounterAnswers, plan: ScribePlan): TreatmentGap[] {
  const g = module.governance;
  if (!g || !g.phases.includes(phase)) return [];
  const lines = planLines(plan);
  const under = (heading: string) => lines.some(l => l.heading === heading);
  const any = (re: RegExp) => lines.some(l => re.test(l.text) || (l.heading != null && re.test(l.heading)));
  const wp = (id: string, ...v: string[]) => g.wholePatient && isOneOf(answers, `${module.id}.${id}`, ...v);
  const gaps: TreatmentGap[] = [];
  const diabetic = isOneOf(answers, 'core.diabetes', ...DIABETIC) || wp('wp_glycaemia', 'diabetes_controlled', 'high', 'low');
  if (diabetic && !any(/glucose|glycaem|insulin|diabet|hba1c/i)) gaps.push({ id: 'glycaemia', label: 'Diabetes or an abnormal glucose is recorded, but the plan has no glucose management' });
  const ctx = { module, phase, answers, scores: {}, flags: [], patient: { ageYears: null }, prior: [] } as unknown as PlanContext;
  const infected = wp('wp_infection', 'present') || !!module.therapeuticAntibiotics?.(ctx);
  if (infected && !under('Antibiotic prophylaxis and infection') && !any(/antibiotic|antimicrobial/i)) gaps.push({ id: 'infection', label: 'Infection is recorded, but the plan has no antibiotic decision' });
  if (g.tetanus && !answered(answers, 'core.tetanus') && !any(/tetanus/i)) gaps.push({ id: 'tetanus', label: 'Tetanus is not addressed' });
  if (wp('wp_pain', 'controlled', 'uncontrolled') && !under('Analgesia')) gaps.push({ id: 'analgesia', label: 'Pain is recorded, but the plan has no analgesia' });
  if (!under('VTE prophylaxis') && !any(/\bVTE\b|thrombo|enoxaparin|heparin/i)) gaps.push({ id: 'vte', label: 'VTE prophylaxis is not decided' });
  if (!under('Nutrition')) gaps.push({ id: 'nutrition', label: 'Nutrition is not addressed' });
  if (wp('wp_anaemia', 'mild', 'significant') && !any(/anaemi|haemoglobin|ferritin|iron|transfus/i)) gaps.push({ id: 'anaemia', label: 'Anaemia is recorded, but the plan does not address it' });
  if (wp('wp_pressure', 'at_risk', 'injury') && !under('Pressure care')) gaps.push({ id: 'pressure', label: 'Pressure-injury risk is recorded, but the plan has no pressure care' });
  if (wp('wp_mental', 'concern', 'risk') && !under('Psychology and wellbeing')) gaps.push({ id: 'mental', label: 'A mental health concern is recorded, but the plan does not address it' });
  if (wp('wp_medicines', 'changes') && !any(/reconcil|medicines review/i)) gaps.push({ id: 'medicines', label: 'Medicines to change are recorded, but the plan has no medicines review' });
  for (const gap of g.treatmentChecks?.({ phase, answers, ctx, any, under }) ?? []) {
    if (!gaps.some(x => x.id === gap.id)) gaps.push(gap);
  }
  return gaps;
}

/**
 * What still stops signing: must-review items neither answered nor marked
 * (visible ones only), and treatment gaps neither fixed nor declined.
 * `sections`: the composed template's sections (core + module).
 */
export function signingGate(input: {
  module: ProcedureModule; phase: ReviewPhase; answers: EncounterAnswers; plan: ScribePlan;
  sections: readonly EncounterSection[];
}): GateItem[] {
  const { module, phase, answers, plan, sections } = input;
  const ids = mustReviewIds(module, phase);
  if (!ids.length && !module.governance?.phases.includes(phase)) return [];
  const items: GateItem[] = [];
  for (const id of ids) {
    const section = sections.find(s => s.fields.some(f => f.id === id));
    const field = section?.fields.find(f => f.id === id);
    if (!section || !field || !isVisible(field, answers)) continue;
    if (answered(answers, id) || readSkip(answers, id)) continue;
    items.push({ kind: 'must_review', id, label: field.label, sectionId: section.id, sectionTitle: section.title });
  }
  for (const gap of treatmentGaps(module, phase, answers, plan)) {
    if (readGapDecline(answers, gap.id)) continue;
    items.push({ kind: 'treatment_gap', id: gap.id, label: gap.label });
  }
  return items;
}

/** The declined gaps and the marked items, for the note ("Not applicable: …"). */
export function governanceNotes(answers: EncounterAnswers, labelOf: (id: string) => string): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(answers)) {
    if (k.startsWith(SKIP_PREFIX)) {
      const id = k.slice(SKIP_PREFIX.length);
      const m = readSkip(answers, id);
      if (m) out.push(`${labelOf(id)}: ${SKIP_LABEL[m.kind].toLowerCase()} — ${m.reason}`);
    } else if (k.startsWith(GAP_PREFIX) && typeof v === 'string' && v.trim()) {
      out.push(`Declined (${k.slice(GAP_PREFIX.length)}): ${v.trim()}`);
    }
  }
  return out;
}
