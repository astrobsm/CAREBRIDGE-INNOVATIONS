/**
 * No burns fluid, nutrition or dose figure is worked from an assumed 70 kg:
 * without a weight the figures wait ("weight needed"); a known patient's
 * latest recorded weight fills the box, shown with its date.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { recordWeightText, recordWeightToPrefill, usableWeightKg, WEIGHT_NEEDED } from '../utils/calcWeight';
import { weightOf, WEIGHT_NEEDED_CDS } from '../../../services/emergencyCDSService';

const rec = { value: 58.5, source: 'Vital signs', at: '2026-12-03T08:00:00.000Z' };

describe('the weight used for the calculations', () => {
  it('only a real weight counts (no fallback)', () => {
    for (const v of [undefined, null, '', 0, -3, NaN, 'abc']) expect(usableWeightKg(v)).toBeNull();
    expect(usableWeightKg(62)).toBe(62);
    expect(usableWeightKg('62.5')).toBe(62.5);
  });

  it('prefills the record weight into an empty box', () => {
    expect(recordWeightToPrefill(undefined, rec, null)).toBe(58.5);
    expect(recordWeightToPrefill(NaN, rec, null)).toBe(58.5);
  });

  it('never overwrites a weight the clinician typed', () => {
    expect(recordWeightToPrefill(71, rec, null)).toBeNull();
    expect(recordWeightToPrefill(71, rec, 64)).toBeNull();
  });

  it('replaces its own earlier prefill when another patient is chosen', () => {
    expect(recordWeightToPrefill(64, rec, 64)).toBe(58.5);
  });

  it('nothing to prefill without a recorded weight', () => {
    expect(recordWeightToPrefill(undefined, null, null)).toBeNull();
  });

  it('says where the weight came from, with its date', () => {
    expect(recordWeightText(rec)).toBe('58.5 kg from the record (vital signs, 3 Dec 2026)');
    expect(WEIGHT_NEEDED).toMatch(/weight needed/i);
  });
});

describe('the emergency CDS fluid figures refuse without a weight', () => {
  it('throws instead of assuming 70 kg', () => {
    expect(() => weightOf({ patientProfile: {} as never })).toThrow(WEIGHT_NEEDED_CDS);
    expect(() => weightOf({ patientProfile: { weight: 0 } as never })).toThrow();
    expect(weightOf({ patientProfile: { weight: 48 } as never })).toBe(48);
  });
});

describe('no silent 70 kg left in the burns / fluids paths', () => {
  const files = [
    'src/domains/burns/pages/BurnsAssessmentPage.tsx',
    'src/domains/burns/pages/EnhancedBurnsAssessmentPage.tsx',
    'src/services/emergencyCDSService.ts',
    'src/utils/clinicalPdfGenerators.ts',
  ];
  it.each(files)('%s', f => {
    const src = readFileSync(f, 'utf8');
    expect(src).not.toMatch(/(\|\||\?\?)\s*70\b/);
    expect(src).not.toMatch(/useState\(70\)/);
    expect(src).not.toMatch(/patientWeight:\s*70\b/);
  });

  it('both burns pages flag "weight needed" and prefill from the record', () => {
    for (const f of files.slice(0, 2)) {
      const src = readFileSync(f, 'utf8');
      expect(src).toMatch(/useRecordWeightPrefill\(/);
      expect(src).toMatch(/CalcWeightNote/);
    }
  });
});
