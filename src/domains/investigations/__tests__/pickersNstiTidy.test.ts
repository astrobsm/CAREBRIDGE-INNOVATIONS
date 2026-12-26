/**
 * Test picker (ward round, video visit note), NSTI LRINEC from entered results
 * only, and the limb salvage / video conference tidy-up. Fictional data only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { pickerAnswers, searchTests, pickerOptions, PICKER_FIELD_ID } from '../components/TestPicker';
import { collectRequested } from '../fieldStatus';
import { catalogEntry, requestTestsFor } from '../fieldRequests';
import { calculateLRINEC, scoreLRINECPartial } from '../../soft-tissue-infection/services/scoringService';
import { calculateLimbSalvageScore } from '../../../services/limbSalvageService';
import type { LimbSalvageAssessment } from '../../../types';

describe('test picker', () => {
  it('finds catalogue tests by name, best match first, and skips ones already picked', () => {
    const crp = searchTests('crp');
    expect(crp[0]?.code).toBe('crp');
    expect(searchTests('crp', ['crp']).some(o => o.code === 'crp')).toBe(false);
    expect(searchTests('')).toEqual([]);
    expect(searchTests('zzzz-not-a-test')).toEqual([]);
  });
  it('lists every catalogue code once, and each resolves', () => {
    const codes = pickerOptions().map(o => o.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(catalogEntry(c)).toBeTruthy();
  });
  it('turns picked codes into answers the "Tests requested" panel collects', () => {
    expect(pickerAnswers([])).toEqual({});
    const got = collectRequested(pickerAnswers(['fbc', 'crp']));
    expect(got.map(r => r.code)).toEqual(['fbc', 'crp']);
    expect(got[0].fieldIds).toEqual([PICKER_FIELD_ID]);
  });
});

describe('NSTI LRINEC from the results entered', () => {
  const full = { crp: 200, wbc: 20, hemoglobin: 12, sodium: 130, creatinine: 150, glucose: 12 };
  it('matches the full calculator when all six are in', () => {
    const p = scoreLRINECPartial(full);
    const f = calculateLRINEC(full);
    expect(p.complete).toBe(true);
    expect(p.scoreSoFar).toBe(f.totalScore);
    expect(p.riskCategory).toBe(f.riskCategory);
  });
  it('never calls an incomplete panel low risk', () => {
    const p = scoreLRINECPartial({ crp: 20, wbc: 8 });
    expect(p.complete).toBe(false);
    expect(p.scoreSoFar).toBe(0);
    expect(p.riskCategory).toBeNull();
    expect(p.missing).toEqual(['hemoglobin', 'sodium', 'creatinine', 'glucose']);
    expect(p.interpretation).toMatch(/not low risk/);
  });
  it('is high once 8 or more, whatever is still missing', () => {
    const p = scoreLRINECPartial({ crp: 200, sodium: 130, creatinine: 150 });
    expect(p.scoreSoFar).toBe(8);
    expect(p.riskCategory).toBe('high');
  });
  it('treats 0 or blank as not entered', () => {
    expect(scoreLRINECPartial({ crp: 0 }).missing).toContain('crp');
  });
  it('maps each NSTI result to its catalogue test', () => {
    const want: Record<string, [string, string]> = {
      crp: ['CRP', 'crp'], wbc: ['WBC', 'wbc'], hemoglobin: ['Haemoglobin', 'hb'], sodium: ['Sodium', 'electrolytes'],
      creatinine: ['Creatinine', 'creatinine'], glucose: ['Glucose', 'rbg'], hba1c: ['HbA1c', 'hba1c'],
    };
    for (const [item, [label, code]] of Object.entries(want)) {
      expect(requestTestsFor({ id: `nsti.${item}`, label, kind: 'number' })?.map(t => t.code)).toEqual([code]);
    }
  });
});

describe('limb salvage: waveform and diabetes duration are not assumed', () => {
  const a = (): Partial<LimbSalvageAssessment> => ({
    patientAge: 50,
    dopplerFindings: {
      arterial: {
        femoralArtery: 'not_assessed', poplitealArtery: 'not_assessed', anteriorTibialArtery: 'not_assessed',
        posteriorTibialArtery: 'not_assessed', dorsalisPedisArtery: 'not_assessed', peronealArtery: 'not_assessed',
        abi: 0.95, calcification: false,
      },
      venous: {
        greatSaphenousVein: 'not_assessed', smallSaphenousVein: 'not_assessed', poplitealVein: 'not_assessed',
        femoralVein: 'not_assessed', deepVeinThrombosis: false, chronicVenousInsufficiency: false,
      },
    } as LimbSalvageAssessment['dopplerFindings'],
    comorbidities: {
      diabetesType: 'type2', hba1c: 7, onInsulin: false, oralHypoglycemics: [], hypertension: false,
      coronaryArteryDisease: false, heartFailure: false, previousMI: false, previousStroke: false,
      peripheralVascularDisease: false, chronicKidneyDisease: false, retinopathy: false, neuropathy: false,
      previousAmputation: false, smoking: false,
    } as LimbSalvageAssessment['comorbidities'],
  });
  it('lists a blank waveform and diabetes duration as not recorded', () => {
    const m = calculateLimbSalvageScore(a()).missingInputs ?? [];
    expect(m).toContain('Doppler waveform');
    expect(m).toContain('Diabetes duration');
  });
  it('stops listing them once recorded', () => {
    const x = a();
    x.dopplerFindings!.arterial.waveform = 'monophasic';
    x.comorbidities!.diabetesDuration = 12;
    const s = calculateLimbSalvageScore(x);
    expect(s.missingInputs ?? []).not.toContain('Doppler waveform');
    expect(s.missingInputs ?? []).not.toContain('Diabetes duration');
    expect(s.ischemiaScore).toBe(3);
  });
});

describe('no "AI" on the video conference screen', () => {
  it('has no AI-powered or AI Summary wording', () => {
    const src = readFileSync(resolve(__dirname, '../../communication/pages/VideoConferencePage.tsx'), 'utf8');
    expect(src).not.toMatch(/AI-powered meeting minutes before leaving|>\s*AI Summary/);
  });
});
