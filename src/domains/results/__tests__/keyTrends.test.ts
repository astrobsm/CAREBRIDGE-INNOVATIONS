/**
 * Key result trends (owner 30 Dec 2026): Hb, Na, K, creatinine, eGFR,
 * glucose, albumin, CRP and INR charts with transfusions marked, on the
 * Results page, the patient page, the briefing deck and the care plan summary.
 * Fictional patients only.
 */
import { describe, expect, it } from 'vitest';
import type { Investigation } from '../../../types';
import {
  KEY_TREND_KEYS, KEY_TREND_TABLE_HEAD, keyTrendSeries, keyTrendTable, keyTrends, productClass, transfusionMarkers,
} from '../keyTrends';
import { labSlides } from '../../briefing/extraSlides';
import { fromStored } from '../../briefing/stored';

const DAY = 86_400_000;
const NOW = new Date('2026-12-30T10:00:00Z');
const ago = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString();

let seq = 0;
const inv = (at: string, rows: Array<[string, string | number, string?]>, name = 'Results'): Investigation => ({
  id: `inv-kt-${++seq}`, patientId: 'pt-kt', name, status: 'completed', createdAt: at, completedAt: at,
  results: rows.map(([parameter, value, unit]) => ({ parameter, value, ...(unit ? { unit } : {}), resultDate: at })),
} as unknown as Investigation);

const record = [
  inv(ago(6), [['Haemoglobin', 9.8, 'g/dL'], ['Sodium', 128, 'mmol/L'], ['Creatinine', 90, 'umol/L'], ['CRP', 140, 'mg/L']]),
  inv(ago(4), [['Haemoglobin', 7.1, 'g/dL'], ['Sodium', 131, 'mmol/L'], ['Creatinine', -0.9, 'umol/L'], ['INR', 1.9]]),
  inv(ago(2), [['Haemoglobin', 8.9, 'g/dL'], ['Sodium', 134, 'mmol/L'], ['Creatinine', 110, 'umol/L'], ['CRP', 60, 'mg/L'], ['INR', 1.4]]),
  // A blood gas: its sodium is not plotted with the lab sodium.
  inv(ago(1), [['pH', 7.31], ['Sodium', 150, 'mmol/L'], ['Potassium', 3.1, 'mmol/L']], 'Blood gas'),
];

describe('key trend series', () => {
  const series = keyTrendSeries(record, { sex: 'female' });

  it('keeps the key tests only, in the set order', () => {
    const keys = series.map(s => s.key);
    expect(keys).toEqual(KEY_TREND_KEYS.filter(k => keys.includes(k)));
    expect(keys).toEqual(['hb', 'na', 'creatinine', 'crp', 'inr']);
  });

  it('never plots an impossible value, nor a blood gas sodium or potassium', () => {
    expect(series.find(s => s.key === 'creatinine')!.points.map(p => p.value)).toEqual([90, 110]);
    expect(series.find(s => s.key === 'na')!.points.map(p => p.value)).toEqual([128, 131, 134]);
    expect(series.find(s => s.key === 'k')).toBeUndefined();
  });

  it('uses the combined Hb range when the sex is not recorded', () => {
    const female = keyTrendSeries(record, { sex: 'female' }).find(s => s.key === 'hb')!.range!;
    const male = keyTrendSeries(record, { sex: 'male' }).find(s => s.key === 'hb')!.range!;
    const none = keyTrendSeries(record, { sex: 'unspecified' }).find(s => s.key === 'hb')!.range!;
    expect(none.low).toBe(Math.min(female.low!, male.low!));
    expect(none.high).toBe(Math.max(female.high!, male.high!));
  });
});

describe('transfusion markers', () => {
  const sources = {
    transfusions: [
      { status: 'completed', transfusionStart: ago(4), products: [{ productType: 'packed_red_cells', units: 2 }] },
      { status: 'requested', requestDate: ago(3), productType: 'packed_red_cells' },
      { status: 'cancelled', transfusionStart: ago(3), productType: 'platelets' },
      { status: 'completed', transfusionStart: ago(3), productType: 'fresh_frozen_plasma' },
    ],
    // The order for the same red cells, the same day: one marker.
    orders: [{ status: 'completed', orderDate: ago(4), productType: 'Packed red cells', numberOfUnits: 2 }],
  };

  it('marks transfusions given, one per product per day', () => {
    const m = transfusionMarkers(sources);
    expect(m.map(x => x.label)).toEqual(['Transfusion: 2 units red cells', 'Transfusion: plasma']);
  });

  it('classes blood products', () => {
    expect(productClass('Whole blood')).toBe('red_cells');
    expect(productClass('cryoprecipitate')).toBe('plasma');
    expect(productClass('platelets')).toBe('platelets');
    expect(productClass('albumin')).toBe('albumin');
  });

  it('puts red cells on the Hb chart and plasma on the INR chart only', () => {
    const t = keyTrends(record, { sex: 'female', transfusions: sources });
    expect(t.find(x => x.series.key === 'hb')!.markers.map(m => m.product)).toEqual(['red_cells']);
    expect(t.find(x => x.series.key === 'inr')!.markers.map(m => m.product)).toEqual(['plasma']);
    expect(t.find(x => x.series.key === 'na')!.markers).toEqual([]);
  });

  it('trims old points, and leaves out tests with too few results', () => {
    const t = keyTrends(record, { sex: 'female', sinceMs: NOW.getTime() - 3 * DAY, minPoints: 1 });
    expect(t.find(x => x.series.key === 'hb')!.series.points.map(p => p.value)).toEqual([8.9]);
    expect(keyTrends(record, { sex: 'female', sinceMs: NOW.getTime() - 3 * DAY, minPoints: 2 })).toEqual([]);
  });

  it('builds the summary table: earliest, latest, lowest–highest, normal; transfusions listed', () => {
    const table = keyTrendTable(keyTrends(record, { sex: 'female', transfusions: sources, minPoints: 2 }));
    expect(table.head).toEqual(KEY_TREND_TABLE_HEAD);
    const hb = table.rows.find(r => /haemoglobin/i.test(r[0]))!;
    expect(hb[1]).toMatch(/^9\.8 g\/dL \(24 Dec\)$/);
    expect(hb[2]).toMatch(/^8\.9 g\/dL \(28 Dec\)$/);
    expect(hb[3]).toBe('7.1–9.8');
    expect(table.transfusions).toEqual(['Transfusion: 2 units red cells, 26 Dec', 'Transfusion: plasma, 27 Dec']);
  });
});

describe('the briefing deck', () => {
  const sources = { transfusions: [{ status: 'completed', transfusionStart: ago(4), products: [{ productType: 'packed_red_cells', units: 1 }] }] };

  it('puts the key trends first, with the transfusion marked', () => {
    const extra = inv(ago(5), [['Magnesium', 0.6, 'mmol/L']]);
    const extra2 = inv(ago(2), [['Magnesium', 0.7, 'mmol/L']]);
    const slides = labSlides([...record, extra, extra2], [], { sex: 'female', now: NOW, hiv: true, transfusions: sources });
    const charts = slides.filter(s => s.id.startsWith('labs-trends')).flatMap(s => s.blocks).filter(b => b.kind === 'chart');
    const headings = charts.map(c => c.kind === 'chart' ? c.heading : '');
    expect(headings.slice(0, 2)).toEqual(['Haemoglobin', 'Sodium']);
    expect(headings.indexOf('Magnesium')).toBeGreaterThan(headings.indexOf('INR'));
    const hb = charts[0];
    expect(hb.kind === 'chart' && hb.markers).toEqual([{ t: new Date(ago(4)).getTime(), label: 'Transfusion: 1 unit red cells' }]);
    // The held creatinine is not on the slide.
    const cr = charts.find(c => c.kind === 'chart' && c.heading === 'Creatinine');
    expect(cr?.kind === 'chart' && cr.series[0].points.map(p => p.v)).toEqual([90, 110]);
  });

  it('keeps the markers through a stored (team link) copy', () => {
    const back = fromStored({
      v: 1, slides: [{ id: 'labs-trends', section: 'labs', title: 'Laboratory trends', blocks: [{
        kind: 'chart', heading: 'Haemoglobin', unit: 'g/dL', series: [{ name: 'Hb', points: [{ t: 1, v: 9 }, { t: 2, v: 8 }] }],
        markers: [{ t: 1.5, label: 'Transfusion: 1 unit red cells' }, { t: 'x', label: 'bad' }],
      }] }],
    })!;
    const b = back.slides[0].blocks[0];
    expect(b.kind === 'chart' && b.markers).toEqual([{ t: 1.5, label: 'Transfusion: 1 unit red cells' }]);
  });
});
