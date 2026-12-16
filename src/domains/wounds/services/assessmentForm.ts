/**
 * The assessment form's figures: those a tracing fills in, and the values an
 * assessment is saved with.
 *
 * Pure, with no database or sync dependency. Shared by the single assessment
 * (CaptureAssessmentModal) and the batch flow ("Measure several wounds"), so
 * a wound traced either way is measured and stored identically.
 */

import {
  computePlanimetry, measureTrace, traceDimensionsCm,
  type Trace, type TissueRemainder,
} from '../../../services/planimetry';
import { patchComposition } from '../../../services/guidedTrace';
import { contourCmFromPx } from './capturedFrame';
import type { WoundAssessment } from '../monitorTypes';

function round(v: number): number { return Math.round(v * 10) / 10; }
export function numOrNull(v: any): number | null { const n = Number(v); return Number.isFinite(n) ? n : null; }

/**
 * The figures a traced measurement puts in the form.
 *
 * Area, perimeter and the derived dimensions all come from the outline the
 * clinician drew, measured against the marker — so these are the one set of
 * numbers in the module that rest on geometry rather than estimation.
 *
 * Returns the wound outline and an updater for the form, or null when there
 * is no outline yet.
 */
export function measurementFromTraces(
  traces: Trace[],
  remainder: TissueRemainder | undefined,
  tracingPixelsPerCm: number | null,
  tissuesReviewed = false,
): { total: Trace; apply: (prev: Partial<WoundAssessment>) => Partial<WoundAssessment> } | null {
  const total = traces.find(t => t.role === 'total');
  if (!total) return null;

  const geometry = measureTrace(total.points, tracingPixelsPerCm);
  const planimetry = computePlanimetry(traces, tracingPixelsPerCm);

  // Length and width by caliper over the traced outline — the longest axis
  // and the widest span across it — converted by the same scale as the
  // area. An axis-aligned box would change with the photo's rotation.
  const dims = traceDimensionsCm(total.points, tracingPixelsPerCm);

  // Tissue percentages follow the tracing only when a patch was actually
  // traced, the remainder assigned, or the review reached (a tissue with
  // no patch is then a real 0%); otherwise any earlier figures stand.
  // Each tissue is its labelled patches, plus the remainder when it was
  // assigned to it, to one decimal (patchComposition).
  const tissueTraced = traces.some(t => t.role !== 'total');
  const composition = tissueTraced || tissuesReviewed || (remainder && remainder !== 'unassigned')
    ? patchComposition(traces, tracingPixelsPerCm, remainder ?? 'unassigned')
    : null;

  const apply = (prev: Partial<WoundAssessment>): Partial<WoundAssessment> => ({
    ...prev,
    areaCm2: planimetry.totalAreaCm2 ?? prev.areaCm2,
    perimeterCm: geometry.perimeterCm ?? prev.perimeterCm,
    lengthCm: dims ? round(dims.lengthCm) : prev.lengthCm,
    widthCm: dims ? round(dims.widthCm) : prev.widthCm,
    contourCm: tracingPixelsPerCm ? contourCmFromPx(total.points, tracingPixelsPerCm) : prev.contourCm,
    ...(composition ? {
      granulationPct: composition.percent.granulation,
      sloughPct: composition.percent.slough,
      necroticPct: composition.percent.necrotic,
      epithelialPct: composition.percent.epithelialised,
      escharPct: composition.percent.eschar,
      exposedBonePct: composition.percent.exposed_bone,
      exposedTendonPct: composition.percent.exposed_tendon,
      exposedHardwarePct: composition.percent.exposed_hardware,
    } : {}),
  });
  return { total, apply };
}

/**
 * The measured and clinical values an assessment is saved with, from the
 * form. `areaCm2` is the already-checked area.
 */
export function assessmentFieldValues(
  m: Partial<WoundAssessment>,
  opts: { areaCm2: number; calibrationType: string; scaleReliable: boolean },
) {
  return {
    lengthCm: numOrNull(m.lengthCm),
    widthCm: numOrNull(m.widthCm),
    depthCm: numOrNull(m.depthCm),
    areaCm2: opts.areaCm2,
    perimeterCm: numOrNull(m.perimeterCm),
    granulationPct: numOrNull(m.granulationPct),
    sloughPct: numOrNull(m.sloughPct),
    necroticPct: numOrNull(m.necroticPct),
    epithelialPct: numOrNull(m.epithelialPct),
    escharPct: numOrNull(m.escharPct),
    exposedBonePct: numOrNull(m.exposedBonePct),
    exposedTendonPct: numOrNull(m.exposedTendonPct),
    exposedHardwarePct: numOrNull(m.exposedHardwarePct),
    // A finding, not a share of the bed: the note goes with the tick.
    foreignBody: m.foreignBody === true,
    foreignBodyNote: m.foreignBody === true ? (m.foreignBodyNote?.trim() || undefined) : undefined,
    healingStage: m.healingStage,
    clinicalDescription: m.clinicalDescription,
    calibrationType: opts.calibrationType || undefined,
    scaleReliable: opts.scaleReliable,
    contourCm: m.contourCm,
    // Bedside clinical layer
    tissueTypes: m.tissueTypes,
    exudateAmount: m.exudateAmount,
    exudateType: m.exudateType,
    odor: m.odor,
    painLevel: numOrNull(m.painLevel),
    periWoundCondition: m.periWoundCondition,
    infectionSigns: m.infectionSigns,
    dressingType: m.dressingType,
    dressingFrequency: m.dressingFrequency,
  };
}

/** Why the form's area cannot be saved, or null when it can. */
export function areaProblem(m: Partial<WoundAssessment>): string | null {
  const area = Number(m.areaCm2);
  // Zero is what an uncalibrated photo yields, and a wound recorded as 0 cm²
  // would read as healed on the trend. Require a real number.
  if (!Number.isFinite(area) || area <= 0) return 'A wound area is required.';
  return null;
}
