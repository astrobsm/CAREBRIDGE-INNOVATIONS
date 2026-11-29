/**
 * Healthier snacks (planner 1.1.0, owner decision): snack slots rank fruit,
 * nuts, egg, moi moi and dairy first, akara after them, and serve a fried or
 * sugar-sweetened snack ('treat') only when the energy target cannot be met
 * without one, at most once a day, never in a diabetic plan.
 */
import { describe, it, expect } from 'vitest';
import { generateWeek, NO_EDITS, type PlannerForm } from '../mealPlan';
import { plannerCatalogue } from '../planner/catalogue';
import { ACTIVE_PLANNER_CONFIG } from '../planner/config';
import { resolveRestrictions } from '../planner/restrictions';
import { amountsOf, buildDayModel, runSolver, type DayProblem } from '../planner/solve';
import { checkVariety } from '../planner/variety';
import type { DayMenu, MenuItem, MenuMeal } from '../planner/menu';
import type { MealSlot, WeeklyMealPlan } from '../planner/types';

const ADULT = { pregnant: false, lactating: false, dialysis: false, parenteralNutrition: false } as const;
const byId = plannerCatalogue().byId;
const SNACK_SLOTS = new Set<MealSlot>(['mid_morning', 'afternoon', 'evening']);

function woundForm(over: Partial<PlannerForm> = {}): PlannerForm {
  return {
    patient: { ...ADULT, ageYears: 45, sex: 'male', weightKg: 70, heightCm: 172 },
    context: { setting: 'ward', majorWound: true },
    proteinG: 105, goal: 'maintain', restrictions: {}, startDate: new Date(2026, 10, 30), ...over,
  };
}

function week(f: PlannerForm): WeeklyMealPlan {
  const r = generateWeek(f, NO_EDITS);
  if (r.status !== 'draft') throw new Error(JSON.stringify(r).slice(0, 1500));
  return r.plan;
}

const snackItems = (d: WeeklyMealPlan['days'][number]) => d.meals.filter(m => SNACK_SLOTS.has(m.slot)).flatMap(m => m.items);
const isTreat = (componentId: string) => byId.get(componentId)?.snackTier === 'treat';

function targetsMet(p: WeeklyMealPlan) {
  for (const d of p.days) {
    expect(d.checks.failures, d.label).toEqual([]);
    expect(Math.abs(d.checks.energyPercentOfTarget - 100)).toBeLessThanOrEqual(5);
    expect(d.totals.proteinG).toBeGreaterThanOrEqual(d.protein.min - 0.05);
  }
  expect(checkVariety(p).problems).toEqual([]);
}

describe('snack tiers in the catalogue', () => {
  it('fruit, groundnuts, egg, moi moi, dairy, tiger nuts and coconut are preferred; akara is the fried protein snack', () => {
    for (const id of ['orange', 'pawpaw', 'watermelon', 'banana', 'groundnut', 'egg-boiled', 'moi-moi', 'milk', 'yoghurt', 'tiger-nut', 'coconut']) {
      expect(byId.get(id)?.snackTier, id).toBe('preferred');
    }
    expect(byId.get('akara')!.snackTier).toBe('fried_protein');
  });

  it('fried and sugar-sweetened snacks are treats', () => {
    for (const id of ['puff-puff', 'chin-chin', 'buns', 'meat-pie', 'sausage-roll', 'zobo', 'kunu']) expect(byId.get(id)!.snackTier, id).toBe('treat');
  });
});

describe('wound-healing plans', () => {
  const plan = week(woundForm());

  it('meets the energy and protein targets within the existing tolerances', () => targetsMet(plan));

  it('serves no fried or sugar-sweetened snack when the energy can be met otherwise', () => {
    for (const d of plan.days) for (const i of snackItems(d)) expect(isTreat(i.componentId), `${d.label}: ${i.name}`).toBe(false);
  });

  it('snacks are mostly the preferred tier', () => {
    const all = plan.days.flatMap(snackItems);
    const preferred = all.filter(i => byId.get(i.componentId)!.snackTier === 'preferred');
    expect(all.length).toBeGreaterThan(0);
    expect(preferred.length / all.length).toBeGreaterThanOrEqual(0.5);
  });

  it('respects a groundnut allergy', () => {
    const p = week(woundForm({ restrictions: { allergies: ['groundnut'] } }));
    targetsMet(p);
    for (const d of p.days) for (const m of d.meals) for (const i of m.items) expect(byId.get(i.componentId)!.tags.has('groundnut'), i.name).toBe(false);
    for (const d of p.days) for (const i of snackItems(d)) expect(isTreat(i.componentId), `${d.label}: ${i.name}`).toBe(false);
  });

  it('diabetic: no fried or sugar-sweetened snack, no sugar anywhere', () => {
    const p = week(woundForm({ context: { setting: 'ward', majorWound: true, diabetes: true } }));
    targetsMet(p);
    for (const d of p.days) {
      for (const i of snackItems(d)) expect(isTreat(i.componentId), `${d.label}: ${i.name}`).toBe(false);
      for (const m of d.meals) for (const i of m.items) {
        const c = byId.get(i.componentId)!;
        expect(c.tags.has('added_sugar') || c.tags.has('sugary_drink'), i.name).toBe(false);
      }
    }
  });

  it('high-energy plans: at most one fried or sugar-sweetened snack a day', () => {
    for (const f of [woundForm({ goal: 'gain', targetWeightKg: 80, snacksPerDay: 3 }), woundForm({ energyKcal: 3200, proteinG: 120, snacksPerDay: 3 })]) {
      const p = week(f);
      targetsMet(p);
      for (const d of p.days) expect(snackItems(d).filter(i => isTreat(i.componentId)).length, d.label).toBeLessThanOrEqual(1);
    }
  });
});

describe('the optimiser serves a treat only when the energy target needs one', () => {
  const rr = resolveRestrictions({}, ACTIVE_PLANNER_CONFIG);
  const c = (id: string) => byId.get(id)!;
  const mi = (id: string, slot: MealSlot, optional: boolean, treat = false): MenuItem =>
    ({ key: `${slot}:${id}`, component: c(id), slot, optional, minVar: c(id).minVar, maxVar: c(id).maxVar, ...(treat ? { treat: true } : {}) });
  const meal = (slot: MealSlot, items: MenuItem[]): MenuMeal => ({ slot, kind: 'snack', share: 0.5, pattern: 'snack', mainDish: null, proteinSource: null, items });
  const menu: DayMenu = {
    meals: [
      meal('mid_morning', [mi('banana', 'mid_morning', false), mi('puff-puff', 'mid_morning', true, true)]),
      meal('afternoon', [mi('orange', 'afternoon', false), mi('chin-chin', 'afternoon', true, true)]),
    ],
    fruitRestricted: false, rotationRelaxed: false, notes: [],
  };
  const kcal = (id: string) => c(id).perVar.energyKcal * c(id).maxVar;
  const fruitMax = kcal('banana') + kcal('orange');
  const problem = (energyKcal: number, treatsPerDay = 1): DayProblem => ({
    day: 1, menu, energyKcal, protein: { min: 0 }, macro: { carbohydrate: { low: 0, high: 100 }, fat: { low: 0, high: 100 } }, rr,
    oralFraction: 1, ons: null, enteral: null, supplementCostPerKcal: 0.05, score: () => 0, volumePenalty: false,
    treatsPerDay, treatPenalty: ACTIVE_PLANNER_CONFIG.snackTreats.value.penalty,
  });
  const served = (p: DayProblem) => {
    const b = buildDayModel(p, { tolerance: 0.05, mode: 'mixed' });
    const s = runSolver(b);
    if (!s.feasible) return null;
    const a = amountsOf(b, s.values);
    return b.vars.filter(v => v.item?.treat && (a.get(v.name) ?? 0) > 0).map(v => v.item!.component.id);
  };

  it('none when fruit alone reaches the band', () => expect(served(problem(fruitMax))).toEqual([]));
  it('exactly one when the band cannot be reached without it', () => expect(served(problem(fruitMax + kcal('puff-puff')))).toHaveLength(1));
  it('never two in a day: a day needing both is infeasible', () => expect(served(problem(fruitMax + kcal('puff-puff') + kcal('chin-chin')))).toBeNull());
  it('none when the allowance is zero (diabetes)', () => expect(served(problem(fruitMax + kcal('puff-puff'), 0))).toBeNull());
});
