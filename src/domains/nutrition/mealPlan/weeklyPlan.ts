/**
 * The planner page's 7-day plan: the clinician's form → stage 1 targets
 * (buildPlanTargets) → the stage 3 optimiser (planWeeklyMeals). Nothing is
 * calculated here; this file only assembles the request and applies the
 * clinician's edits:
 *
 *   - swap an item: the component is avoided on every day that is not
 *     locked, and the week is re-solved;
 *   - lock a day: kept exactly as it is on the next run (keepDays), its
 *     dishes still counting toward the variety rules;
 *   - new menu: the same request with the next rotation seed.
 *
 * The scope guards stay where they are: a child, pregnancy, lactation,
 * dialysis or parenteral nutrition returns 'refer' with the engine's message
 * and no plan.
 */

import { buildPlanTargets, type TargetsInput } from '../planner/targets';
import { planWeeklyMeals } from '../planner/plan';
import { REFER_MESSAGE } from '../engine/guards';
import type { ClinicalContext, ClinicianOverride, NutritionPatient } from '../engine/types';
import type { MealPlanRequest, PlanRestrictions, PlanStructure, SupplementOptions, WeeklyMealPlan, ConflictExplanation } from '../planner/types';
import {
  feedingProblems, formulaProblems, formulaWeek, restoreFeeding, tubeFeedOf,
  type FormulaProduct,
} from '../planner/feeding';
import { TUBE_FEEDING_SETTINGS } from '../data/tubeFeeding';

export interface PlannerForm {
  patient: NutritionPatient;
  context: ClinicalContext;
  goal: 'maintain' | 'loss' | 'gain';
  targetWeightKg?: number | null;
  clinicianOverride?: ClinicianOverride | null;
  /** Clinician-set targets (override the engine estimate). */
  energyKcal?: number | null;
  proteinG?: number | null;
  restrictions: PlanRestrictions;
  snacksPerDay?: 2 | 3;
  /** ONS / enteral feed with label values the clinician enters (none are built in). */
  supplements?: SupplementOptions;
  /** First day of the plan (labels the days with dates). */
  startDate?: Date;
  /** Tube feeding with a commercial feed: its label values. */
  formula?: Partial<FormulaProduct> | null;
  /** Harris-Benedict activity and stress factors (from the conditions panel). */
  energyFactors?: { activity?: string; stress?: string } | null;
}

export interface PlanEdits {
  /** Component ids swapped out (avoided on re-solve). */
  avoid: string[];
  /** Day numbers (1–7) kept as they are. */
  lockedDays: number[];
  seed: number;
}

export const NO_EDITS: PlanEdits = { avoid: [], lockedDays: [], seed: 0 };

export type WeekResult =
  | { status: 'draft'; plan: WeeklyMealPlan; request: MealPlanRequest; warnings: string[]; engineTargets: EngineTargets; proteinReduced?: { fromG: number; toG: number; note: string } }
  | { status: 'refer'; reason: string; message: string }
  | { status: 'blocked'; reason: string }
  | { status: 'not_computable'; missing: string[] }
  | { status: 'infeasible'; summary: string; conflicts: ConflictExplanation[]; engineTargets: EngineTargets };

/** What the engine proposed, so the clinician can choose within its range (e.g. the low end of protein). */
export interface EngineTargets {
  energyKcal: number;
  protein: { planned: number; low: number | null; high: number | null; method: string | null; gPerKg?: { low: number; high: number | null } | null };
  derivation: string[];
}

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Monday 30 Nov" … for 7 days from the start date. */
export function dayLabels(start: Date, days = 7): string[] {
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return `${WEEKDAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}`;
  });
}

export function targetsInputOf(form: PlannerForm): TargetsInput {
  return {
    patient: form.patient,
    context: form.context,
    goal: { direction: form.goal, targetWeightKg: form.targetWeightKg ?? null, clinicianOverride: form.clinicianOverride ?? null },
    energy: form.energyKcal ? { kcal: form.energyKcal } : form.energyFactors ? { harrisBenedictFactors: form.energyFactors } : undefined,
    proteinG: form.proteinG ?? null,
  };
}

/** The restrictions the optimiser gets: the form's, plus the conditions in the clinical context. */
export function restrictionsOf(form: PlannerForm, edits: PlanEdits): PlanRestrictions {
  const r = form.restrictions;
  const avoid = [...new Set([...(r.avoid ?? []), ...edits.avoid])];
  const feeding = restoreFeeding(form.context.feeding);
  return {
    ...r,
    ...(feeding ? { feeding } : {}),
    ...(form.context.diabetes ? { diabetes: true } : {}),
    ...(form.context.ckdNonDialysis && !r.ckd ? { ckd: {} } : {}),
    ...(avoid.length ? { avoid } : {}),
  };
}

/**
 * Build the targets and the week. `previous` is the plan on screen; its
 * locked days are kept.
 */
function runWeek(form: PlannerForm, edits: PlanEdits, previous?: WeeklyMealPlan | null): WeekResult {
  const feeding = restoreFeeding(form.context.feeding);
  const feedingIssues = feedingProblems(feeding);
  if (feedingIssues.length) return { status: 'blocked', reason: feedingIssues.join(' ') };
  const tubeFeed = tubeFeedOf(feeding);
  const t = buildPlanTargets(targetsInputOf(form));
  if (t.status === 'refer') return { status: 'refer', reason: t.reason, message: REFER_MESSAGE };
  if (t.status === 'blocked') return { status: 'blocked', reason: t.reason };
  if (t.status === 'not_computable') return { status: 'not_computable', missing: t.missing };
  const engineTargets: EngineTargets = {
    energyKcal: t.targets.energyKcal,
    protein: {
      planned: t.targets.protein.min,
      low: t.protein?.value == null ? null : typeof t.protein.value === 'number' ? t.protein.value : t.protein.value.low,
      high: t.protein?.value == null ? null : typeof t.protein.value === 'number' ? t.protein.value : t.protein.value.high,
      method: t.protein?.method ?? null,
      gPerKg: t.protein?.gPerKg ? { low: t.protein.gPerKg.low, high: t.protein.gPerKg.high } : null,
    },
    derivation: t.targets.derivation,
  };
  // Tube feeds: the day's food is blended and shared between the feeds; 3 snacks give more variety to blend.
  const structure: PlanStructure = {
    days: 7,
    ...(tubeFeed ? { snacksPerDay: 3 } : form.snacksPerDay ? { snacksPerDay: form.snacksPerDay } : {}),
    dayLabels: dayLabels(form.startDate ?? new Date()),
  };
  const keepDays = previous && edits.lockedDays.length
    ? previous.days.map(d => (edits.lockedDays.includes(d.day) ? d : null))
    : undefined;
  const request: MealPlanRequest = {
    patient: form.patient, context: form.context, targets: t.targets, goal: t.goal,
    restrictions: restrictionsOf(form, edits), structure, seed: edits.seed,
    ...(form.supplements && form.supplements.mode !== 'never' && (form.supplements.ons || form.supplements.enteral) ? { supplements: form.supplements } : {}),
    ...(keepDays ? { keepDays } : {}),
  };
  if (tubeFeed === 'formula') {
    const issues = formulaProblems(form.formula);
    if (issues.length) return { status: 'blocked', reason: `Commercial feed: ${issues.join(' ')}` };
    const product = form.formula as FormulaProduct;
    const { keepDays: _k, ...base } = request;
    void _k;
    const stored: MealPlanRequest = {
      ...base,
      supplements: { mode: 'always', enteral: { product: product.product, kcalPerMl: product.kcalPerMl, proteinGPerMl: product.proteinGPerMl, maxMlPerDay: TUBE_FEEDING_SETTINGS.maxFeedMl * TUBE_FEEDING_SETTINGS.feedTimes.length } },
    };
    return { status: 'draft', plan: formulaWeek(stored, product), request: stored, warnings: t.warnings, engineTargets };
  }
  const r = planWeeklyMeals(request);
  if (r.status === 'draft') {
    // The kept days are in the plan itself (and named in trace.relaxations); the stored request leaves the copies out.
    const { keepDays: _kept, ...stored } = request;
    void _kept;
    return { status: 'draft', plan: r.plan, request: stored, warnings: t.warnings, engineTargets };
  }
  if (r.status === 'refer') return { status: 'refer', reason: r.reason, message: REFER_MESSAGE };
  if (r.status === 'blocked') return { status: 'blocked', reason: r.reason };
  return { status: 'infeasible', summary: r.summary, conflicts: r.conflicts, engineTargets };
}

/** Swap an item out: avoid its component and re-solve (locked days stay). */
export function swapItem(edits: PlanEdits, componentId: string): PlanEdits {
  return { ...edits, avoid: [...new Set([...edits.avoid, componentId])] };
}

export function toggleDayLock(edits: PlanEdits, day: number): PlanEdits {
  const has = edits.lockedDays.includes(day);
  return { ...edits, lockedDays: has ? edits.lockedDays.filter(d => d !== day) : [...edits.lockedDays, day].sort((a, b) => a - b) };
}

/** Day-to-day identity of a plan day (its dishes), to check that no two days are the same. */
export function daySignature(day: WeeklyMealPlan['days'][number]): string {
  return day.meals.map(m => `${m.slot}:${m.items.map(i => `${i.componentId}@${i.amount.value}`).sort().join('+')}`).join('|');
}

/** Starts every note the planner adds when it lowers the protein target (shown on screen and in the PDF). */
export const PROTEIN_REDUCED_PREFIX = 'Protein target reduced';

/**
 * Build the targets and the week. `previous` is the plan on screen; its
 * locked days are kept.
 *
 * When the engine planned protein at the high end of its range (wounds,
 * burns, catabolic states), the clinician set no protein, and food alone
 * cannot reach it, the week is planned at the LOW end of the engine range
 * instead, and the plan says so (warnings and derivation, so the screen,
 * the saved record and the PDF all carry it). Never silently.
 */
export function generateWeek(form: PlannerForm, edits: PlanEdits = NO_EDITS, previous?: WeeklyMealPlan | null): WeekResult {
  const first = runWeek(form, edits, previous);
  if (first.status !== 'infeasible' || form.proteinG) return first;
  const p = first.engineTargets.protein;
  if (p.low === null || !(p.low < p.planned)) return first;
  const second = runWeek({ ...form, proteinG: p.low }, edits, previous);
  if (second.status !== 'draft') return first;
  const perKg = (g: number | null | undefined) => (g ? ` (${g} g/kg)` : '');
  const note = `${PROTEIN_REDUCED_PREFIX} to ${p.low} g/day${perKg(p.gPerKg?.low)} because food alone cannot reach ${p.planned} g/day${perKg(p.gPerKg?.high)} on every day of this plan; consider an oral nutritional supplement.`;
  const plan: WeeklyMealPlan = {
    ...second.plan,
    warnings: [note, ...second.plan.warnings],
    targets: { ...second.plan.targets, derivation: [note, ...second.plan.targets.derivation] },
  };
  return { ...second, plan, warnings: [note, ...second.warnings], engineTargets: first.engineTargets, proteinReduced: { fromG: p.planned, toG: p.low, note } };
}

/** The protein-reduction note of a plan (also on reopened saved plans), or null. */
export function proteinReductionNote(plan: WeeklyMealPlan): string | null {
  return plan.warnings.find(w => w.startsWith(PROTEIN_REDUCED_PREFIX)) ?? null;
}
