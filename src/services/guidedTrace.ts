/**
 * Guided tracing: two-point calibration, click-point polygons, and the tissue
 * percentages that follow from labelled patches.
 *
 * The flow this supports, as the clinician sees it:
 *  1. Tap one end of the reference marker, then the other. A straight line is
 *     drawn; its length in centimetres is typed in, and the scale follows.
 *  2. Trace the whole wound margin.
 *  3. Trace patches in any order — slough here, granulation there, wherever
 *     they lie — and say what each one is as it closes. Each adds to its
 *     tissue's running total, as cm² and as a share of the wound.
 *  4. Say what the untraced remainder mostly is (or leave it unassigned), and
 *     the four tissue percentages follow.
 *
 * Everything here is pure: image-pixel points in, numbers out. The drawing is
 * in WoundTracer; the area arithmetic is planimetry's.
 */

import {
  areaPx,
  pointInPolygon,
  roundToTotal,
  WOUND_TISSUES,
  type Point,
  type SurfaceKind,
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
export type TissueFieldKey =
  | 'granulationPct' | 'sloughPct' | 'necroticPct' | 'epithelialPct'
  | 'escharPct' | 'exposedBonePct' | 'exposedTendonPct' | 'exposedHardwarePct';

export const TISSUE_FIELD: Record<WoundTissue, TissueFieldKey> = {
  granulation: 'granulationPct',
  slough: 'sloughPct',
  necrotic: 'necroticPct',
  epithelialised: 'epithelialPct',
  eschar: 'escharPct',
  exposed_bone: 'exposedBonePct',
  exposed_tendon: 'exposedTendonPct',
  exposed_hardware: 'exposedHardwarePct',
};

/** The tissue % fields of the assessment, from a tissue composition. */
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

/**
 * Percentages to `decimals` places that sum to exactly `total`, by largest
 * remainder: 12.5 + 87.5 stays 100, and three equal thirds become
 * 33.4 + 33.3 + 33.3 rather than 99.9.
 */
export function roundPercentsToTotal(values: number[], total = 100, decimals = 1): number[] {
  const f = 10 ** decimals;
  return roundToTotal(values, total * f).map(v => v / f);
}

/** One labelled patch, and what it adds to its tissue. */
export interface PatchShare {
  id: string;
  role: SurfaceKind;
  /** The patch as drawn. */
  drawnAreaCm2: number | null;
  /** What it adds: the part inside the wound margin not already labelled. */
  countedAreaCm2: number | null;
  /** That counted part as a share of the whole wound (one decimal, not rounded to a total). */
  countedPercent: number;
  /** Share of the drawn patch lying outside the wound margin (0–1). */
  outsideFraction: number;
  /** Share of the drawn patch over area another patch had already labelled (0–1). */
  overlapFraction: number;
}

export interface TissueTally {
  /** Patches labelled with this tissue. */
  patches: number;
  /** Their counted area, and its share of the wound before the remainder. */
  tracedAreaCm2: number | null;
  tracedPercent: number;
  /** The untraced remainder added to this tissue, when it was assigned here. */
  remainderAreaCm2: number | null;
  remainderPercent: number;
  /** What is entered in the assessment: traced plus any remainder. */
  areaCm2: number | null;
  percent: number;
}

export interface PatchComposition {
  woundAreaCm2: number | null;
  patches: PatchShare[];
  tissues: Record<WoundTissue, TissueTally>;
  /** Part of the wound no patch covers. */
  untracedAreaCm2: number | null;
  untracedPercent: number;
  /** Sum of the traced shares (before the remainder). */
  tracedPercent: number;
  remainder: TissueRemainder;
  /** The four percentages as entered. With `unassignedPercent` they sum to exactly 100. */
  percent: Record<WoundTissue, number>;
  unassignedPercent: number;
  fields: Record<TissueFieldKey, number>;
  /** Area a later patch drew over that was already labelled, counted once. */
  overlapAreaCm2: number | null;
  overlapPercent: number;
  /** Some patch extends beyond the wound margin; only the part inside counts. */
  outsideOutline: boolean;
  warnings: string[];
}

const isTissueRole = (r: string): r is WoundTissue => (WOUND_TISSUES as readonly string[]).includes(r);

/**
 * The tissue figures from labelled patches traced in any order.
 *
 * Each patch adds to its tissue the part of it that lies inside the wound
 * margin and that no other patch has already labelled:
 *  - a patch drawn over the margin counts only for the part inside;
 *  - where a later patch overlaps an earlier one, the overlap keeps the label
 *    it already had: the later patch adds only the new area, and the overlap
 *    is reported so the clinician can check it;
 *  - a patch drawn wholly inside another is an island: that spot takes the
 *    island's label, and the surrounding patch counts round it (a slough
 *    island on a granulation bed, whichever was traced first).
 * Whatever no patch covers is the untraced remainder: added to one tissue when
 * the clinician says what it mostly is, or left unassigned.
 *
 * Areas come from the drawn polygon itself; only the share of a patch lost to
 * the margin or to another patch is found by sampling, so a patch clear of
 * both counts its exact area. Percentages are given to one decimal and,
 * with the unassigned part, sum to exactly 100 by largest remainder.
 *
 * Patches of a surface that is not one of the four recorded tissues (raw, on
 * a donor site) count as untraced. Null without a single closed outline.
 */
export function patchComposition(
  traces: Trace[],
  pixelsPerCm: number | null,
  remainder: TissueRemainder = 'unassigned',
  options: { samplesPerPatch?: number } = {},
): PatchComposition | null {
  const outlines = traces.filter(t => t.role === 'total');
  if (outlines.length !== 1) return null;
  const outline = outlines[0].points;
  const outlinePx = outline.length >= 3 ? areaPx(outline) : 0;
  if (!(outlinePx > 0)) return null;

  const scaleOk = pixelsPerCm !== null && Number.isFinite(pixelsPerCm) && pixelsPerCm > 0;
  const toCm2 = (px: number): number | null => (scaleOk ? round2(px / (pixelsPerCm! * pixelsPerCm!)) : null);

  const patches = traces
    .filter(t => t.role !== 'total' && isTissueRole(t.role) && t.points.length >= 3)
    .map(t => ({ trace: t, px: areaPx(t.points), box: bounds(t.points) }))
    .filter(p => p.px > 0);

  // Which patch lies wholly inside which: an island is drawn within its bed.
  const within = patches.map((a, i) => patches.map((b, j) =>
    i !== j && a.px < b.px && a.trace.points.every(q => pointInPolygon(q, b.trace.points))));
  const depth = within.map(row => row.filter(Boolean).length);
  // Who keeps a spot two patches both cover: the innermost, then the earlier.
  const rank = patches.map((_, i) => i)
    .sort((a, b) => depth[b] - depth[a] || a - b)
    .reduce<number[]>((r, idx, pos) => { r[idx] = pos; return r; }, []);

  const target = options.samplesPerPatch ?? 10000;
  const shares = patches.map((p, i) => {
    const { minX, maxX, minY, maxY } = p.box;
    const step = Math.max(Math.sqrt(((maxX - minX) * (maxY - minY)) / target), 0.25);
    let n = 0, outside = 0, overlap = 0, kept = 0;
    for (let y = minY + step / 2; y < maxY; y += step) {
      for (let x = minX + step / 2; x < maxX; x += step) {
        const q = { x, y };
        if (!pointInPolygon(q, p.trace.points)) continue;
        n++;
        if (!pointInPolygon(q, outline)) { outside++; continue; }
        const claimant = patches.findIndex((o, j) => rank[j] < rank[i] && inBox(q, o.box) && pointInPolygon(q, o.trace.points));
        if (claimant < 0) kept++;
        // An island inside this patch takes its spot: not an overlap.
        else if (!within[claimant][i]) overlap++;
      }
    }
    const keptPx = n ? p.px * (kept / n) : 0;
    return {
      p, keptPx,
      // A patch clear of the margin and of every other patch counts its exact
      // drawn area; only a partly lost one is a sampled estimate.
      estimated: n > 0 && kept < n,
      outsideFraction: n ? outside / n : 0,
      overlapFraction: n ? overlap / n : 0,
      overlapPx: n ? p.px * (overlap / n) : 0,
    };
  });

  // Sampling can leave the counted patches a hair over the whole wound. The
  // excess is estimation error, so it comes off the estimated patches, never
  // off one whose area is exact.
  const keptSum = shares.reduce((a, s) => a + s.keptPx, 0);
  if (keptSum > outlinePx) {
    const excess = keptSum - outlinePx;
    const estimatedSum = shares.reduce((a, s) => a + (s.estimated ? s.keptPx : 0), 0);
    for (const s of shares) {
      const weight = estimatedSum > 0 ? (s.estimated ? s.keptPx / estimatedSum : 0) : s.keptPx / keptSum;
      s.keptPx = Math.max(0, s.keptPx - excess * weight);
    }
  }

  const tracedPx = Object.fromEntries(WOUND_TISSUES.map(k => [k, 0])) as Record<WoundTissue, number>;
  const counts = Object.fromEntries(WOUND_TISSUES.map(k => [k, 0])) as Record<WoundTissue, number>;
  for (const s of shares) {
    const k = s.p.trace.role as WoundTissue;
    tracedPx[k] += s.keptPx;
    counts[k]++;
  }
  const tracedSum = WOUND_TISSUES.reduce((a, k) => a + tracedPx[k], 0);
  const untracedPx = Math.max(0, outlinePx - tracedSum);

  const traced = roundPercentsToTotal([...WOUND_TISSUES.map(k => tracedPx[k]), untracedPx]);
  const finalPx = WOUND_TISSUES.map(k => tracedPx[k] + (remainder === k ? untracedPx : 0));
  const final = roundPercentsToTotal([...finalPx, remainder === 'unassigned' ? untracedPx : 0]);

  const tissues = Object.fromEntries(WOUND_TISSUES.map((k, i) => {
    const toRemainder = remainder === k;
    return [k, {
      patches: counts[k],
      tracedAreaCm2: toCm2(tracedPx[k]),
      tracedPercent: traced[i],
      remainderAreaCm2: toRemainder ? toCm2(untracedPx) : (scaleOk ? 0 : null),
      remainderPercent: toRemainder ? Math.round((final[i] - traced[i]) * 10) / 10 : 0,
      areaCm2: toCm2(finalPx[i]),
      percent: final[i],
    }];
  })) as Record<WoundTissue, TissueTally>;

  const percent = Object.fromEntries(WOUND_TISSUES.map((k, i) => [k, final[i]])) as Record<WoundTissue, number>;
  const fields = Object.fromEntries(WOUND_TISSUES.map((k, i) => [TISSUE_FIELD[k], final[i]])) as Record<TissueFieldKey, number>;

  const overlapPx = shares.reduce((a, s) => a + s.overlapPx, 0);
  const overlapPercent = Math.round((overlapPx / outlinePx) * 1000) / 10;
  const outsideOutline = shares.some(s => s.outsideFraction > 0.02);

  const warnings: string[] = [];
  if (overlapPercent >= 0.5) {
    const amount = scaleOk ? `${toCm2(overlapPx)!.toFixed(2)} cm² (${overlapPercent}% of the wound)` : `${overlapPercent}% of the wound`;
    warnings.push(
      `Patches overlap: ${amount} was drawn over area already labelled. It is counted once, ` +
      'for the patch traced first, so nothing is double-counted. Check the overlapping patch.',
    );
  }
  if (outsideOutline) {
    warnings.push('Part of a patch lies outside the wound margin; only the part inside the margin is counted.');
  }

  return {
    woundAreaCm2: toCm2(outlinePx),
    patches: shares.map(s => ({
      id: s.p.trace.id,
      role: s.p.trace.role as SurfaceKind,
      drawnAreaCm2: toCm2(s.p.px),
      countedAreaCm2: toCm2(s.keptPx),
      countedPercent: Math.round((s.keptPx / outlinePx) * 1000) / 10,
      outsideFraction: s.outsideFraction,
      overlapFraction: s.overlapFraction,
    })),
    tissues,
    untracedAreaCm2: toCm2(untracedPx),
    untracedPercent: traced[WOUND_TISSUES.length],
    tracedPercent: Math.round(traced.slice(0, WOUND_TISSUES.length).reduce((a, v) => a + v, 0) * 10) / 10,
    remainder,
    percent,
    unassignedPercent: final[WOUND_TISSUES.length],
    fields,
    overlapAreaCm2: toCm2(overlapPx),
    overlapPercent,
    outsideOutline,
    warnings,
  };
}

/**
 * The patch a tap lands on: the innermost (smallest) one containing it, so an
 * island can be picked out of its bed. Null when the tap is on no patch.
 */
export function patchAtPoint(traces: Trace[], p: Point): Trace | null {
  let best: Trace | null = null, bestArea = Infinity;
  for (const t of traces) {
    if (t.role === 'total' || t.points.length < 3 || !pointInPolygon(p, t.points)) continue;
    const a = areaPx(t.points);
    if (a < bestArea) { best = t; bestArea = a; }
  }
  return best;
}

/** Give a patch a new label. The label text follows the role. */
export function relabelPatch(traces: Trace[], id: string, role: SurfaceKind, label?: string): Trace[] {
  return traces.map(t => (t.id === id && t.role !== 'total' ? { ...t, role, label: label ?? t.label } : t));
}

/** Remove a patch; the outline cannot be removed this way. */
export function deletePatch(traces: Trace[], id: string): Trace[] {
  return traces.filter(t => t.id !== id || t.role === 'total');
}

function bounds(points: Point[]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

const inBox = (q: Point, b: ReturnType<typeof bounds>) =>
  q.x >= b.minX && q.x <= b.maxX && q.y >= b.minY && q.y <= b.maxY;

const round2 = (v: number) => Math.round(v * 100) / 100;
