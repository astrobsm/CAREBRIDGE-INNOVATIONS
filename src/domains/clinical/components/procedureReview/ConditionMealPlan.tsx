/**
 * The 7-day meal plan on a condition review's Plan step (owner 30 Dec 2026:
 * part of every review's care plan). Built from the practice's one meal-plan
 * optimiser (condition/mealPlan.ts) as soon as the targets allow it, just
 * after the screen draws (the planner is too heavy to run inside a render).
 * A food can be swapped: it is left out of every day and the week re-planned;
 * the swap is kept with the review so the PDF, note and handout match.
 * Withheld, with the reason, when the targets are not safe to set
 * (condition/nutrition.ts). Draft until the review is signed.
 */
import React, { useEffect, useState } from 'react';
import { RefreshCw, Utensils } from 'lucide-react';
import { MEALS } from '../../../wounds/sickleUlcer/mealDays';
import { NO_ORAL_PLAN, type ConditionMeals } from '../../procedureReview/condition/nutrition';
import { conditionMealPlan, MEAL_PLAN_DRAFT_NOTE } from '../../procedureReview/condition/mealPlan';

export { conditionMealPlan } from '../../procedureReview/condition/mealPlan';

type Shown = ReturnType<typeof conditionMealPlan>;

export interface ConditionMealPlanProps {
  meals: ConditionMeals;
  /** Swap a food out of the week (component id). Absent: no swap buttons (a signed review). */
  onSwap?: (componentId: string) => void;
  /** Bring back every swapped food. */
  onResetSwaps?: () => void;
  /** The review is signed: the plan is approved. */
  signed?: boolean;
}

export const ConditionMealPlan: React.FC<ConditionMealPlanProps> = ({ meals, onSwap, onResetSwaps, signed }) => {
  const key = JSON.stringify(meals);
  const [state, setState] = useState<{ key: string; plan: Shown } | null>(null);
  useEffect(() => {
    if (!meals.allowed) return;
    let live = true;
    const t = window.setTimeout(() => {
      let plan: Shown = null;
      try { plan = conditionMealPlan(meals); } catch { plan = null; }
      if (live) setState({ key, plan });
    }, 30);
    return () => { live = false; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!meals.allowed) {
    return (
      <p className="text-xs text-gray-600 border rounded-lg p-2.5 bg-gray-50" data-testid="condition-meal-plan-withheld">
        {meals.withheld === NO_ORAL_PLAN ? NO_ORAL_PLAN : <>No 7-day meal plan yet: {meals.withheld}</>}
      </p>
    );
  }
  const building = !state || state.key !== key;
  const plan = building ? null : state!.plan;
  const swapped = meals.avoid?.length ?? 0;
  return (
    <div className="border rounded-lg p-2.5 space-y-2" data-testid="condition-meal-plan">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold text-gray-900 inline-flex items-center gap-1.5"><Utensils className="w-4 h-4 text-emerald-700" /> 7-day meal plan</p>
        {!signed && <span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="condition-meal-plan-draft">{MEAL_PLAN_DRAFT_NOTE}</span>}
      </div>
      <p className="text-xs text-gray-700">
        Targets: {meals.kcal![0]}–{meals.kcal![1]} kcal and {meals.proteinG![0]}–{meals.proteinG![1]} g protein a day
        {meals.diabetes ? '; planned for diabetes' : ''}{meals.ckd ? '; kidney disease — check potassium and salt with the dietitian' : ''}.
      </p>
      {!!meals.conditionNotes?.length && (
        <ul className="text-xs text-gray-600 list-disc pl-4" data-testid="condition-meal-plan-conditions">
          {meals.conditionNotes.map(n => <li key={n}>{n}</li>)}
        </ul>
      )}
      {building && <p className="text-xs text-gray-500">Building the 7-day meal plan…</p>}
      {!building && !plan && <p className="text-sm text-amber-800">The meal planner could not build a plan for these targets. Plan with a dietitian.</p>}
      {!building && !plan && meals.chokingNote && <p className="text-xs text-amber-800" data-testid="condition-meal-plan-choking">{meals.chokingNote}</p>}
      {plan?.childNote && <p className="text-xs text-amber-800" data-testid="condition-meal-plan-child">{plan.childNote}</p>}
      {plan?.tube && (
        <div className="space-y-2" data-testid="condition-meal-plan-tube">
          <p className="text-xs font-medium text-gray-800">{plan.tube.summary}: 6 feeds a day.{onSwap && /blended/.test(plan.tube.summary) ? ' Tap a food to swap it out of the week.' : ''}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {plan.days.map((d, i) => (
              <div key={d.day} className="border rounded-lg p-2 text-xs">
                <p className="font-semibold text-gray-900">{d.day}: {d.totalKcal} kcal, {d.totalProtein} g protein</p>
                {/blended/.test(plan.tube!.summary) && (
                  <p className="mt-1"><span className="text-gray-500">Food to blend:</span>{' '}
                    {MEALS.flatMap(k => d[k].items).map((it, n) => (
                      <React.Fragment key={`${it.name}-${n}`}>
                        {n > 0 && ', '}
                        {onSwap && it.id ? (
                          <button type="button" onClick={() => onSwap(it.id!)} title="Swap this food out of the week"
                            className="underline decoration-dotted underline-offset-2 hover:text-indigo-700" data-testid="condition-meal-swap">
                            {it.name} ({it.qty})
                          </button>
                        ) : `${it.name} (${it.qty})`}
                      </React.Fragment>
                    ))}
                  </p>
                )}
                <ul className="mt-1 space-y-0.5 list-disc pl-4">{(plan.tube!.dayLines[i] ?? []).map(l => <li key={l}>{l}</li>)}</ul>
                <p className={`mt-1 ${plan.checks[i].kcalOk && plan.checks[i].proteinOk ? 'text-emerald-700' : 'text-amber-800 font-medium'}`}>{plan.checks[i].note}</p>
              </div>
            ))}
          </div>
          {plan.tube.sections.map(s => (
            <details key={s.heading} className="text-xs border rounded-lg p-2">
              <summary className="font-medium text-gray-800 cursor-pointer">{s.heading}</summary>
              <ul className="mt-1 list-disc pl-4 space-y-0.5">{s.lines.map(l => <li key={l}>{l}</li>)}</ul>
            </details>
          ))}
          {swapped > 0 && onResetSwaps && (
            <button type="button" onClick={onResetSwaps} className="text-xs text-indigo-700 hover:underline inline-flex items-center gap-1" data-testid="condition-meal-plan-reset">
              <RefreshCw className="w-3 h-3" /> Bring back the {swapped} swapped food{swapped === 1 ? '' : 's'}
            </button>
          )}
        </div>
      )}
      {plan && !plan.tube && (
        <>
          <p className="text-xs text-gray-600">Aimed at the middle of the energy target ({plan.aimKcal} kcal), with protein kept within {plan.proteinRange[0]}–{plan.proteinRange[1]} g where the foods allow; each day is checked against the whole range. All figures are approximate.{onSwap ? ' Tap a food to swap it out of the week.' : ''}</p>
          {swapped > 0 && onResetSwaps && (
            <button type="button" onClick={onResetSwaps} className="text-xs text-indigo-700 hover:underline inline-flex items-center gap-1" data-testid="condition-meal-plan-reset">
              <RefreshCw className="w-3 h-3" /> Bring back the {swapped} swapped food{swapped === 1 ? '' : 's'}
            </button>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {plan.days.map((d, i) => (
              <div key={d.day} className="border rounded-lg p-2 text-xs">
                <p className="font-semibold text-gray-900">{d.day}: {d.totalKcal} kcal, {d.totalProtein} g protein</p>
                <ul className="mt-1 space-y-0.5">
                  {MEALS.map(k => (
                    <li key={k}>
                      <span className="text-gray-500">{d[k].label}:</span>{' '}
                      {d[k].items.length ? d[k].items.map((it, n) => (
                        <React.Fragment key={`${it.name}-${n}`}>
                          {n > 0 && ', '}
                          {onSwap && it.id ? (
                            <button type="button" onClick={() => onSwap(it.id!)} title="Swap this food out of the week"
                              className="underline decoration-dotted underline-offset-2 hover:text-indigo-700" data-testid="condition-meal-swap">
                              {it.name} ({it.qty})
                            </button>
                          ) : `${it.name} (${it.qty})`}
                        </React.Fragment>
                      )) : '-'}
                    </li>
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
