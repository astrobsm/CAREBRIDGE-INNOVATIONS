/**
 * Burn resuscitation calculators for the Clinician Assistant bedside panels.
 *
 * WHY THIS IS SEPARATE FROM src/services/burnCareService.ts
 * AstroHEALTH already has a burnCareService, but its API diverged from the one
 * these panels were written against: it has no revised Baux, no Curreri
 * nutrition targets and no ABA disposition helper, and its fluid calculation
 * takes `hoursSinceBurn` rather than a burn timestamp. Both now get their
 * volumes from the one ATLS 10th module, burns/services/atlsBurnFluids. Rewiring the existing service
 * to match would change behaviour for the Burns domain that already depends on
 * it. These are pure functions with no persistence, so keeping a second, small,
 * self-contained copy here is the safer trade — the Burns module is untouched
 * and the assistant behaves exactly as specified.
 *
 * All functions are pure and unit-testable without a DB or a browser.
 */

import { curreriKcal } from '../../nutrition/engine/energy';
import { ACTIVE_NUTRITION_CONFIG } from '../../nutrition/engine/config';
import { ATLS_BURN_FLUID_NAME, atlsBurnFluidPlan, burnUrineTargetMlPerKgPerHour, burnUrineTargetText, isBurnFluidChild } from '../../burns/services/atlsBurnFluids';

export type BurnMechanism = 'flame' | 'scald' | 'contact' | 'electrical' | 'chemical' | 'radiation';

export interface ResuscitationPlan {
  protocol: 'atls';
  fluidType: 'lactated_ringers';
  /** ATLS 10th: 2 (adult) or 3 (child) mL/kg/%TBSA. */
  mlPerKg: number;
  /** Total crystalloid for the first 24 h from the time of injury (mL). */
  totalVolume24h: number;
  /** First half, due within 8 h of INJURY — not of arrival. */
  firstHalfVolume: number;
  /** Second half, spread over the following 16 h. */
  secondHalfVolume: number;
  /** Rate needed right now to stay on schedule (mL/h). */
  currentRate: number;
  /** Children only: Holliday–Segar maintenance with dextrose (mL/h), IN ADDITION to the resuscitation fluid. */
  maintenanceMlPerHour: number | null;
  resuscitationStartTime: Date;
  firstHalfEndTime: Date;
  resuscitationEndTime: Date;
  urineOutputTarget: { min: number; max: number };
  /** e.g. "0.5 mL/kg/h (35 mL/h)". */
  urineOutputTargetText: string;
  /** Safety notes on the plan (late presentation, rate capped, paediatrics). */
  notes: string[];
}

export interface NutritionTargets {
  caloriesPerDay: number;
  proteinPerDay: number;
  formula: string;
}

export type Disposition = 'ward' | 'icu' | 'burn_center' | 'outpatient';

const round = (n: number): number => Math.round(n);

export const burnCareService = {
  /**
   * Burn resuscitation fluid by ATLS 10th, from the shared module
   * (burns/services/atlsBurnFluids): children under 14: 3 mL/kg/%TBSA; 14 and over: 2 mL/kg/%TBSA; maintenance added if ≤ 30 kg; high-voltage electrical 4 mL/kg/%TBSA;
   * over 24 h, half in the first 8 h. Children 30 kg or less also get
   * Holliday–Segar maintenance with dextrose, returned separately.
   *
   * Anchored to the time of INJURY, not presentation. A patient arriving 5
   * hours after a burn has only 3 hours left to receive the first half, so the
   * current rate rises accordingly — that catch-up is the entire reason the
   * formula is specified from injury, and getting it wrong under-resuscitates
   * exactly the patients who present late.
   *
   * The catch-up is capped, though. Giving the whole remaining half in the
   * time left becomes a huge bolus near the 8-hour mark (7.9 h gave 80x the
   * scheduled rate), so the rate is held at twice the scheduled rate and the
   * plan says so; beyond 24 h the formula no longer applies at all.
   */
  calculateAtlsBurnFluids(
    weightKg: number,
    tbsa: number,
    timeOfBurn: Date,
    currentTime: Date = new Date(),
    ageYears?: number | null,
    highVoltageElectrical = false,
  ): ResuscitationPlan {
    const notes: string[] = [`${ATLS_BURN_FLUID_NAME} is a starting estimate — titrate hourly to urine output (ATLS 10th).`];
    const child = isBurnFluidChild(ageYears, weightKg);
    const atls = atlsBurnFluidPlan({ weightKg, tbsa, isChild: child, highVoltageElectrical });
    const totalVolume24h = atls.total24h;
    const firstHalfVolume = atls.first8h;
    const secondHalfVolume = atls.next16h;

    const burnTime = new Date(timeOfBurn);
    const firstHalfEndTime = new Date(burnTime.getTime() + 8 * 60 * 60 * 1000);
    const resuscitationEndTime = new Date(burnTime.getTime() + 24 * 60 * 60 * 1000);

    const hoursElapsed = (currentTime.getTime() - burnTime.getTime()) / (1000 * 60 * 60);

    const capAt = (rate: number, scheduled: number, phase: string): number => {
      if (rate <= scheduled * 2) return rate;
      notes.push(
        `Presented late in the ${phase}: catching up would need ${Math.round(rate)} mL/h. `
        + `Rate capped at 2× the scheduled ${Math.round(scheduled)} mL/h — titrate to urine output; senior review.`,
      );
      return scheduled * 2;
    };

    let currentRate = 0;
    if (hoursElapsed < 0) {
      notes.push('Burn time is in the future — check the time of injury.');
    } else if (hoursElapsed < 8) {
      currentRate = capAt(firstHalfVolume / (8 - hoursElapsed), firstHalfVolume / 8, 'first 8 hours');
    } else if (hoursElapsed < 24) {
      currentRate = capAt(secondHalfVolume / (24 - hoursElapsed), secondHalfVolume / 16, 'second 16 hours');
    } else {
      notes.push('More than 24 h since the burn — the ATLS formula no longer applies; give maintenance fluid guided by urine output and ongoing losses.');
    }

    if (atls.maintenanceMlPerHour != null) {
      notes.push(`Child 30 kg or less: give maintenance fluid with dextrose IN ADDITION to the resuscitation volume — ${atls.maintenanceMlPerHour} mL/h (Holliday–Segar); target urine output 1 mL/kg/h.`);
    }
    notes.push('Electrical injury with myoglobinuria: target urine output 1–1.5 mL/kg/h until the urine clears.');

    const uo = burnUrineTargetMlPerKgPerHour(child, highVoltageElectrical);
    return {
      protocol: 'atls',
      fluidType: 'lactated_ringers',
      mlPerKg: atls.mlPerKg,
      totalVolume24h,
      firstHalfVolume,
      secondHalfVolume,
      currentRate: round(currentRate),
      maintenanceMlPerHour: atls.maintenanceMlPerHour,
      resuscitationStartTime: burnTime,
      firstHalfEndTime,
      resuscitationEndTime,
      urineOutputTarget: { min: uo.low, max: uo.high },
      urineOutputTargetText: burnUrineTargetText(child, weightKg, highVoltageElectrical),
      notes,
    };
  },

  /** Baux score: age + %TBSA. */
  calculateBauxScore(age: number, tbsa: number): number {
    return age + tbsa;
  },

  /**
   * Revised Baux: age + %TBSA + 17 if inhalation injury.
   * A score approaching 100 indicates roughly 50% predicted mortality, which is
   * why the panel flags >= 100 in red.
   */
  calculateRevisedBauxScore(age: number, tbsa: number, inhalationInjury: boolean): number {
    return age + tbsa + (inhalationInjury ? 17 : 0);
  },

  /**
   * Curreri formula for burn hypermetabolism, from the nutrition engine
   * (TBSA capped at 50%; Curreri overestimates — prefer Toronto/calorimetry).
   */
  calculateNutritionTargets(weightKg: number, tbsa: number): NutritionTargets {
    const cap = ACTIVE_NUTRITION_CONFIG.energy.curreri.value.tbsaCapPercent;
    const usedTbsa = Math.min(tbsa, cap);
    const proteinGPerKg = ACTIVE_NUTRITION_CONFIG.protein.burnsAndLargeWounds.value.low; // range 1.5-2.0 g/kg/day
    return {
      caloriesPerDay: round(curreriKcal(weightKg, tbsa) ?? 0),
      proteinPerDay: Math.round(proteinGPerKg * weightKg * 10) / 10,
      formula: `Curreri: 25x${weightKg}kg + 40x${usedTbsa}%TBSA${tbsa > cap ? ` (TBSA capped at ${cap}%)` : ''}`,
    };
  },

  /** ABA burn centre referral criteria. */
  determineDisposition(
    tbsa: number,
    hasInhalationInjury: boolean,
    hasFullThickness: boolean,
    age: number,
    mechanism: BurnMechanism,
    hasCircumferentialBurn: boolean,
  ): { disposition: Disposition; reasons: string[] } {
    const reasons: string[] = [];
    let disposition: Disposition = 'outpatient';

    if (tbsa >= 10) {
      disposition = 'burn_center';
      reasons.push(`TBSA >=10% (${tbsa}%)`);
    }
    if (hasFullThickness && tbsa >= 5) {
      disposition = 'burn_center';
      reasons.push('Full-thickness burns >=5% TBSA');
    }
    // Inhalation injury outranks the others: it is an airway problem, and the
    // airway is lost long before the burn itself becomes the issue.
    if (hasInhalationInjury) {
      disposition = 'icu';
      reasons.push('Inhalation injury');
    }
    if (mechanism === 'electrical' || mechanism === 'chemical') {
      disposition = disposition === 'outpatient' ? 'burn_center' : disposition;
      reasons.push(`${mechanism.charAt(0).toUpperCase() + mechanism.slice(1)} burn mechanism`);
    }
    if (hasCircumferentialBurn) {
      disposition = disposition === 'outpatient' ? 'burn_center' : disposition;
      reasons.push('Circumferential burn - escharotomy may be needed');
    }
    if ((age < 2 || age > 60) && disposition === 'outpatient' && tbsa >= 5) {
      disposition = 'ward';
      reasons.push(`Age extremes (${age} years) with significant burn`);
    }

    if (disposition === 'outpatient' && tbsa < 5 && !hasFullThickness) {
      reasons.push('Minor burn - suitable for outpatient management');
    } else if (disposition === 'outpatient' && tbsa >= 5) {
      disposition = 'ward';
      reasons.push(`TBSA ${tbsa}% requires inpatient monitoring`);
    }

    return { disposition, reasons };
  },
};
