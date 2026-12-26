import { describe, it, expect } from 'vitest';
import { calculateLimbSalvageScore, recordedAbi, generateRecommendations } from '../limbSalvageService';
import type { LimbSalvageAssessment } from '../../types';

// Fictional assessment: no real patient data.
const base = (): Partial<LimbSalvageAssessment> => ({
  patientAge: 50,
  wagnerGrade: 2,
  dopplerFindings: {
    arterial: {
      femoralArtery: 'not_assessed', poplitealArtery: 'not_assessed', anteriorTibialArtery: 'not_assessed',
      posteriorTibialArtery: 'not_assessed', dorsalisPedisArtery: 'not_assessed', peronealArtery: 'not_assessed',
      waveform: 'triphasic', calcification: false,
    },
    venous: {
      greatSaphenousVein: 'not_assessed', smallSaphenousVein: 'not_assessed', poplitealVein: 'not_assessed',
      femoralVein: 'not_assessed', deepVeinThrombosis: false, chronicVenousInsufficiency: false,
    },
  } as LimbSalvageAssessment['dopplerFindings'],
  renalStatus: { onDialysis: false },
  comorbidities: {
    diabetesType: 'type2', diabetesDuration: 0, onInsulin: false, oralHypoglycemics: [], hypertension: false,
    coronaryArteryDisease: false, heartFailure: false, previousMI: false, previousStroke: false,
    peripheralVascularDisease: false, chronicKidneyDisease: false, retinopathy: false, neuropathy: false,
    previousAmputation: false, smoking: false,
  } as LimbSalvageAssessment['comorbidities'],
});

describe('limb salvage: blank values are not read as normal', () => {
  it('lists a blank ABI, HbA1c and eGFR as not recorded and scores them 0', () => {
    const s = calculateLimbSalvageScore(base());
    const missing = (s.missingInputs ?? []).join(' | ');
    expect(missing).toMatch(/^ABI/);
    expect(missing).toContain('HbA1c');
    expect(missing).toContain('eGFR / CKD stage');
    expect(s.ischemiaScore).toBe(0);
    expect(s.renalScore).toBe(0);
  });

  it('scores a measured ABI and stops listing it', () => {
    const a = base();
    a.dopplerFindings!.arterial.abi = 0.35;
    a.comorbidities!.hba1c = 11;
    a.renalStatus = { onDialysis: false, egfr: 20, ckdStage: 4 };
    const s = calculateLimbSalvageScore(a);
    expect(s.missingInputs ?? []).toEqual(expect.not.arrayContaining([expect.stringMatching(/^ABI|HbA1c|eGFR/)]));
    expect(s.ischemiaScore).toBe(8);
    expect(s.comorbidityScore).toBeGreaterThanOrEqual(3);
    expect(s.renalScore).toBe(4);
  });

  it('treats ABI 0 as not measured', () => {
    const a = base();
    a.dopplerFindings!.arterial.abi = 0;
    expect(recordedAbi(a)).toBeUndefined();
  });

  it('does not raise the critical-ischaemia alert without a measured ABI', () => {
    const recs = generateRecommendations(base());
    expect(recs.some(r => /vascular surgery consultation/i.test(r.recommendation))).toBe(false);
  });

  it('does not list eGFR as missing for a patient on dialysis', () => {
    const a = base();
    a.renalStatus = { onDialysis: true };
    expect((calculateLimbSalvageScore(a).missingInputs ?? []).join(' ')).not.toContain('eGFR');
  });
});
