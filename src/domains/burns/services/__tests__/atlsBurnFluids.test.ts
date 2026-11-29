import { describe, it, expect } from 'vitest';
import {
  ATLS_BURN_FLUID_RULE, atlsBurnFluidPlan, burnResuscitation, isBurnFluidChild, maintenanceMlPerHour,
} from '../atlsBurnFluids';
import { burnResuscitation as clerkingBurnResuscitation } from '../../../clinical/clerkingPlan/conditions/acute';
import { calculateBurnFluids } from '../../../calculators/engine/calculationEngine';
import { computeBurns, EMPTY_BODY_PARTS } from '../../../calculators/engine/hub/burns';
import { calculateFluidResuscitation } from '../burnScoringService';
import { burnCareService } from '../../../clinician-assistant/services/burnCalculators';
import { burnCareService as legacyBurnCareService } from '../../../../services/burnCareService';
import { calculateAtlsBurnFluid } from '../../../../services/emergencyCDSService';

/** Owner decision 2026-11-29: one ATLS 10th burn-fluid rule everywhere. */
describe('ATLS 10th burn fluids (shared module)', () => {
  const plan = (weightKg: number, tbsa: number, ageYears: number | null, highVoltageElectrical = false) =>
    atlsBurnFluidPlan({ weightKg, tbsa, isChild: isBurnFluidChild(ageYears, weightKg), highVoltageElectrical });

  it('70 kg adult, 20% TBSA: 2800 mL / 24 h, 1400 mL in the first 8 h from the burn', () => {
    expect(plan(70, 20, 40)).toMatchObject({ mlPerKg: 2, total24h: 2800, first8h: 1400, next16h: 1400, hourlyFirst8: 175, maintenanceMlPerHour: null });
  });

  it('10-year-old 20 kg child, 15% TBSA: 900 mL / 24 h plus maintenance 60 mL/h, shown separately', () => {
    expect(plan(20, 15, 10)).toMatchObject({ mlPerKg: 3, total24h: 900, first8h: 450, next16h: 450, maintenanceMlPerHour: 60 });
    expect(maintenanceMlPerHour(20)).toBe(60);
  });

  it('15-year-old 50 kg, 20% TBSA: adult rate (14 and over), 2000 mL, no maintenance', () => {
    expect(plan(50, 20, 15)).toMatchObject({ mlPerKg: 2, total24h: 2000, maintenanceMlPerHour: null });
  });

  it('12 kg toddler, 20% TBSA: 3 mL/kg/%TBSA = 720 mL plus maintenance 44 mL/h', () => {
    expect(plan(12, 20, 2)).toMatchObject({ mlPerKg: 3, total24h: 720, first8h: 360, maintenanceMlPerHour: 44 });
  });

  it('a child under 14 over 30 kg gets the child rate but no maintenance', () => {
    expect(plan(40, 20, 12)).toMatchObject({ mlPerKg: 3, total24h: 2400, maintenanceMlPerHour: null });
  });

  it('high-voltage electrical 70 kg, 10% TBSA: 4 mL/kg/%TBSA = 2800 mL, urine target 1–1.5 mL/kg/h', () => {
    const p = plan(70, 10, 40, true);
    expect(p).toMatchObject({ mlPerKg: 4, total24h: 2800, first8h: 1400 });
    expect(p.urineTarget).toBe('1–1.5 mL/kg/h (70–105 mL/h) until the urine clears');
    const s = calculateFluidResuscitation(70, 10, new Date(0), false, new Date(0), true);
    expect(s.totalFluid24h).toBe(2800);
    expect(s.urineOutputTarget).toBe(1);
  });

  it('3 h after the burn, the outstanding first-half volume runs over the remaining 5 h', () => {
    expect(burnResuscitation(70, 20, false, 3, null).rateNow).toBe(280); // 1400 / 5
    expect(burnResuscitation(70, 20, false, 3, 400).rateNow).toBe(200); // (1400 - 400) / 5
    const hub = computeBurns({ weight: '70', age: '40', isChild: false, timeSinceBurn: '3', bodyParts: { ...EMPTY_BODY_PARTS, chestAbdomen: 18, genitalia: 1, leftArm: 1 }, burnDepth: 'partial', inhalationInjury: false, gender: 'male' });
    if ('errors' in hub) throw new Error(hub.errors.join());
    expect(hub.result.parklandFluid?.totalFluid24h).toBe(2800);
    expect(hub.extras.fluidTimingNote).toMatch(/1400 mL/);
    expect(hub.extras.fluidTimingNote).toMatch(/remaining 5 h \(about 280 mL\/h\)/);
  });

  it('child is ATLS: under 14 years; age unknown, 30 kg or less', () => {
    expect(isBurnFluidChild(13)).toBe(true);
    expect(isBurnFluidChild(14)).toBe(false);
    expect(isBurnFluidChild(null, 25)).toBe(true);
    expect(isBurnFluidChild(null, 31)).toBe(false);
    expect(isBurnFluidChild(null)).toBe(false);
    expect(plan(25, 10, null)).toMatchObject({ mlPerKg: 3, maintenanceMlPerHour: 65 });
    expect(ATLS_BURN_FLUID_RULE).toMatch(/children under 14: 3 mL\/kg\/%TBSA; 14 and over: 2 mL\/kg\/%TBSA; maintenance added if ≤ 30 kg/);
  });

  it('every caller gives the same volumes', () => {
    expect(clerkingBurnResuscitation).toBe(burnResuscitation);
    const now = new Date(0);
    for (const [w, t, age] of [[70, 20, 40], [20, 15, 10], [50, 20, 15]] as const) {
      const child = isBurnFluidChild(age, w);
      const expected = atlsBurnFluidPlan({ weightKg: w, tbsa: t, isChild: child }).total24h;
      expect(calculateBurnFluids(w, t, child)!.totalFluid24h).toBe(expected);
      expect(calculateFluidResuscitation(w, t, now, child, now).totalFluid24h).toBe(expected);
      expect(burnCareService.calculateAtlsBurnFluids(w, t, now, now, age).totalVolume24h).toBe(expected);
      expect(legacyBurnCareService.calculateAtlsBurnFluids(w, t, 0, child).totalVolume24h).toBe(expected);
      expect(calculateAtlsBurnFluid(w, t, child).total24h).toBe(expected);
    }
    expect(calculateFluidResuscitation(20, 15, now, true, now).maintenanceRate).toBe(60);
    expect(calculateFluidResuscitation(20, 15, now, true, now).urineOutputTarget).toBe(1);
    expect(calculateFluidResuscitation(70, 20, now, false, now).urineOutputTarget).toBe(0.5);
  });
});
