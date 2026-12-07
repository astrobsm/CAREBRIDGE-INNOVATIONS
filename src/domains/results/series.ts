/**
 * Every numeric result a patient has, as one series per component, grouped by
 * panel for the trend charts. Pure.
 *
 * Results reach db.investigations by several paths (the lab page, the
 * clerking plan, this page) under different names ("Hemoglobin", "Haemoglobin",
 * "Hb") and sometimes different units, so each is resolved to the analyte
 * dictionary and converted to its canonical unit before it is plotted.
 */
import { ANALYTE_BY_KEY, refFor, type Range } from '../clinician-assistant/services/engine/referenceRanges';
import { MODULE_LABEL, type ModuleId } from '../clinician-assistant/services/engine/types';
import type { Investigation, InvestigationResult } from '../../types';
import { flagOfResult, gradeValue, parseLabValue, parseRange, resolveAnalyte, unitFactor, type Flag, type Sex } from './labPanels';

export interface SeriesPoint {
  /** ms since epoch, for a time axis. */
  t: number;
  at: string;
  value: number;
  flag?: Flag;
  /** "<" / ">" when the lab reported a bound. */
  comparator?: string;
  investigationId: string;
}

export interface Series {
  /** Analyte key, or "x:<normalised name>" for a test the dictionary does not know. */
  key: string;
  label: string;
  unit: string;
  panelId: ModuleId | 'other';
  panelLabel: string;
  range?: Range;
  crit?: Range;
  points: SeriesPoint[];
}

export interface PanelSeries { panelId: string; label: string; series: Series[] }

const PANEL_ORDER: Array<ModuleId | 'other'> = ['fbc', 'renal', 'electrolytes', 'lft', 'inflammatory', 'coagulation', 'other', 'urinalysis', 'abg', 'cardiac', 'microbiology', 'ecg'];

const toTime = (...vals: Array<Date | string | number | undefined | null>): number | null => {
  for (const v of vals) {
    if (v == null) continue;
    const t = new Date(v).getTime();
    if (Number.isFinite(t)) return t;
  }
  return null;
};

/** When a result was taken: its own date, else its investigation's. */
export function resultTime(r: InvestigationResult, inv: Investigation): number | null {
  return toTime(r.resultDate, inv.completedAt, r.recordedAt, inv.updatedAt, inv.createdAt);
}

/** Investigations that carry results (not cancelled). */
export const withResults = (invs: Investigation[]) => invs.filter(i => i.status !== 'cancelled' && (i.results?.length ?? 0) > 0);

const PROTEIN_ELECTROPHORESIS = /protein electrophoresis|\bspep\b/i;

/** All numeric series for a patient, grouped by panel, components in dictionary order. */
export function buildSeries(investigations: Investigation[], opts: { sex?: Sex } = {}): PanelSeries[] {
  const byKey = new Map<string, Series>();
  const rangeAt = new Map<string, number>();
  for (const inv of withResults(investigations)) {
    for (const r of inv.results ?? []) {
      const name = r.parameterId || r.parameter || r.parameterName || '';
      const t = resultTime(r, inv);
      if (t == null) continue;
      const parsed = parseLabValue(r.value);
      if (parsed.value == null) continue;
      let def = (r.parameterId && ANALYTE_BY_KEY[r.parameterId]) || resolveAnalyte(name);
      // A protein electrophoresis reports albumin as a FRACTION (often "63", %
      // implied): without a g/L or g/dL unit it is not the serum albumin.
      if (def && (def.key === 'albumin' || def.key === 'totalProtein') && PROTEIN_ELECTROPHORESIS.test(`${inv.name ?? ''} ${inv.type ?? ''}`)
        && !/g\s*\/\s*d?l/i.test(r.unit || parsed.unit || '')) def = null;
      let value = parsed.value;
      let flag = flagOfResult(r);
      if (def) {
        const factor = unitFactor(def, r.unit || parsed.unit, r.parameter || r.parameterName);
        if (factor == null) continue; // a unit we cannot put on this scale
        value = Math.round(value * factor * 1000) / 1000;
        if (!flag) flag = gradeValue(def, value, { sex: opts.sex, printed: undefined, comparator: parsed.comparator }).flag;
      }
      const key = def ? def.key : `x:${(r.parameter || r.parameterName || 'result').toLowerCase().trim()}`;
      let s = byKey.get(key);
      if (!s) {
        const panelId = (def?.module ?? 'other') as ModuleId;
        s = {
          key, label: def?.label ?? (r.parameter || r.parameterName || 'Result'),
          unit: def ? (def.unit === 'umol/L' ? 'µmol/L' : def.unit) : (r.unit || parsed.unit || ''),
          panelId, panelLabel: MODULE_LABEL[panelId] ?? 'Other',
          range: def ? refFor(def, opts.sex ?? 'unspecified') : parseRange(r.referenceRange), crit: def?.crit, points: [],
        };
        byKey.set(key, s);
      }
      s.points.push({ t, at: new Date(t).toISOString(), value, flag, comparator: parsed.comparator, investigationId: inv.id });
      // The shaded band follows the range printed on the most recent result
      // (the same range the alerts use), on the chart's scale; the app's own
      // range is the fallback.
      const printed = parseRange(r.referenceRange);
      if (printed && t >= (rangeAt.get(key) ?? -Infinity)) {
        const f = def ? unitFactor(def, r.unit || parsed.unit, r.parameter || r.parameterName) ?? 1 : 1;
        const scale = (n?: number) => (n == null ? undefined : Math.round(n * f * 1000) / 1000);
        s.range = { low: scale(printed.low), high: scale(printed.high) };
        rangeAt.set(key, t);
      }
    }
  }
  const order = Object.keys(ANALYTE_BY_KEY);
  const panels = new Map<string, PanelSeries>();
  for (const s of byKey.values()) {
    s.points.sort((a, b) => a.t - b.t);
    if (!panels.has(s.panelId)) panels.set(s.panelId, { panelId: s.panelId, label: s.panelLabel, series: [] });
    panels.get(s.panelId)!.series.push(s);
  }
  for (const p of panels.values()) p.series.sort((a, b) => idx(order, a.key) - idx(order, b.key) || a.label.localeCompare(b.label));
  return [...panels.values()].sort((a, b) => idx(PANEL_ORDER, a.panelId as ModuleId) - idx(PANEL_ORDER, b.panelId as ModuleId));
}

const idx = <T,>(list: T[], v: T) => { const i = list.indexOf(v); return i < 0 ? 999 : i; };

/** Every series, flat. */
export const allSeries = (panels: PanelSeries[]) => panels.flatMap(p => p.series);

/** The y-axis domain that shows the points, the normal band and nothing absurd. */
export function chartDomain(s: Series): [number, number] {
  const vals = s.points.map(p => p.value);
  if (s.range?.low != null) vals.push(s.range.low);
  if (s.range?.high != null) vals.push(s.range.high);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.1 || Math.abs(hi) * 0.1 || 1;
  return [lo >= 0 ? Math.max(0, lo - pad) : lo - pad, hi + pad];
}

/** Results recorded after a moment (e.g. since the last ward round), one entry per investigation. */
export function resultsSince(investigations: Investigation[], since: number): Array<{ investigation: Investigation; at: number; abnormal: InvestigationResult[]; count: number }> {
  return withResults(investigations)
    .map(inv => {
      const times = (inv.results ?? []).map(r => resultTime(r, inv)).filter((t): t is number => t != null);
      const at = times.length ? Math.max(...times) : null;
      return at == null ? null : { investigation: inv, at, abnormal: (inv.results ?? []).filter(r => { const f = flagOfResult(r); return (f && f !== 'normal') || r.isAbnormal; }), count: inv.results?.length ?? 0 };
    })
    .filter((x): x is NonNullable<typeof x> => !!x && x.at > since)
    .sort((a, b) => b.at - a.at);
}
