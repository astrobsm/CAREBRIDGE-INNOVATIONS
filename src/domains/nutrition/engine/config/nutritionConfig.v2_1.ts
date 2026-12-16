/**
 * Nutrition engine coefficient configuration, version 2.1.0.
 *
 * Everything in v2 is carried unchanged, except the eight Ross Laboratories
 * equations for weight from knee height and MUAC, which v1 and v2 held as
 * empty slots (equations.v2_1.ts). With them a non-ambulatory adult aged
 * 19–80 gets an estimated weight from two tape measurements.
 *
 * v2 is not edited: assessments stored with 2.0.0 keep their results.
 */

import type { NutritionConfig } from './types';
import { NUTRITION_CONFIG_V2 } from './nutritionConfig.v2';
import { SOURCES_V2_1 } from './sources.v2_1';
import { WEIGHT_EQUATIONS_V2_1 } from './equations.v2_1';

export const NUTRITION_CONFIG_V2_1: NutritionConfig = {
  ...NUTRITION_CONFIG_V2,
  version: '2.1.0',
  effectiveDate: '2026-12-16',
  changelog: [
    ...NUTRITION_CONFIG_V2.changelog,
    '2.1.0 — weight from knee height and MUAC (Ross Laboratories, by sex, ancestry and age band 19–59 / 60–80), from the table in Lahner, S Afr J Clin Nutr 2018; owner-approved 16 Dec 2026 (black women 19–59: MUAC × 2.81). No v2 value changed.',
  ],
  sources: SOURCES_V2_1,
  anthropometry: {
    ...NUTRITION_CONFIG_V2.anthropometry,
    weightEquations: WEIGHT_EQUATIONS_V2_1,
  },
};
