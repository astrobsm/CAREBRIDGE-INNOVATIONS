/**
 * Anthropometric equations for config v2.1.
 *
 * v2.1 keeps every v2 equation and fills the eight Ross Laboratories slots:
 * weight (kg) from knee height (cm) and mid-upper arm circumference (cm), by
 * sex, ancestry and age band. Entered 16 Dec 2026 from the published table in
 * Lahner, S Afr J Clin Nutr 2018, Table 1 (sources.v2_1.ts), and approved by
 * the practice owner. Black women 19–59: MUAC × 2.81, as that table and two
 * others print it (one study used 2.97); the owner chose 2.81.
 *
 * The age bands are the published ones (19–59, 60–80): outside them no Ross
 * equation applies.
 */

import type { RegressionEquation } from './types';
import { WEIGHT_EQUATIONS_V2 } from './equations.v2';

/** weight (kg) = kh × knee height + muac × MUAC + c, by equation id. */
const ROSS: Record<string, { kh: number; muac: number; c: number; ageMinYears: number; ageBelowYears: number; label: string }> = {
  wt_ross_black_m_19_59: { kh: 1.09, muac: 3.14, c: -83.72, ageMinYears: 19, ageBelowYears: 60, label: 'Ross, black men 19–59' },
  wt_ross_black_m_60_80: { kh: 0.44, muac: 2.86, c: -39.21, ageMinYears: 60, ageBelowYears: 81, label: 'Ross, black men 60–80' },
  wt_ross_black_f_19_59: { kh: 1.24, muac: 2.81, c: -82.48, ageMinYears: 19, ageBelowYears: 60, label: 'Ross, black women 19–59' },
  wt_ross_black_f_60_80: { kh: 1.50, muac: 2.58, c: -84.22, ageMinYears: 60, ageBelowYears: 81, label: 'Ross, black women 60–80' },
  wt_ross_white_m_19_59: { kh: 1.19, muac: 3.21, c: -86.82, ageMinYears: 19, ageBelowYears: 60, label: 'Ross, white men 19–59' },
  wt_ross_white_m_60_80: { kh: 1.10, muac: 3.07, c: -75.81, ageMinYears: 60, ageBelowYears: 81, label: 'Ross, white men 60–80' },
  wt_ross_white_f_19_59: { kh: 1.01, muac: 2.81, c: -66.04, ageMinYears: 19, ageBelowYears: 60, label: 'Ross, white women 19–59' },
  wt_ross_white_f_60_80: { kh: 1.09, muac: 2.68, c: -65.51, ageMinYears: 60, ageBelowYears: 81, label: 'Ross, white women 60–80' },
};

export const WEIGHT_EQUATIONS_V2_1: RegressionEquation[] = WEIGHT_EQUATIONS_V2.map(eq => {
  const r = ROSS[eq.id];
  if (!r) return eq;
  const { todo: _todo, ...rest } = eq;
  return {
    ...rest,
    label: r.label,
    ageMinYears: r.ageMinYears,
    ageBelowYears: r.ageBelowYears,
    coefficients: { intercept: r.c, terms: { kneeHeightCm: r.kh, muacCm: r.muac } },
  };
});
