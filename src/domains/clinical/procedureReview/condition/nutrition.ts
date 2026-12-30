/**
 * Energy and protein targets and the 7-day meal plan for condition reviews
 * (owner-confirmed 27 Dec 2026), from the practice's engines only:
 * targets from the wound-clinic nutrition engine (woundNutritionTargets:
 * adult chronic wound 30–35 kcal/kg, protein 1.25–1.5 g/kg, up to 2 g/kg for
 * a large or deep wound) and the 7 days from the one meal-plan optimiser
 * (condition/mealPlan.ts), built with the plan (owner 30 Dec 2026: the 7-day
 * meal plan is part of every review's care plan). The meal planner's own
 * condition rules apply (diabetes, kidney disease, heart failure, liver
 * disease, cancer, sickle cell disease), ticked from the review and record.
 *
 * The meal plan is withheld (and the plan says why) when: no weight, no
 * age, a child (the dietitian plans it), nil by mouth, kidney function not
 * recorded, or CKD 4–5 not on dialysis (protein is reduced with the renal
 * team or dietitian, not raised).
 */
import { woundNutritionTargets } from '../../../nutrition/engine';
import { WOUND_CKD_WARNING } from '../../../nutrition/engine/burnKidneyProtein';
import { applyConditions, type PlanConditions } from '../../../nutrition/mealPlan/conditions';
import type { PlanRestrictions } from '../../../nutrition/planner/types';
import { mealAvoid } from './mealPlan';
import type { PlanContext, PlanContribution, RuleLine } from '../types';
import { G, L } from '../ruleKit';
import type { ConditionInputs } from './inputs';
import type { ConditionSpec } from './types';

export interface ConditionMeals {
  /** The 7-day plan may be built. */
  allowed: boolean;
  /** Why not (first reason), when not allowed. */
  withheld: string | null;
  kcal: [number, number] | null;
  proteinG: [number, number] | null;
  diabetes: boolean;
  ckd: boolean;
  /** The reason for the targets when the condition set them itself. */
  why?: string;
  /** The meal planner's limits for the patient's conditions (applyConditions). */
  restrictions?: PlanRestrictions;
  /** What each condition changed in the meals, in plain words. */
  conditionNotes?: string[];
  /** Foods swapped out in this review (component ids). */
  avoid?: string[];
  weightKg?: number | null;
  heightCm?: number | null;
}

const CANCER_RE = /cancer|carcinoma|malignan|lymphoma|sarcoma|melanoma|leuka?emia|myeloma/i;
const SICKLE_RE = /sickle|\bhb ?ss\b|\bscd\b|\bsca\b/i;

/** The meal planner's condition limits for this review (the review's own targets stay). */
export function mealConditions(ctx: PlanContext, i: ConditionInputs, diabetes: boolean): { restrictions: PlanRestrictions; notes: string[] } {
  const record = [...(ctx.patient?.comorbidities ?? [])];
  const c: PlanConditions = {
    on: {
      diabetes,
      ckd: i.kidney === 'ckd_3' || i.kidney === 'ckd_4_5' || i.kidney === 'dialysis',
      heartFailure: i.heartFailure,
      liver: i.liverDisease,
      cancer: record.some(x => CANCER_RE.test(x)),
      sickleCell: record.some(x => SICKLE_RE.test(x)),
    },
    mobility: 'out_of_bed',
  };
  const applied = applyConditions(c, { context: {}, restrictions: {} });
  const restrictions: PlanRestrictions = { ...applied.restrictions, ...(i.fluidLimitMl ? { fluidMlMax: i.fluidLimitMl } : {}) };
  // Energy and protein come from the review's targets, so the planner's energy and protein lines are left out.
  const notes = applied.load.filter(l => !/^(Activity|Metabolic stress|Protein|Burns|Kidney disease with cancer)/.test(l));
  if (i.fluidLimitMl) notes.push(`Fluid: no more than ${i.fluidLimitMl} mL a day from food and drinks.`);
  if (c.on.liver) notes.push('Liver disease: a late-evening snack is advised as well (add one to the plan).');
  return { restrictions, notes };
}

export function conditionMeals(ctx: PlanContext, i: ConditionInputs, spec: ConditionSpec): ConditionMeals {
  const diabetes = spec.diabetes?.(ctx) ?? false;
  const ckd = i.kidney === 'ckd_3' || i.kidney === 'ckd_4_5' || i.kidney === 'dialysis';
  const cond = mealConditions(ctx, i, diabetes);
  const avoid = mealAvoid(ctx.answers);
  const base = {
    diabetes, ckd, restrictions: cond.restrictions, conditionNotes: cond.notes,
    ...(avoid.length ? { avoid } : {}), weightKg: i.weightKg, heightCm: i.heightCm,
  };
  const no = (withheld: string, kcal: [number, number] | null = null, proteinG: [number, number] | null = null): ConditionMeals =>
    ({ allowed: false, withheld, kcal, proteinG, ...base });
  if (i.ageYears == null) return no('record the age (from the date of birth).');
  if (i.ageYears < 18) return no('a child: the paediatric dietitian plans the meals against the growth chart.');
  if (i.weightKg == null) return no('record a weight to set the energy and protein targets (cannot weigh the patient? estimate it from knee height and MUAC on the Vitals page).');
  const own = spec.nutritionTargets?.(ctx, i) ?? null;
  let kcal: [number, number];
  let proteinG: [number, number];
  if (own) {
    kcal = own.kcal;
    proteinG = own.proteinG;
  } else {
    const t = woundNutritionTargets({
      ageYears: i.ageYears, weightKg: i.weightKg, largeOrDeepWound: spec.largeOrDeepWound?.(ctx) ?? false,
      ckdNonDialysis: i.kidney === 'ckd_3' || i.kidney === 'ckd_4_5',
      ...(i.kidney === 'ckd_4_5' ? { ckdStage4to5: true } : i.kidney === 'ckd_3' ? { ckdStage4to5: false } : {}),
    });
    const e = t.energy.value, p = t.protein.value;
    if (!e || !p) return no('the targets could not be set.');
    kcal = [e.low, e.high];
    proteinG = [p.low, p.high];
  }
  if (own?.withheld) return { ...no(own.withheld, kcal, proteinG), why: own.why };
  if (i.intake === 'nil') return no('nil by mouth: a feeding plan with the dietitian.', kcal, proteinG);
  if (i.kidney == null) return no('record the kidney function first (protein is not raised in advanced kidney disease).', kcal, proteinG);
  if (i.kidney === 'ckd_4_5') return no('CKD stage 4–5 not on dialysis: protein is set with the renal team or dietitian, not raised.', kcal, proteinG);
  return { allowed: true, withheld: null, kcal, proteinG, ...base, ...(own ? { why: own.why } : {}) };
}

export function conditionNutrition(ctx: PlanContext, i: ConditionInputs, spec: ConditionSpec): PlanContribution {
  const m = conditionMeals(ctx, i, spec);
  const items: RuleLine[] = [];
  if (m.kcal && m.proteinG) {
    items.push(L(`Energy ${m.kcal[0]}–${m.kcal[1]} kcal and protein ${m.proteinG[0]}–${m.proteinG[1]} g a day while the wound heals; a protein food at every meal`,
      m.why ?? (spec.largeOrDeepWound?.(ctx) && i.kidney === 'ckd_4_5'
        ? `Wound-clinic nutrition targets for ${i.weightKg} kg. ${WOUND_CKD_WARNING}`
        : `Wound-clinic nutrition targets for ${i.weightKg} kg${spec.largeOrDeepWound?.(ctx) ? ' (large or deep wound: protein up to 2 g/kg)' : ''} (practice wound protocol; NPIAP/EPUAP 2019)`)));
  }
  items.push(m.allowed
    ? L(`7-day meal plan from local foods (in this care plan)${m.diabetes ? ', planned for diabetes: regular meals, starchy foods in measured portions, no sugary drinks' : ''}${m.ckd ? '; kidney disease: potassium and salt checked with the dietitian' : ''}`,
      'Meal plan from the practice meal planner, each day checked against the targets')
    : L(`No 7-day meal plan yet: ${m.withheld}`, 'Meal plan withheld until it is safe to set'));
  return { general: [G('Nutrition', ...items)] };
}
