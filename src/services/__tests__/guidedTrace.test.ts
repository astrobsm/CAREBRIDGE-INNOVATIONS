/**
 * Guided tracing: the two-point scale, tapped-point polygons, and the tissue
 * percentages entered into the assessment. Checked against shapes whose areas
 * are known exactly.
 */

import { describe, it, expect } from 'vitest';
import {
  guidedTissueSummary,
  isNearPoint,
  parseLengthCm,
  pixelsPerCmFromPoints,
  polygonFromClicks,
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

describe('tissue percentages of the whole wound', () => {
  const wound = trace('total', rect(100, 100, 400, 400));            // 16 cm²
  const granulation = trace('granulation', rect(150, 150, 200, 200)); // 4 cm² = 25%
  const slough = trace('slough', rect(380, 380, 100, 100));          // 1 cm² = 6.25%

  it('enters each traced tissue as its share of the wound', () => {
    const s = guidedTissueSummary([wound, granulation], 100)!;
    expect(s.tissues.granulation.percent).toBe(25);
    expect(s.tissues.granulation.areaCm2).toBeCloseTo(4, 1);
    expect(s.tissues.granulation.patches).toBe(1);
    expect(s.fields).toEqual({ granulationPct: 25, sloughPct: 0, necroticPct: 0, epithelialPct: 0 });
    expect(s.tracedPercent).toBe(25);
    expect(s.untracedPercent).toBe(75);
    expect(s.overHundred).toBe(false);
    expect(s.warnings).toEqual([]);
  });

  it('keeps a running total as further tissues are traced', () => {
    const s = guidedTissueSummary([wound, granulation, slough], 100)!;
    expect(s.tissues.slough.percent).toBe(6);
    expect(s.tracedPercent).toBe(31);
    expect(s.tracedPercent + s.untracedPercent).toBe(100);
  });

  it('adds several patches of one tissue together', () => {
    const second = trace('granulation', rect(150, 380, 200, 100)); // 2 cm²
    const s = guidedTissueSummary([wound, granulation, second], 100)!;
    expect(s.tissues.granulation.patches).toBe(2);
    expect(s.tissues.granulation.percent).toBe(38); // 6 / 16 = 37.5%
  });

  it('maps each tissue to its assessment field', () => {
    expect(TISSUE_FIELD).toEqual({
      granulation: 'granulationPct', slough: 'sloughPct', necrotic: 'necroticPct', epithelialised: 'epithelialPct',
    });
    const c = tissueComposition([wound, granulation], 100, 'unassigned')!;
    expect(tissueFieldsFromComposition(c).granulationPct).toBe(25);
  });

  it('assigns the untraced remainder only when asked', () => {
    const s = guidedTissueSummary([wound, granulation], 100, 'epithelialised')!;
    expect(s.fields.epithelialPct).toBe(75);
    expect(s.untracedPercent).toBe(0);
  });

  it('clips a patch that overshoots the margin, and says so', () => {
    // Half of this 4 × 2 cm patch lies outside the wound.
    const overshoot = trace('slough', rect(300, 400, 400, 200));
    const s = guidedTissueSummary([wound, overshoot], 100)!;
    expect(s.tissues.slough.percent).toBe(13); // 2 cm² inside of 16 = 12.5%
    expect(s.outsideOutline).toBe(true);
    expect(s.warnings.join(' ')).toMatch(/outside the wound margin/);
  });

  it('warns when overlapping tissue tracings add up to more than the wound', () => {
    // Granulation over 3/4 of the wound, slough over 3/4: 150% between them.
    const g = trace('granulation', rect(100, 100, 400, 300));
    const sl = trace('slough', rect(100, 200, 400, 300));
    const s = guidedTissueSummary([wound, g, sl], 100)!;
    expect(s.overlapTotalPercent).toBeCloseTo(150, 0);
    expect(s.overHundred).toBe(true);
    expect(s.warnings[0]).toMatch(/overlap/);
    // What is entered never exceeds the wound.
    expect(s.tracedPercent).toBeLessThanOrEqual(100);
  });

  it('gives nothing without an outline', () => {
    expect(guidedTissueSummary([granulation], 100)).toBeNull();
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
