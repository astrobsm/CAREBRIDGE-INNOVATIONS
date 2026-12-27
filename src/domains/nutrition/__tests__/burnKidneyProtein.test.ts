/**
 * Burn + CKD stage 4–5 not on dialysis (DRAFT, 27 Dec 2026): protein
 * 1.0–1.3 g/kg/day, not the burn range and not the kidney restriction.
 * Fictional patient: 70 kg adult, 30% TBSA flame burn, eGFR 20.
 */
import { describe, it, expect } from 'vitest';
import { estimateProtein } from '../engine';
import { woundNutritionTargets } from '../engine/woundTargets';
import { buildPlanTargets } from '../planner/targets';
import {
  BURN_CKD_PROTEIN_CONFIRMED, BURN_CKD_REFERENCE, BURN_CKD_WARNING, CKD_STAGE_3_WARNING, CKD_STAGE_UNKNOWN_WARNING,
} from '../engine/burnKidneyProtein';

const patient = { ageYears: 45, sex: 'female' as const, weightKg: 70, heightCm: 165 };
const burns = { tbsaPercent: 30, postBurnDay: 2 };

describe('burn with CKD stage 4–5 not on dialysis', () => {
  it('is DRAFT until the owner signs it off', () => {
    expect(BURN_CKD_PROTEIN_CONFIRMED).toBe(false);
    expect(BURN_CKD_WARNING).toMatch(/\(DRAFT\)$/);
  });

  it('ward: 1.0–1.3 g/kg → 70–91 g, with the renal-team warning (was 105–140 g)', () => {
    const before = estimateProtein({ patient, context: { setting: 'ward', burns, ckdNonDialysis: true } });
    expect(before[0].id).toBe('burns_wounds');
    expect(before[0].value).toEqual({ low: 105, high: 140 });
    const [p] = estimateProtein({ patient, context: { setting: 'ward', burns, ckdNonDialysis: true, ckdStage4to5: true } });
    expect(p.id).toBe('burns_ckd');
    expect(p.value).toEqual({ low: 70, high: 91 });
    expect(p.warnings).toContain(BURN_CKD_WARNING);
    expect(p.sources.join(' ')).toMatch(/KDOQI/);
    expect(p.sources.join(' ')).not.toMatch(/Unknown source/);
    expect(BURN_CKD_REFERENCE).toMatch(/hospitalized patients with acute or chronic kidney disease/);
  });

  it('ICU: the same single range replaces "≥ 1.3 g/kg" and the burn range', () => {
    const ests = estimateProtein({ patient, context: { setting: 'icu', burns, ckdNonDialysis: true, ckdStage4to5: true } });
    expect(ests).toHaveLength(1);
    expect(ests[0].value).toEqual({ low: 70, high: 91 });
  });

  it('stage 3 or unknown stage keeps the burn range, with a warning', () => {
    const s3 = estimateProtein({ patient, context: { setting: 'ward', burns, ckdNonDialysis: true, ckdStage4to5: false } })[0];
    expect(s3.value).toEqual({ low: 105, high: 140 });
    expect(s3.warnings).toContain(CKD_STAGE_3_WARNING);
    const unknown = estimateProtein({ patient, context: { setting: 'ward', burns, ckdNonDialysis: true } })[0];
    expect(unknown.warnings).toContain(CKD_STAGE_UNKNOWN_WARNING);
  });

  it('a burn without kidney disease is unchanged', () => {
    const [p] = estimateProtein({ patient, context: { setting: 'ward', burns } });
    expect(p.value).toEqual({ low: 105, high: 140 });
    expect(p.warnings.join(' ')).not.toMatch(/kidney/i);
  });

  it('meal planner: protein 70–91 g with 91 as a ceiling (was at least 140 g)', () => {
    const before = buildPlanTargets({ patient, context: { setting: 'ward', burns, ckdNonDialysis: true } });
    const after = buildPlanTargets({ patient, context: { setting: 'ward', burns, ckdNonDialysis: true, ckdStage4to5: true } });
    if (before.status !== 'ok' || after.status !== 'ok') throw new Error(`targets: ${before.status} / ${after.status}`);
    expect(before.targets.protein).toEqual({ min: 140 });
    expect(after.targets.protein).toEqual({ min: 70, max: 91 });
    expect(after.warnings).toContain(BURN_CKD_WARNING);
  });

  it('wound-clinic targets for a major burn follow the same rule', () => {
    const t = woundNutritionTargets({ ageYears: 45, weightKg: 70, majorBurn: true, ckdNonDialysis: true, ckdStage4to5: true });
    expect(t.protein.value).toEqual({ low: 70, high: 91 });
    expect(t.protein.warnings).toContain(BURN_CKD_WARNING);
    const s3 = woundNutritionTargets({ ageYears: 45, weightKg: 70, majorBurn: true, ckdNonDialysis: true, ckdStage4to5: false });
    expect(s3.protein.warnings).toContain(CKD_STAGE_3_WARNING);
    const none = woundNutritionTargets({ ageYears: 45, weightKg: 70, majorBurn: true });
    expect(none.protein.warnings).toEqual([]);
  });
});
