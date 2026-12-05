import { describe, expect, it } from 'vitest';
import { bedsideSchwartz, calcLdl, cholToMmol, ddimerCutoff, ddimerToMgLFeu, isthDic, renalFunction, tgToMmol, wifiIschaemia, wifiStage, akiStage } from '../calculators';
import { ageBandOf, hbCutoff, postConceptionalWeeks } from '../ageBands';
import { qtc, withAbi } from '../readings';
import { years } from './fixtures';

const MGDL = 88.4;

describe('kidney', () => {
  // CKD-EPI 2021 reference values (Inker 2021 equation, worked by hand).
  it.each([
    [1.0, 60, 'male', 86.2], [1.0, 60, 'female', 64.5], [0.8, 40, 'female', 95.5], [2.0, 70, 'male', 35.2], [0.7, 50, 'male', 112.3],
  ] as const)('CKD-EPI 2021: Scr %s mg/dL, %s y %s → %s', (scr, age, sex, expected) => {
    const r = renalFunction({ ageYears: age, sex, creatinineUmolL: scr * MGDL });
    expect(r.method).toBe('CKD-EPI 2021');
    expect(Math.abs((r.egfr ?? 0) - expected)).toBeLessThanOrEqual(1);
  });
  it('uses bedside Schwartz under 18 and needs height', () => {
    expect(bedsideSchwartz(100, 0.5 * MGDL)).toBeCloseTo(82.6, 1);
    const r = renalFunction({ ageYears: 6, sex: 'male', creatinineUmolL: 40, heightCm: 115 });
    expect(r.method).toBe('Bedside Schwartz 2009');
    expect(renalFunction({ ageYears: 6, sex: 'male', creatinineUmolL: 40 }).egfr).toBeNull();
  });
  it('stages AKI against the baseline (KDIGO 2012)', () => {
    expect(akiStage(80, 75)).toBe(0);
    expect(akiStage(160, 75)).toBe(2);
    expect(akiStage(400, 75)).toBe(3);
  });
});

describe('D-dimer', () => {
  it('age-adjusts the cut-off over 50 (age × 10 µg/L FEU)', () => {
    expect(ddimerCutoff(40)).toBe(0.5);
    expect(ddimerCutoff(70)).toBeCloseTo(0.7, 5);
  });
  it('converts units to mg/L FEU, DDU ×2 flagged approximate', () => {
    expect(ddimerToMgLFeu(500, 'ng/mL FEU')).toEqual({ value: 0.5, approximate: false });
    expect(ddimerToMgLFeu(0.3, 'mg/L DDU')).toEqual({ value: 0.6, approximate: true });
    expect(ddimerToMgLFeu(250, 'ng/mL DDU')?.value).toBeCloseTo(0.5, 5);
    expect(ddimerToMgLFeu(1.2, 'µg/mL FEU')?.value).toBeCloseTo(1.2, 5);
  });
});

describe('ISTH overt DIC score', () => {
  it('scores the DIC pattern ≥5 as overt', () => {
    const r = isthDic({ plt: 40, ddimerMgL: 8, ptProlongationS: 7, fibrinogen: 0.8 });
    expect(r?.score).toBeGreaterThanOrEqual(5);
    expect(r?.overt).toBe(true);
  });
  it('a normal screen is not DIC', () => {
    expect(isthDic({ plt: 250, ddimerMgL: 0.3, ptProlongationS: 1, fibrinogen: 3 })?.overt).toBe(false);
  });
});

describe('lipids', () => {
  it('converts mg/dL to mmol/L', () => {
    expect(cholToMmol(193.35, 'mg/dL')).toBeCloseTo(5.0, 2);
    expect(tgToMmol(177.14, 'mg/dL')).toBeCloseTo(2.0, 2);
    expect(cholToMmol(5.2, 'mmol/L')).toBe(5.2);
  });
  it('Friedewald when TG <4.5 mmol/L, Sampson to 9, nothing above', () => {
    const f = calcLdl(5.5, 1.2, 2.2);
    expect(f.method).toBe('Friedewald');
    expect(f.value).toBeCloseTo(5.5 - 1.2 - 1.0, 1);
    expect(calcLdl(6, 1, 5).method).toBe('Sampson');
    expect(calcLdl(8, 0.8, 11)).toEqual({ value: null, method: null });
  });
});

describe('WIfI', () => {
  it('ABI 0.6 with toe pressure 25 → ischaemia grade 3 (the worse measure counts)', () => {
    expect(wifiIschaemia({ abi: 0.6, toePressure: 25 })).toBe(3);
  });
  it('ABI 1.4 (non-compressible) is not used; a normal TBI-based toe pressure → grade 0', () => {
    const leg = withAbi({ brachialMmHg: 130, ptMmHg: 182, dpMmHg: 185, toePressureMmHg: 100 });
    expect(leg.nonCompressible).toBe(true);
    expect(leg.tbi).toBeCloseTo(0.77, 2);
    expect(wifiIschaemia({ abi: leg.abi, toePressure: leg.toePressureMmHg, nonCompressible: true })).toBe(0);
  });
  it('stages clinical examples (Mills 2014)', () => {
    expect(wifiStage(0, 0, 0).stage).toBe(1);
    expect(wifiStage(1, 0, 1).stage).toBe(1);
    expect(wifiStage(0, 1, 1).stage).toBe(2);
    expect(wifiStage(2, 1, 1).stage).toBe(3);
    expect(wifiStage(2, 3, 0).stage).toBe(4);
    expect(wifiStage(3, 3, 3).stage).toBe(4);
  });
});

describe('age bands and age-specific thresholds', () => {
  it('bands', () => {
    expect(ageBandOf(10)).toBe('neonate');
    expect(ageBandOf(years(3))).toBe('child_2_4');
    expect(ageBandOf(years(15))).toBe('adolescent_15_17');
    expect(ageBandOf(years(70))).toBe('older_65_79');
    expect(ageBandOf(years(85))).toBe('older_80');
  });
  it('WHO 2024 anaemia cut-offs by age and sex', () => {
    expect(hbCutoff('child_2_4', null).anaemiaBelow).toBe(11);
    expect(hbCutoff('adult', 'male').anaemiaBelow).toBe(13);
    expect(hbCutoff('adult', 'female').anaemiaBelow).toBe(12);
    expect(hbCutoff('adult', 'female', true).anaemiaBelow).toBe(11);
  });
  it('post-conceptional age of an ex-prem infant', () => {
    expect(postConceptionalWeeks(14 * 7 * 1 + 4 * 7, 28)).toBe(46);
  });
});

describe('QTc', () => {
  it('Bazett and Fridericia', () => {
    const r = qtc(400, 60)!;
    expect(r.bazett).toBe(400);
    expect(r.fridericia).toBe(400);
    expect(qtc(400, 100)!.bazett).toBe(516);
  });
});
