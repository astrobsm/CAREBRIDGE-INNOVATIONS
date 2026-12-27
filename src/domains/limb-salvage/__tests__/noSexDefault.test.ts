import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// Limb Salvage used to assume "male" when the patient record had no sex, which
// fed a male eGFR. Owner asked on 27 Dec 2026 that sex is never assumed.
const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');

describe('limb salvage never assumes the patient sex', () => {
  const form = read('../components/LimbSalvageForm.tsx');
  const step = read('../components/PatientSelectionStep.tsx');

  it('the form starts with no sex and never falls back to male', () => {
    expect(form).not.toMatch(/patientGender:\s*'male'/);
    expect(form).not.toMatch(/\|\|\s*'male'/);
  });

  it('the sex picker offers "Not recorded" and does not cast unknown values', () => {
    expect(step).toMatch(/<option value="">Not recorded<\/option>/);
    expect(step).not.toMatch(/as 'male' \| 'female'/);
  });
});
