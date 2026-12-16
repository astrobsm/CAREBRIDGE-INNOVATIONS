/**
 * The owner's wound tissue types (16 Dec 2026): eschar beside necrotic;
 * exposed bone, tendon and hardware each traced as their own share; the
 * untraced remainder goes to granulation, slough, eschar or epithelialised;
 * a foreign body is a tick-box finding with a note, never a percentage.
 */
import { describe, it, expect } from 'vitest';
import {
  REMAINDER_TISSUES,
  WOUND_TISSUES,
  tissueComposition,
  type Point,
  type Trace,
  type TraceRole,
} from '../../../services/planimetry';
import { assessmentFieldValues, measurementFromTraces } from '../services/assessmentForm';
import { WOUND_TISSUE_FIELDS, hasTissueSplit, tissueSplitText } from '../tissueFields';
import { bedStatesFrom } from '../../../data/woundFormulary';

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];
let n = 0;
const trace = (role: TraceRole, points: Point[]): Trace => ({ id: `t${n++}`, role, points });

// 10 px/cm: a 100×100 px wound is 10×10 cm = 100 cm², so 1 cm² = 1%.
const wound = trace('total', rect(0, 0, 100, 100));
const bone = trace('exposed_bone' as TraceRole, rect(0, 0, 20, 10));      // 2 cm² = 2%
const tendon = trace('exposed_tendon' as TraceRole, rect(20, 0, 40, 20)); // 4 cm² = 4%
const plate = trace('exposed_hardware' as TraceRole, rect(40, 0, 50, 10)); // 1 cm² = 1%
const eschar = trace('eschar' as TraceRole, rect(0, 50, 50, 100));        // 25 cm² = 25%

describe('the tissue list', () => {
  it('has eschar and the three exposed structures beside the original four', () => {
    expect([...WOUND_TISSUES]).toEqual(expect.arrayContaining([
      'granulation', 'slough', 'necrotic', 'eschar', 'epithelialised',
      'exposed_bone', 'exposed_tendon', 'exposed_hardware',
    ]));
    expect(WOUND_TISSUES).toHaveLength(8);
  });

  it('offers the remainder only to granulation, slough, eschar and epithelialised', () => {
    expect([...REMAINDER_TISSUES]).toEqual(['granulation', 'slough', 'eschar', 'epithelialised']);
  });

  it('gives every tissue a form field, a label and a colour', () => {
    expect(WOUND_TISSUE_FIELDS.map(t => t.label)).toEqual([
      'Granulation', 'Slough', 'Necrotic', 'Eschar', 'Epithelial',
      'Exposed bone', 'Exposed tendon', 'Exposed hardware',
    ]);
    for (const t of WOUND_TISSUE_FIELDS) expect(t.bar).toMatch(/^bg-/);
  });
});

describe('tracing the new tissues', () => {
  it('measures each exposed structure and eschar as its own share', () => {
    const c = tissueComposition([wound, bone, tendon, plate, eschar], 10, 'granulation')!;
    expect(c.percent.exposed_bone).toBeCloseTo(2, 0);
    expect(c.percent.exposed_tendon).toBeCloseTo(4, 0);
    expect(c.percent.exposed_hardware).toBeCloseTo(1, 0);
    expect(c.percent.eschar).toBeCloseTo(25, 0);
    expect(c.percent.granulation).toBeCloseTo(68, 0);
    const sum = Object.values(c.percent).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(100, 0);
  });

  it('can hand the remainder to eschar', () => {
    const c = tissueComposition([wound, bone], 10, 'eschar')!;
    expect(c.percent.eschar).toBeCloseTo(98, 0);
    expect(c.percent.exposed_bone).toBeCloseTo(2, 0);
    expect(c.unassignedPercent).toBe(0);
  });

  it('still computes an older tracing whose remainder was necrotic', () => {
    const c = tissueComposition([wound], 10, 'necrotic')!;
    expect(c.percent.necrotic).toBe(100);
  });

  it('fills the new assessment fields from the tracing', () => {
    const m = measurementFromTraces([wound, bone, tendon, plate, eschar], 'granulation', 10)!;
    const a = m.apply({});
    expect(a.exposedBonePct).toBeCloseTo(2, 0);
    expect(a.exposedTendonPct).toBeCloseTo(4, 0);
    expect(a.exposedHardwarePct).toBeCloseTo(1, 0);
    expect(a.escharPct).toBeCloseTo(25, 0);
    expect(a.granulationPct).toBeCloseTo(68, 0);
  });
});

describe('saving', () => {
  const opts = { areaCm2: 12, calibrationType: 'ruler', scaleReliable: true };

  it('keeps the new percentages and the foreign body with its note', () => {
    const v = assessmentFieldValues({
      escharPct: 30, exposedBonePct: 5, exposedTendonPct: 0, exposedHardwarePct: 2,
      foreignBody: true, foreignBodyNote: '  retained suture  ',
    }, opts);
    expect(v).toMatchObject({
      escharPct: 30, exposedBonePct: 5, exposedTendonPct: 0, exposedHardwarePct: 2,
      foreignBody: true, foreignBodyNote: 'retained suture',
    });
  });

  it('drops the note when the foreign body is not ticked', () => {
    const v = assessmentFieldValues({ foreignBody: false, foreignBodyNote: 'gravel' }, opts);
    expect(v.foreignBody).toBe(false);
    expect(v.foreignBodyNote).toBeUndefined();
  });

  it('leaves a share blank rather than 0 when nothing was entered', () => {
    const v = assessmentFieldValues({}, opts);
    expect(v.escharPct).toBeNull();
    expect(v.exposedBonePct).toBeNull();
  });
});

describe('what the rest of the app reads', () => {
  it('shows a split that has only the new tissues', () => {
    expect(hasTissueSplit({ exposedBonePct: 10 })).toBe(true);
    expect(hasTissueSplit({})).toBe(false);
    expect(tissueSplitText({ granulationPct: 60, escharPct: 30, exposedBonePct: 10, sloughPct: 0 }))
      .toBe('Granulation 60%, Eschar 30%, Exposed bone 10%');
  });

  it('treats eschar as non-viable tissue for the dressing suggestion', () => {
    expect(bedStatesFrom({ escharPct: 20 })).toContain('slough');
    expect(bedStatesFrom({ escharPct: 0 })).toEqual(['dry']);
  });
});
