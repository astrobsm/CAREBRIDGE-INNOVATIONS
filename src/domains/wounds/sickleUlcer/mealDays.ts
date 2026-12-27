/**
 * The 7-day meal plan for the sickle cell ulcer targets (protocol section 9),
 * from the practice's one meal-plan optimiser (data/nigerianFoods via
 * calculators/engine/hub/nutritionCommon.sevenDayPlan): no second planner.
 *
 * The optimiser takes one energy and one protein figure, so it is aimed at
 * the middle of each range; every day is then checked against the whole
 * range, and a day outside it is marked for the clinician to adjust
 * (section 9: "check that each day falls within target").
 *
 * Only offered when the engine set targets (adult, kidney function known and
 * normal, no refeeding risk): see ScuMeals.sevenDayPlanAllowed.
 */
import type { DayPlan } from '../../../data/nigerianFoods';
import { sevenDayPlan } from '../../calculators/engine/hub/nutritionCommon';
import type { ScuMeals, ScuResult } from './engine';
import { FRUIT_VEG_PORTIONS } from './protocol';

export const MEALS = ['breakfast', 'midMorningSnack', 'lunch', 'afternoonSnack', 'dinner'] as const;

export function shoppingList(plan: ScuMealPlan): string[] {
  const names = new Set<string>();
  for (const d of plan.days) for (const k of MEALS) for (const i of d[k].items) names.add(i.name);
  return [...names].sort((a, b) => a.localeCompare(b));
}

export function weekGoals(r: ScuResult): string[] {
  return [
    'A protein food in every meal',
    r.fluids.gate === 'target' && r.fluids.cups ? `${r.fluids.cups[0]} cups (250 mL) of fluid a day, spread from waking to evening` : 'Drink as the clinician advises',
    `At least ${FRUIT_VEG_PORTIONS} portions of fruit and vegetables a day`,
  ];
}

export interface ScuDayCheck {
  day: string;
  kcal: number;
  protein: number;
  kcalOk: boolean;
  proteinOk: boolean;
  note: string;
}

export interface ScuMealPlan {
  days: DayPlan[];
  checks: ScuDayCheck[];
  aimKcal: number;
  aimProtein: number;
  /** The protein target range each day is kept within where the foods allow. */
  proteinRange: [number, number];
}

export function scuMealPlan(meals: ScuMeals): ScuMealPlan | null {
  if (!meals.sevenDayPlanAllowed || !meals.kcal || !meals.proteinG) return null;
  const aimKcal = Math.round((meals.kcal[0] + meals.kcal[1]) / 2);
  const aimProtein = Math.round((meals.proteinG[0] + meals.proteinG[1]) / 2);
  // Protein from the low end to the top of the range: each day stays inside it where the foods allow.
  const days = sevenDayPlan(aimKcal, meals.proteinG[0], { goal: 'maintain', diabetes: meals.diabetes, proteinUpper: meals.proteinG[1] });
  if (!days.length) return null;
  const checks = days.map(d => checkDay(d, meals.kcal!, meals.proteinG!));
  return { days, checks, aimKcal, aimProtein, proteinRange: [meals.proteinG[0], meals.proteinG[1]] };
}

export function checkDay(d: Pick<DayPlan, 'day' | 'totalKcal' | 'totalProtein'>, kcal: [number, number], protein: [number, number]): ScuDayCheck {
  const kcalOk = d.totalKcal >= kcal[0] && d.totalKcal <= kcal[1];
  const proteinOk = d.totalProtein >= protein[0] && d.totalProtein <= protein[1];
  const issues = [
    kcalOk ? null : `energy ${d.totalKcal} kcal is outside ${kcal[0]}–${kcal[1]}`,
    proteinOk ? null : `protein ${d.totalProtein} g is outside ${protein[0]}–${protein[1]}`,
  ].filter(Boolean);
  return {
    day: d.day, kcal: d.totalKcal, protein: d.totalProtein, kcalOk, proteinOk,
    note: issues.length ? `Adjust this day: ${issues.join('; ')} (approximate figures).` : 'Within target (approximate figures).',
  };
}
