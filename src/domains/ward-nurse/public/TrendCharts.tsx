/**
 * Trend charts on the nurse link: the readings of the last 72 hours
 * (temperature, pulse and breathing rate, blood pressure, oxygen) and the
 * running fluid totals of the last 24 hours (in, out, balance). Plain SVG,
 * no chart library, so the public page stays light. The usual adult range is
 * shaded on each vital-sign chart; points outside it are drawn larger.
 *
 * Imports nothing of the EMR (a test walks the import graph).
 */

import type { NursePatient, NurseVitalKey } from '../wardNurseTypes';
import { fluidSeries, vitalSeries, type TrendPoint } from './trendData';

const W = 320, H = 140, L = 34, R = 8, T = 10, B = 22;

export interface Series { label: string; color: string; dash?: string; points: TrendPoint[] }

const hm = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
const dhm = (t: number) => new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });

export function TrendChart({ title, unit, series, band, from, to, minY, maxY, step, testId }: {
  title: string; unit: string; series: Series[]; band?: [number, number]; from: number; to: number;
  minY?: number; maxY?: number; step?: boolean; testId?: string;
}) {
  const all = series.flatMap(s => s.points.map(p => p.v));
  if (!all.length) return null;
  let lo = Math.min(...all, ...(band ?? []), minY ?? Infinity), hi = Math.max(...all, ...(band ?? []), maxY ?? -Infinity);
  if (minY != null) lo = Math.min(lo, minY);
  if (hi - lo < 1) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.08;
  lo = Math.floor(lo - pad); hi = Math.ceil(hi + pad);
  if (minY != null && lo < minY) lo = minY;
  const span = Math.max(1, to - from);
  const x = (t: number) => L + ((t - from) / span) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [lo, Math.round((lo + hi) / 2), hi];
  const out = (v: number) => !!band && (v < band[0] || v > band[1]);
  return (
    <figure className="rounded-xl border p-2" data-testid={testId ?? 'wnl-trend'}>
      <figcaption className="flex flex-wrap justify-between gap-x-3 text-sm font-semibold">
        <span>{title} <span className="font-normal text-gray-500">{unit}</span></span>
        <span className="font-normal text-gray-700">{series.filter(s => s.points.length).map(s => `${s.label} ${s.points[s.points.length - 1].v}`).join(' · ')}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${title}: ${series.map(s => `${s.label} ${s.points.map(p => p.v).join(', ')}`).join('; ')}`}>
        {band && <rect x={L} width={W - L - R} y={y(band[1])} height={Math.max(0, y(band[0]) - y(band[1]))} fill="#ccfbf1" opacity={0.6} />}
        {ticks.map(v => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#e5e7eb" strokeWidth={1} />
            <text x={L - 4} y={y(v) + 3} fontSize={9} textAnchor="end" fill="#6b7280">{v}</text>
          </g>
        ))}
        <text x={L} y={H - 6} fontSize={9} fill="#6b7280">{span > 12 * 3600e3 ? dhm(from) : hm(from)}</text>
        <text x={W - R} y={H - 6} fontSize={9} fill="#6b7280" textAnchor="end">{span > 12 * 3600e3 ? dhm(to) : hm(to)}</text>
        {series.map(s => {
          if (!s.points.length) return null;
          const d = s.points.map((p, i) => {
            const px = x(p.t), py = y(p.v);
            if (i === 0) return `M${px},${py}`;
            return step ? `H${px}V${py}` : `L${px},${py}`;
          }).join(' ') + (step ? ` H${x(to)}` : '');
          return (
            <g key={s.label}>
              <path d={d} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dash} />
              {!step && s.points.map(p => <circle key={`${p.t}${p.v}`} cx={x(p.t)} cy={y(p.v)} r={out(p.v) ? 4 : 2.5} fill={out(p.v) ? '#dc2626' : s.color} />)}
            </g>
          );
        })}
      </svg>
      {series.length > 1 && (
        <p className="flex flex-wrap gap-3 text-xs text-gray-700">
          {series.map(s => <span key={s.label} className="inline-flex items-center gap-1"><svg width="18" height="6" aria-hidden="true"><line x1="0" x2="18" y1="3" y2="3" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash} /></svg>{s.label}</span>)}
        </p>
      )}
    </figure>
  );
}

const VITAL_CHARTS: Array<{ title: string; unit: string; keys: Array<{ k: NurseVitalKey; label: string; color: string; dash?: string }>; band?: [number, number]; minY?: number; maxY?: number }> = [
  { title: 'Temperature', unit: '°C', keys: [{ k: 'temp', label: 'Temp', color: '#b91c1c' }], band: [36, 37.5] },
  { title: 'Pulse and breathing', unit: '/min', keys: [{ k: 'pulse', label: 'Pulse', color: '#0f766e' }, { k: 'rr', label: 'RR', color: '#7c3aed', dash: '4 3' }], minY: 0 },
  { title: 'Blood pressure', unit: 'mmHg', keys: [{ k: 'sbp', label: 'Top', color: '#1d4ed8' }, { k: 'dbp', label: 'Bottom', color: '#1d4ed8', dash: '4 3' }], minY: 40 },
  { title: 'Oxygen (SpO₂)', unit: '%', keys: [{ k: 'spo2', label: 'SpO₂', color: '#0369a1' }], band: [94, 100], maxY: 100 },
  { title: 'Pain', unit: '/10', keys: [{ k: 'pain', label: 'Pain', color: '#c2410c' }], minY: 0, maxY: 10 },
  { title: 'Blood glucose', unit: 'mmol/L', keys: [{ k: 'glucose', label: 'Glucose', color: '#a16207' }], band: [4, 10] },
];

/** The vital-sign trends of the last 72 hours (needs at least two readings). */
export function VitalsTrends({ patient, now }: { patient: NursePatient; now: Date }) {
  const readings = patient.vitals ?? [];
  if (readings.length < 2) return <p className="text-sm text-gray-600" data-testid="wnl-trends-empty">The trend charts appear after two sets of readings.</p>;
  const ts = readings.map(r => Date.parse(r.at)).filter(Number.isFinite);
  const from = Math.min(...ts), to = Math.max(now.getTime(), ...ts);
  return (
    <section className="space-y-2" data-testid="wnl-vitals-trends">
      <h3 className="font-semibold">Trends ({Math.max(1, Math.round((to - from) / 3600e3))} h)</h3>
      <p className="text-xs text-gray-600">Shaded: the usual adult range. Red dots: outside it.</p>
      {VITAL_CHARTS.map(c => {
        const series = c.keys.map(k => ({ label: k.label, color: k.color, dash: k.dash, points: vitalSeries(readings, k.k) }));
        if (series.every(s => s.points.length < 2)) return null;
        return <TrendChart key={c.title} title={c.title} unit={c.unit} series={series} band={c.band} from={from} to={to} minY={c.minY} maxY={c.maxY} testId={`wnl-trend-${c.keys[0].k}`} />;
      })}
    </section>
  );
}

/** Running totals of the last 24 hours: in, out, and the balance. */
export function FluidTrend({ patient, now }: { patient: NursePatient; now: Date }) {
  const entries = patient.fluids?.entries ?? [];
  if (!entries.length) return null;
  const to = now.getTime(), from = to - 24 * 3600e3;
  const s = fluidSeries(entries, from);
  return (
    <TrendChart title="Fluids, running totals (24 h)" unit="ml" step from={from} to={to} minY={Math.min(0, ...s.balance.map(p => p.v))} testId="wnl-trend-fluids"
      series={[
        { label: 'In', color: '#0f766e', points: s.in },
        { label: 'Out', color: '#b45309', points: s.out },
        { label: 'Balance', color: '#4b5563', dash: '4 3', points: s.balance },
      ]} />
  );
}
