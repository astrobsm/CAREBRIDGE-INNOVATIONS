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
// The child bands (owner-confirmed 31 Dec 2026): their notes live with the bands (engine/childEnergyBands.ts).
import {
  childAgeBasedKcal, CHILD_BANDS_NOTE, CHILD_BANDS_SOURCE, CHOKING_AGE_YEARS, CHOKING_AVOID_IDS, CHOKING_NOTE,
} from '../../../nutrition/engine/childEnergyBands';
import type { FeedingInput } from '../../../nutrition/engine/types';
import { tubeFeedOf, type FormulaProduct } from '../../../nutrition/planner/feeding';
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
  /** NG or PEG: the plan is the tube feeding plan (meal planner feeding route). */
  feeding?: FeedingInput | null;
  /** A commercial feed's label values (complete), for the feed volumes. */
  feedProduct?: FormulaProduct | null;
  /** A child (1 to 17 years): energy from the child bands (owner-confirmed 31 Dec 2026). */
  child?: boolean;
  /** Under 5 years, or age not recorded: the choking note (owner 31 Dec 2026). */
  chokingNote?: string;
}

/** Adult targets start at this age (the wound engine's adultFromYears): used for the child protein cap. */
const ADULT_FROM_YEARS = 18;

/** Nothing by mouth and no tube (owner 31 Dec 2026). */
export const NO_ORAL_PLAN = 'No oral plan — IV/parenteral nutrition per the team.';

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
  const child = i.ageYears != null && i.ageYears < 18;
  // Under 5 (owner 31 Dec 2026): whole nuts and hard raw pieces are left out of the week.
  const underFive = i.ageYears != null && i.ageYears < CHOKING_AGE_YEARS;
  const avoid = [...new Set([...mealAvoid(ctx.answers), ...(underFive ? CHOKING_AVOID_IDS : [])])];
  const feeding = i.feeding ?? null;
  const fp = i.feedProduct;
  const feedProduct: FormulaProduct | null = fp && fp.kcalPerMl != null && fp.kcalPerMl > 0 && fp.proteinGPerMl != null && fp.proteinGPerMl >= 0
    ? { product: fp.product, kcalPerMl: fp.kcalPerMl, proteinGPerMl: fp.proteinGPerMl, waterMlPer100Ml: fp.waterMlPer100Ml }
    : null;
  const base = {
    diabetes, ckd, restrictions: cond.restrictions, conditionNotes: cond.notes,
    ...(avoid.length ? { avoid } : {}), weightKg: i.weightKg, heightCm: i.heightCm,
    ...(feeding ? { feeding, feedProduct } : {}),
    ...(child ? { child: true } : {}),
    // The age is never assumed: with no age the choking note shows too.
    ...(underFive || i.ageYears == null ? { chokingNote: CHOKING_NOTE } : {}),
  };
  const no = (withheld: string, kcal: [number, number] | null = null, proteinG: [number, number] | null = null): ConditionMeals =>
    ({ allowed: false, withheld, kcal, proteinG, ...base });
  if (i.ageYears == null) return no(`record the age (from the date of birth). Until it is known: ${CHOKING_NOTE}`);
  if (i.ageYears < 1) return no('under 1 year: the paediatric dietitian plans the feeds against the growth chart.');
  if (i.weightKg == null) {
    return no(child
      ? "record the child's measured weight: a child's plan is built only from a recorded weight and age."
      : 'record a weight to set the energy and protein targets (cannot weigh the patient? estimate it from knee height and MUAC on the Vitals page).');
  }
  if (child && i.sex == null) return no("record the sex: a child's energy needs differ by sex.");
  const own = spec.nutritionTargets?.(ctx, i) ?? null;
  // A child's targets come from the child bands; a condition's own adult targets are not used.
  if (child && own?.withheld) return { ...no(own.withheld), why: own.why };
  let kcal: [number, number];
  let proteinG: [number, number];
  let childWhy: string | undefined;
  if (own && !child) {
    kcal = own.kcal;
    proteinG = own.proteinG;
  } else {
    const ageBased = child ? childAgeBasedKcal(i.ageYears, i.sex, i.weightKg) : null;
    const t = woundNutritionTargets({
      ageYears: i.ageYears, weightKg: i.weightKg, largeOrDeepWound: spec.largeOrDeepWound?.(ctx) ?? false,
      ckdNonDialysis: i.kidney === 'ckd_3' || i.kidney === 'ckd_4_5',
      ...(i.kidney === 'ckd_4_5' ? { ckdStage4to5: true } : i.kidney === 'ckd_3' ? { ckdStage4to5: false } : {}),
      ...(child ? { childAgeBasedKcal: ageBased } : {}),
    });
    const e = t.energy.value, p = t.protein.value;
    if (!e || !p) return no('the targets could not be set.');
    kcal = [e.low, e.high];
    proteinG = [p.low, p.high];
    let capText = '';
    if (child) {
      // Owner 31 Dec 2026: a child's protein never exceeds the adult wound range for the same weight and wound.
      const adult = woundNutritionTargets({
        ageYears: ADULT_FROM_YEARS, weightKg: i.weightKg, largeOrDeepWound: spec.largeOrDeepWound?.(ctx) ?? false,
        ckdNonDialysis: i.kidney === 'ckd_3' || i.kidney === 'ckd_4_5',
        ...(i.kidney === 'ckd_4_5' ? { ckdStage4to5: true } : i.kidney === 'ckd_3' ? { ckdStage4to5: false } : {}),
      }).protein.value;
      if (adult) {
        const capped: [number, number] = [Math.min(p.low, adult.low), Math.min(p.high, adult.high)];
        if (capped[0] !== proteinG[0] || capped[1] !== proteinG[1]) capText = `, capped at the adult wound range ${adult.low}–${adult.high} g (owner-confirmed)`;
        proteinG = capped;
      }
    }
    if (child) childWhy = `Child, ${i.ageYears} years, ${i.weightKg} kg: age-based energy ${ageBased} kcal (${CHILD_BANDS_SOURCE}, by age and sex) plus 10–20% while the wound heals, and protein 1.5–2.5 g/kg (practice wound protocol)${capText}. ${CHILD_BANDS_NOTE}`;
  }
  const why = own && !child ? own.why : childWhy;
  if (own?.withheld) return { ...no(own.withheld, kcal, proteinG), why: own.why };
  if (i.parenteral) return { ...no(NO_ORAL_PLAN, kcal, proteinG), ...(why ? { why } : {}) };
  if (i.tubeUnrecorded) return { ...no('tube feeding is recorded: say which tube (NG wide or fine bore, or PEG) under "How the patient is fed".', kcal, proteinG), ...(why ? { why } : {}) };
  if (i.intake === 'nil' && !feeding) return { ...no(NO_ORAL_PLAN, kcal, proteinG), ...(why ? { why } : {}) };
  if (i.kidney == null) return no('record the kidney function first (protein is not raised in advanced kidney disease).', kcal, proteinG);
  if (i.kidney === 'ckd_4_5') return no('CKD stage 4–5 not on dialysis: protein is set with the renal team or dietitian, not raised.', kcal, proteinG);
  if (tubeFeedOf(feeding) === 'formula' && !feedProduct) {
    return { ...no("a commercial feed: enter the feed's energy and protein per mL from the label (under \"How the patient is fed\") to set the feed volumes.", kcal, proteinG), ...(why ? { why } : {}) };
  }
  return { allowed: true, withheld: null, kcal, proteinG, ...base, ...(why ? { why } : {}) };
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
  const tube = tubeFeedOf(m.feeding);
  items.push(m.allowed
    ? (tube
      ? L(`7-day tube feeding plan (in this care plan): ${tube === 'formula' ? 'commercial feed volumes' : 'blended home food'} by ${m.feeding!.route === 'peg' ? 'PEG' : 'NG'} tube, 6 feeds a day`,
        'Tube feeding plan from the practice meal planner (feeding route), each day checked against the targets')
      : L(`7-day meal plan from local foods (in this care plan)${m.diabetes ? ', planned for diabetes: regular meals, starchy foods in measured portions, no sugary drinks' : ''}${m.ckd ? '; kidney disease: potassium and salt checked with the dietitian' : ''}`,
        'Meal plan from the practice meal planner, each day checked against the targets'))
    : L(m.withheld === NO_ORAL_PLAN ? NO_ORAL_PLAN : `No 7-day meal plan yet: ${m.withheld}`, 'Meal plan withheld until it is safe to set'));
  return { general: [G('Nutrition', ...items)] };
}
