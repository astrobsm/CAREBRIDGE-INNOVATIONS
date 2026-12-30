/**
 * One component's results over time (recharts, as UnifiedLabPage's trend
 * view): a time axis, the normal range as a shaded band, critical limits as
 * dashed lines, and each point marked by its flag (shape size and colour, with
 * the flag in words in the tooltip, so colour is never the only cue).
 * Optional markers (keyTrends.ts: transfusions) are dotted vertical lines,
 * named in the caption below as well, so the line is never the only cue.
 */
import React from 'react';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Flag } from '../labPanels';
import { chartDomain, type Series, type SeriesPoint } from '../series';
import type { TrendMarker } from '../keyTrends';

const FLAG_COLOUR: Record<Flag | 'none', string> = {
  normal: '#475569', low: '#b45309', high: '#b45309', critical_low: '#b91c1c', critical_high: '#b91c1c', none: '#475569',
};
export const FLAG_LABEL: Record<Flag, string> = { normal: 'normal', low: 'low', high: 'high', critical_low: 'critical low', critical_high: 'critical high' };

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fmt = (n: number) => (Math.abs(n) >= 100 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : String(Math.round(n * 100) / 100));

function Dot(props: { cx?: number; cy?: number; payload?: SeriesPoint }) {
  const { cx, cy, payload } = props;
  if (cx == null || cy == null || !payload) return null;
  const f = payload.flag ?? 'none';
  const critical = f === 'critical_low' || f === 'critical_high';
  const abnormal = f !== 'normal' && f !== 'none';
  return <circle cx={cx} cy={cy} r={critical ? 6 : abnormal ? 5 : 4} fill={FLAG_COLOUR[f]} stroke="#fff" strokeWidth={2} />;
}

export const TrendChart: React.FC<{ series: Series; height?: number; compact?: boolean; markers?: TrendMarker[] }> = ({ series, height = 180, compact, markers }) => {
  const s = series;
  const marks = markers ?? [];
  // The time axis reaches a marker after the last result (given, not yet rechecked).
  const tMin = Math.min(s.points[0]?.t ?? Infinity, ...marks.map(m => m.t));
  const tMax = Math.max(s.points[s.points.length - 1]?.t ?? -Infinity, ...marks.map(m => m.t));
  const [lo, hi] = chartDomain(s);
  const yMin = Math.min(lo, s.crit?.low ?? lo);
  const yMax = Math.max(hi, s.crit?.high != null && s.crit.high < hi * 1.5 ? s.crit.high : hi);
  const last = s.points[s.points.length - 1];
  return (
    <figure className="rounded-lg border border-gray-200 p-2 bg-white" aria-label={`${s.label} trend`}>
      <figcaption className="flex items-baseline justify-between gap-2 px-1">
        <span className="text-xs font-semibold text-gray-800 truncate">{s.label}</span>
        {last && (
          <span className="text-xs text-gray-700 whitespace-nowrap">
            {last.comparator ?? ''}{fmt(last.value)} {s.unit}
            {last.flag && last.flag !== 'normal' && <span className="ml-1 font-semibold text-red-700">{FLAG_LABEL[last.flag]}</span>}
          </span>
        )}
      </figcaption>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={s.points} margin={{ top: 8, right: 8, bottom: 0, left: compact ? -24 : -12 }}>
            <CartesianGrid stroke="#e5e7eb" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="t" type="number" scale="time" domain={marks.length && Number.isFinite(tMin) && Number.isFinite(tMax) ? [tMin, tMax] : ['dataMin', 'dataMax']} tickFormatter={day} tick={{ fontSize: 10, fill: '#6b7280' }}
              padding={{ left: 12, right: 12 }} minTickGap={24} />
            <YAxis domain={[yMin, yMax]} tick={{ fontSize: 10, fill: '#6b7280' }} tickFormatter={fmt} width={44} allowDataOverflow={false} />
            {(s.range?.low != null || s.range?.high != null) && (
              <ReferenceArea y1={s.range?.low ?? yMin} y2={s.range?.high ?? yMax} fill="#16a34a" fillOpacity={0.08} stroke="none" ifOverflow="hidden" />
            )}
            {s.crit?.low != null && s.crit.low >= yMin && <ReferenceLine y={s.crit.low} stroke="#b91c1c" strokeDasharray="4 4" label={{ value: 'critical', fontSize: 9, fill: '#b91c1c', position: 'insideBottomLeft' }} />}
            {s.crit?.high != null && s.crit.high <= yMax && <ReferenceLine y={s.crit.high} stroke="#b91c1c" strokeDasharray="4 4" label={{ value: 'critical', fontSize: 9, fill: '#b91c1c', position: 'insideTopLeft' }} />}
            {marks.map(m => <ReferenceLine key={`${m.t}-${m.label}`} x={m.t} stroke="#7c3aed" strokeDasharray="2 3" ifOverflow="extendDomain" label={compact ? undefined : { value: '▼', fontSize: 9, fill: '#7c3aed', position: 'insideTop' }} />)}
            <Tooltip
              labelFormatter={t => new Date(Number(t)).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
              formatter={(v: number, _n, item) => {
                const p = (item as { payload?: SeriesPoint }).payload;
                return [`${p?.comparator ?? ''}${fmt(Number(v))} ${s.unit}${p?.flag ? ` (${FLAG_LABEL[p.flag]})` : ''}`, s.label];
              }}
            />
            <Line type="monotone" dataKey="value" stroke="#475569" strokeWidth={2} dot={<Dot />} activeDot={{ r: 7 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {!compact && marks.length > 0 && (
        <p className="px-1 text-[10px] text-violet-800" data-testid="trend-markers">
          Dotted line: {marks.map(m => `${m.label} (${day(m.t)})`).join('; ')}
        </p>
      )}
      {!compact && s.range && (
        <p className="px-1 text-[10px] text-gray-500">
          Shaded: reference range {s.range.low ?? ''}{s.range.low != null && s.range.high != null ? '–' : s.range.high != null ? '< ' : '> '}{s.range.high ?? ''} {s.unit}
          {s.crit && (s.crit.low != null || s.crit.high != null) ? ' · dashed: critical limit' : ''}
        </p>
      )}
    </figure>
  );
};

export default TrendChart;
