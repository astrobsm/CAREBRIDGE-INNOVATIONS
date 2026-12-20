/**
 * The treatment-plan medication form prescribes from the main formulary
 * (owner, 20 Dec 2026): one list for every prescribing screen, searchable
 * by generic or brand, with the drug-class filter; no "Other (specify)"
 * entry that saved the drug as "other".
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';

const src = readFileSync('src/components/clinical/EnhancedTreatmentPlanCard.tsx', 'utf8');

describe('treatment-plan prescribing', () => {
  it('searches the main formulary', () => {
    expect(src).toContain('<MedicationTypeahead');
    expect(src).toContain('showCategoryFilter={true}');
  });

  it('has no category/medication dropdowns and no "Other (specify)" drug', () => {
    expect(src).not.toContain('Select medication...');
    expect(src).not.toContain('<option value="other">Other (specify)</option>');
    expect(src).not.toMatch(/commonMedications\[selectedCategory\]/);
  });

  it('a typed drug name is kept as the name', () => {
    expect(src).toMatch(/else if \(customName\) \{\s*setPlanMedSearch\(customName\);\s*setMedValue\('name', customName/);
  });
});
