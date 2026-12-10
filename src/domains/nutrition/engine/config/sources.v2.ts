/**
 * Citations for config v2: every v1 source, plus the tibial-length equations.
 */

import type { Source } from './types';
import { SOURCES_V1 } from './sources.v1';

export const SOURCES_V2: Record<string, Source> = {
  ...SOURCES_V1,
  salawu2025: {
    citation: 'Salawu et al. Cureus. 2025;17(11):e96603, Table 7 (255 adults aged 18-65, Lagos, Nigeria).',
    verifiedAgainstPrimary: false,
    note: 'Coefficients and SEEs as supplied and approved by the practice owner (Dec 2026); not yet checked line by line against the paper by the engine author.',
  },
};
