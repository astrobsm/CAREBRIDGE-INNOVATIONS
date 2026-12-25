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
import type { ScuMeals } from './engine';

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
}

export function scuMealPlan(meals: ScuMeals): ScuMealPlan | null {
  if (!meals.sevenDayPlanAllowed || !meals.kcal || !meals.proteinG) return null;
  const aimKcal = Math.round((meals.kcal[0] + meals.kcal[1]) / 2);
  const aimProtein = Math.round((meals.proteinG[0] + meals.proteinG[1]) / 2);
  const days = sevenDayPlan(aimKcal, aimProtein, { goal: 'maintain', diabetes: meals.diabetes });
  if (!days.length) return null;
  const checks = days.map(d => checkDay(d, meals.kcal!, meals.proteinG!));
  return { days, checks, aimKcal, aimProtein };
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
