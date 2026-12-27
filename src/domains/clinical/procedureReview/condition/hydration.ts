/**
 * The hydration plan for condition reviews (owner-confirmed 27 Dec 2026),
 * from the practice's one fluid engine (domains/fluids/requirement.ts:
 * NICE CG174 for adults, 30 mL/kg/day, 25 mL/kg/day for heart failure,
 * kidney disease, dialysis, frailty, malnutrition or age 75 and over, a 3 L
 * cap; Holliday–Segar for children). No second calculation here.
 *
 *   - no weight: no figure — the plan asks for a weight;
 *   - a doctor's fluid limit replaces the calculated figure;
 *   - nil by mouth: the figure is given by drip (maintenance fluids per
 *     NICE CG174), reviewed daily;
 *   - heavy exudate: wound losses are measured (weighed dressings) and
 *     replaced like for like — no guessed number is added;
 *   - fever: the engine's note (insensible losses rise), not added.
 */
import { fluidRequirement, type FluidRequirement } from '../../../fluids/requirement';
import type { PlanContext, PlanContribution, RuleLine } from '../types';
import { G, L } from '../ruleKit';
import type { ConditionInputs } from './inputs';
import type { ConditionSpec } from './types';

const CUP_ML = 250;

/** The record and answers as the fluid engine's condition text. */
export function fluidConditions(ctx: PlanContext, i: ConditionInputs): string[] {
  const out = [...ctx.patient.comorbidities];
  if (i.kidney === 'dialysis') out.push('dialysis');
  else if (i.kidney === 'ckd_3' || i.kidney === 'ckd_4_5') out.push('chronic kidney disease');
  if (i.heartFailure) out.push('heart failure');
  return out;
}

/** The fluid engine's answer for this review (null target when no weight). */
export function conditionFluidRequirement(ctx: PlanContext, i: ConditionInputs, now = new Date()): FluidRequirement {
  return fluidRequirement({
    now, ageYears: i.ageYears, ageMonths: ctx.patient.ageMonths ?? null, sex: i.sex,
    weightKg: i.weightKg, heightCm: i.heightCm, conditions: fluidConditions(ctx, i), latestTempC: i.tempC,
  });
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-GB');

export function conditionHydration(ctx: PlanContext, i: ConditionInputs, spec: ConditionSpec): PlanContribution {
  const own = spec.hydrationOverride?.(ctx, i) ?? null;
  if (own) return { general: [G('Hydration', ...own)] };
  const items: RuleLine[] = [];
  const req = conditionFluidRequirement(ctx, i);
  const heavy = spec.heavyExudate?.(ctx) ?? false;
  if (i.fluidLimitMl != null) {
    items.push(L(`Fluid limit ${fmt(i.fluidLimitMl)} mL a day (about ${Math.round(i.fluidLimitMl / CUP_ML)} cups of 250 mL), as set by the doctor; chart intake and output`,
      `Doctor's fluid limit recorded in this review${req.targetMlPerDay ? ` (the calculation gave ${fmt(req.targetMlPerDay)} mL)` : ''}`, 'urgent'));
  } else if (req.targetMlPerDay == null) {
    items.push(L('Weigh the patient to set the daily fluid target', req.message ?? 'No weight recorded: the fluid target needs a weight (NICE CG174)', 'urgent'));
  } else {
    const t = req.targetMlPerDay;
    const why = `${req.working.join('; ')}${req.restrictionReasons.length ? ` — lower range for ${req.restrictionReasons.join(', ')}` : ''}`;
    if (i.intake === 'nil') {
      items.push(L(`Nil by mouth: maintenance fluids by drip, ${fmt(t)} mL a day (about ${Math.round(t / 24)} mL an hour) with potassium, glucose and sodium per NICE CG174; review the fluids, weight and electrolytes every day`, why, 'urgent'));
    } else {
      items.push(L(`Drink about ${fmt(t)} mL a day (about ${Math.round(t / CUP_ML)} cups of 250 mL), spread from waking to evening${i.intake === 'reduced' ? '; prompt and help with drinks, and chart them' : ''}`, why));
    }
    items.push(L(`Urine output at least ${req.urineTargetMlPerKgPerHour} mL/kg/hour${i.weightKg ? ` (about ${Math.round(req.urineTargetMlPerKgPerHour * i.weightKg)} mL an hour)` : ''}; pale straw-coloured urine at home`, 'Adequate hydration (NICE CG174)'));
  }
  if (heavy) {
    items.push(L('Heavy exudate: weigh soiled dressings (1 g is about 1 mL) or count pads, record wound losses on the fluid chart and replace them like for like', 'Heavy wound exudate is a fluid and protein loss — measured, not guessed'));
  }
  if (req.restrictionReasons.length && i.fluidLimitMl == null && req.targetMlPerDay != null) {
    items.push(L('Daily weight; watch for breathlessness and ankle swelling', `Lower fluid range: ${req.restrictionReasons.join(', ')}`));
  }
  for (const n of req.notes) if (/Temperature|dialysis|BMI|Weight over|Age not recorded/.test(n)) items.push(L(n, 'Fluid engine note'));
  return { general: [G('Hydration', ...items)] };
}
