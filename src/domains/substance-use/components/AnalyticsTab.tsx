/**
 * Analytics tab: practice-level counts from this device (offline), for a date
 * range. Aggregates only: no patient identifiers are shown or exported.
 */
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { db } from '../../../database';
import type { SubstanceUseAssessment } from '../../../types';
import { analyticsCsv, substanceAnalytics, type Counts, type DateRange } from '../services/analytics';
import { DSM5_SEVERITY_LABEL } from '../services/dsm5';
import { OUTCOME_LABEL } from '../episodeTypes';
import { Stat, inputCls } from './monitoringUi';

const SERIES_1 = '#2a78d6';
type Preset = '30' | '90' | '365' | 'all' | 'custom';

const words = (s: string) => s.replace(/[_-]+/g, ' ');

export default function AnalyticsTab({ assessments }: { assessments: SubstanceUseAssessment[] }) {
  const ids = useMemo(() => assessments.map(a => a.id), [assessments]);
  const data = useLiveQuery(async () => {
    if (!ids.length) return { episodes: [], records: [] };
    const episodes = await db.detoxEpisodes.where('assessmentId').anyOf(ids).toArray();
    const records = episodes.length ? await db.detoxMonitoringRecords.where('episodeId').anyOf(episodes.map(e => e.id)).toArray() : [];
    return { episodes, records };
  }, [ids.join(',')]);

  const [preset, setPreset] = useState<Preset>('90');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const range: DateRange = useMemo(() => {
    if (preset === 'all') return {};
    if (preset === 'custom') return { from: from ? new Date(`${from}T00:00:00`) : null, to: to ? new Date(`${to}T23:59:59`) : null };
    return { from: new Date(Date.now() - Number(preset) * 86_400_000), to: new Date() };
  }, [preset, from, to]);

  const a = useMemo(() => substanceAnalytics({ assessments, episodes: data?.episodes ?? [], records: data?.records ?? [] }, range), [assessments, data, range]);

  const exportCsv = () => {
    const blob = new Blob([analyticsCsv(a, range)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `substance-use-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!data) return <div className="py-12 text-center text-gray-500">Loading analytics…</div>;

  const dsm: Counts = Object.fromEntries(Object.entries(a.dsmSeverity).filter(([, v]) => v > 0)
    .map(([k, v]) => [k === 'not_recorded' ? 'Not recorded' : DSM5_SEVERITY_LABEL[k as keyof typeof DSM5_SEVERITY_LABEL], v]));
  const outcomes: Counts = Object.fromEntries(Object.entries(a.outcomes).filter(([, v]) => v > 0).map(([k, v]) => [OUTCOME_LABEL[k as keyof typeof OUTCOME_LABEL], v]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2">
          {(['30', '90', '365', 'all', 'custom'] as Preset[]).map(p => (
            <button key={p} type="button" onClick={() => setPreset(p)}
              className={`px-3 py-1.5 rounded-lg text-sm border ${preset === p ? 'bg-purple-600 text-white border-purple-600' : 'hover:bg-gray-50'}`}>
              {p === 'all' ? 'All time' : p === 'custom' ? 'Custom' : p === '365' ? '12 months' : `${p} days`}
            </button>
          ))}
          {preset === 'custom' && (
            <>
              <input type="date" className={`${inputCls} w-auto`} value={from} onChange={e => setFrom(e.target.value)} title="From" />
              <input type="date" className={`${inputCls} w-auto`} value={to} onChange={e => setTo(e.target.value)} title="To" />
            </>
          )}
        </div>
        <button type="button" onClick={exportCsv} disabled={!a.assessments && !a.episodes.started}
          className="px-3 py-2 rounded-lg border text-sm flex items-center gap-1.5 disabled:opacity-50"><Download size={16} />Export CSV</button>
      </div>
      <p className="text-xs text-gray-500">Counts from this device only, no patient identifiers. Assessments are dated by assessment date; episodes by start date.</p>

      {!a.assessments && !a.episodes.started ? (
        <div className="text-center py-12 text-gray-500 border rounded-xl">
          <TrendingUp className="mx-auto mb-3 text-gray-300" size={44} />
          <p>No assessments or episodes in this period.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Assessments" value={a.assessments} sub={`${a.patientsAssessed} patient(s)`} />
            <Stat label="Active episodes" value={a.episodes.active} sub={`${a.episodes.started} started in period`} />
            <Stat label="Average episode" value={a.episodes.averageLengthHours != null ? `${a.episodes.averageLengthHours} h` : '—'} sub={`${a.episodes.closed} closed`} />
            <Stat label="Escalated episodes" value={a.escalatedEpisodes} sub={`${a.episodes.observations} obs · ${a.episodes.dosesGiven} doses`} />
            <Stat label="Poly-substance use" value={a.polySubstance} />
            <Stat label="Referred / transferred" value={a.referredOrTransferred} sub={`${a.specialistReferralFlagged} flagged for specialist`} />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <CountChart title="Primary substance" counts={a.bySubstance} />
            <CountChart title="DSM-5 severity (criteria count)" counts={dsm} />
            <CountChart title="Composite severity score" counts={relabel(a.compositeSeverity)} />
            <CountChart title="Predicted withdrawal risk" counts={relabel(a.withdrawalRisk)} />
            <CountChart title="Peak withdrawal score per episode" counts={a.peakScoreBands} />
            <CountChart title="Complications / red flags (episodes)" counts={a.complications} />
            <CountChart title="Care setting" counts={relabel(a.careSetting)} />
            <CountChart title="Outcomes" counts={outcomes} />
          </div>
          <p className="text-xs text-gray-500">AUDIT and other screening questionnaires are not collected by this module yet, so no screening-score distribution is shown.</p>
        </>
      )}
    </div>
  );
}

const relabel = (c: Counts): Counts => Object.fromEntries(Object.entries(c).map(([k, v]) => [words(k), v]));

function CountChart({ title, counts }: { title: string; counts: Counts }) {
  const rows = Object.entries(counts).map(([name, n]) => ({ name, n })).sort((x, y) => y.n - x.n);
  return (
    <div className="rounded-lg border p-3 bg-white">
      <div className="text-sm font-medium text-gray-700 mb-2">{title}</div>
      {rows.length === 0 ? <p className="text-sm text-gray-400 py-6 text-center">None recorded</p> : (
        <div style={{ height: Math.max(120, rows.length * 34 + 30) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 24, bottom: 0, left: 8 }}>
              <CartesianGrid stroke="#e5e7eb" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="n" name="Count" fill={SERIES_1} radius={[0, 4, 4, 0]} barSize={18} label={{ position: 'right', fontSize: 11, fill: '#374151' }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
