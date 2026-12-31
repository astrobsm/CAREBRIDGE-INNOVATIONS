/**
 * The 7-day meal plan of every condition review (owner 30 Dec 2026: part of
 * the care plan in every review — screen, care plan summary, saved note and
 * patient handout). Built from the practice's one meal-plan optimiser
 * (data/nigerianFoods optimisedMealRun → nutrition/planner planWeeklyMeals):
 * no second planner. Aimed at the middle of the review's energy target with
 * protein kept inside its range; each day is checked against the whole range.
 *
 * The limits come from the meal planner's own condition rules
 * (nutrition/mealPlan/conditions applyConditions: diabetes, kidney disease,
 * heart failure, liver disease, cancer, sickle cell disease, salt), ticked
 * from the review and the patient record (condition/nutrition.ts).
 *
 * A swapped food is kept in the review's answers (MEAL_AVOID_KEY) so the
 * screen, the PDF, the note and the handout all show the same week.
 */
import { dayPlansOf, mealPlanRequestFor, optimisedMealRun, type DayPlan, type FoodPortion } from '../../../../data/nigerianFoods';
import type { MealPlanRequest, WeeklyMealPlan } from '../../../nutrition/planner/types';
import {
  feedingSections, feedingSummary, formulaWeek, tubeDayLines, tubeDayOf, tubeFeedOf, type FeedingSection,
} from '../../../nutrition/planner/feeding';
import { CHILD_BANDS_NOTE } from '../../../nutrition/engine/childEnergyBands';
import { checkDay, type ScuDayCheck } from '../../../wounds/sickleUlcer/mealDays';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ConditionMeals } from './nutrition';

/** The review answer holding the foods swapped out of the week (component ids). */
export const MEAL_AVOID_KEY = '__meal:avoid';

/** The foods swapped out in this review. */
export function mealAvoid(answers: EncounterAnswers | undefined | null): string[] {
  const v = answers?.[MEAL_AVOID_KEY];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : [];
}

/** Swap a food out (it is left out of every day on the re-plan). */
export function withMealSwap(answers: EncounterAnswers, componentId: string): EncounterAnswers {
  return { ...answers, [MEAL_AVOID_KEY]: [...new Set([...mealAvoid(answers), componentId])] };
}

/** Undo every swap. */
export function withoutMealSwaps(answers: EncounterAnswers): EncounterAnswers {
  const { [MEAL_AVOID_KEY]: _gone, ...rest } = answers;
  void _gone;
  return rest;
}

/** A tube plan (NG or PEG), from the meal planner's feeding route (#174, owner-signed wording). */
export interface ConditionTubePlan {
  /** "PEG tube: blended home food". */
  summary: string;
  /** Each day's feed instructions (volumes, times, water), in day order. */
  dayLines: string[][];
  /** How to prepare and give the feeds and care for the tube. */
  sections: FeedingSection[];
}

export interface ConditionMealRun {
  days: DayPlan[];
  /** Set for an NG or PEG tube: the days are the food to blend, or the feeds. */
  tube?: ConditionTubePlan;
  /** Set for a child: the child bands note, plus the choking note under 5 (owner-confirmed 31 Dec 2026). */
  childNote?: string;
  checks: ScuDayCheck[];
  aimKcal: number;
  aimProtein: number;
  proteinRange: [number, number];
  /** The optimiser's week and the request (saved as a meal plan record at signing). */
  plan: WeeklyMealPlan;
  request: MealPlanRequest;
  weightKg: number | null;
  heightCm: number | null;
}

/** The review's 7-day plan, or null when it is withheld or cannot be built. */
export function conditionMealRun(m: ConditionMeals): ConditionMealRun | null {
  if (!m.allowed || !m.kcal || !m.proteinG) return null;
  const aimKcal = Math.round((m.kcal[0] + m.kcal[1]) / 2);
  const aimProtein = Math.round((m.proteinG[0] + m.proteinG[1]) / 2);
  const avoid = [...new Set([...(m.restrictions?.avoid ?? []), ...(m.avoid ?? [])])];
  const feeding = m.feeding ?? null;
  const kind = tubeFeedOf(feeding);
  // Protein from the low end to the top of the range: each day stays inside it where the foods allow.
  const opts = {
    goal: 'maintain' as const,
    proteinUpper: m.proteinG[1],
    restrictions: {
      ...(m.restrictions ?? {}),
      diabetes: m.diabetes || !!m.restrictions?.diabetes,
      ckd: m.ckd ? (m.restrictions?.ckd ?? {}) : null,
      ...(avoid.length ? { avoid } : {}),
      ...(feeding ? { feeding } : {}),
    },
  };
  let run: { plan: WeeklyMealPlan; request: MealPlanRequest } | null;
  if (kind === 'formula') {
    // A commercial feed: the label values from the review, divided into the planner's 6 feeds.
    if (!m.feedProduct) return null;
    const request = mealPlanRequestFor(aimKcal, m.proteinG[0], opts);
    run = { plan: formulaWeek(request, m.feedProduct), request };
  } else {
    run = optimisedMealRun(aimKcal, m.proteinG[0], opts);
  }
  if (!run) return null;
  const plan = run.plan;
  const days = kind === 'formula' ? feedDays(plan) : dayPlansOf(plan);
  if (!days.length) return null;
  const tube: ConditionTubePlan | undefined = kind ? {
    summary: feedingSummary(feeding),
    dayLines: plan.days.map(d => { const t = tubeDayOf(plan, d); return t ? tubeDayLines(t) : []; }),
    sections: feedingSections(feeding),
  } : undefined;
  return {
    days, checks: days.map(d => checkDay(d, m.kcal!, m.proteinG!)),
    ...(tube ? { tube } : {}),
    ...(m.child || m.chokingNote ? { childNote: [m.child ? CHILD_BANDS_NOTE : null, m.chokingNote ?? null].filter(Boolean).join(' ') } : {}),
    aimKcal, aimProtein, proteinRange: m.proteinG as [number, number],
    plan, request: run.request,
    weightKg: m.weightKg ?? null, heightCm: m.heightCm ?? null,
  };
}

/** A commercial-feed week as day tables: all the day's feeds in one list (the day totals stay right). */
function feedDays(plan: WeeklyMealPlan): DayPlan[] {
  const empty = (label: string) => ({ label, items: [] as FoodPortion[] });
  return plan.days.map(d => {
    const items: FoodPortion[] = d.meals.flatMap(m => m.items.map(i => ({
      name: `${m.label} (${m.time})`, qty: `${i.amount.label} ${i.name}`, kcal: Math.round(i.kcal), protein: Math.round(i.proteinG),
    })));
    return {
      day: d.label,
      breakfast: { label: 'Feeds', items }, midMorningSnack: empty('Snack'), lunch: empty('Lunch'), afternoonSnack: empty('Snack'), dinner: empty('Dinner'),
      totalKcal: items.reduce((a, i) => a + i.kcal, 0), totalProtein: items.reduce((a, i) => a + i.protein, 0),
    };
  });
}

/** The same, for callers that only show the days (screen, PDF, handout). */
export function conditionMealPlan(m: ConditionMeals) {
  const r = conditionMealRun(m);
  if (!r) return null;
  const { plan: _p, request: _r, weightKg: _w, heightCm: _h, ...shown } = r;
  void _p; void _r; void _w; void _h;
  return shown;
}

/** On screen and in the PDF until the review is signed (signing approves the plan). */
export const MEAL_PLAN_DRAFT_NOTE = 'Draft until the review is signed: signing approves this meal plan.';
