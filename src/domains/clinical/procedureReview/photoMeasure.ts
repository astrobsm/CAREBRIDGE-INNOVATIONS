/**
 * "Measure from a photograph" in the wound review: the existing tracer
 * (components/clinical/WoundTracer — two-point scale, margin, tissue patches)
 * measures; this file turns what it measured into the review's answers, and
 * decides which area the review's own arithmetic uses.
 *
 * The geometry is the wound monitor's (wounds/services/assessmentForm
 * measurementFromTraces), so a wound traced here and on the monitor gives the
 * same numbers: length is the longest caliper dimension of the outline and
 * width the widest span at right angles to it (for a square both are the
 * diagonal), the area is planimetry inside the outline, and the tissue
 * percentages are the labelled patches (plus the remainder when assigned).
 *
 * Pure: no canvas, no database.
 */
import type { EncounterAnswers } from '../data/encounterModel';
import type { Trace, TissueRemainder } from '../../../services/planimetry';
import { measurementFromTraces } from '../../wounds/services/assessmentForm';
import type { WoundAssessment } from '../../wounds/monitorTypes';
import { AREA_TRACED_FIELD, PHOTO_TAKEN_FIELD, TISSUE_PCT_FIELDS } from './core/wound';
import { numOf } from './core/answers';

/** The photograph a review was measured on, kept with the review. */
export interface ReviewMeasurementPhoto {
  id: string;
  takenAt: string;
  /** The frame with the traced outline and patches drawn on (JPEG data URL, compressed for sync). */
  annotatedDataUrl: string;
  widthPx: number;
  heightPx: number;
  /** The scale used, in the stored frame's pixels. */
  pixelsPerCm: number;
  scale: {
    /** 'two_point' for a tapped line, or the detector's method. */
    method: string;
    /** e.g. "two-point line, 2 cm". */
    label: string;
  };
  /** What was measured on it, for display beside the numbers. */
  areaCm2: number | null;
  lengthCm: number | null;
  widthCm: number | null;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The monitor-shaped figures for a tracing, or null without an outline or a scale. */
export function tracedFigures(
  traces: Trace[], remainder: TissueRemainder | undefined, pixelsPerCm: number | null, tissuesReviewed = false,
): Partial<WoundAssessment> | null {
  if (!pixelsPerCm || pixelsPerCm <= 0) return null;
  const measured = measurementFromTraces(traces, remainder, pixelsPerCm, tissuesReviewed);
  return measured ? measured.apply({}) : null;
}

/**
 * The answers a tracing fills, for the clinician to check: length, width, the
 * traced area and "Photograph taken: Yes"; the tissue percentages (one
 * decimal) only when tissue patches were traced. Depth is never filled.
 */
export function answersFromTracing(m: Partial<WoundAssessment>, opts: { patchesTraced: boolean }): EncounterAnswers {
  const out: EncounterAnswers = { [PHOTO_TAKEN_FIELD]: 'yes' };
  if (finite(m.lengthCm)) out['core.wound_length'] = r1(m.lengthCm);
  if (finite(m.widthCm)) out['core.wound_width'] = r1(m.widthCm);
  if (finite(m.areaCm2)) out[AREA_TRACED_FIELD] = r2(m.areaCm2);
  if (opts.patchesTraced) {
    const pct = (v: number | null | undefined) => (finite(v) ? r1(v) : 0);
    out[TISSUE_PCT_FIELDS.granulation] = pct(m.granulationPct);
    out[TISSUE_PCT_FIELDS.slough] = pct(m.sloughPct);
    out[TISSUE_PCT_FIELDS.necrotic] = pct(m.necroticPct);
    out[TISSUE_PCT_FIELDS.epithelial] = pct(m.epithelialPct);
  }
  return out;
}

/** The ellipse approximation of a wound's area from its length and width: π/4 × L × W. */
export const ELLIPSE_FACTOR = 0.785;

export type ReviewAreaSource = 'traced' | 'monitor' | 'length_width';

/**
 * The area the review computes with (the comparison with the last review, the
 * "larger than at the last review" alert, the WIfI wound grade): the area
 * traced on a photograph in the review; else the area pulled in from the wound
 * monitor (also a traced area); else L × W × 0.785.
 */
export function reviewArea(a: EncounterAnswers): { cm2: number; source: ReviewAreaSource } | null {
  const traced = numOf(a, AREA_TRACED_FIELD);
  if (traced != null && traced > 0) return { cm2: traced, source: 'traced' };
  const monitor = numOf(a, 'core.wound_area');
  if (monitor != null && monitor > 0) return { cm2: monitor, source: 'monitor' };
  const l = numOf(a, 'core.wound_length'), w = numOf(a, 'core.wound_width');
  if (l != null && w != null && l > 0 && w > 0) return { cm2: r1(l * w * ELLIPSE_FACTOR), source: 'length_width' };
  return null;
}

/** The area number alone (see reviewArea). */
export const reviewAreaCm2 = (a: EncounterAnswers): number | null => reviewArea(a)?.cm2 ?? null;

/** "traced on the photograph" / "from the monitor" / "L × W × 0.785" — said with the number. */
export const AREA_SOURCE_LABEL: Record<ReviewAreaSource, string> = {
  traced: 'traced on the photograph',
  monitor: 'from the wound monitor',
  length_width: `length × width × ${ELLIPSE_FACTOR}`,
};
