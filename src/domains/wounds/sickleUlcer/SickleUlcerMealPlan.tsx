/**
 * Section 9 output on the review: the 7-day table (from the practice's meal
 * planner), each day checked against the targets, a shopping list, cheaper
 * swaps and three simple goals for the week. Built on a tap: the planner is
 * too heavy to rerun on every answer.
 */
import React, { useMemo, useState } from 'react';
import { Utensils } from 'lucide-react';
import type { ScuResult } from './engine';
import { scuMealPlan, type ScuMealPlan } from './mealDays';
import { CHEAPER_SWAPS, FRUIT_VEG_PORTIONS } from './protocol';

const MEALS = ['breakfast', 'midMorningSnack', 'lunch', 'afternoonSnack', 'dinner'] as const;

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

export const SickleUlcerMealPlan: React.FC<{ result: ScuResult }> = ({ result }) => {
  const [show, setShow] = useState(false);
  const plan = useMemo(() => (show ? scuMealPlan(result.meals) : null), [show, result.meals]);
  if (!result.meals.sevenDayPlanAllowed) {
    return (
      <p className="text-xs text-gray-600 border rounded-lg p-2.5 bg-gray-50" data-testid="scu-meal-plan-withheld">
        No 7-day meal plan: {result.meals.warnings[0] ?? 'the targets are not set yet.'}
      </p>
    );
  }
  return (
    <div className="border rounded-lg p-2.5 space-y-2" data-testid="scu-meal-plan">
      {!show && (
        <button type="button" onClick={() => setShow(true)} className="px-3 py-2 rounded-lg bg-emerald-700 text-white text-sm inline-flex items-center gap-1.5">
          <Utensils className="w-4 h-4" /> Build the 7-day meal plan
        </button>
      )}
      {show && !plan && <p className="text-sm text-amber-800">The meal planner could not build a plan for these targets. Plan with a dietitian.</p>}
      {plan && (
        <>
          <p className="text-xs text-gray-600">Aimed at the middle of the targets ({plan.aimKcal} kcal, {plan.aimProtein} g protein); each day is checked against the whole range. All figures are approximate.</p>
          <div className="space-y-2">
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
          <div className="text-xs space-y-1">
            <p><span className="font-semibold">Shopping list:</span> {shoppingList(plan).join(', ')}</p>
            <p><span className="font-semibold">Cheaper swaps:</span> {CHEAPER_SWAPS.join(', ')}</p>
            <p className="font-semibold">Three goals for this week:</p>
            <ol className="list-decimal pl-5">{weekGoals(result).map(g => <li key={g}>{g}</li>)}</ol>
          </div>
        </>
      )}
    </div>
  );
};

export default SickleUlcerMealPlan;
