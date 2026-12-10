/**
 * Nutrition engine coefficient configuration, version 2.0.0.
 *
 * Everything in v1 is carried unchanged, except:
 *  - height from medial tibial length (Salawu 2025), with its SEE;
 *  - where height comes from, in order: measured -> knee height (Chumlea) ->
 *    tibial length -> ulna length (BAPEN) -> reported;
 *  - BMI only from a recorded weight, never from an equation-estimated one
 *    (MUST then takes its BMI band from MUAC, as BAPEN describes).
 *
 * v1 is not edited: assessments stored with 1.0.0 keep their results, and
 * can be recalculated with v2 on request.
 */

import type { NutritionConfig } from './types';
import { NUTRITION_CONFIG_V1 } from './nutritionConfig.v1';
import { SOURCES_V2 } from './sources.v2';
import {
  HEIGHT_EQUATIONS_V2, WEIGHT_EQUATIONS_V2, KNEE_HEIGHT_DEFAULTS_V2, ULNA_DEFAULTS_V2, WEIGHT_DEFAULTS_V2, TIBIAL_HEIGHT_V2,
} from './equations.v2';

export const NUTRITION_CONFIG_V2: NutritionConfig = {
  ...NUTRITION_CONFIG_V1,
  version: '2.0.0',
  effectiveDate: '2026-12-09',
  changelog: [
    ...NUTRITION_CONFIG_V1.changelog,
    '2.0.0 — height from medial tibial length (Salawu 2025, Cureus e96603, Table 7) with its SEE; height preference measured -> knee height -> tibial length -> ulna -> reported; BMI only from a recorded weight. No v1 value changed.',
  ],
  sources: SOURCES_V2,
  anthropometry: {
    ...NUTRITION_CONFIG_V1.anthropometry,
    heightEquations: HEIGHT_EQUATIONS_V2,
    weightEquations: WEIGHT_EQUATIONS_V2,
    kneeHeightDefaults: KNEE_HEIGHT_DEFAULTS_V2,
    ulnaDefaults: ULNA_DEFAULTS_V2,
    weightDefaults: WEIGHT_DEFAULTS_V2,
    tibialHeight: { value: TIBIAL_HEIGHT_V2, sourceId: 'salawu2025' },
    heightPreference: ['measured', 'knee_height', 'tibial_length', 'ulna_length', 'reported'],
    bmiRequiresRecordedWeight: true,
  },
};
