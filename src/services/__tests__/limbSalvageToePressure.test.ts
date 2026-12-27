import { describe, it, expect } from 'vitest';
import type { DopplerFindings, LimbSalvageAssessment } from '../../types';
import {
  calculateLimbSalvageScore, determineManagement, flowAbi, recommendAmputationLevel, usableFlow,
} from '../limbSalvageService';

// Toe pressure and TBI count as measured blood flow (owner request 27 Dec 2026).
// Fictional assessments only.
const arterial = (x: Partial<DopplerFindings['arterial']>): DopplerFindings['arterial'] => ({
  femoralArtery: 'not_assessed', poplitealArtery: 'not_assessed', anteriorTibialArtery: 'not_assessed',
  posteriorTibialArtery: 'not_assessed', dorsalisPedisArtery: 'not_assessed', peronealArtery: 'not_assessed',
  calcification: false, ...x,
});
const venous: DopplerFindings['venous'] = {
  greatSaphenousVein: 'not_assessed', smallSaphenousVein: 'not_assessed', poplitealVein: 'not_assessed', femoralVein: 'not_assessed',
  deepVeinThrombosis: false, chronicVenousInsufficiency: false,
};
const withFlow = (x: Partial<DopplerFindings['arterial']>): Partial<LimbSalvageAssessment> => ({
  patientAge: 60, wagnerGrade: 3, dopplerFindings: { arterial: arterial(x), venous },
});
const decide = (a: Partial<LimbSalvageAssessment>) => {
  const s = { ...a, limbSalvageScore: calculateLimbSalvageScore(a) };
  const level = recommendAmputationLevel(s);
  return { score: s.limbSalvageScore, level, management: determineManagement({ ...s, recommendedAmputationLevel: level }) };
};

describe('usable blood flow', () => {
  it('a compressible ABI decides exactly as before', () => {
    expect(usableFlow(withFlow({ abi: 0.85 }))).toMatchObject({ abi: 0.85, source: 'abi' });
    expect(usableFlow(withFlow({ abi: 1.4 }))?.source).toBe('abi');
  });

  it('grades a toe pressure by the WIfI bands, read as the ABI band of the same grade', () => {
    expect(flowAbi(withFlow({ toePressure: 65 }))).toBe(1.0); // I0
    expect(flowAbi(withFlow({ toePressure: 45 }))).toBe(0.7); // I1
    expect(flowAbi(withFlow({ toePressure: 35 }))).toBe(0.5); // I2
    expect(flowAbi(withFlow({ toePressure: 20 }))).toBe(0.3); // I3
    expect(usableFlow(withFlow({ toePressure: 20 }))?.label).toMatch(/WIfI ischaemia grade 3/);
  });

  it('a non-compressible ABI is not used; the toe pressure decides', () => {
    expect(usableFlow(withFlow({ abi: 1.6 }))).toBeUndefined();
    expect(usableFlow(withFlow({ abi: 1.6, toePressure: 25 }))).toMatchObject({ source: 'toe_pressure', abi: 0.3 });
  });

  it('a TBI of 0.70 or more reads as normal; under 0.70 asks for a toe pressure', () => {
    expect(usableFlow(withFlow({ tbi: 0.8 }))).toMatchObject({ source: 'tbi', abi: 1.0 });
    expect(usableFlow(withFlow({ tbi: 0.5 }))).toBeUndefined();
    expect(calculateLimbSalvageScore(withFlow({ tbi: 0.5 })).missingInputs?.some(m => /TBI under 0.70/.test(m))).toBe(true);
  });

  it('lists what is missing when nothing usable is measured', () => {
    expect(calculateLimbSalvageScore(withFlow({})).missingInputs?.[0]).toMatch(/^ABI or toe pressure/);
    expect(calculateLimbSalvageScore(withFlow({ abi: 1.6 })).missingInputs?.[0]).toMatch(/^ABI above 1.40 is non-compressible/);
  });

  it('scores a toe pressure like the ABI band it stands for', () => {
    expect(calculateLimbSalvageScore(withFlow({ toePressure: 20 })).ischemiaScore)
      .toBe(calculateLimbSalvageScore(withFlow({ abi: 0.3 })).ischemiaScore);
  });

  it('calcification does not bar revascularisation when the toe decides', () => {
    const byToe = decide(withFlow({ abi: 1.6, toePressure: 35, calcification: true }));
    const byAbi = decide(withFlow({ abi: 0.5, calcification: true }));
    // Same ABI band (I2), but only the ABI-based decision is barred by calcification.
    expect(byToe.management).toBe('revascularization');
    expect(byAbi.management).not.toBe('revascularization');
  });
});
