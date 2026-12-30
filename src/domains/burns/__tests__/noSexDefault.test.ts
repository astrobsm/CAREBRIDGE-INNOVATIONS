import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// Sex is never assumed (owner request 27 Dec 2026): burns (ABSI), the
// investigation request eGFR and keloid planning. Source guards.
const src = (p: string) => readFileSync(resolve(__dirname, '../../../', p), 'utf8');

describe('no assumed male', () => {
  it('burns pages start with no sex and hold the ABSI until it is recorded', () => {
    for (const f of ['domains/burns/pages/BurnsAssessmentPage.tsx', 'domains/burns/pages/EnhancedBurnsAssessmentPage.tsx']) {
      const s = src(f);
      expect(s).not.toMatch(/useState<'male' \| 'female'>\('male'\)/);
      expect(s).not.toMatch(/gender: 'male',/);
      expect(s).toMatch(/<option value="">Not recorded<\/option>/);
    }
    expect(src('domains/burns/pages/BurnsAssessmentPage.tsx')).toMatch(/Record the patient's sex to finish the ABSI score/);
    expect(src('domains/burns/pages/BurnsAssessmentPage.tsx')).toMatch(/if \(tbsaPercentage === 0 \|\| !patientGender \|\| patientAge == null\) return null;/);
    expect(src('domains/burns/pages/EnhancedBurnsAssessmentPage.tsx')).toMatch(/if \(!tbsaCalculation \|\| !patientGender \|\| patientAge == null\) return null;/);
  });

  it('the investigation request form never computes a male eGFR or a sample figure', () => {
    const s = src('domains/investigations/components/InvestigationRequestForm.tsx');
    expect(s).not.toMatch(/=== 'female' \? 'female' : 'male'/);
    expect(s).not.toMatch(/sampleCreatinine|Sample @ Scr/);
  });

  it('keloid planning saves no assumed sex and lists the pregnancy test when sex or age is unknown', () => {
    const s = src('domains/keloid/pages/KeloidCarePlanningPage.tsx');
    expect(s).not.toMatch(/\|\| 'male'/);
    expect(s).toMatch(/return !sexRecorded \|\| !ageRecorded \|\| \(patientAge >= 15 && patientAge <= 49\);/);
  });
});
