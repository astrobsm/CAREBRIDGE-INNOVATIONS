/**
 * Owner 27 Dec 2026: meal-plan days must not run far above the protein target
 * range (a diabetic foot ulcer plan for 55 kg had 110 g on a 69–83 g range).
 * The top of a range is now a planner limit (Bounds.upper) that keeps the
 * normal menus; the CKD ceiling (Bounds.max) still switches to low-protein
 * menus. Fictional targets only.
 */
import { describe, expect, it } from 'vitest';
import { conditionMealPlan } from '../../clinical/components/procedureReview/ConditionMealPlan';
import { scuMealPlan } from '../../wounds/sickleUlcer/mealDays';
import { optimisedMealPlan } from '../../../data/nigerianFoods';
import { proteinUpper } from '../planner/solve';

const inRangeOrFlagged = (protein: number, lo: number, hi: number, flagged: boolean) =>
  (protein >= lo - 0.5 && protein <= hi + 0.5) || flagged;

describe('protein range top (Bounds.upper)', () => {
  it('is used only when above the minimum and tighter than a CKD ceiling', () => {
    expect(proteinUpper({ min: 69, upper: 83 })).toBe(83);
    expect(proteinUpper({ min: 69 })).toBeNull();
    expect(proteinUpper({ min: 69, upper: 60 })).toBeNull();
    expect(proteinUpper({ min: 40, max: 50, upper: 60 })).toBeNull();
    expect(proteinUpper({ min: 40, max: 70, upper: 60 })).toBe(60);
  });

  it('a diabetic foot ulcer plan (55 kg: 1650–1925 kcal, 69–83 g) keeps every day in range, or flags it', { timeout: 120_000 }, () => {
    const plan = conditionMealPlan({ allowed: true, withheld: null, kcal: [1650, 1925], proteinG: [69, 83], diabetes: true, ckd: false });
    expect(plan).not.toBeNull();
    expect(plan!.days).toHaveLength(7);
    expect(plan!.proteinRange).toEqual([69, 83]);
    plan!.days.forEach((d, i) => {
      const c = plan!.checks[i];
      expect(inRangeOrFlagged(d.totalProtein, 69, 83, !c.proteinOk), `${d.day}: ${d.totalProtein} g`).toBe(true);
      // Energy still meets its range.
      expect(d.totalKcal, `${d.day}: ${d.totalKcal} kcal`).toBeGreaterThanOrEqual(1650 * 0.95);
      expect(d.totalKcal, `${d.day}: ${d.totalKcal} kcal`).toBeLessThanOrEqual(1925 * 1.05);
    });
    // The point of the change: most days now sit inside the range, none near 110 g.
    const inside = plan!.days.filter(d => d.totalProtein >= 68.5 && d.totalProtein <= 83.5).length;
    expect(inside).toBeGreaterThanOrEqual(5);
    expect(Math.max(...plan!.days.map(d => d.totalProtein))).toBeLessThan(95);
  });

  it('a day above the range is reported by the planner, not hidden', { timeout: 120_000 }, () => {
    const plan = optimisedMealPlan(1800, 69, { goal: 'maintain', restrictions: { diabetes: true }, proteinUpper: 83 });
    expect(plan).not.toBeNull();
    for (const d of plan!.days) {
      const over = d.totals.proteinG > 83.5;
      if (over) expect(JSON.stringify(d)).toContain('top of the 69–83 g target range');
    }
  });

  it('kidney disease (CKD 3, lower range) keeps the range top too', { timeout: 120_000 }, () => {
    const plan = conditionMealPlan({ allowed: true, withheld: null, kcal: [1650, 1925], proteinG: [44, 55], diabetes: false, ckd: true });
    expect(plan).not.toBeNull();
    plan!.days.forEach((d, i) => {
      expect(inRangeOrFlagged(d.totalProtein, 44, 55, !plan!.checks[i].proteinOk), `${d.day}: ${d.totalProtein} g`).toBe(true);
    });
    const over = plan!.days.filter(d => d.totalProtein > 55.5).length;
    expect(over).toBeLessThanOrEqual(2);
  });

  it('a sickle cell ulcer plan keeps protein within its range where the foods allow', { timeout: 120_000 }, () => {
    const plan = scuMealPlan({ sevenDayPlanAllowed: true, kcal: [2000, 2300], proteinG: [75, 90], diabetes: false } as Parameters<typeof scuMealPlan>[0]);
    expect(plan).not.toBeNull();
    expect(plan!.proteinRange).toEqual([75, 90]);
    plan!.days.forEach((d, i) => {
      expect(inRangeOrFlagged(d.totalProtein, 75, 90, !plan!.checks[i].proteinOk), `${d.day}: ${d.totalProtein} g`).toBe(true);
    });
  });

  it('the calculators (no range top) are unchanged: protein at least the target', { timeout: 120_000 }, () => {
    const plan = optimisedMealPlan(1800, 69, { goal: 'maintain' });
    expect(plan).not.toBeNull();
    expect(plan!.days.every(d => d.totals.proteinG >= 68.5)).toBe(true);
  });
});
