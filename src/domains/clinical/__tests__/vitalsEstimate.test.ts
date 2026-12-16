/**
 * Vitals page: weight and height from knee height and MUAC when the patient
 * cannot be weighed or stood (owner, 16 Dec 2026). The equations are the
 * nutrition engine's (US black adults; black women 19–59 MUAC × 2.81).
 * Fictional data only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { estimateHeight, estimateWeight, isEstimatedHeight, isEstimatedWeight } from '../vitalsEstimate';
import { weightHistory } from '../../nutrition/services/measurementService';
import { buildAssessmentInput } from '../../nutrition/services/assessmentService';

describe('estimates', () => {
  it('woman 40: weight 1.24×50 + 2.81×28 − 82.48 = 58.2 kg; height 68.10 + 1.86×50 − 0.06×40 = 158.7 cm', () => {
    const i = { kneeHeightCm: 50, muacCm: 28, ageYears: 40, sex: 'female' as const };
    expect(estimateWeight(i)).toMatchObject({ value: 58.2, reason: null });
    expect(estimateHeight(i)).toMatchObject({ value: 158.7, reason: null });
    expect(estimateWeight(i).equation).toMatch(/Ross, black women 19–59/);
  });

  it('man 45: weight 1.09×52 + 3.14×22 − 83.72 = 42.0 kg; height 73.42 + 1.79×52 = 166.5 cm', () => {
    const i = { kneeHeightCm: 52, muacCm: 22, ageYears: 45, sex: 'male' as const };
    expect(estimateWeight(i).value).toBe(42);
    expect(estimateHeight(i).value).toBe(166.5);
  });

  it('man 70: weight 0.44×52 + 2.86×24 − 39.21 = 52.3 kg; height 79.69 + 1.85×52 − 0.14×70 = 166.1 cm', () => {
    const i = { kneeHeightCm: 52, muacCm: 24, ageYears: 70, sex: 'male' as const };
    expect(estimateWeight(i).value).toBe(52.3);
    expect(estimateHeight(i).value).toBe(166.1);
  });

  it('height needs only the knee height; weight needs both', () => {
    const i = { kneeHeightCm: 50, ageYears: 40, sex: 'female' as const };
    expect(estimateHeight(i).value).toBe(158.7);
    expect(estimateWeight(i)).toMatchObject({ value: null, reason: 'Enter the knee height and the MUAC.' });
  });

  it('adults only: no estimate for a child; no weight over 80 (height still, Chumlea 60+)', () => {
    const child = { kneeHeightCm: 40, muacCm: 18, ageYears: 12, sex: 'male' as const };
    expect(estimateWeight(child).value).toBeNull();
    expect(estimateWeight(child).reason).toMatch(/adults aged 19–80/);
    expect(estimateHeight(child).value).toBeNull();
    expect(estimateHeight(child).reason).toMatch(/for adults/);
    const old = { kneeHeightCm: 48, muacCm: 25, ageYears: 85, sex: 'female' as const };
    expect(estimateWeight(old).value).toBeNull();
    expect(estimateWeight(old).reason).toMatch(/stop at 80/);
    expect(estimateHeight(old).value).not.toBeNull();
    expect(estimateWeight({ ...old, ageYears: 18 }).value).toBeNull(); // Ross starts at 19
  });

  it('no age or sex on the record: says so', () => {
    expect(estimateWeight({ kneeHeightCm: 50, muacCm: 28, ageYears: null, sex: 'female' }).reason).toMatch(/age and sex/);
    expect(estimateHeight({ kneeHeightCm: 50, ageYears: 40, sex: null }).reason).toMatch(/age and sex/);
  });
});

describe('an estimated weight stays an estimate everywhere it is read', () => {
  const vitals = [
    { id: 'v1', weight: 60, height: 160, recordedAt: '2026-11-01T08:00:00Z' },
    { id: 'v2', weight: 58.2, height: 158.7, weightMethod: 'knee_height_muac', heightMethod: 'knee_height', recordedAt: '2026-12-16T08:00:00Z' },
  ];

  it('flags', () => {
    expect(isEstimatedWeight(vitals[1] as never)).toBe(true);
    expect(isEstimatedHeight(vitals[1] as never)).toBe(true);
    expect(isEstimatedWeight(vitals[0] as never)).toBe(false);
  });

  it('weight change is never calculated from an estimated weight', () => {
    expect(weightHistory([], vitals)).toEqual([{ at: '2026-11-01T08:00:00.000Z', weightKg: 60 }]);
  });

  it('the nutrition assessment receives it as estimated, not measured', () => {
    const { input } = buildAssessmentInput(
      { patient: { id: 'pt-test', dateOfBirth: '1986-05-01', gender: 'female' }, vitals, measurements: [], labs: [] },
      {}, new Date('2026-12-16T09:00:00Z'));
    expect(input.patient.weightKg).toBe(58.2);
    expect(input.patient.weightSource).toBe('estimated');
    expect(input.patient.heightSource).toBe('estimated');
  });
});

describe('the vitals page', () => {
  const s = readFileSync(join(resolve(__dirname, '../../../..'), 'src/domains/clinical/pages/VitalsPage.tsx'), 'utf8');

  it('saves the method, the knee height and the MUAC with the reading', () => {
    expect(s).toMatch(/\.\.\.\(data\.weight != null \? \{ weightMethod \} : \{\}\)/);
    expect(s).toMatch(/kneeHeightCm: data\.kneeHeightCm/);
    expect(s).toMatch(/muacCm: data\.muacCm/);
  });

  it('makes no BMI from an estimated weight, and typing a weight makes it measured again', () => {
    expect(s).toMatch(/if \(weightMethod === 'knee_height_muac'\) return undefined;/);
    expect(s).toMatch(/field\.onChange\(optionalNumberField\.setValueAs\(t\)\); setWeightMethod\('measured'\);/);
  });

  it('uses the engine, never its own coefficients', () => {
    expect(s).not.toMatch(/2\.81|1\.24|82\.48|73\.42/);
  });
});
