/**
 * Weight and height for a patient who cannot be weighed or stood, from the
 * tape measurements on the assessment tab, for the meal planner and the
 * energy and protein targets:
 *   - height: knee height (Chumlea), else medial tibial length (Salawu), the
 *     engine's order (resolveHeight);
 *   - weight: knee height + MUAC (Ross Laboratories, owner-approved 16 Dec
 *     2026). MUAC alone cannot give a weight.
 * A measured value always wins; an estimate replaces only a missing or an
 * earlier estimated value. Every number comes from the engine.
 */

import { resolveHeight, weightFromAnthropometry, type HeightEstimate } from '../engine/anthropometry';
import type { Estimate } from '../engine/estimate';
import type { NutritionPatient } from '../engine/types';

export interface TapeMeasures { muacCm?: number | null; kneeHeightCm?: number | null; tibialLengthCm?: number | null }

export interface BodyEstimate {
  height: HeightEstimate;
  /** Null when a weight was measured or reported (nothing to estimate). */
  weight: Estimate | null;
  /** What to set on the patient (estimated values only); null when nothing changes. */
  patch: Partial<NutritionPatient> | null;
  /** Why no weight could be estimated, in words. */
  weightNote: string | null;
}

const ok = (e: Estimate | null | undefined): e is Estimate & { value: number } => !!e && e.status === 'computed' && typeof e.value === 'number';
const replaceable = (v: number | null | undefined, src: string | undefined) => v == null || src === 'estimated';

export function estimateBody(p: NutritionPatient, m: TapeMeasures): BodyEstimate {
  const stature = { ageYears: p.ageYears, sex: p.sex };
  const heightReplaceable = replaceable(p.heightCm, p.heightSource);
  const height = resolveHeight({ ...stature, heightCm: heightReplaceable ? null : p.heightCm, heightSource: p.heightSource,
    kneeHeightCm: m.kneeHeightCm, tibialLengthCm: m.tibialLengthCm });
  const weightReplaceable = replaceable(p.weightKg, p.weightSource);
  let weight: Estimate | null = null;
  let weightNote: string | null = null;
  if (weightReplaceable) {
    if (m.kneeHeightCm == null) weightNote = m.muacCm == null
      ? 'Weight: not available — weigh the patient, or enter MUAC and knee height.'
      : 'Weight: MUAC alone cannot give a weight — add the knee height (heel to the top of the knee) to estimate it.';
    else if (m.muacCm == null) weightNote = 'Weight: enter the MUAC as well as the knee height to estimate it.';
    else {
      weight = weightFromAnthropometry({ ...stature, kneeHeightCm: m.kneeHeightCm, muacCm: m.muacCm });
      if (!ok(weight)) weightNote = `Weight: cannot be estimated — ${[...weight.missing, ...weight.warnings].join('; ') || 'outside the equation\'s ages'}.`;
    }
  }
  const patch: Partial<NutritionPatient> = {};
  if (heightReplaceable && ok(height) && height.heightMethod !== 'measured' && height.value !== p.heightCm) {
    patch.heightCm = height.value; patch.heightSource = 'estimated';
  }
  if (ok(weight) && weight.value !== p.weightKg) { patch.weightKg = weight.value; patch.weightSource = 'estimated'; }
  return { height, weight, patch: Object.keys(patch).length ? patch : null, weightNote };
}
