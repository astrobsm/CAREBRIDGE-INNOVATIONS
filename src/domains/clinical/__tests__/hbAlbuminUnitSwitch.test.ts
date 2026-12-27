import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { analyteForQuestion, storedFromTyped } from '../clerking/questionUnits';

// Hb and albumin typed in either unit (owner request 27 Dec 2026), kept in the
// unit the code has always stored.
const src = (p: string) => readFileSync(resolve(__dirname, '../../../', p), 'utf8');

describe('Hb and albumin unit switch', () => {
  it('recognises the review and clerking Hb / albumin questions', () => {
    expect(analyteForQuestion('Haemoglobin today', 'g/dL')).toBe('hb');
    expect(analyteForQuestion('Usual (steady-state) haemoglobin', 'g/dL')).toBe('hb');
    expect(analyteForQuestion('Hb', 'g/dL')).toBe('hb');
    expect(analyteForQuestion('Serum albumin', 'g/L')).toBe('albumin');
  });

  it('leaves look-alikes alone', () => {
    expect(analyteForQuestion('Mean Cell Haemoglobin Concentration', 'g/dL')).toBeUndefined();
    expect(analyteForQuestion('Methaemoglobin', '%')).toBeUndefined();
    expect(analyteForQuestion('Haemoglobin S (%)', '%')).toBeUndefined();
    expect(analyteForQuestion('HbA1c', '%')).toBeUndefined();
  });

  it('stores what is typed in the field unit', () => {
    expect(storedFromTyped('hb', '95', 'g/L', 'g/dL')).toBe(9.5);
    expect(storedFromTyped('albumin', '3.2', 'g/dL', 'g/L')).toBe(32);
    expect(storedFromTyped('albumin', '32', 'g/L', 'g/L')).toBe(32);
  });

  it('the review form gives Hb and albumin fields the switch, as it does creatinine', () => {
    const s = src('domains/clinical/components/EncounterFieldInput.tsx');
    expect(s).toMatch(/UNIT_SWITCH = new Set<AnalyteId>\(\['creatinine', 'hb', 'albumin'\]\)/);
  });

  it('the transfusion Hb, Limb Salvage albumin and fitness steady-state Hb boxes have the switch', () => {
    expect(src('domains/clinical/pages/BloodTransfusionPage.tsx')).toMatch(/<UnitValueInput analyte="hb" storedUnit="g\/dL"/);
    expect(src('domains/limb-salvage/components/ComorbiditiesStep.tsx')).toMatch(/<UnitValueInput analyte="albumin" storedUnit="g\/L"/);
    expect(src('domains/surgery/fitness/components/SurgicalFitnessSheet.tsx')).toMatch(/<NumUnit label="Steady-state Hb" analyte="hb" stored="g\/dL"/);
  });
});
