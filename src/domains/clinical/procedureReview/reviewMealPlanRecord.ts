/**
 * Signing a condition review approves its 7-day meal plan (owner 30 Dec
 * 2026). The week is saved through the nutrition module's own store
 * (planner/persist.ts: a NutritionPlan row with the optimiser run, then the
 * meal-plan approval row), so the Nutrition page lists it and a dietitian can
 * open, edit or replace it there.
 *
 * One review keeps one current plan: signing again with the same week changes
 * nothing; a changed week is saved as the next version of that plan. A signer
 * who may not approve meal plans (MEAL_PLAN_APPROVER_ROLES) leaves it as a
 * draft for a doctor or dietitian to approve. A failure here never stops the
 * review: it is already signed.
 */
import type { NutritionPlan } from '../../nutrition/types';
import { approveMealPlan, mayApproveMealPlan, saveDraftMealPlan, toNutritionPlanRecord } from '../../nutrition/planner/persist';
import type { ClinicalEncounter } from '../../../types';
import type { StoredProcedureReview } from './types';
import type { ConditionMealRun } from './condition/mealPlan';

type Reviewed = ClinicalEncounter & { procedureReview: StoredProcedureReview };

/** The same menu (foods and amounts, day by day): signing again does not make a new version. */
export function sameMenu(a: Pick<NutritionPlan, 'mealPlans'>, b: Pick<NutritionPlan, 'mealPlans'>): boolean {
  const sig = (p: Pick<NutritionPlan, 'mealPlans'>) => JSON.stringify((p.mealPlans ?? []).map(d => d.meals.map(m => [m.type, m.foods.map(f => [f.name, f.portion])])));
  return sig(a) === sig(b);
}

export async function saveReviewMealPlan(
  enc: Reviewed, run: ConditionMealRun, by: { id: string; name?: string; role?: string | null },
): Promise<string | null> {
  try {
    if (enc.procedureReview.status !== 'signed') return null;
    const { db } = await import('../../../database/db');
    const mine = (await db.nutritionPlans.where('encounterId').equals(enc.id).toArray())
      .filter(p => !!p.optimiser)
      .sort((a, b) => (b.version ?? 1) - (a.version ?? 1))[0];
    const meta = {
      patientId: enc.patientId, createdBy: by.id, hospitalId: enc.hospitalId, encounterId: enc.id,
      ...(run.weightKg ? { weightKg: run.weightKg } : {}),
      ...(run.heightCm ? { heightCm: run.heightCm } : {}),
      revisionOf: mine ? { id: mine.id, version: mine.version } : null,
    };
    const candidate = toNutritionPlanRecord(run.plan, run.request, meta);
    if (mine && sameMenu(mine, candidate) && (mine.approvalStatus === 'approved' || !mayApproveMealPlan(by.role))) return mine.id;
    const saved = await saveDraftMealPlan(run.plan, run.request, meta);
    if (mayApproveMealPlan(by.role)) {
      await approveMealPlan(saved, { id: by.id, name: by.name || 'the clinician', role: String(by.role) });
    }
    return saved.id;
  } catch (e) {
    console.warn('[procedure review] the 7-day meal plan was not saved to the Nutrition page', e);
    return null;
  }
}
