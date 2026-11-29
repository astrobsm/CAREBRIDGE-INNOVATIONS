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
  | { status: 'draft'; plan: WeeklyMealPlan; request: MealPlanRequest; warnings: string[]; engineTargets: EngineTargets }
  | { status: 'refer'; reason: string; message: string }
  | { status: 'blocked'; reason: string }
  | { status: 'not_computable'; missing: string[] }
  | { status: 'infeasible'; summary: string; conflicts: ConflictExplanation[]; engineTargets: EngineTargets };

/** What the engine proposed, so the clinician can choose within its range (e.g. the low end of protein). */
export interface EngineTargets {
  energyKcal: number;
  protein: { planned: number; low: number | null; high: number | null; method: string | null };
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
    energy: form.energyKcal ? { kcal: form.energyKcal } : undefined,
    proteinG: form.proteinG ?? null,
  };
}

/** The restrictions the optimiser gets: the form's, plus the conditions in the clinical context. */
export function restrictionsOf(form: PlannerForm, edits: PlanEdits): PlanRestrictions {
  const r = form.restrictions;
  const avoid = [...new Set([...(r.avoid ?? []), ...edits.avoid])];
  return {
    ...r,
    ...(form.context.diabetes ? { diabetes: true } : {}),
    ...(form.context.ckdNonDialysis && !r.ckd ? { ckd: {} } : {}),
    ...(avoid.length ? { avoid } : {}),
  };
}

/**
 * Build the targets and the week. `previous` is the plan on screen; its
 * locked days are kept.
 */
export function generateWeek(form: PlannerForm, edits: PlanEdits = NO_EDITS, previous?: WeeklyMealPlan | null): WeekResult {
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
    },
    derivation: t.targets.derivation,
  };
  const structure: PlanStructure = {
    days: 7,
    ...(form.snacksPerDay ? { snacksPerDay: form.snacksPerDay } : {}),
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
