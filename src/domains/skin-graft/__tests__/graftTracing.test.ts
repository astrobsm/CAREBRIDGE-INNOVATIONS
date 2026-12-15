import { describe, expect, it } from 'vitest';
import { computePlanimetry, type Trace, type TraceRole } from '../../../services/planimetry';
import {
  DONOR_TRACE_KINDS, RECIPIENT_TRACE_KINDS, donorFigures, donorStageLabel, healingRate, recipientFigures,
} from '../services/graftTracing';

// 10 px per cm, so a 100 px square is 100 cm² and a 50 px square is 25 cm².
const PX = 10;
let n = 0;
const sq = (role: TraceRole, x: number, y: number, side: number): Trace => ({
  id: `t${n++}`, role,
  points: [{ x, y }, { x: x + side, y }, { x: x + side, y: y + side }, { x, y: y + side }],
});

describe('palettes', () => {
  it('a recipient site offers good take, suspicious and the lost-graft surfaces', () => {
    expect(RECIPIENT_TRACE_KINDS).toEqual(['graft_take', 'suspicious', 'raw', 'slough', 'necrotic', 'granulation']);
  });
  it('a donor site offers raw and epithelialised', () => {
    expect(DONOR_TRACE_KINDS).toContain('raw');
    expect(DONOR_TRACE_KINDS).toContain('epithelialised');
  });
});

describe('recipientFigures', () => {
  it('first assessment: percentages are over today\'s outline, good take inferred', () => {
    const p = computePlanimetry([
      sq('total', 0, 0, 100),          // 100 cm²
      sq('suspicious', 10, 10, 30),    // 9 cm²
      sq('raw', 60, 60, 20),           // 4 cm²
    ], PX);
    const f = recipientFigures(p, null);
    expect(f.denominatorIsToday).toBe(true);
    expect(f.denominatorCm2).toBe(100);
    expect(f.suspiciousAreaCm2).toBe(9);
    expect(f.lostAreaCm2).toBe(4);
    expect(f.goodTakeInferred).toBe(true);
    expect(f.goodTakeAreaCm2).toBe(87);
    expect(f.takePercent).toBe(87);
    expect(f.suspiciousPercent).toBe(9);
    expect(f.lostPercent).toBe(4);
    expect(f.healedPercent).toBe(96);
  });

  it('later: percentages are over the preserved baseline, not today\'s smaller outline', () => {
    const p = computePlanimetry([
      sq('total', 0, 0, 80),           // 64 cm² today
      sq('slough', 0, 0, 20),          // 4 cm²
      sq('necrotic', 40, 40, 20),      // 4 cm²
    ], PX);
    const f = recipientFigures(p, 100);
    expect(f.denominatorIsToday).toBe(false);
    expect(f.goodTakeAreaCm2).toBe(56);
    expect(f.takePercent).toBe(56);
    expect(f.lostPercent).toBe(8);
    expect(f.healedPercent).toBe(92);
  });

  it('traced good take is used as traced', () => {
    const p = computePlanimetry([
      sq('total', 0, 0, 100),
      sq('graft_take', 0, 0, 60),      // 36 cm²
    ], PX);
    const f = recipientFigures(p, 100);
    expect(f.goodTakeInferred).toBe(false);
    expect(f.takePercent).toBe(36);
  });

  it('granulating bed counts as graft lost', () => {
    const p = computePlanimetry([sq('total', 0, 0, 100), sq('granulation', 0, 0, 50)], PX);
    expect(recipientFigures(p, 100).lostPercent).toBe(25);
  });

  it('no scale: no figures', () => {
    const p = computePlanimetry([sq('total', 0, 0, 100)], null);
    const f = recipientFigures(p, 100);
    expect(f.takePercent).toBeNull();
    expect(f.healedPercent).toBeNull();
  });
});

describe('donorFigures', () => {
  it('epithelialised is the site less what is raw, when epithelium is not traced', () => {
    const p = computePlanimetry([sq('total', 0, 0, 100), sq('raw', 0, 0, 50)], PX);
    const f = donorFigures(p);
    expect(f.totalAreaCm2).toBe(100);
    expect(f.rawAreaCm2).toBe(25);
    expect(f.epithelializedInferred).toBe(true);
    expect(f.epithelializedPercent).toBe(75);
    expect(f.rawPercent).toBe(25);
  });

  it('traced epithelium is used as traced', () => {
    const p = computePlanimetry([
      sq('total', 0, 0, 100), sq('raw', 0, 0, 50), sq('epithelialised', 60, 60, 40),
    ], PX);
    const f = donorFigures(p);
    expect(f.epithelializedInferred).toBe(false);
    expect(f.epithelializedAreaCm2).toBe(16);
    expect(f.epithelializedPercent).toBe(16);
  });

  it('names the dressing stages', () => {
    expect(donorStageLabel('debulked')).toMatch(/Debulked/);
    expect(donorStageLabel(undefined)).toBeNull();
  });
});

describe('healingRate', () => {
  it('rate over the series and over the last interval', () => {
    const r = healingRate([
      { postOpDay: 5, healedPercent: 40, openAreaCm2: 60 },
      { postOpDay: 10, healedPercent: 70, openAreaCm2: 30 },
      { postOpDay: 12, healedPercent: 80, openAreaCm2: 20 },
    ]);
    expect(r).toEqual({ fromPod: 5, toPod: 12, percentPerDay: 5.7, areaCm2PerDay: 5.71, recentPercentPerDay: 5 });
  });

  it('a worsening site gives a negative rate', () => {
    const r = healingRate([
      { postOpDay: 5, healedPercent: 90, openAreaCm2: 10 },
      { postOpDay: 9, healedPercent: 70, openAreaCm2: 30 },
    ]);
    expect(r?.percentPerDay).toBe(-5);
    expect(r?.areaCm2PerDay).toBe(-5);
  });

  it('needs two measured points on different days', () => {
    expect(healingRate([{ postOpDay: 5, healedPercent: 40, openAreaCm2: 60 }])).toBeNull();
    expect(healingRate([
      { postOpDay: 5, healedPercent: 40, openAreaCm2: 60 },
      { postOpDay: 5, healedPercent: 50, openAreaCm2: 50 },
    ])).toBeNull();
    expect(healingRate([
      { postOpDay: 5, healedPercent: null, openAreaCm2: null },
      { postOpDay: 8, healedPercent: 50, openAreaCm2: 50 },
    ])).toBeNull();
  });
});
