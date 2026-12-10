import { describe, expect, it } from 'vitest';
import { mustBmiScoreFromMuac } from '../NutritionalRiskAssessment';

describe('admission MUST: BMI step from MUAC when there is no BMI (BAPEN)', () => {
  it('scores 1 below 23.5 cm, 0 above 32 cm, and leaves the middle band to judgement', () => {
    expect(mustBmiScoreFromMuac(22)).toBe(1);
    expect(mustBmiScoreFromMuac(33)).toBe(0);
    expect(mustBmiScoreFromMuac(27)).toBeNull();
    expect(mustBmiScoreFromMuac(undefined)).toBeNull();
  });
});
