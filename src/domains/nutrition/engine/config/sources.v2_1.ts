/**
 * Citations for config v2.1: every v2 source, with the Ross Laboratories
 * weight equations now cited (they were a TODO in v1 and v2).
 */

import type { Source } from './types';
import { SOURCES_V2 } from './sources.v2';

export const SOURCES_V2_1: Record<string, Source> = {
  ...SOURCES_V2,
  rossRaceSpecificWeight: {
    citation: 'Ross Laboratories: race- and age-specific weight from knee height and mid-upper arm circumference (Chumlea). As tabulated in Lahner CR. Adult weight measurement: decoding the terminology used in literature. S Afr J Clin Nutr. 2018, Table 1. doi:10.1080/16070658.2018.1426186.',
    verifiedAgainstPrimary: false,
    note: 'Entered 16 Dec 2026 from the published table and approved by the practice owner; the 1993 Ross Laboratories booklet itself could not be reached. Black women 19–59: MUAC × 2.81, as the table prints (one study used 2.97).',
  },
};
