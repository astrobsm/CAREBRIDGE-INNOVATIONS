import { describe, it, expect } from 'vitest';
import type { Investigation } from '../../../types';
import { allSeries, buildSeries, chartDomain, resultsSince, type Series } from '../series';
import { buildInterpretPayload, changeOf, interpretSeries, interpretationNote, parseInterpretReply, readComponent, trendOf, INTERPRET_SYSTEM_PROMPT } from '../interpret';

const d = (day: number, h = 8) => new Date(2026, 10, day, h, 0);
const inv = (id: string, at: Date, results: Array<Record<string, unknown>>, extra: Partial<Investigation> = {}) =>
  ({ id, patientId: 'P1', hospitalId: 'H', status: 'completed', completedAt: at, requestedAt: at, createdAt: at, updatedAt: at, results, ...extra } as unknown as Investigation);

const series = (key: string, label: string, unit: string, values: Array<[number, number]>, range?: { low?: number; high?: number }): Series => ({
  key, label, unit, panelId: 'other', panelLabel: 'Other', range,
  points: values.map(([day, value]) => ({ t: d(day).getTime(), at: d(day).toISOString(), value, investigationId: `i${day}` })),
});

describe('buildSeries', () => {
  const invs = [
    // Three paths, three spellings, two units, one series.
    inv('a', d(20), [{ parameter: 'Hemoglobin', value: 10.2, unit: 'g/dL', flag: 'L' }, { parameter: 'Potassium', value: '4.1' }]),
    inv('b', d(22), [{ parameter: 'Haemoglobin', parameterId: 'hb', value: 92, unit: 'g/L' }, { parameter: 'Creatinine', value: 1.2, unit: 'mg/dL' }]),
    inv('c', d(24), [{ parameter: 'Hb', value: '7.9 L', resultDate: d(24, 6) }, { parameter: 'Urine protein', value: '++' }, { parameter: 'Odd marker', value: 5, unit: 'u', referenceRange: '1 - 4' }]),
    inv('x', d(25), [{ parameter: 'Potassium', value: 9 }], { status: 'cancelled' }),
    inv('y', d(25), [], { status: 'requested' }),
  ];
  const panels = buildSeries(invs, { sex: 'female' });
  const flat = allSeries(panels);
  const hb = flat.find(s => s.key === 'hb')!;

  it('merges names and units into one canonical series, oldest first', () => {
    expect(hb.points.map(p => p.value)).toEqual([10.2, 9.2, 7.9]);
    expect(hb.unit).toBe('g/dL');
    expect(hb.points[2].at).toBe(d(24, 6).toISOString());
    expect(flat.find(s => s.key === 'creatinine')!.points[0].value).toBeCloseTo(106.08);
    expect(flat.find(s => s.key === 'creatinine')!.unit).toBe('µmol/L');
  });
  it('keeps stored flags and grades the rest, with the sex-specific range', () => {
    expect(hb.points.map(p => p.flag)).toEqual(['low', 'low', 'low']);
    expect(hb.range).toEqual({ low: 11.5, high: 15.5 });
    expect(hb.crit).toMatchObject({ low: 7 });
  });
  it('skips text, cancelled and empty investigations; keeps unknown numeric tests under Other', () => {
    expect(flat.find(s => s.key === 'k')!.points).toHaveLength(1);
    expect(flat.some(s => /urine protein/.test(s.key))).toBe(false);
    const odd = flat.find(s => s.key === 'x:odd marker')!;
    expect(odd).toMatchObject({ panelId: 'other', unit: 'u', range: { low: 1, high: 4 } });
  });
  it('groups by panel in clinical order', () => {
    expect(panels.map(p => p.panelId)).toEqual(['fbc', 'renal', 'electrolytes', 'other']);
    expect(panels[0].label).toBe('Full Blood Count');
  });
  it('gives a y domain that shows the band and the points', () => {
    const [lo, hi] = chartDomain(hb);
    expect(lo).toBeLessThanOrEqual(7.9);
    expect(hi).toBeGreaterThanOrEqual(15.5);
    expect(lo).toBeGreaterThanOrEqual(0);
  });
  it('lists results since a moment, one entry per investigation, abnormal components named', () => {
    const since = resultsSince(invs, d(21).getTime());
    expect(since.map(s => s.investigation.id)).toEqual(['c', 'b']);
    expect(since[0].count).toBe(3);
    expect(resultsSince(invs, d(30).getTime())).toEqual([]);
  });
});

describe('interpretation rules', () => {
  it('change and % change', () => {
    expect(changeOf(4, 5)).toEqual({ abs: 1, pct: 25 });
    expect(changeOf(80, 60)).toEqual({ abs: -20, pct: -25 });
    expect(changeOf(0, 3)).toEqual({ abs: 3, pct: null });
  });
  it('trend over the last three values', () => {
    expect(trendOf([1, 2])).toBeUndefined();
    expect(trendOf([10, 12, 15])).toBe('rising');
    expect(trendOf([5, 20, 30, 25, 18])).toBe('falling');
    expect(trendOf([100, 102, 99])).toBe('stable');
    expect(trendOf([10, 14, 11])).toBe('fluctuating');
  });
  it('reads a component: flag, change since the previous, trend', () => {
    const s = series('k', 'Potassium', 'mmol/L', [[20, 4.8], [21, 5.4], [22, 6.2]], { low: 3.5, high: 5 });
    s.points[2].flag = 'critical_high';
    const r = readComponent(s)!;
    expect(r.change).toEqual({ abs: 0.8, pct: 14.8 });
    expect(r.trend).toBe('rising');
    expect(r.text).toMatch(/^Potassium 6\.2 mmol\/L — critically high; up 0\.8 \(\+14\.8%\) since 21 Nov; rising over the last 3$/);
  });

  it('K ≥ 6.0, Hb < 7, albumin < 30, glucose ≥ 11.1 in a wound patient', () => {
    const recs = interpretSeries([
      series('k', 'Potassium', 'mmol/L', [[22, 6.0]]),
      series('hb', 'Haemoglobin', 'g/dL', [[22, 6.9]]),
      series('albumin', 'Albumin', 'g/L', [[22, 26]]),
      series('glucose', 'Glucose', 'mmol/L', [[22, 13.4]]),
    ], { woundPatient: true }).recommendations;
    const by = Object.fromEntries(recs.map(r => [r.id, r]));
    expect(by.k_high.severity).toBe('critical');
    expect(by.k_high.text).toMatch(/ECG/);
    expect(by.k_high.text).toMatch(/per local protocol/);
    expect(by.hb_low.text).toMatch(/Consider transfusion/);
    expect(by.albumin.text).toMatch(/nutrition review/);
    expect(by.glucose.text).toMatch(/wound healing/);
    expect(recs[0].severity).toBe('critical');
    for (const r of recs) expect(r.text).not.toMatch(/\d+\s*(mg|ml|units?|mmol)\b(?!\/)/i); // advisory, no doses
  });
  it('does not fire at the boundaries', () => {
    const recs = interpretSeries([
      series('k', 'Potassium', 'mmol/L', [[22, 5.9]]),
      series('hb', 'Haemoglobin', 'g/dL', [[22, 7]]),
      series('albumin', 'Albumin', 'g/L', [[22, 30]]),
      series('glucose', 'Glucose', 'mmol/L', [[22, 11]]),
    ]).recommendations;
    expect(recs).toEqual([]);
  });
  it('AKI: rise ≥ 26.5 µmol/L in 48 h, or ≥ 1.5 × the 7-day baseline', () => {
    const rise = interpretSeries([series('creatinine', 'Creatinine', 'µmol/L', [[20, 80], [21, 110]])]).recommendations;
    expect(rise.map(r => r.id)).toEqual(['aki']);
    expect(rise[0].text).toMatch(/48 h/);
    const ratio = interpretSeries([series('creatinine', 'Creatinine', 'µmol/L', [[15, 60], [18, 70], [21, 95]])]).recommendations;
    expect(ratio[0].text).toMatch(/1\.5 ×/);
    const slow = interpretSeries([series('creatinine', 'Creatinine', 'µmol/L', [[1, 60], [21, 95]])]).recommendations;
    expect(slow).toEqual([]);
  });
  it('rising WBC or CRP above range: reassess infection', () => {
    const recs = interpretSeries([
      series('crp', 'CRP', 'mg/L', [[20, 20], [21, 45], [22, 90]], { high: 5 }),
      series('wbc', 'WBC', 'x10^9/L', [[20, 9], [22, 9.2]], { low: 4, high: 11 }),
    ]).recommendations;
    expect(recs.map(r => r.id)).toEqual(['infection']);
    expect(recs[0].title).toBe('CRP rising');
  });
  it('any other critical value gets the generic critical advice', () => {
    const s = series('plt', 'Platelet Count', 'x10^9/L', [[22, 60]]);
    const t = series('aptt', 'aPTT', 's', [[22, 120]]);
    t.points[0].flag = 'critical_high';
    const recs = interpretSeries([s, t]).recommendations;
    expect(recs.map(r => r.id)).toEqual(['crit_aptt']);
  });
});

describe('Interpret with Claude', () => {
  it('sends only age, sex, problem labels and the values', () => {
    const json = buildInterpretPayload({
      ageYears: 54, sex: 'female', problems: ['Diabetic foot ulcer', ''],
      series: [series('k', 'Potassium', 'mmol/L', [[20, 4.8], [21, 6.1]], { low: 3.5, high: 5 })],
    });
    const p = JSON.parse(json);
    expect(Object.keys(p)).toEqual(['patient', 'active_problems', 'results']);
    expect(p.patient).toEqual({ age_years: 54, sex: 'female' });
    expect(p.active_problems).toEqual(['Diabetic foot ulcer']);
    expect(p.results[0]).toMatchObject({ test: 'Potassium', unit: 'mmol/L', reference_range: '3.5-5' });
    expect(p.results[0].values.map((v: { date: string; value: string }) => v.value)).toEqual(['4.8', '6.1']);
    expect(p.results[0].values[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(json).not.toMatch(/name|hospital|phone|dob/i);
  });
  it('the system prompt forbids doses and invention', () => {
    expect(INTERPRET_SYSTEM_PROMPT).toMatch(/Never give drug doses/);
    expect(INTERPRET_SYSTEM_PROMPT).toMatch(/Do not invent/);
    expect(INTERPRET_SYSTEM_PROMPT).toMatch(/per local protocol/);
  });
  it('parses the reply into a draft, and the accepted note says it was an assisted draft', () => {
    const a = parseInterpretReply('{"summary":"Worsening hyperkalaemia.","findings":["K 6.1"],"recommendations":["Repeat K"],"urgent":true}');
    expect(a).toEqual({ summary: 'Worsening hyperkalaemia.', findings: ['K 6.1'], recommendations: ['Repeat K'], urgent: true, limitations: [] });
    expect(interpretationNote(a)).toMatch(/^Results interpretation \(assisted draft, reviewed and accepted by the clinician\)/);
    expect(() => parseInterpretReply('nope')).toThrow(/could not be read/);
    expect(() => parseInterpretReply('{}')).toThrow(/empty/);
  });
});

describe('the shaded band follows the printed range', () => {
  it('uses the latest printed range, scaled to the chart unit, over the app range', () => {
    const panels = buildSeries([
      inv('p1', d(20), [{ parameter: 'Haemoglobin', value: 10, unit: 'g/dL', referenceRange: '11-15' }]),
      inv('p2', d(22), [{ parameter: 'Haemoglobin', value: 95, unit: 'g/L', referenceRange: '120 - 160' }]),
    ], { sex: 'female' });
    expect(allSeries(panels).find(s => s.key === 'hb')!.range).toEqual({ low: 12, high: 16 });
  });
});
