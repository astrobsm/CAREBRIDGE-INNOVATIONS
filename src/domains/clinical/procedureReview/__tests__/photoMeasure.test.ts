import { describe, expect, it } from 'vitest';
import type { Trace } from '../../../../services/planimetry';
import { answersFromTracing, reviewArea, reviewAreaCm2, tracedFigures, ELLIPSE_FACTOR } from '../photoMeasure';
import { AREA_TRACED_FIELD, PHOTO_TAKEN_FIELD, TISSUE_PCT_FIELDS } from '../core/wound';
import { compareWithPrior } from '../engine';

const square = (x: number, y: number, side: number) => [
  { x, y }, { x: x + side, y }, { x: x + side, y: y + side }, { x, y: y + side },
];
const outline: Trace = { id: 't', role: 'total', points: square(0, 0, 100), label: 'Wound outline' };
const slough: Trace = { id: 's', role: 'slough', points: square(10, 10, 50), label: 'Slough' };

describe('measure from a photograph: the fill', () => {
  it('fills length, width, traced area and "photograph taken"; no tissue % without patches', () => {
    // 100 px square at 20 px/cm = a 5 cm square, 25 cm².
    const m = tracedFigures([outline], 'unassigned', 20)!;
    const a = answersFromTracing(m, { patchesTraced: false });
    expect(a[AREA_TRACED_FIELD]).toBe(25);
    expect(a[PHOTO_TAKEN_FIELD]).toBe('yes');
    // The tool's definition: longest dimension, and the widest span at right angles to it — the diagonal for both in a square.
    expect(a['core.wound_length']).toBe(7.1);
    expect(a['core.wound_width']).toBe(7.1);
    expect(a['core.wound_depth']).toBeUndefined();
    expect(Object.values(TISSUE_PCT_FIELDS).some(id => id in a)).toBe(false);
  });

  it('fills the tissue percentages to one decimal when patches were traced', () => {
    const m = tracedFigures([outline, slough], 'granulation', 20)!;
    const a = answersFromTracing(m, { patchesTraced: true });
    expect(a[TISSUE_PCT_FIELDS.slough]).toBe(25);
    expect(a[TISSUE_PCT_FIELDS.granulation]).toBe(75);
    expect(a[TISSUE_PCT_FIELDS.necrotic]).toBe(0);
    expect(a[TISSUE_PCT_FIELDS.epithelial]).toBe(0);
    for (const id of Object.values(TISSUE_PCT_FIELDS)) {
      expect(Number.isInteger(Math.round((a[id] as number) * 10))).toBe(true);
    }
  });

  it('measures nothing without a scale or an outline', () => {
    expect(tracedFigures([outline], 'unassigned', null)).toBeNull();
    expect(tracedFigures([slough], 'unassigned', 20)).toBeNull();
  });
});

describe('measure from a photograph: which area the review uses', () => {
  it('prefers the traced area, then the monitor area, then L × W × 0.785', () => {
    expect(reviewArea({ [AREA_TRACED_FIELD]: 9.4, 'core.wound_area': 12, 'core.wound_length': 4, 'core.wound_width': 3 }))
      .toEqual({ cm2: 9.4, source: 'traced' });
    expect(reviewArea({ 'core.wound_area': 12, 'core.wound_length': 4, 'core.wound_width': 3 })).toEqual({ cm2: 12, source: 'monitor' });
    expect(reviewArea({ 'core.wound_length': 4, 'core.wound_width': 3 })).toEqual({ cm2: Math.round(4 * 3 * ELLIPSE_FACTOR * 10) / 10, source: 'length_width' });
    expect(reviewAreaCm2({ 'core.wound_length': 4 })).toBeNull();
  });

  it('feeds the comparison with the last review', () => {
    const prior = [{ moduleId: 'wound_care_review', at: '2026-11-20T10:00:00.000Z', answers: { 'core.wound_length': 4, 'core.wound_width': 5 }, scores: [] }];
    const lines = compareWithPrior('wound_care_review', { [AREA_TRACED_FIELD]: 12.5, 'core.wound_length': 4, 'core.wound_width': 5 }, [], prior as never);
    const area = lines.find(l => l.label.startsWith('Wound area'))!;
    expect(area.before).toBe(15.7); // 4 × 5 × 0.785
    expect(area.now).toBe(12.5);    // traced
    expect(area.trend).toBe('better');
  });
});
