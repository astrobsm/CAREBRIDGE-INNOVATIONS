/**
 * Saving an optimiser plan through the stage 2 nutritionPlans model: a draft
 * NutritionPlan row (approvalStatus 'draft', status 'draft') with a version,
 * the plan in the existing weeklyMenu/mealPlans shapes, and the full
 * optimiser run (request, plan, trace, versions) in `optimiser`.
 */

import { v4 as uuidv4 } from 'uuid';
import type { NutritionApproval, NutritionMeal, NutritionMealPlan, NutritionPlan, StoredPlanOptimisation } from '../types';
import { DRAFT_NOTICE } from './config';
import type { MealPlanRequest, MealSlot, WeeklyMealPlan } from './types';
import { feedingSummary, isTube } from './feeding';

const MEAL_TYPE: Record<MealSlot, NutritionMeal['type'] | null> = {
  breakfast: 'breakfast', mid_morning: 'morning_snack', lunch: 'lunch', afternoon: 'afternoon_snack', dinner: 'dinner', evening: 'evening_snack', supplement: null,
};
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

export interface SaveMeta {
  patientId: string;
  createdBy: string;
  hospitalId?: string;
  encounterId?: string;
  admissionId?: string;
  weightKg?: number;
  heightCm?: number;
  /** The plan this one revises (version = its version + 1). */
  revisionOf?: Pick<NutritionPlan, 'id' | 'version'> | null;
  now?: Date;
}

function mealPlans(plan: WeeklyMealPlan): NutritionMealPlan[] {
  return plan.days.map((d, i) => ({
    dayOfWeek: i,
    meals: d.meals.filter(m => MEAL_TYPE[m.slot]).map(m => ({
      type: MEAL_TYPE[m.slot]!, time: m.time,
      foods: m.items.map(it => ({ name: it.name, portion: it.amount.label, calories: it.kcal, protein: it.proteinG, carbs: it.carbohydrateG, fat: it.fatG })),
      totalCalories: m.totals.kcal,
    })),
    totalCalories: d.totals.kcal, totalProtein: d.totals.proteinG, totalCarbs: d.totals.carbohydrateG, totalFat: d.totals.fatG,
  }));
}

/** Pure: the NutritionPlan row for a draft optimiser plan. */
export function toNutritionPlanRecord(plan: WeeklyMealPlan, request: MealPlanRequest, meta: SaveMeta): NutritionPlan {
  if (plan.status !== 'draft' || plan.notice !== DRAFT_NOTICE) throw new Error('Only a draft optimiser plan carrying the notice can be saved.');
  const ts = meta.now ?? new Date();
  const mp = mealPlans(plan);
  const w = meta.weightKg ?? request.patient.weightKg ?? 0;
  const h = meta.heightCm ?? request.patient.heightCm ?? 0;
  const stored: StoredPlanOptimisation = {
    method: 'planWeeklyMeals', notice: plan.notice,
    plannerVersion: plan.trace.plannerVersion, engineConfigVersion: plan.trace.engineConfigVersion,
    datasetVersion: plan.trace.datasetVersion, validationStatus: plan.trace.validationStatus,
    request, plan, ranAt: plan.generatedAt, revisionOf: meta.revisionOf?.id ?? null,
  };
  const end = new Date(ts); end.setDate(end.getDate() + plan.days.length);
  const r = plan.restrictions;
  const tube = isTube(r.feeding);
  return {
    id: uuidv4(), patientId: meta.patientId, hospitalId: meta.hospitalId, encounterId: meta.encounterId, admissionId: meta.admissionId,
    weight: w, height: h, bmi: w && h ? Math.round((w / (h / 100) ** 2) * 10) / 10 : 0,
    activityLevel: 'sedentary', bmr: 0, tdee: plan.targets.energyKcal,
    calorieTarget: plan.targets.energyKcal, proteinTarget: plan.targets.protein.min,
    carbsTarget: plan.weekly.averages.carbohydrateG, fatTarget: plan.weekly.averages.fatG, fiberTarget: plan.weekly.averages.fibreG,
    fluidTarget: plan.targets.fluidMl?.low ?? 0,
    mealFrequency: tube ? 6 : 3, snacksPerDay: plan.structure.snacksPerDay,
    dietaryRestrictions: [
      ...(r.feeding ? [`feeding: ${feedingSummary(r.feeding)}`] : []),
      ...(r.diabetes ? ['diabetic'] : []), ...(r.ckd ? ['renal (CKD, not on dialysis)'] : []), ...(r.sodiumMgMax ? [`sodium ≤ ${r.sodiumMgMax} mg`] : []),
      ...(r.fatGMax ? [`fat ≤ ${r.fatGMax} g`] : []), ...(r.texture && r.texture !== 'regular' ? [`texture: ${r.texture}`] : []), ...(r.religious ?? []),
    ],
    foodAllergies: r.allergies ?? [], foodPreferences: r.prefer ?? [],
    mealPlans: mp,
    weeklyMenu: Object.fromEntries(mp.map((d, i) => [WEEKDAYS[i], d])),
    enteralFeeding: tube || plan.days.some(d => d.meals.some(m => m.items.some(it => it.role === 'enteral'))),
    supplements: request.supplements?.ons && plan.supplementsUsed
      ? [{ name: request.supplements.ons.product, dosage: request.supplements.ons.unitLabel, frequency: 'as in the plan', purpose: 'oral intake insufficient' }] : [],
    planType: plan.goal.direction === 'loss' ? 'weight_loss' : plan.goal.direction === 'gain' ? 'weight_gain' : r.ckd ? 'renal' : r.diabetes ? 'diabetic' : 'standard',
    status: 'draft', approvalStatus: 'draft', version: (meta.revisionOf?.version ?? 0) + 1,
    optimiser: stored,
    startDate: ts, endDate: end, createdBy: meta.createdBy,
    notes: plan.notice,
    createdAt: ts, updatedAt: ts,
  };
}

/** Save a draft plan on this device and queue it for sync. */
export async function saveDraftMealPlan(plan: WeeklyMealPlan, request: MealPlanRequest, meta: SaveMeta): Promise<NutritionPlan> {
  const record = toNutritionPlanRecord(plan, request, meta);
  const { db } = await import('../../../database/db');
  await db.nutritionPlans.add(record);
  const { syncRecord } = await import('../../../services/cloudSyncService');
  await syncRecord('nutritionPlans', record as unknown as Record<string, unknown>);
  return record;
}

// ── Clinician approval ──────────────────────────────────────────────────────

/** Who may approve a meal plan: the doctors and the dietitians. */
export const MEAL_PLAN_APPROVER_ROLES = [
  'super_admin', 'surgeon', 'doctor', 'plastic_surgeon', 'anaesthetist', 'consultant', 'resident', 'registrar',
  'senior_registrar', 'medical_officer', 'house_officer', 'dietitian', 'dietician',
];
export const mayApproveMealPlan = (role?: string | null) => !!role && MEAL_PLAN_APPROVER_ROLES.includes(role);

export interface MealPlanApprover { id: string; name: string; role: string }

export interface PlanApprovalStamp { byName: string; role?: string; at: Date }

/**
 * The approval as the PDF prints it: the newest "approved" decision for this
 * plan AND this version (an approval of version 2 does not cover version 3).
 * Null while the plan is a draft.
 */
export function approvalOf(plan: Pick<NutritionPlan, 'id' | 'version' | 'approvalStatus'> | null | undefined, approvals: readonly NutritionApproval[]): PlanApprovalStamp | null {
  if (!plan || plan.approvalStatus !== 'approved') return null;
  const mine = approvals
    .filter(a => a.planId === plan.id && a.planVersion === (plan.version ?? 1) && a.decision === 'approved')
    .sort((a, b) => String(b.decidedAt).localeCompare(String(a.decidedAt)))[0];
  if (!mine) return null;
  const at = new Date(mine.decidedAt);
  if (Number.isNaN(at.getTime())) return null;
  return { byName: mine.decidedByName || 'the clinician', role: mine.role, at };
}

/**
 * Pure: approving a saved plan. The plan becomes approved and active; the
 * patient's other active plans are completed (one current plan); one
 * append-only nutritionApprovals row records who approved which version.
 */
export function approvalRecords(plan: NutritionPlan, by: MealPlanApprover, others: NutritionPlan[], now = new Date()):
  { plan: NutritionPlan; approval: NutritionApproval; superseded: NutritionPlan[] } {
  if (!mayApproveMealPlan(by.role)) throw new Error('Only a doctor or a dietitian can approve a meal plan.');
  const iso = now.toISOString();
  // Only columns the cloud table already has (status, approval_status); who approved is in the approval row.
  const approved: NutritionPlan = { ...plan, status: 'active', approvalStatus: 'approved', updatedAt: now };
  const superseded = others
    .filter(o => o.id !== plan.id && o.patientId === plan.patientId && o.status === 'active' && !!o.optimiser)
    .map(o => ({ ...o, status: 'completed' as const, updatedAt: now }));
  const approval: NutritionApproval = {
    id: uuidv4(), patientId: plan.patientId, hospitalId: plan.hospitalId, planId: plan.id, planVersion: plan.version ?? 1,
    decision: 'approved', decidedBy: by.id, decidedByName: by.name, role: by.role, decidedAt: iso, createdAt: iso, updatedAt: iso,
  };
  return { plan: approved, approval, superseded };
}

/** Approve a saved plan on this device and queue the changes for sync. */
export async function approveMealPlan(plan: NutritionPlan, by: MealPlanApprover): Promise<NutritionPlan> {
  const { db } = await import('../../../database/db');
  const others = await db.nutritionPlans.where('patientId').equals(plan.patientId).toArray();
  const r = approvalRecords(plan, by, others);
  await db.transaction('rw', db.nutritionPlans, db.nutritionApprovals, async () => {
    await db.nutritionPlans.put(r.plan);
    if (r.superseded.length) await db.nutritionPlans.bulkPut(r.superseded);
    await db.nutritionApprovals.add(r.approval);
  });
  const { syncRecord } = await import('../../../services/cloudSyncService');
  for (const p of [r.plan, ...r.superseded]) await syncRecord('nutritionPlans', p as unknown as Record<string, unknown>);
  await syncRecord('nutritionApprovals', r.approval as unknown as Record<string, unknown>);
  return r.plan;
}
