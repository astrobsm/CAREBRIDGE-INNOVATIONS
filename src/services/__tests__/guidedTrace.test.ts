/**
 * Guided tracing: the two-point scale, tapped-point polygons, and the tissue
 * percentages entered into the assessment from labelled patches. Checked against shapes whose areas
 * are known exactly.
 */

import { describe, it, expect } from 'vitest';
import {
  deletePatch,
  isNearPoint,
  parseLengthCm,
  patchAtPoint,
  patchComposition,
  pixelsPerCmFromPoints,
  polygonFromClicks,
  relabelPatch,
  roundPercentsToTotal,
  SCALE_QUICK_PICKS,
  TISSUE_FIELD,
  tissueFieldsFromComposition,
  tissuePercentTotal,
  tissueTotalWarning,
} from '../guidedTrace';
import { computePlanimetry, tissueComposition, traceDimensionsCm, type Point, type Trace } from '../planimetry';
import { CALIBRATION_MARKER } from '../woundMeasurementEngine';

const rect = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
];
const trace = (role: Trace['role'], points: Point[]): Trace => ({ id: `${role}-${points[0].x}-${points[0].y}`, role, points });

describe('two-point calibration', () => {
  it('gives pixels per cm from the two ends and the stated length', () => {
    // 200 px drawn across a 2 cm bar: 100 px/cm.
    expect(pixelsPerCmFromPoints({ x: 50, y: 40 }, { x: 250, y: 40 }, 2)).toBe(100);
    // Direction does not matter, and a diagonal is measured along its length.
    expect(pixelsPerCmFromPoints({ x: 0, y: 0 }, { x: 300, y: 400 }, 5)).toBe(100);
    expect(pixelsPerCmFromPoints({ x: 300, y: 400 }, { x: 0, y: 0 }, 5)).toBe(100);
  });

  it('refuses a line with no length, or a length that is not a length', () => {
    expect(pixelsPerCmFromPoints({ x: 10, y: 10 }, { x: 10, y: 10 }, 2)).toBeNull();
    expect(pixelsPerCmFromPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, 0)).toBeNull();
    expect(pixelsPerCmFromPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, -1)).toBeNull();
    expect(pixelsPerCmFromPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, NaN)).toBeNull();
    expect(pixelsPerCmFromPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, 1000)).toBeNull();
  });

  it('reads typed lengths, including a comma as the decimal mark', () => {
    expect(parseLengthCm('2')).toBe(2);
    expect(parseLengthCm(' 8.56 ')).toBe(8.56);
    expect(parseLengthCm('2,5')).toBe(2.5);
    expect(parseLengthCm('')).toBeNull();
    expect(parseLengthCm('0')).toBeNull();
    expect(parseLengthCm('abc')).toBeNull();
  });

  it('offers the printed green markers at their real lengths', () => {
    const cm = SCALE_QUICK_PICKS.map(q => q.cm);
    expect(cm).toContain(CALIBRATION_MARKER.sizeMm / 10);
    expect(cm).toContain(CALIBRATION_MARKER.largeSizeMm / 10);
    expect(cm).toContain(1);
    expect(cm).toContain(8.56);
  });
});

describe('polygon from tapped points', () => {
  it('joins taps into a closed ring with the closing edge implied', () => {
    const taps = rect(100, 100, 400, 400);
    expect(polygonFromClicks(taps)).toEqual(taps);
  });

  it('drops a final tap back on the first point, and repeated taps', () => {
    const taps = [
      { x: 100, y: 100 }, { x: 100.2, y: 100.1 }, { x: 500, y: 100 }, { x: 500, y: 500 },
      { x: 500, y: 500 }, { x: 100, y: 500 }, { x: 100.3, y: 99.8 },
    ];
    expect(polygonFromClicks(taps)).toEqual(rect(100, 100, 400, 400));
  });

  it('gives no ring from fewer than three points, or points in a line', () => {
    expect(polygonFromClicks([{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBeNull();
    expect(polygonFromClicks([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }])).toBeNull();
    expect(polygonFromClicks([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }])).toBeNull();
  });

  it('measures the same as the shape it outlines', () => {
    // A 4 × 4 cm square at 100 px/cm, tapped corner by corner.
    const ring = polygonFromClicks(rect(100, 100, 400, 400))!;
    const r = computePlanimetry([trace('total', ring)], 100);
    expect(r.totalAreaCm2).toBe(16);
    expect(r.totalPerimeterCm).toBe(16);
    expect(traceDimensionsCm(ring, 100)?.lengthCm).toBeCloseTo(5.66, 2); // the diagonal
  });

  it('closes when the tap lands within reach of the first point', () => {
    expect(isNearPoint({ x: 105, y: 104 }, { x: 100, y: 100 }, 18)).toBe(true);
    expect(isNearPoint({ x: 130, y: 100 }, { x: 100, y: 100 }, 18)).toBe(false);
  });
});

describe('labelled patches, traced in any order', () => {
  // A 2 × 2 cm wound at 100 px/cm: 4 cm².
  const wound = trace('total', rect(100, 100, 200, 200));
  // Two separate 0.5 × 0.5 cm slough patches and a 1 × 1 cm granulation patch.
  const slough1 = trace('slough', rect(110, 110, 50, 50));
  const slough2 = trace('slough', rect(230, 230, 50, 50));
  const gran = trace('granulation', rect(170, 110, 100, 100));
  const traces = [wound, slough1, gran, slough2];

  it('adds each patch to its tissue: cumulative cm² and % of the whole wound', () => {
    const c = patchComposition(traces, 100)!;
    expect(c.woundAreaCm2).toBe(4);
    expect(c.tissues.slough.patches).toBe(2);
    expect(c.tissues.slough.tracedAreaCm2).toBe(0.5);
    expect(c.tissues.slough.tracedPercent).toBe(12.5);
    expect(c.tissues.granulation.tracedAreaCm2).toBe(1);
    expect(c.tissues.granulation.tracedPercent).toBe(25);
    expect(c.tissues.necrotic.patches).toBe(0);
    expect(c.untracedAreaCm2).toBe(2.5);
    expect(c.untracedPercent).toBe(62.5);
    expect(c.tracedPercent).toBe(37.5);
    expect(c.warnings).toEqual([]);
  });

  it('gives the running total after every patch, whatever the order', () => {
    const after1 = patchComposition([wound, slough1], 100)!;
    expect(after1.tissues.slough.tracedPercent).toBe(6.3); // 6.25, rounded so the whole is 100
    expect(after1.tissues.slough.tracedPercent + after1.untracedPercent).toBe(100);
    const reordered = patchComposition([wound, slough2, gran, slough1], 100)!;
    expect(reordered.tissues.slough.tracedPercent).toBe(12.5);
    expect(reordered.tissues.granulation.tracedPercent).toBe(25);
  });

  it('leaves the remainder unassigned unless told: the entered figures total under 100', () => {
    const c = patchComposition(traces, 100, 'unassigned')!;
    expect(c.fields).toEqual({ granulationPct: 25, sloughPct: 12.5, necroticPct: 0, epithelialPct: 0, escharPct: 0, exposedBonePct: 0, exposedTendonPct: 0, exposedHardwarePct: 0 });
    expect(c.unassignedPercent).toBe(62.5);
    expect(c.tissues.granulation.remainderPercent).toBe(0);
  });

  it('adds the remainder to the tissue it mostly is, and the figures total exactly 100', () => {
    const c = patchComposition(traces, 100, 'granulation')!;
    expect(c.percent.granulation).toBe(87.5);
    expect(c.percent.slough).toBe(12.5);
    expect(c.unassignedPercent).toBe(0);
    expect(c.tissues.granulation.tracedPercent).toBe(25);
    expect(c.tissues.granulation.remainderPercent).toBe(62.5);
    expect(c.tissues.granulation.remainderAreaCm2).toBe(2.5);
    expect(c.tissues.granulation.areaCm2).toBe(3.5);
    expect(tissuePercentTotal(c.fields)).toBe(100);
  });

  it('rounds by largest remainder so an assigned split sums to exactly 100', () => {
    // Thirds of a 3 × 1 cm wound: 33.3 + 33.3 + 33.3 would read as 99.9.
    const w = trace('total', rect(0, 0, 300, 100));
    const s = trace('slough', rect(0, 0, 100, 100));
    const n = trace('necrotic', rect(100, 0, 100, 100));
    const c = patchComposition([w, s, n], 100, 'granulation')!;
    expect(c.percent.slough + c.percent.necrotic + c.percent.granulation).toBeCloseTo(100, 10);
    expect([c.percent.slough, c.percent.necrotic, c.percent.granulation].sort()).toEqual([33.3, 33.3, 33.4]);
    expect(roundPercentsToTotal([1, 1, 1])).toEqual([33.4, 33.3, 33.3]);
    expect(roundPercentsToTotal([1, 7])).toEqual([12.5, 87.5]);
    expect(roundPercentsToTotal([0, 0])).toEqual([0, 0]);
  });

  it('relabels and deletes a patch, and the totals follow', () => {
    const relabelled = relabelPatch(traces, slough2.id, 'necrotic', 'Necrotic');
    const c = patchComposition(relabelled, 100)!;
    // 6.25% each: one rounds up and one down, so together they stay 12.5.
    expect([c.tissues.slough.tracedPercent, c.tissues.necrotic.tracedPercent].sort()).toEqual([6.2, 6.3]);
    expect(c.tissues.granulation.tracedPercent).toBe(25);
    expect(relabelled.find(t => t.id === slough2.id)?.label).toBe('Necrotic');
    const deleted = patchComposition(deletePatch(traces, gran.id), 100)!;
    expect(deleted.tissues.granulation.patches).toBe(0);
    expect(deleted.tissues.granulation.tracedPercent).toBe(0);
    expect(deleted.untracedPercent).toBe(87.5);
    // The outline is not a patch: neither relabelled nor deleted this way.
    expect(deletePatch(traces, wound.id)).toHaveLength(4);
    expect(relabelPatch(traces, wound.id, 'slough')[0].role).toBe('total');
  });

  it('picks the innermost patch under a tap', () => {
    const bed = trace('granulation', rect(100, 100, 200, 200));
    const island = trace('slough', rect(150, 150, 50, 50));
    expect(patchAtPoint([wound, bed, island], { x: 160, y: 160 })?.id).toBe(island.id);
    expect(patchAtPoint([wound, bed, island], { x: 280, y: 280 })?.id).toBe(bed.id);
    expect(patchAtPoint([wound, slough1], { x: 290, y: 290 })).toBeNull();
  });

  it('counts only the part of a patch inside the margin, and says so', () => {
    // A 1 × 1 cm patch, half of it beyond the right-hand edge.
    const over = trace('slough', rect(250, 150, 100, 100));
    const c = patchComposition([wound, over], 100)!;
    expect(c.tissues.slough.tracedAreaCm2).toBeCloseTo(0.5, 2);
    expect(c.tissues.slough.tracedPercent).toBeCloseTo(12.5, 1);
    expect(c.outsideOutline).toBe(true);
    expect(c.warnings.join(' ')).toMatch(/outside the wound margin/);
  });

  it('counts an overlap once, for the patch traced first, and warns', () => {
    // Granulation 1 × 1 cm, then slough 1 × 1 cm drawn half over it.
    const g = trace('granulation', rect(100, 100, 100, 100));
    const sl = trace('slough', rect(150, 100, 100, 100));
    const c = patchComposition([wound, g, sl], 100)!;
    expect(c.tissues.granulation.tracedPercent).toBeCloseTo(25, 1);   // keeps all of its area
    expect(c.tissues.slough.tracedPercent).toBeCloseTo(12.5, 1);      // only the new half
    expect(c.overlapPercent).toBeCloseTo(12.5, 0);
    expect(c.warnings[0]).toMatch(/counted once/);
    expect(c.patches.find(p => p.id === sl.id)!.overlapFraction).toBeCloseTo(0.5, 1);
    // Traced the other way round, the slough keeps the overlap.
    const r = patchComposition([wound, sl, g], 100)!;
    expect(r.tissues.slough.tracedPercent).toBeCloseTo(25, 1);
    expect(r.tissues.granulation.tracedPercent).toBeCloseTo(12.5, 1);
    // Never more than the wound.
    expect(c.tracedPercent).toBeLessThanOrEqual(100);
  });

  it('treats a patch wholly inside another as an island, whichever was traced first', () => {
    const bed = trace('granulation', rect(100, 100, 200, 200)); // the whole wound
    const island = trace('slough', rect(150, 150, 100, 100));   // 1 cm², 25%
    for (const order of [[wound, bed, island], [wound, island, bed]]) {
      const c = patchComposition(order, 100)!;
      expect(c.tissues.slough.tracedPercent).toBe(25);
      expect(c.tissues.granulation.tracedPercent).toBeCloseTo(75, 1);
      expect(c.overlapPercent).toBe(0);
      expect(c.warnings).toEqual([]);
    }
  });

  it('gives areas only with a scale, but percentages either way', () => {
    const c = patchComposition(traces, null, 'granulation')!;
    expect(c.woundAreaCm2).toBeNull();
    expect(c.tissues.slough.tracedAreaCm2).toBeNull();
    expect(c.percent.granulation).toBe(87.5);
  });

  it('maps each tissue to its assessment field', () => {
    expect(TISSUE_FIELD).toEqual({
      granulation: 'granulationPct', slough: 'sloughPct', necrotic: 'necroticPct', epithelialised: 'epithelialPct',
      eschar: 'escharPct', exposed_bone: 'exposedBonePct', exposed_tendon: 'exposedTendonPct',
      exposed_hardware: 'exposedHardwarePct',
    });
    const c = tissueComposition([wound, gran], 100, 'unassigned')!;
    expect(tissueFieldsFromComposition(c).granulationPct).toBe(25);
  });

  it('gives nothing without a single outline', () => {
    expect(patchComposition([slough1], 100)).toBeNull();
    expect(patchComposition([wound, trace('total', rect(0, 0, 10, 10)), slough1], 100)).toBeNull();
  });
});

describe('the over-100% check on the % fields', () => {
  it('sums whichever fields hold a number', () => {
    expect(tissuePercentTotal({ granulationPct: 60, sloughPct: 30 })).toBe(90);
    expect(tissuePercentTotal({ granulationPct: 60, sloughPct: null, necroticPct: undefined })).toBe(60);
    expect(tissuePercentTotal({})).toBe(0);
  });

  it('warns past 100%, not at it', () => {
    expect(tissueTotalWarning(100)).toBeNull();
    expect(tissueTotalWarning(tissuePercentTotal({ granulationPct: 70, sloughPct: 40 }))).toMatch(/110%/);
  });
});
