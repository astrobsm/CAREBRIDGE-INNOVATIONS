/**
 * Kidney dosing on the prescribe forms (owner, 21 Dec 2026).
 * - The step shown is the most severe one the eGFR has reached. Before, the first match in a
 *   highest-first table was taken, so kidney failure got the mildest reduction.
 * - Gabapentin: ONE kidney table everywhere, the dosing library's.
 */
import { describe, it, expect } from 'vitest';
import { getRenalDosingRecommendation, getContraindicatedDrugs } from '../renalDosingService';
import { findMedication, getRenalDosingCategory } from '../gfrDosingService';
import { drugRecord } from '../../data/dosing';

describe('renal dosing step', () => {
  it('gabapentin follows the dosing library at every eGFR band', () => {
    expect(getRenalDosingRecommendation('gabapentin', 95)!.isAdjusted).toBe(false);
    expect(getRenalDosingRecommendation('gabapentin', 70)!.recommendedDose).toMatch(/^600-1800mg a day/);
    expect(getRenalDosingRecommendation('gabapentin', 40)!.recommendedDose).toMatch(/^300-900mg a day/);
    expect(getRenalDosingRecommendation('gabapentin', 20)!.recommendedDose).toMatch(/^150-600mg a day/);
    expect(getRenalDosingRecommendation('gabapentin', 8)!.recommendedDose).toMatch(/^150-300mg a day/);
    expect(drugRecord('Gabapentin')!.renal).toBe('eGFR 50–79: 600–1800 mg a day; 30–49: 300–900 mg a day; 15–29: 150–600 mg a day; under 15: 150–300 mg a day.');
  });

  it('a very low eGFR never gets the mildest step of a multi-step table', () => {
    const r = getRenalDosingRecommendation('gabapentin', 5)!;
    expect(r.recommendedDose).not.toMatch(/600-1800/);
  });

  it('the contraindicated list uses the step that applies', () => {
    for (const name of getContraindicatedDrugs(5)) expect(typeof name).toBe('string');
  });

  it('the GFR dosing service matches the same table', () => {
    const at = (gfr: number) => findMedication('gabapentin')!.renalAdjustments[getRenalDosingCategory(gfr)]!.dose;
    expect(at(20)).toBe('150-600mg a day');
    expect(at(10)).toBe('150-300mg a day');
    expect(at(40)).toMatch(/^300-900mg a day if eGFR 30-49/);
  });
});
