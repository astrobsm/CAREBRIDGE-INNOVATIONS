/**
 * Nutrition engine coefficient configuration, version 2.2.0.
 *
 * Everything in v2.1 is carried unchanged, plus:
 *   - three cancer stress factors for Harris-Benedict x activity x stress
 *     (owner's choice, 20 Dec 2026; values a draft until confirmed);
 *   - a protein range for chronic liver disease (ESPEN 2019, 1.2-1.5 g/kg/day).
 *
 * v2.1 is not edited: assessments stored with 2.1.0 keep their results.
 */

import type { NutritionConfig } from './types';
import { NUTRITION_CONFIG_V2_1 } from './nutritionConfig.v2_1';
import { SOURCES_V2_2 } from './sources.v2_2';

export const NUTRITION_CONFIG_V2_2: NutritionConfig = {
  ...NUTRITION_CONFIG_V2_1,
  version: '2.2.0',
  effectiveDate: '2026-12-20',
  changelog: [
    ...NUTRITION_CONFIG_V2_1.changelog,
    '2.2.0 - cancer stress factors 1.1 / 1.2 / 1.3 (owner, 20 Dec 2026; draft values) and liver-disease protein 1.2-1.5 g/kg/day (ESPEN 2019). No v2.1 value changed.',
  ],
  sources: SOURCES_V2_2,
  energy: {
    ...NUTRITION_CONFIG_V2_1.energy,
    stressFactors: {
      ...NUTRITION_CONFIG_V2_1.energy.stressFactors,
      cancer_stable: { label: 'Cancer, stable / not on treatment', factor: 1.1, sourceId: 'ownerCancerStress20261220' },
      cancer_treatment: { label: 'Cancer, on chemotherapy or radiotherapy', factor: 1.2, sourceId: 'ownerCancerStress20261220' },
      cancer_cachexia: { label: 'Cancer with weight loss (cachexia) or advanced disease', factor: 1.3, sourceId: 'ownerCancerStress20261220' },
    },
  },
  protein: {
    ...NUTRITION_CONFIG_V2_1.protein,
    liverDisease: { value: { low: 1.2, high: 1.5 }, sourceId: 'espenLiver2019' },
  },
};
