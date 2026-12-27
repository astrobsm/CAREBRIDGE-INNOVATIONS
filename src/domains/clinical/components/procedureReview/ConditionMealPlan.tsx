/**
 * The 7-day meal plan on a condition review's Plan step, from the practice's
 * one meal-plan optimiser (nutritionCommon.sevenDayPlan) aimed at the middle
 * of the targets, each day checked against the whole range (the same check
 * as the sickle cell ulcer plan). Built on a tap: the planner is too heavy to
 * rerun on every answer. Withheld, with the reason, when the targets are not
 * safe to set (condition/nutrition.ts).
 */
import React, { useMemo, useState } from 'react';
import { Utensils } from 'lucide-react';
import { sevenDayPlan } from '../../../calculators/engine/hub/nutritionCommon';
import { MEALS, checkDay } from '../../../wounds/sickleUlcer/mealDays';
import type { ConditionMeals } from '../../procedureReview/condition/nutrition';

export function conditionMealPlan(m: ConditionMeals) {
  if (!m.allowed || !m.kcal || !m.proteinG) return null;
  const aimKcal = Math.round((m.kcal[0] + m.kcal[1]) / 2);
  const aimProtein = Math.round((m.proteinG[0] + m.proteinG[1]) / 2);
  // Protein from the low end to the top of the range: each day stays inside it where the foods allow.
  const days = sevenDayPlan(aimKcal, m.proteinG[0], { goal: 'maintain', diabetes: m.diabetes, ckd: m.ckd, proteinUpper: m.proteinG[1] });
  if (!days.length) return null;
  return { days, checks: days.map(d => checkDay(d, m.kcal!, m.proteinG!)), aimKcal, aimProtein, proteinRange: m.proteinG as [number, number] };
}

export const ConditionMealPlan: React.FC<{ meals: ConditionMeals }> = ({ meals }) => {
  const [show, setShow] = useState(false);
  const plan = useMemo(() => (show ? conditionMealPlan(meals) : null), [show, meals]);
  if (!meals.allowed) {
    return (
      <p className="text-xs text-gray-600 border rounded-lg p-2.5 bg-gray-50" data-testid="condition-meal-plan-withheld">
        No 7-day meal plan yet: {meals.withheld}
      </p>
    );
  }
  return (
    <div className="border rounded-lg p-2.5 space-y-2" data-testid="condition-meal-plan">
      <p className="text-xs text-gray-700">
        Targets: {meals.kcal![0]}–{meals.kcal![1]} kcal and {meals.proteinG![0]}–{meals.proteinG![1]} g protein a day
        {meals.diabetes ? '; planned for diabetes' : ''}{meals.ckd ? '; kidney disease — check potassium and salt with the dietitian' : ''}.
      </p>
      {!show && (
        <button type="button" onClick={() => setShow(true)} className="px-3 py-2 rounded-lg bg-emerald-700 text-white text-sm inline-flex items-center gap-1.5">
          <Utensils className="w-4 h-4" /> Build the 7-day meal plan
        </button>
      )}
      {show && !plan && <p className="text-sm text-amber-800">The meal planner could not build a plan for these targets. Plan with a dietitian.</p>}
      {plan && (
        <>
          <p className="text-xs text-gray-600">Aimed at the middle of the energy target ({plan.aimKcal} kcal), with protein kept within {plan.proteinRange[0]}–{plan.proteinRange[1]} g where the foods allow; each day is checked against the whole range. All figures are approximate.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {plan.days.map((d, i) => (
              <div key={d.day} className="border rounded-lg p-2 text-xs">
                <p className="font-semibold text-gray-900">{d.day}: {d.totalKcal} kcal, {d.totalProtein} g protein</p>
                <ul className="mt-1 space-y-0.5">
                  {MEALS.map(k => (
                    <li key={k}><span className="text-gray-500">{d[k].label}:</span> {d[k].items.map(it => `${it.name} (${it.qty})`).join(', ') || '-'}</li>
                  ))}
                </ul>
                <p className={`mt-1 ${plan.checks[i].kcalOk && plan.checks[i].proteinOk ? 'text-emerald-700' : 'text-amber-800 font-medium'}`}>{plan.checks[i].note}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default ConditionMealPlan;
