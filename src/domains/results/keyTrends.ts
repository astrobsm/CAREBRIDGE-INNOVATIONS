/**
 * The key result trends (owner 30 Dec 2026): Hb, sodium, potassium,
 * creatinine, eGFR, glucose, albumin, CRP and INR over time, with the
 * transfusions given marked on the line they affect. Used by the Results page,
 * the patient page, the briefing deck and the care plan summary PDF. Pure.
 *
 * - Values are the results series' canonical values (series.ts), so the same
 *   test under different names or units is one line.
 * - A value the results review holds as impossible (labReview heldReason) is
 *   never plotted.
 * - A blood gas's sodium and potassium are left out (another analyser; the
 *   trend alerts leave them out too, owner-confirmed 30 Dec).
 * - The shaded band is the lab's printed range, else the app's own range; a
 *   sex-dependent range is used only when the sex is recorded, else the
 *   combined range (series.ts / refFor).
 * - Markers are transfusions only: corrections (fluids, potassium, insulin)
 *   are not linked to a result anywhere in the record, so they are not marked.
 */
import { ANALYTE_BY_KEY } from '../clinician-assistant/services/engine/referenceRanges';
import type { Investigation } from '../../types';
import type { Sex } from './labPanels';
import { allSeries, buildSeries, type Series } from './series';
import { gasInvestigations, heldReason } from './labReview';

/** The tests charted, in this order. */
export const KEY_TREND_KEYS = ['hb', 'na', 'k', 'creatinine', 'egfr', 'glucose', 'albumin', 'crp', 'inr'] as const;
export type KeyTrendKey = typeof KEY_TREND_KEYS[number];

/** Which charts a blood product is marked on. */
export type ProductClass = 'red_cells' | 'plasma' | 'platelets' | 'albumin' | 'other';
const MARK_ON: Record<ProductClass, KeyTrendKey[]> = {
  red_cells: ['hb'], plasma: ['inr'], platelets: [], albumin: ['albumin'], other: [],
};
const PRODUCT_WORD: Record<ProductClass, string> = {
  red_cells: 'red cells', plasma: 'plasma', platelets: 'platelets', albumin: 'albumin', other: 'blood product',
};

export interface TrendMarker {
  t: number;
  at: string;
  /** "Transfusion: 2 units red cells". */
  label: string;
  product: ProductClass;
}

export interface KeyTrend {
  series: Series;
  markers: TrendMarker[];
}

/** The transfusion records as stored (BloodTransfusion and TransfusionOrder), loosely typed. */
export interface TransfusionLike {
  status?: string;
  transfusionStart?: Date | string;
  requestDate?: Date | string;
  productType?: string;
  products?: Array<{ productType?: string; units?: number }>;
}
export interface TransfusionOrderLike {
  status?: string;
  orderDate?: Date | string;
  productType?: string;
  numberOfUnits?: number;
}
export interface TransfusionSources {
  transfusions?: TransfusionLike[];
  orders?: TransfusionOrderLike[];
}

const timeOf = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const t = new Date(v as string).getTime();
  return Number.isFinite(t) ? t : null;
};

export function productClass(text: string | undefined): ProductClass {
  const s = (text ?? '').toLowerCase();
  if (/red|prbc|packed|whole|\brcc\b/.test(s)) return 'red_cells';
  if (/plasma|ffp|cryo/.test(s)) return 'plasma';
  if (/platelet/.test(s)) return 'platelets';
  if (/albumin/.test(s)) return 'albumin';
  return 'other';
}

const unitsText = (n: number | undefined) => (n && n > 0 ? `${n} unit${n === 1 ? '' : 's'} ` : '');

/**
 * Transfusions actually given (started, completed or stopped part-way), one
 * marker per product per day: an order and its transfusion record on the same
 * day are the same event. Requested-only or cancelled ones are not marked.
 */
export function transfusionMarkers(src: TransfusionSources): TrendMarker[] {
  const out = new Map<string, TrendMarker>();
  const add = (t: number | null, product: ProductClass, units: number | undefined) => {
    if (t == null) return;
    const key = `${product}:${new Date(t).toISOString().slice(0, 10)}`;
    if (out.has(key)) return;
    out.set(key, { t, at: new Date(t).toISOString(), product, label: `Transfusion: ${unitsText(units)}${PRODUCT_WORD[product]}` });
  };
  for (const x of src.transfusions ?? []) {
    if (!['in_progress', 'completed', 'stopped'].includes(x.status ?? '')) continue;
    const t = timeOf(x.transfusionStart) ?? timeOf(x.requestDate);
    const products = x.products?.length ? x.products : [{ productType: x.productType, units: undefined }];
    for (const p of products) add(t, productClass(p.productType), p.units);
  }
  for (const o of src.orders ?? []) {
    if (!['in_progress', 'completed'].includes(o.status ?? '')) continue;
    add(timeOf(o.orderDate), productClass(o.productType), o.numberOfUnits);
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

/** The key series, with held values (and a gas's sodium and potassium) taken out. */
export function keyTrendSeries(investigations: Investigation[], opts: { sex?: Sex } = {}): Series[] {
  const all = allSeries(buildSeries(investigations ?? [], { sex: opts.sex }));
  const gas = gasInvestigations(all);
  const out: Series[] = [];
  for (const key of KEY_TREND_KEYS) {
    const s = all.find(x => x.key === key);
    if (!s) continue;
    const def = ANALYTE_BY_KEY[key];
    const points = s.points.filter(p => !heldReason(def, p.value) && !((key === 'na' || key === 'k') && gas.has(p.investigationId)));
    if (points.length) out.push({ ...s, points });
  }
  return out;
}

/**
 * The key trends with their markers. `sinceMs` trims old points (the deck and
 * the PDF); a marker shows from the first plotted point on, including one after
 * the last result (given, not yet rechecked).
 */
export function keyTrends(
  investigations: Investigation[],
  opts: { sex?: Sex; transfusions?: TransfusionSources; sinceMs?: number; minPoints?: number } = {},
): KeyTrend[] {
  const marks = transfusionMarkers(opts.transfusions ?? {});
  const out: KeyTrend[] = [];
  for (const s0 of keyTrendSeries(investigations, { sex: opts.sex })) {
    const points = opts.sinceMs != null ? s0.points.filter(p => p.t >= opts.sinceMs!) : s0.points;
    if (points.length < (opts.minPoints ?? 1)) continue;
    const from = points[0].t;
    const markers = marks.filter(m => MARK_ON[m.product].includes(s0.key as KeyTrendKey) && m.t >= from - 86_400_000);
    out.push({ series: { ...s0, points }, markers });
  }
  return out;
}

const fmtN = (n: number) => (Math.abs(n) >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10));
const fmtDay = (t: number) => {
  const d = new Date(t);
  return `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
};
const rangeText = (s: Series) => {
  const r = s.range;
  if (!r || (r.low == null && r.high == null)) return '';
  return r.low != null && r.high != null ? `${fmtN(r.low)}–${fmtN(r.high)}` : r.low != null ? `≥ ${fmtN(r.low)}` : `≤ ${fmtN(r.high!)}`;
};

export const KEY_TREND_TABLE_HEAD = ['Test', 'Earliest', 'Latest', 'Lowest–highest', 'Normal'];

/**
 * The key trends as a table (care plan summary PDF): one row per test with
 * the earliest and latest values in the window, the lowest and highest, and the
 * normal range; transfusions as their own rows after.
 */
export function keyTrendTable(trends: KeyTrend[]): { head: string[]; rows: string[][]; transfusions: string[] } {
  const rows = trends.map(({ series: s }) => {
    const first = s.points[0], last = s.points[s.points.length - 1];
    const vals = s.points.map(p => p.value);
    const unit = s.unit ? ` ${s.unit}` : '';
    const v = (p: typeof first) => `${p.comparator ?? ''}${fmtN(p.value)}${unit} (${fmtDay(p.t)})`;
    return [
      s.label,
      s.points.length > 1 ? v(first) : '—',
      v(last),
      s.points.length > 1 ? `${fmtN(Math.min(...vals))}–${fmtN(Math.max(...vals))}` : '—',
      rangeText(s),
    ];
  });
  const seen = new Set<string>();
  const transfusions = trends.flatMap(t => t.markers).filter(m => { const k = `${m.t}:${m.label}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.t - b.t).map(m => `${m.label}, ${fmtDay(m.t)}`);
  return { head: KEY_TREND_TABLE_HEAD, rows, transfusions };
}
