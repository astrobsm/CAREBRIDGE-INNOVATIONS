/**
 * Citations for config v2.2: every v2.1 source, plus the liver-disease
 * protein range and the owner's cancer stress factors.
 */

import type { Source } from './types';
import { SOURCES_V2_1 } from './sources.v2_1';

export const SOURCES_V2_2: Record<string, Source> = {
  ...SOURCES_V2_1,
  espenLiver2019: {
    citation: 'Plauth M, Bernal W, Dasarathy S, et al. ESPEN guideline on clinical nutrition in liver disease. Clin Nutr. 2019;38(2):485-521. doi:10.1016/j.clnu.2018.12.022.',
    verifiedAgainstPrimary: false,
    note: 'Protein 1.2-1.5 g/kg/day in cirrhosis, and a late-evening snack, as chosen and approved by the practice owner on 20 Dec 2026 (salt limit only with ascites). Not yet checked against the full text.',
  },
  ownerCancerStress20261220: {
    citation: 'Practice owner decision, 20 Dec 2026: in cancer, energy = Harris-Benedict x activity x a cancer stress factor the clinician picks (1.1 stable / 1.2 on treatment / 1.3 cachexia or advanced disease).',
    verifiedAgainstPrimary: false,
    note: 'Local policy. The owner chose a stress factor over the ESPEN/ESMO 25-30 kcal/kg/day range. The owner approved the factor values 1.1 / 1.2 / 1.3 on 20 Dec 2026.',
  },
};
