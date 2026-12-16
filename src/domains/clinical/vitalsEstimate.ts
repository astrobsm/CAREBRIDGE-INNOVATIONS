/**
 * Weight and height when the patient cannot be weighed or stood up (owner,
 * 16 Dec 2026): estimated from knee height (heel to knee) and mid-upper arm
 * circumference (MUAC), with a measured weight and height always the first
 * choice.
 *
 * The equations are the nutrition engine's, never copied here:
 *  - height from knee height: Chumlea 1994 (18–59) / 1998 (60+), US black adults;
 *  - weight from knee height + MUAC: Ross Laboratories, US black adults 19–59 and 60–80.
 * Outside those ages nothing is estimated, and the reason is given.
 */
import {
  ACTIVE_NUTRITION_CONFIG, heightFromKneeHeight, weightFromAnthropometry,
} from '../nutrition/engine';

/** How a saved weight was obtained. Absent on older readings = measured. */
export type WeightMethod = 'measured' | 'knee_height_muac';
/** How a saved height was obtained. Absent on older readings = measured. */
export type HeightMethod = 'measured' | 'knee_height';

export interface MethodTagged { weightMethod?: WeightMethod | null; heightMethod?: HeightMethod | null }
export const isEstimatedWeight = (v: MethodTagged | null | undefined) => v?.weightMethod === 'knee_height_muac';
export const isEstimatedHeight = (v: MethodTagged | null | undefined) => v?.heightMethod === 'knee_height';

export const WEIGHT_METHOD_LABEL = 'est. from knee height + MUAC';
export const HEIGHT_METHOD_LABEL = 'est. from knee height';

/** One estimate for the form: a value, or the reason there is none. */
export interface BodyEstimate { value: number | null; reason: string | null; equation: string | null }

export interface EstimateInput {
  kneeHeightCm?: number | null;
  muacCm?: number | null;
  ageYears: number | null;
  sex: 'male' | 'female' | null;
}

const positive = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null);
const equationLabel = (assumptions: string[]) =>
  assumptions.find(a => a.startsWith('Equation: '))?.replace(/^Equation: /, '').replace(/\.$/, '') ?? null;

/** Height from knee height. Adults only (Chumlea equations start at 18). */
export function estimateHeight(i: EstimateInput): BodyEstimate {
  const kh = positive(i.kneeHeightCm);
  if (!kh) return { value: null, reason: 'Enter the knee height.', equation: null };
  if (i.ageYears === null || !i.sex) return { value: null, reason: 'Needs the patient’s age and sex on the record.', equation: null };
  if (i.ageYears < 18) return { value: null, reason: 'Knee-height equations are for adults (18 and over). Measure the height (length for a child under 2).', equation: null };
  const e = heightFromKneeHeight({ kneeHeightCm: kh, ageYears: i.ageYears, sex: i.sex }, ACTIVE_NUTRITION_CONFIG);
  if (e.value === null) return { value: null, reason: 'No knee-height equation covers this patient. Measure the height.', equation: null };
  return { value: e.value, reason: null, equation: equationLabel(e.assumptions) };
}

/** Weight from knee height + MUAC. Ross equations cover ages 19–80 only. */
export function estimateWeight(i: EstimateInput): BodyEstimate {
  const kh = positive(i.kneeHeightCm);
  const muac = positive(i.muacCm);
  if (!kh || !muac) return { value: null, reason: 'Enter the knee height and the MUAC.', equation: null };
  if (i.ageYears === null || !i.sex) return { value: null, reason: 'Needs the patient’s age and sex on the record.', equation: null };
  if (i.ageYears < 19) return { value: null, reason: 'The knee height + MUAC equations are for adults aged 19–80. Weigh the patient.', equation: null };
  if (i.ageYears > 80) return { value: null, reason: 'The knee height + MUAC equations stop at 80. Weigh the patient, or enter an estimate yourself.', equation: null };
  const e = weightFromAnthropometry({ kneeHeightCm: kh, muacCm: muac, ageYears: i.ageYears, sex: i.sex }, ACTIVE_NUTRITION_CONFIG);
  if (e.value === null) return { value: null, reason: 'No equation covers this patient. Weigh the patient.', equation: null };
  return { value: e.value, reason: null, equation: equationLabel(e.assumptions) };
}
