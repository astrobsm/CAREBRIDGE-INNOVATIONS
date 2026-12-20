/**
 * Owner sign-off, 20 Dec 2026: the meal-planner condition rules, approved as
 * built. Any change to this content needs a new owner sign-off, then a new pin.
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'crypto';
import * as D from '../data/cancerDiet';
import { NUTRITION_CONFIG_V2_2 } from '../engine/config';
import { automaticStress } from '../mealPlan/conditions';

const sha = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const S = NUTRITION_CONFIG_V2_2.energy.stressFactors as Record<string, { factor: number }>;

describe('meal planner: owner sign-off 20 Dec 2026', () => {
  it('the cancer food rules are confirmed and pinned', () => {
    expect(D.OWNER_CONFIRMED).toBe(true);
    const content = [D.CANCER_ALWAYS_AVOID, D.CANCER_FOOD_SAFETY_AVOID, D.CANCER_ADVICE, D.CANCER_FOOD_SAFETY_ADVICE];
    expect(sha(content)).toBe('4fbc357ed2d3f4782e1488398654d68468d1485f4ef7ca08df76151ae624392b');
  });

  it('the approved values: cancer 1.1 / 1.2 / 1.3, sepsis 1.6 automatic, liver protein 1.2-1.5 g/kg', () => {
    expect([S.cancer_stable.factor, S.cancer_treatment.factor, S.cancer_cachexia.factor]).toEqual([1.1, 1.2, 1.3]);
    expect(S.major_sepsis.factor).toBe(1.6);
    expect(automaticStress({ on: { sepsis: true }, mobility: 'out_of_bed', stressOverride: null }).key).toBe('major_sepsis');
    expect(NUTRITION_CONFIG_V2_2.protein.liverDisease?.value).toEqual({ low: 1.2, high: 1.5 });
  });
});
