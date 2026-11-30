/**
 * The patient's daily fluid requirement, with its working shown. Pure.
 *
 *   Adults (16 y and over), NICE CG174 (IV fluids in adults, maintenance):
 *     25–30 mL/kg/day of water; 30 mL/kg/day is the target here.
 *     20–25 mL/kg/day (target 25) for the patients CG174 names: older (75 y
 *     and over), frail, heart failure, kidney impairment / dialysis, and
 *     malnourished or at risk of refeeding — the reason is always shown.
 *     Actual weight is used. CG174: "patients rarely need more than a total
 *     of 3 litres of fluid per day", so maintenance is capped at 3 L; with a
 *     BMI over 40 the figure on ideal body weight is shown too (CG174: adjust
 *     to ideal body weight in obesity).
 *   Children (under 16 y), NICE NG29 / Holliday–Segar: 100 mL/kg/day for the
 *     first 10 kg, 50 mL/kg/day for the next 10 kg, 20 mL/kg/day above 20 kg
 *     (the nutrition engine's hollidaySegarMl — one implementation). NG29:
 *     males rarely need more than 2.5 L/day and females 2 L/day: capped.
 *   Plus the previous chart day's measured ongoing abnormal losses (drains,
 *   NG aspirate, vomit, stool, wound / burn exudate) — never urine.
 *   Fever: guidance only — about 10–12% more per °C above 37 °C.
 *   Burns within 24 h of the burn: the ATLS resuscitation volume from the
 *     ONE burns implementation (burns/services/atlsBurnFluids), timed from
 *     the burn, instead of maintenance.
 *   A doctor's target or restriction replaces the calculated figure (which is
 *     still shown).
 *   No weight: nothing is calculated. Weight is never guessed.
 */
import { atlsBurnFluidPlan, isBurnFluidChild, burnUrineTargetMlPerKgPerHour, ATLS_BURN_FLUID_RULE, type AtlsBurnFluidPlan } from '../burns/services/atlsBurnFluids';
import { hollidaySegarMl } from '../nutrition/engine/woundTargets';
import { idealBodyWeight } from '../nutrition/engine/anthropometry';
import type { FluidBalanceEntry } from './types';
import { HOUR_MS } from './chart';

export const ADULT_FROM_YEARS = 16;
export const ADULT_ML_PER_KG = { low: 25, high: 30, target: 30 } as const;
export const ADULT_RESTRICTED_ML_PER_KG = { low: 20, high: 25, target: 25 } as const;
export const ADULT_MAX_MAINTENANCE_ML = 3000;
export const CHILD_MAX_ML = { male: 2500, female: 2000 } as const;
export const ELDERLY_FROM_YEARS = 75;
export const OBESE_BMI = 40;
export const FEVER_FROM_C = 37.5;
export const FEVER_PCT_PER_C = { low: 10, high: 12 } as const;
/** Urine output targets, mL/kg/h. */
export const URINE_TARGET = { adult: 0.5, child: 1, infant: 2 } as const;

export type RequirementGroup = 'adult' | 'child' | 'infant';
export type RequirementBasis = 'adult' | 'adult_restricted' | 'child' | 'burns' | 'doctor';

export interface BurnInput {
  tbsa: number;
  timeOfInjury: string | Date;
  electrical: boolean;
}

export interface RequirementInput {
  now: Date;
  ageYears?: number | null;
  ageMonths?: number | null;
  sex?: 'male' | 'female' | null;
  weightKg?: number | null;
  weightAt?: string | null;
  heightCm?: number | null;
  /** Comorbidities and chronic conditions, as text. */
  conditions?: string[];
  latestTempC?: number | null;
  tempAt?: string | null;
  /** Ongoing abnormal losses in the previous chart day (chart.previousDayLossesMl). */
  previousDayLossesMl?: number;
  burn?: BurnInput | null;
  /** The doctor's current target row (chart.currentTarget). */
  override?: FluidBalanceEntry | null;
}

export interface BurnRequirement {
  plan: AtlsBurnFluidPlan;
  burnAt: Date;
  hoursSinceBurn: number;
  /** End of the first 24 h. */
  endsAt: Date;
  /** Including children's maintenance. */
  total24hMl: number;
  /** What should have gone in from the burn to `now`. */
  expectedByNowMl: number;
}

export interface FluidRequirement {
  status: 'ok' | 'no_weight';
  basis: RequirementBasis | null;
  group: RequirementGroup | null;
  /** What intake is compared with (mL/day; for burns, the first 24 h). */
  targetMlPerDay: number | null;
  range: { low: number; high: number } | null;
  maintenanceMlPerDay: number | null;
  lossesMl: number;
  /** The calculation, line by line. */
  working: string[];
  /** Cautions and guidance that travel with the figure. */
  notes: string[];
  restrictionReasons: string[];
  urineTargetMlPerKgPerHour: number;
  burn?: BurnRequirement;
  doctor?: { kind: 'target' | 'restriction'; mlPerDay: number; reason?: string; by?: string; at: string };
  /** When a doctor's figure applies: what the calculation gave. */
  calculatedMlPerDay?: number | null;
  message?: string;
}

const round10 = (n: number) => Math.round(n / 10) * 10;
const fmt = (n: number) => Math.round(n).toLocaleString('en-GB');

const RESTRICT_RULES: { re: RegExp; reason: string }[] = [
  { re: /heart failure|cardiac failure|\bccf\b|\bchf\b|congestive|\bhfref\b|\bhfpef\b|cardiomyopathy/i, reason: 'heart failure' },
  { re: /dialysis|haemodialysis|hemodialysis/i, reason: 'on dialysis' },
  { re: /chronic kidney|\bckd\b|renal failure|renal insufficiency|renal impairment|kidney failure|\besrd\b|end[- ]stage renal|kidney disease/i, reason: 'kidney disease' },
  { re: /malnutrition|malnourish|refeeding|cachexi|marasmus|kwashiorkor/i, reason: 'malnourished / refeeding risk' },
  { re: /frail/i, reason: 'frailty' },
];

/** Why the lower adult range applies (NICE CG174), from age and conditions. */
export function restrictionReasons(ageYears: number | null | undefined, conditions: string[] = []): string[] {
  const out: string[] = [];
  if (ageYears != null && ageYears >= ELDERLY_FROM_YEARS) out.push(`age ${ageYears} (75 or over)`);
  const text = conditions.join(' ; ');
  for (const r of RESTRICT_RULES) if (r.re.test(text) && !out.includes(r.reason)) out.push(r.reason);
  return out;
}

export function groupOf(ageYears: number | null | undefined, ageMonths?: number | null): RequirementGroup | null {
  if (ageYears == null || !Number.isFinite(ageYears)) return null;
  if (ageYears < 1 || (ageMonths != null && ageMonths < 12)) return 'infant';
  return ageYears < ADULT_FROM_YEARS ? 'child' : 'adult';
}

/** ATLS volume expected from the burn to `hours` after it: half over 8 h, half over the next 16 h, plus children's maintenance. */
export function burnExpectedMl(plan: AtlsBurnFluidPlan, hours: number): number {
  const h = Math.max(0, Math.min(24, hours));
  const resus = plan.first8h * Math.min(h, 8) / 8 + plan.next16h * Math.max(0, h - 8) / 16;
  return resus + (plan.maintenanceMlPerHour ?? 0) * h;
}

export function fluidRequirement(i: RequirementInput): FluidRequirement {
  const w = typeof i.weightKg === 'number' && i.weightKg > 0 ? i.weightKg : null;
  const group = groupOf(i.ageYears, i.ageMonths);
  const working: string[] = [];
  const notes: string[] = [];
  const losses = Math.max(0, Math.round(i.previousDayLossesMl ?? 0));
  const burnAt = i.burn ? new Date(i.burn.timeOfInjury) : null;
  const hoursSinceBurn = burnAt && !Number.isNaN(burnAt.getTime()) ? (i.now.getTime() - burnAt.getTime()) / HOUR_MS : null;
  const inBurnWindow = !!i.burn && i.burn.tbsa > 0 && hoursSinceBurn != null && hoursSinceBurn >= 0 && hoursSinceBurn < 24;
  const burnChild = isBurnFluidChild(i.ageYears ?? null, w);

  const urineTarget = inBurnWindow
    ? burnUrineTargetMlPerKgPerHour(burnChild, i.burn!.electrical).low
    : group === 'infant' ? URINE_TARGET.infant : group === 'child' ? URINE_TARGET.child : URINE_TARGET.adult;

  const restrictions = group === 'adult' || group === null ? restrictionReasons(i.ageYears, i.conditions) : [];
  const base: FluidRequirement = {
    status: 'ok', basis: null, group, targetMlPerDay: null, range: null, maintenanceMlPerDay: null,
    lossesMl: losses, working, notes, restrictionReasons: restrictions, urineTargetMlPerKgPerHour: urineTarget,
  };

  if (group === null) notes.push('Age not recorded: adult figures are used. Record the date of birth — a child needs a different calculation.');

  // ── The calculated figure ────────────────────────────────────────────────
  let calculated: number | null = null;
  if (w === null) {
    base.status = 'no_weight';
    base.message = 'Record a weight to calculate the requirement.';
  } else if (inBurnWindow) {
    const plan = atlsBurnFluidPlan({ weightKg: w, tbsa: i.burn!.tbsa, isChild: burnChild, highVoltageElectrical: i.burn!.electrical, hoursSinceBurn });
    const total = plan.total24h + (plan.maintenanceMlPerHour ?? 0) * 24;
    base.basis = 'burns';
    base.burn = {
      plan, burnAt: burnAt!, hoursSinceBurn: hoursSinceBurn!, endsAt: new Date(burnAt!.getTime() + 24 * HOUR_MS),
      total24hMl: total, expectedByNowMl: Math.round(burnExpectedMl(plan, hoursSinceBurn!)),
    };
    working.push(`Burns, first 24 h from the burn (${hoursSinceBurn!.toFixed(1)} h ago): ATLS ${plan.mlPerKg} mL × ${w} kg × ${i.burn!.tbsa}% TBSA = ${fmt(plan.total24h)} mL`);
    working.push(`Half (${fmt(plan.first8h)} mL) in the first 8 h from the burn, half (${fmt(plan.next16h)} mL) over the next 16 h`);
    if (plan.maintenanceMlPerHour != null) working.push(`+ maintenance for a child of 30 kg or less: ${plan.maintenanceMlPerHour} mL/h × 24 h = ${fmt(plan.maintenanceMlPerHour * 24)} mL (Holliday–Segar, with dextrose)`);
    working.push(`= ${fmt(total)} mL in the first 24 h`);
    notes.push(ATLS_BURN_FLUID_RULE);
    notes.push(`Titrate to urine output: ${plan.urineTarget}. Use the Burns module for the hour-by-hour rate.`);
    calculated = total;
    base.range = { low: total, high: total };
  } else {
    if (i.burn && hoursSinceBurn != null && hoursSinceBurn >= 24 && hoursSinceBurn < 72) {
      notes.push('Burn more than 24 h ago: maintenance plus losses are shown. Burn exudate is counted as a loss when recorded; see the Burns module for ongoing resuscitation.');
    }
    if (group === 'child' || group === 'infant') {
      const hs = hollidaySegarMl(w);
      const capMl = i.sex === 'male' ? CHILD_MAX_ML.male : CHILD_MAX_ML.female;
      const maint = Math.min(hs, capMl);
      base.basis = 'child';
      const parts = [`100 mL/kg × ${Math.min(w, 10)} kg`];
      if (w > 10) parts.push(`50 mL/kg × ${Math.min(w - 10, 10)} kg`);
      if (w > 20) parts.push(`20 mL/kg × ${Math.round((w - 20) * 10) / 10} kg`);
      working.push(`Child (Holliday–Segar, NICE NG29): ${parts.join(' + ')} = ${fmt(hs)} mL/day`);
      if (hs > capMl) working.push(`capped at ${fmt(capMl)} mL/day (NICE NG29: ${i.sex === 'male' ? 'males rarely need more than 2.5 L' : i.sex === 'female' ? 'females rarely need more than 2 L' : 'sex not recorded, the lower 2 L cap used'})`);
      if (i.ageMonths != null && i.ageMonths < 1) notes.push('Newborn (under 1 month): Holliday–Segar does not apply in the first weeks of life. Use the neonatal fluid guideline (NICE NG29 term neonates).');
      base.maintenanceMlPerDay = maint;
      base.range = { low: maint, high: maint };
    } else {
      const r = restrictions.length ? ADULT_RESTRICTED_ML_PER_KG : ADULT_ML_PER_KG;
      base.basis = restrictions.length ? 'adult_restricted' : 'adult';
      const raw = r.target * w;
      const maint = Math.min(raw, ADULT_MAX_MAINTENANCE_ML);
      working.push(`Adult maintenance (NICE CG174): ${r.target} mL/kg/day × ${w} kg = ${fmt(raw)} mL/day (range ${r.low}–${r.high} mL/kg/day: ${fmt(Math.min(r.low * w, ADULT_MAX_MAINTENANCE_ML))}–${fmt(Math.min(r.high * w, ADULT_MAX_MAINTENANCE_ML))} mL)`);
      if (restrictions.length) working.push(`Lower range because of: ${restrictions.join(', ')} (CG174: consider 20–25 mL/kg/day for older or frail patients, heart failure, kidney impairment, malnourished / refeeding risk)`);
      if (raw > ADULT_MAX_MAINTENANCE_ML) working.push(`capped at ${fmt(ADULT_MAX_MAINTENANCE_ML)} mL/day (CG174: patients rarely need more than 3 litres a day)`);
      if (restrictions.includes('on dialysis')) notes.push('On dialysis: the renal team usually sets a tighter limit (often about 500 mL plus the previous day\'s urine output). A doctor can set it as a restriction.');
      const h = typeof i.heightCm === 'number' && i.heightCm > 0 ? i.heightCm : null;
      if (h) {
        const bmi = w / ((h / 100) ** 2);
        if (bmi > OBESE_BMI) {
          const ibw = i.sex ? idealBodyWeight(h, i.sex).value : null;
          notes.push(`BMI ${bmi.toFixed(1)} (over 40): CG174 advises adjusting to ideal body weight${typeof ibw === 'number' ? ` — ${ibw.toFixed(1)} kg gives ${fmt(Math.min(r.target * ibw, ADULT_MAX_MAINTENANCE_ML))} mL/day` : ' (record the sex to calculate it)'}. A doctor can set that as the target.`);
        }
      } else if (w > 100) {
        notes.push('Weight over 100 kg and no height recorded: the BMI cannot be checked. In obesity CG174 advises ideal body weight.');
      }
      base.maintenanceMlPerDay = maint;
      base.range = { low: Math.min(r.low * w, ADULT_MAX_MAINTENANCE_ML), high: Math.min(r.high * w, ADULT_MAX_MAINTENANCE_ML) };
    }
    const maint = base.maintenanceMlPerDay!;
    if (losses > 0) working.push(`+ ${fmt(losses)} mL ongoing losses measured in the previous chart day (drains, NG aspirate, vomit, stool, exudate; not urine) — replace like for like`);
    calculated = round10(maint + losses);
    working.push(`= ${fmt(calculated)} mL/day`);
    if (base.range) base.range = { low: round10(base.range.low + losses), high: round10(base.range.high + losses) };
  }

  // Fever: guidance only.
  if (typeof i.latestTempC === 'number' && i.latestTempC >= FEVER_FROM_C && base.maintenanceMlPerDay) {
    const over = i.latestTempC - 37;
    const lo = round10(base.maintenanceMlPerDay * over * FEVER_PCT_PER_C.low / 100);
    const hi = round10(base.maintenanceMlPerDay * over * FEVER_PCT_PER_C.high / 100);
    notes.push(`Temperature ${i.latestTempC.toFixed(1)} °C: insensible losses rise — about 10–12% more per °C above 37 °C (here about ${fmt(lo)}–${fmt(hi)} mL/day). Guidance only; not added to the target.`);
  }

  // ── The doctor's figure replaces the calculated one ──────────────────────
  const o = i.override;
  if (o && o.targetKind !== 'cleared' && Number(o.targetMlPerDay) > 0) {
    const kind = o.targetKind === 'restriction' ? 'restriction' : 'target';
    const ml = Number(o.targetMlPerDay);
    return {
      ...base, status: 'ok', basis: 'doctor', targetMlPerDay: ml, range: { low: ml, high: ml }, calculatedMlPerDay: calculated,
      doctor: { kind, mlPerDay: ml, reason: o.note, by: o.recordedByName, at: o.at },
      working: [`${kind === 'restriction' ? 'Fluid restriction' : 'Daily target'} set by ${o.recordedByName || 'a doctor'}: ${fmt(ml)} mL/day${o.note ? ` — ${o.note}` : ''}`,
        ...(calculated != null ? [`(the calculation gives ${fmt(calculated)} mL/day)`] : [])],
      message: undefined,
    };
  }

  return { ...base, targetMlPerDay: calculated };
}
