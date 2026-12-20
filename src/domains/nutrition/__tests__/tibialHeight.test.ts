/**
 * Config v2: height from medial tibial length (Salawu et al., Cureus
 * 2025;17(11):e96603, Table 7), the height preference order, BMI only with a
 * recorded weight, and v1 left exactly as it was.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  assessNutrition, heightFromTibialLength, resolveHeight, screenMust, auditConfig,
  ACTIVE_NUTRITION_CONFIG, NUTRITION_CONFIG_V1,
} from '../engine';
import { NUTRITION_CONFIG_V2, NUTRITION_CONFIG_V2_1, NUTRITION_CONFIG_V2_2, NUTRITION_CONFIGS } from '../engine/config';

describe('height from medial tibial length (config v2)', () => {
  // MT 35 cm, hand-calculated:
  //   men    112.81 + 1.543 × 35 = 166.815 → 166.8 cm (SEE 5.9)
  //   women  116.97 + 1.203 × 35 = 159.075 → 159.1 cm (SEE 16.0)
  //   either 102.29 + 1.689 × 35 = 161.405 → 161.4 cm (SEE 12.8)
  it.each([
    ['male', 166.8, 5.9],
    ['female', 159.1, 16.0],
    [null, 161.4, 12.8],
  ] as const)('sex %s: %s cm, SEE %s cm, shown with the estimate', (sex, cm, see) => {
    const e = heightFromTibialLength({ tibialLengthCm: 35, sex, ageYears: 40 });
    expect(e.value).toBe(cm);
    expect(e.seeCm).toBe(see);
    expect(e.heightMethod).toBe('tibial_length');
    expect(e.assumptions.join(' ')).toContain(`±${see} cm`);
    expect(e.sources[0]).toMatch(/Salawu.*Cureus.*e96603/);
  });

  it('says when sex was not recorded, and when age is outside 18–65', () => {
    expect(heightFromTibialLength({ tibialLengthCm: 35, ageYears: 40 }).assumptions.join(' ')).toMatch(/Sex not recorded/);
    expect(heightFromTibialLength({ tibialLengthCm: 35, sex: 'male', ageYears: 40 }).warnings.join(' ')).not.toMatch(/outside the 18–65/);
    expect(heightFromTibialLength({ tibialLengthCm: 35, sex: 'male', ageYears: 72 }).warnings.join(' ')).toMatch(/Age 72: outside the 18–65 years/);
    expect(heightFromTibialLength({ tibialLengthCm: 35, sex: 'male', ageYears: 16 }).warnings.join(' ')).toMatch(/outside the 18–65/);
  });

  it('is not configured in v1', () => {
    const e = heightFromTibialLength({ tibialLengthCm: 35, sex: 'male', ageYears: 40 }, NUTRITION_CONFIG_V1);
    expect(e.value).toBeNull();
    expect(e.status).toBe('equation_not_configured');
  });
});

describe('height: order of preference (v2)', () => {
  const all = { ageYears: 45, sex: 'male' as const, kneeHeightCm: 52, tibialLengthCm: 35, ulnaLengthCm: 27 };
  it('measured → knee height → tibial length → ulna → reported', () => {
    expect(resolveHeight({ ...all, heightCm: 170, heightSource: 'measured' }).heightMethod).toBe('measured');
    expect(resolveHeight({ ...all, heightCm: 170, heightSource: 'reported' }).heightMethod).toBe('knee_height');
    expect(resolveHeight({ ...all, kneeHeightCm: null, heightCm: 170, heightSource: 'reported' }).heightMethod).toBe('tibial_length');
    expect(resolveHeight({ ...all, kneeHeightCm: null, tibialLengthCm: null, heightCm: 170, heightSource: 'reported' }).heightMethod).toBe('ulna_length');
    const reported = resolveHeight({ ageYears: 45, sex: 'male', heightCm: 170, heightSource: 'reported' });
    expect(reported.heightMethod).toBe('reported');
    expect(reported.value).toBe(170);
  });

  it('skips knee height when it cannot be computed (no sex), on to tibial length', () => {
    const h = resolveHeight({ ageYears: 45, sex: null, kneeHeightCm: 52, tibialLengthCm: 35 });
    expect(h.heightMethod).toBe('tibial_length');
    expect(h.value).toBe(161.4);
    expect(h.assumptions.join(' ')).toMatch(/Not used .*knee height/);
  });

  it('nothing to go on: not computable, saying what would do', () => {
    const h = resolveHeight({ ageYears: 45, sex: 'male' });
    expect(h.value).toBeNull();
    expect(h.missing[0]).toMatch(/tibial length/);
  });
});

describe('assessment with config v2', () => {
  const bedBound = { patient: { ageYears: 40, sex: 'female' as const }, anthropometry: { tibialLengthCm: 35, muacCm: 22 }, must: { acuteDiseaseEffect: false } };

  it('new assessments use v2.2 (v2.1 plus cancer stress factors and liver protein); v2 and v2.1 stay for stored assessments', () => {
    expect(ACTIVE_NUTRITION_CONFIG.version).toBe('2.2.0');
    expect(assessNutrition(bedBound).configVersion).toBe('2.2.0');
    expect(auditConfig(NUTRITION_CONFIG_V2)).toEqual([]);
    expect(auditConfig(NUTRITION_CONFIG_V2_1)).toEqual([]);
    expect(auditConfig(ACTIVE_NUTRITION_CONFIG)).toEqual([]);
    expect(Object.keys(NUTRITION_CONFIGS)).toEqual(['1.0.0', '2.0.0', '2.1.0', '2.2.0']);
    // v2.2 adds three stress factors, one protein range and two citations; nothing else moves.
    const { energy: e22, protein: p22, sources: so22, version: _v3, effectiveDate: _d3, changelog: _c3, ...rest22 } = NUTRITION_CONFIG_V2_2;
    const { energy: e21, protein: p21, sources: so21, version: _v4, effectiveDate: _d4, changelog: _c4, ...rest21b } = NUTRITION_CONFIG_V2_1;
    expect(rest22).toEqual(rest21b);
    const { stressFactors: sf22, ...eRest22 } = e22; const { stressFactors: sf21, ...eRest21 } = e21;
    expect(eRest22).toEqual(eRest21);
    expect(Object.keys(sf22).filter(k => !(k in sf21))).toEqual(['cancer_stable', 'cancer_treatment', 'cancer_cachexia']);
    for (const k of Object.keys(sf21)) expect(sf22[k]).toEqual(sf21[k]);
    expect([sf22.cancer_stable.factor, sf22.cancer_treatment.factor, sf22.cancer_cachexia.factor]).toEqual([1.1, 1.2, 1.3]);
    const { liverDisease, ...pRest22 } = p22;
    expect(pRest22).toEqual(p21);
    expect(liverDisease?.value).toEqual({ low: 1.2, high: 1.5 });
    expect(Object.keys(so22).filter(k => !(k in so21))).toEqual(['espenLiver2019', 'ownerCancerStress20261220']);
    // v2.1 changes only the weight equations and their citation.
    const { anthropometry: a21, sources: s21, version: _v, effectiveDate: _d, changelog: _c, ...rest21 } = NUTRITION_CONFIG_V2_1;
    const { anthropometry: a2, sources: s2, version: _v2, effectiveDate: _d2, changelog: _c2, ...rest2 } = NUTRITION_CONFIG_V2;
    expect(rest21).toEqual(rest2);
    expect({ ...a21, weightEquations: null }).toEqual({ ...a2, weightEquations: null });
    expect({ ...s21, rossRaceSpecificWeight: null }).toEqual({ ...s2, rossRaceSpecificWeight: null });
  });

  it('estimates height from tibial length with its SEE; no BMI without a weight; MUST BMI step from MUAC', () => {
    const r = assessNutrition(bedBound);
    if (r.status === 'refer') throw new Error('unexpected referral');
    expect(r.height.value).toBe(159.1);
    expect((r.height as { seeCm?: number }).seeCm).toBe(16);
    expect(r.bmi.value).toBeNull();
    expect(r.screening.must.value?.components.bmi_score).toBe(1); // MUAC 22 < 23.5 → BMI likely < 20
  });

  it('BMI uses the estimated height once a weight is recorded', () => {
    const r = assessNutrition({ ...bedBound, patient: { ...bedBound.patient, weightKg: 50, weightSource: 'measured' } });
    if (r.status === 'refer') throw new Error('unexpected referral');
    expect(r.bmi.value).toBe(19.8); // 50 ÷ 1.591² = 19.75
  });

  it('MUAC sets the MUST BMI band when there is no BMI (BAPEN)', () => {
    expect(screenMust({ muacCm: 22 }).value?.components.bmi_score).toBe(1);
    expect(screenMust({ muacCm: 33 }).value?.components.bmi_score).toBe(0);
    expect(screenMust({ muacCm: 27 }).missing.join(' ')).toMatch(/indeterminate/);
  });
});

describe('config v1 is untouched', () => {
  it('matches its golden fingerprint', () => {
    const hash = createHash('sha256').update(JSON.stringify(NUTRITION_CONFIG_V1)).digest('hex');
    // Recorded from origin/main 5cfb346 (v1 files unchanged since). A change here means v1 was edited.
    expect(hash).toBe('5c63ce885c1feac57d5aa4f7a54b9eb58025ea8d815e9ef391796b4fe9db2be9');
    expect(NUTRITION_CONFIG_V1.version).toBe('1.0.0');
    expect(NUTRITION_CONFIG_V1.anthropometry.tibialHeight).toBeUndefined();
    expect(NUTRITION_CONFIG_V1.anthropometry.heightPreference).toBeUndefined();
  });

  it('a stored v1 assessment recalculates the same with v1 (any recorded height first)', () => {
    const input = { patient: { ageYears: 45, sex: 'male' as const, heightCm: 170, heightSource: 'reported' as const, weightKg: 70 }, anthropometry: { kneeHeightCm: 52 } };
    const v1 = assessNutrition(input, NUTRITION_CONFIG_V1);
    const v2 = assessNutrition(input);
    if (v1.status === 'refer' || v2.status === 'refer') throw new Error('unexpected referral');
    expect(v1.height.value).toBe(170);
    expect(v1.configVersion).toBe('1.0.0');
    expect(v2.height.value).toBe(166.5); // knee height before a reported height
  });
});
