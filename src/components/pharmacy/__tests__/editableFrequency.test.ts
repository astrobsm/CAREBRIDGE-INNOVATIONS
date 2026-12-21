/**
 * Owner, 21 Dec 2026: "keep all defaults and allow the prescriber to edit in all medications".
 * Every prescribing screen takes a TYPED frequency (the listed ones only fill the box).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getFrequencyMultiplier } from '../../../data/prescribingCatalogue';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('editable frequency on every prescribing screen', () => {
  const screens: Array<[string, RegExp]> = [
    ['src/domains/pharmacy/pages/PharmacyPage.tsx', /data-testid="rx-frequency"/],
    ['src/components/clinical/EnhancedTreatmentPlanCard.tsx', /<input \{\.\.\.registerMed\('frequency'\)\}/],
    ['src/domains/surgery/pages/PostOpNoteFormPage.tsx', /<input \{\.\.\.register\(`medications\.\$\{index\}\.frequency`\)\}/],
    ['src/domains/surgery/pages/SurgicalWorkflowPage.tsx', /list="postop-med-frequencies"/],
    ['src/components/clinical/TreatmentPlanCard.tsx', /<input \{\.\.\.registerOrder\('frequency'\)\}/],
    ['src/domains/medications/components/PrescribeForm.tsx', /list=\{listId\('freqs'\)\}/],
  ];
  for (const [file, typed] of screens) {
    it(`${file.split('/').pop()}: a frequency text box, no frequency dropdown`, () => {
      const s = src(file);
      expect(s).toMatch(typed);
      expect(s).not.toMatch(/<select[^>]*(registerMed\('frequency'\)|registerOrder\('frequency'\)|\.frequency`\)|currentMed\.frequency|med\.frequency)/);
    });
  }

  it('a typed frequency still gives the right quantity', () => {
    expect(getFrequencyMultiplier('8 hourly')).toBe(3);
    expect(getFrequencyMultiplier('Every 6 hours')).toBe(4);
    expect(getFrequencyMultiplier('BD')).toBe(2);
  });
});
