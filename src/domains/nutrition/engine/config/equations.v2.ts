/**
 * Anthropometric equations for config v2.
 *
 * v2 keeps every v1 regression equation unchanged (re-exported, not copied, so
 * the two cannot drift) and adds height from medial tibial length.
 *
 * Medial tibial length (MT): measured seated, right leg, from the medial
 * tibial condyle (the knee joint line) to the tip of the medial malleolus, in
 * cm. Equations from Salawu et al., Cureus 2025;17(11):e96603, Table 7:
 * 255 adults aged 18–65 in Lagos, Nigeria. Coefficients as approved by the
 * practice owner (December 2026).
 */

import type { TibialHeightConfig } from './types';

export {
  HEIGHT_EQUATIONS_V1 as HEIGHT_EQUATIONS_V2,
  WEIGHT_EQUATIONS_V1 as WEIGHT_EQUATIONS_V2,
  KNEE_HEIGHT_DEFAULTS_V1 as KNEE_HEIGHT_DEFAULTS_V2,
  ULNA_DEFAULTS_V1 as ULNA_DEFAULTS_V2,
  WEIGHT_DEFAULTS_V1 as WEIGHT_DEFAULTS_V2,
} from './equations.v1';

export const TIBIAL_HEIGHT_V2: TibialHeightConfig = {
  ageMinYears: 18,
  ageMaxYears: 65,
  howToMeasure: 'Seated, right leg: from the medial tibial condyle (knee joint line) to the medial malleolus, in cm.',
  male: { label: 'Salawu 2025, men', intercept: 112.81, slope: 1.543, seeCm: 5.9 },
  female: { label: 'Salawu 2025, women', intercept: 116.97, slope: 1.203, seeCm: 16.0 },
  unspecified: { label: 'Salawu 2025, sex not recorded', intercept: 102.29, slope: 1.689, seeCm: 12.8 },
};
