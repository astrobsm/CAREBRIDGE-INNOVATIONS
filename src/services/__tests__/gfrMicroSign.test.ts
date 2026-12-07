/**
 * A stored creatinine of "µmol/L" typed with the MICRO SIGN (U+00B5, what most
 * keyboards and the app's own unit table produce) was read as mg/dL by
 * getGFRForPatient, which looked only for "umol" and the Greek mu (U+03BC):
 * 90 µmol/L became 90 mg/dL and the eGFR fell to about 0. Fictional patient.
 */
import { describe, expect, it, vi } from 'vitest';

const MICRO = 'µmol/L';
const GREEK = 'μmol/L';

let labUnit = MICRO;
vi.mock('../../database', () => {
  const chain = (rows: unknown[]) => ({
    equals: () => ({
      reverse: () => ({
        sortBy: async () => rows,
        limit: () => ({ toArray: async () => [] }),
        first: async () => undefined,
      }),
    }),
  });
  return {
    db: {
      patients: { get: async () => ({ id: 'p1', dateOfBirth: '1976-06-01', gender: 'male' }) },
      labRequests: { where: () => chain([{ tests: [{ name: 'Serum creatinine', result: '90', get unit() { return labUnit; } }] }]) },
      vitalSigns: { where: () => chain([]) },
    },
  };
});

import { getGFRForPatient, normalizeCreatinine } from '../gfrCalculationService';
import { isMicromolUnit } from '../../utils/units/analytes';

describe('micro sign, Greek mu and "umol" are one unit', () => {
  it('isMicromolUnit', () => {
    for (const u of [MICRO, GREEK, 'umol/L', 'UMOL/L', ' µmol/l ']) expect(isMicromolUnit(u)).toBe(true);
    for (const u of ['mg/dL', 'mmol/L', '', undefined, null]) expect(isMicromolUnit(u)).toBe(false);
  });

  it('normalizeCreatinine converts every spelling, and leaves mg/dL alone', () => {
    expect(normalizeCreatinine(88.4, MICRO)).toBeCloseTo(1, 10);
    expect(normalizeCreatinine(88.4, GREEK)).toBeCloseTo(1, 10);
    expect(normalizeCreatinine(88.4, 'umol/L')).toBeCloseTo(1, 10);
    expect(normalizeCreatinine(1.1, 'mg/dL')).toBe(1.1);
  });

  it('getGFRForPatient reads a micro-sign µmol/L result as µmol/L', async () => {
    const results = [];
    for (const u of [MICRO, GREEK, 'umol/L']) {
      labUnit = u;
      const r = await getGFRForPatient('p1');
      expect(r).not.toBeNull();
      // 90 µmol/L = 1.018 mg/dL into CKD-EPI (not 90 mg/dL, which gives an eGFR near 0).
      expect(r!.normalizedCreatinine).toBeCloseTo(90 / 88.4, 6);
      expect(r!.gfrCKDEPI).toBeGreaterThan(60);
      results.push(r!.gfrCKDEPI);
    }
    expect(new Set(results).size).toBe(1);
  });

  it('an mg/dL result is still read as mg/dL', async () => {
    labUnit = 'mg/dL';
    const r = await getGFRForPatient('p1');
    expect(r!.gfrCKDEPI).toBeLessThan(5);
  });
});
