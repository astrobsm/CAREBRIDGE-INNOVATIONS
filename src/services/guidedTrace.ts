/**
 * Guided tracing: two-point calibration, click-point polygons, and the tissue
 * percentages that follow from tracing each tissue in turn.
 *
 * The flow this supports, as the clinician sees it:
 *  1. Tap one end of the reference marker, then the other. A straight line is
 *     drawn; its length in centimetres is typed in, and the scale follows.
 *  2. Trace the whole wound margin, then each tissue in turn (granulation,
 *     slough, necrotic, epithelialised), or mark a tissue as absent.
 *  3. Each tissue's area is computed and entered as a percentage of the whole
 *     wound, with a running total.
 *
 * Everything here is pure: image-pixel points in, numbers out. The drawing is
 * in WoundTracer; the area arithmetic is planimetry's.
 */

import {
  areaPx,
  pointInPolygon,
  tissueComposition,
  WOUND_TISSUES,
  type Point,
  type TissueComposition,
  type TissueRemainder,
  type Trace,
  type WoundTissue,
} from './planimetry';

/**
 * Shorter than this, in image pixels, and the clinician's placement error on
 * each end becomes a large fraction of the line. Warned about, not refused:
 * a 1 cm marker on a distant photo can legitimately be short.
 */
export const MIN_CALIBRATION_LINE_PX = 30;

/** Lengths outside this range are almost certainly a typing slip. */
export const MAX_REFERENCE_CM = 100;

/**
 * Pixels per centimetre from a line drawn between the two ends of a reference
 * of known length. Null when either the line or the length is unusable.
 */
export function pixelsPerCmFromPoints(a: Point, b: Point, lengthCm: number): number | null {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  if (!Number.isFinite(d) || !(d > 0)) return null;
  if (!Number.isFinite(lengthCm) || !(lengthCm > 0) || lengthCm > MAX_REFERENCE_CM) return null;
  return d / lengthCm;
}

/**
 * Read a typed length in centimetres. Accepts a comma as the decimal mark,
 * which many phone keyboards offer first. Null when it is not a usable length.
 */
export function parseLengthCm(input: string): number | null {
  const v = Number(String(input).trim().replace(',', '.'));
  if (!Number.isFinite(v) || !(v > 0) || v > MAX_REFERENCE_CM) return null;
  return v;
}

/**
 * Lengths offered with one tap in the "length of this line" prompt.
 *
 * The printed green bars are 5 cm and 10 cm long (CALIBRATION_MARKER in
 * woundMeasurementEngine); the card figures are the ISO/IEC 7810 ID-1 edges.
 * Anything else is typed.
 */
export const SCALE_QUICK_PICKS: { id: string; label: string; cm: number }[] = [
  { id: 'marker5', label: 'Green marker 5 cm', cm: 5 },
  { id: 'marker10', label: 'Green marker 10 cm', cm: 10 },
  { id: 'cm1', label: '1 cm', cm: 1 },
  { id: 'cm2', label: '2 cm', cm: 2 },
  { id: 'card', label: 'Card long edge 8.56 cm', cm: 8.56 },
  { id: 'card_short', label: 'Card short edge 5.4 cm', cm: 5.398 },
];

/** Is `p` within `radius` of `q`? Used for closing a shape and grabbing line ends. */
export function isNearPoint(p: Point, q: Point, radius: number): boolean {
  return Math.hypot(p.x - q.x, p.y - q.y) <= radius;
}

/**
 * A closed polygon from points tapped one after another.
 *
 * Repeated taps on the same spot are dropped, and a final tap back on the first
 * point (how the shape is closed) is not stored as a duplicate vertex — the
 * closing edge is implied, as for every traced ring. Null when the taps do not
 * enclose an area: fewer than three distinct points, or all in a line.
 */
export function polygonFromClicks(points: Point[], minSpacingPx = 1): Point[] | null {
  const out: Point[] = [];
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const last = out[out.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < minSpacingPx) continue;
    out.push({ x: p.x, y: p.y });
  }
  while (out.length > 1) {
    const first = out[0], last = out[out.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < minSpacingPx) out.pop();
    else break;
  }
  if (out.length < 3) return null;
  if (!(areaPx(out) > 0)) return null;
  return out;
}

/** The assessment fields each traced tissue fills. */
export type TissueFieldKey = 'granulationPct' | 'sloughPct' | 'necroticPct' | 'epithelialPct';

export const TISSUE_FIELD: Record<WoundTissue, TissueFieldKey> = {
  granulation: 'granulationPct',
  slough: 'sloughPct',
  necrotic: 'necroticPct',
  epithelialised: 'epithelialPct',
};

/** The four % fields of the assessment, from a tissue composition. */
export function tissueFieldsFromComposition(c: TissueComposition): Record<TissueFieldKey, number> {
  return Object.fromEntries(
    WOUND_TISSUES.map(k => [TISSUE_FIELD[k], c.percent[k]]),
  ) as Record<TissueFieldKey, number>;
}

/** Sum of whichever tissue % fields hold a number. */
export function tissuePercentTotal(
  fields: Partial<Record<TissueFieldKey, number | string | null | undefined>>,
): number {
  let sum = 0;
  for (const k of Object.values(TISSUE_FIELD)) {
    const v = Number(fields[k]);
    if (fields[k] !== null && fields[k] !== undefined && fields[k] !== '' && Number.isFinite(v)) sum += v;
  }
  return Math.round(sum * 10) / 10;
}

/** The warning shown when the tissue percentages add up to more than the wound. */
export function tissueTotalWarning(totalPercent: number): string | null {
  return totalPercent > 100
    ? `Tissue percentages add up to ${totalPercent}% — more than the whole wound (100%). Check the tracings or the figures.`
    : null;
}

export interface GuidedTissueSummary {
  /** Per tissue: patches traced, area inside the margin, and % of the whole wound. */
  tissues: Record<WoundTissue, { patches: number; areaCm2: number | null; percent: number }>;
  /** The four tissue percentages as they will be entered (sum ≤ 100). */
  fields: Record<TissueFieldKey, number>;
  /** Sum of the entered percentages. */
  tracedPercent: number;
  /** Part of the wound no tissue tracing covers (after any remainder is assigned). */
  untracedPercent: number;
  /**
   * The percentages as each tissue's tracing covers the wound on its own. Where
   * tracings of different tissues overlap, this exceeds 100 — the overlap has
   * been counted twice by the clinician, and is given to the smaller patch.
   */
  overlapTotalPercent: number;
  overHundred: boolean;
  /** Some tissue tracing extends beyond the wound margin; only the part inside counts. */
  outsideOutline: boolean;
  warnings: string[];
}

/**
 * The tissue figures for a guided tracing.
 *
 * Percentages are of the whole wound outline, clipped to it — a patch that
 * overshoots the margin counts only for the part inside (tissueComposition).
 * Returns null without a single outline to measure against.
 */
export function guidedTissueSummary(
  traces: Trace[],
  pixelsPerCm: number | null,
  remainder: TissueRemainder = 'unassigned',
  options: { samples?: number } = {},
): GuidedTissueSummary | null {
  const composition = tissueComposition(traces, pixelsPerCm, remainder, options);
  if (!composition) return null;
  const outline = traces.find(t => t.role === 'total')!.points;

  const patches = WOUND_TISSUES.map(k => traces.filter(t => t.role === k && t.points.length >= 3));

  // Each tissue's own coverage of the wound, ignoring the others: the figure
  // that tells whether tracings of different tissues overlap.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of outline) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const target = options.samples ?? 40000;
  const step = Math.max(Math.sqrt(((maxX - minX) * (maxY - minY)) / target), 0.5);
  const own = WOUND_TISSUES.map(() => 0);
  let inWound = 0;
  if (patches.some(p => p.length)) {
    for (let y = minY + step / 2; y < maxY; y += step) {
      for (let x = minX + step / 2; x < maxX; x += step) {
        const q = { x, y };
        if (!pointInPolygon(q, outline)) continue;
        inWound++;
        patches.forEach((list, i) => {
          if (list.some(t => pointInPolygon(q, t.points))) own[i]++;
        });
      }
    }
  }
  const overlapTotalPercent = inWound > 0
    ? Math.round(own.reduce((s, n) => s + n, 0) / inWound * 1000) / 10
    : 0;

  const outsideOutline = patches.some(list =>
    list.some(t => t.points.some(p => !pointInPolygon(p, outline))));

  const fields = tissueFieldsFromComposition(composition);
  const tracedPercent = WOUND_TISSUES.reduce((s, k) => s + composition.percent[k], 0);
  const overHundred = overlapTotalPercent > 100.5;

  const warnings: string[] = [];
  if (overHundred) {
    warnings.push(
      `The tissue tracings overlap: on their own they add up to ${overlapTotalPercent}% of the wound. ` +
      'Each overlapping spot is counted once, for the smaller patch, so the entered figures total 100% or less.',
    );
  }
  if (outsideOutline) {
    warnings.push('Part of a tissue tracing lies outside the wound margin; only the part inside the margin is counted.');
  }

  const tissues = Object.fromEntries(WOUND_TISSUES.map((k, i) => [k, {
    patches: patches[i].length,
    areaCm2: composition.areaCm2[k],
    percent: composition.percent[k],
  }])) as GuidedTissueSummary['tissues'];

  return {
    tissues,
    fields,
    tracedPercent,
    untracedPercent: composition.unassignedPercent,
    overlapTotalPercent,
    overHundred,
    outsideOutline,
    warnings,
  };
}
