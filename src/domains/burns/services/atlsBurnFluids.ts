/**
 * Burn resuscitation fluid: the ONE implementation every screen, report and
 * service in the app uses (owner decision 2026-11-29: follow ATLS 10th exactly).
 *
 * ATLS 10th edition:
 *   - adults and children 14 years and over: 2 mL/kg/%TBSA
 *   - children under 14 years: 3 mL/kg/%TBSA
 *   - high-voltage electrical burns (any age): 4 mL/kg/%TBSA
 *   - over 24 h from the TIME OF THE BURN (not of arrival), half in the first
 *     8 h and half in the next 16 h
 *   - a starting estimate, titrated hourly to urine output: adult 0.5 mL/kg/h,
 *     child 1 mL/kg/h; electrical injury / myoglobinuria 1–1.5 mL/kg/h until
 *     the urine clears
 *   - small children (30 kg or less) ALSO receive maintenance fluid with
 *     dextrose (Holliday–Segar), shown separately and never folded into the
 *     resuscitation volume.
 *
 * "Child" for burn fluids is ATLS's: under 14 years. If the age is unknown but
 * the weight is known, 30 kg or less counts as a child. This is NOT the
 * clerking template's general under-18 rule (woundClinic adultFromYears).
 * Moved out of clinical/clerkingPlan/conditions/acute.ts, which re-exports it.
 */

/** Short label wherever a screen names the formula. */
export const ATLS_BURN_FLUID_NAME = 'ATLS (2/3 mL)';

/** ATLS: children under this age get 3 mL/kg/%TBSA. */
export const BURN_FLUID_CHILD_UNDER_YEARS = 14;
/** ATLS: small children at or under this weight also get maintenance fluid. */
export const BURN_FLUID_MAINTENANCE_MAX_KG = 30;
/** ATLS: high-voltage electrical burns, any age. */
export const BURN_FLUID_ELECTRICAL_ML_PER_KG = 4;

/** The rule in words, the same everywhere it is stated. */
export const ATLS_BURN_FLUID_RULE =
  'ATLS 10th: children under 14: 3 mL/kg/%TBSA; 14 and over: 2 mL/kg/%TBSA; maintenance added if ≤ 30 kg; high-voltage electrical 4 mL/kg/%TBSA. Over 24 h from the time of the burn — half in the first 8 h, half in the next 16 h; titrate hourly to urine output (adult 0.5 mL/kg/h, child 1 mL/kg/h; electrical injury with myoglobinuria 1–1.5 mL/kg/h until the urine clears).';

const known = (n: number | null | undefined): n is number => n != null && Number.isFinite(n) && n >= 0;

/**
 * Child for burn fluids (ATLS): under 14 years. Age unknown but weight known:
 * 30 kg or less. Neither known: adult.
 */
export const isBurnFluidChild = (ageYears: number | null | undefined, weightKg?: number | null): boolean =>
  known(ageYears) ? ageYears < BURN_FLUID_CHILD_UNDER_YEARS
    : known(weightKg) && weightKg > 0 ? weightKg <= BURN_FLUID_MAINTENANCE_MAX_KG : false;

/** Maintenance is added for a child (ATLS rate) who is 30 kg or less. */
export const needsBurnMaintenance = (isChild: boolean, weightKg: number): boolean =>
  isChild && weightKg > 0 && weightKg <= BURN_FLUID_MAINTENANCE_MAX_KG;

/** Holliday–Segar maintenance (mL/h): 4 / 2 / 1 mL/kg/h for the first 10 kg / next 10 kg / each kg above 20. */
export const maintenanceMlPerHour = (kg: number) => Math.round(kg <= 10 ? 4 * kg : kg <= 20 ? 40 + 2 * (kg - 10) : 60 + (kg - 20));

export const burnFluidMlPerKgPerPercent = (isChild: boolean, highVoltageElectrical = false) =>
  highVoltageElectrical ? BURN_FLUID_ELECTRICAL_ML_PER_KG : isChild ? 3 : 2;

/** Target urine output, mL/kg/h. */
export const burnUrineTargetMlPerKgPerHour = (isChild: boolean, electrical = false): { low: number; high: number } =>
  electrical ? { low: 1, high: 1.5 } : isChild ? { low: 1, high: 1 } : { low: 0.5, high: 0.5 };

/** Urine output target in words, e.g. "0.5 mL/kg/h (35 mL/h)". */
export function burnUrineTargetText(isChild: boolean, weightKg?: number | null, electrical = false): string {
  const t = burnUrineTargetMlPerKgPerHour(isChild, electrical);
  const perKg = t.low === t.high ? `${t.low}` : `${t.low}–${t.high}`;
  const abs = weightKg && weightKg > 0
    ? ` (${t.low === t.high ? Math.round(t.low * weightKg) : `${Math.round(t.low * weightKg)}–${Math.round(t.high * weightKg)}`} mL/h)`
    : '';
  return `${perKg} mL/kg/h${abs}${electrical ? ' until the urine clears' : ''}`;
}

/**
 * ATLS volumes. `rateNow` is the rate to run now, from the time of the burn:
 * before hour 8, whatever of the first half is still outstanding (first half
 * minus `givenMl`) over the hours left to hour 8; from hour 8 to 24 the
 * second-half rate; after 24 h null.
 */
export function burnResuscitation(weightKg: number, tbsa: number, isChild: boolean, hoursSinceBurn: number | null, givenMl: number | null, highVoltageElectrical = false) {
  const mlPerKg = burnFluidMlPerKgPerPercent(isChild, highVoltageElectrical);
  const total = Math.round(mlPerKg * weightKg * tbsa);
  const firstHalf = Math.round(total / 2);
  let rateNow: number | null = null;
  if (hoursSinceBurn != null && hoursSinceBurn < 8) rateNow = Math.max(0, Math.round((firstHalf - (givenMl ?? 0)) / (8 - hoursSinceBurn)));
  else if (hoursSinceBurn != null && hoursSinceBurn < 24) rateNow = Math.round(firstHalf / 16);
  return { mlPerKg, total, firstHalf, secondHalfRate: Math.round(firstHalf / 16), rateNow };
}

export interface AtlsBurnFluidPlan {
  isChild: boolean;
  electrical: boolean;
  mlPerKg: number;
  total24h: number;
  first8h: number;
  next16h: number;
  /** Rate if started at the time of the burn. */
  hourlyFirst8: number;
  hourlyNext16: number;
  /** Rate to run now from the time since the burn (see burnResuscitation). */
  rateNow: number | null;
  /** Children 30 kg or less: Holliday–Segar maintenance with dextrose, IN ADDITION to the above. */
  maintenanceMlPerHour: number | null;
  urineTarget: string;
}

/** The full plan the screens show; built on burnResuscitation. */
export function atlsBurnFluidPlan(input: { weightKg: number; tbsa: number; isChild: boolean; highVoltageElectrical?: boolean; hoursSinceBurn?: number | null; givenMl?: number | null }): AtlsBurnFluidPlan {
  const electrical = !!input.highVoltageElectrical;
  const r = burnResuscitation(input.weightKg, input.tbsa, input.isChild, input.hoursSinceBurn ?? null, input.givenMl ?? null, electrical);
  return {
    isChild: input.isChild,
    electrical,
    mlPerKg: r.mlPerKg,
    total24h: r.total,
    first8h: r.firstHalf,
    next16h: r.total - r.firstHalf,
    hourlyFirst8: Math.round(r.firstHalf / 8),
    hourlyNext16: r.secondHalfRate,
    rateNow: r.rateNow,
    maintenanceMlPerHour: needsBurnMaintenance(input.isChild, input.weightKg) ? maintenanceMlPerHour(input.weightKg) : null,
    urineTarget: burnUrineTargetText(input.isChild, input.weightKg, electrical),
  };
}
