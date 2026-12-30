/**
 * Wound healing tracker (owner request 30 Dec 2026): every open wound in the
 * Wound Progress Monitor, red and amber first, with its area over time and how
 * much smaller it is since the first measurement (healingTracker.ts).
 * Opens the wound in the monitor. DRAFT rules until the owner confirms them.
 */
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { HEALING_TRACKER_CONFIRMED, sortRows, trackWound, type WoundTrackerRow } from '../services/healingTracker';
import { loadTrackerWounds, type TrackerWound } from '../services/healingTrackerData';
import { TrendChart } from '../../results/components/TrendChart';
import type { Series } from '../../results/series';

type Filter = 'flagged' | 'all';

const areaSeries = (row: WoundTrackerRow): Series => ({
  key: `wound-area-${row.woundId}`,
  label: 'Area',
  unit: 'cm²',
  panelId: 'other',
  panelLabel: 'Wound',
  points: row.points.map(p => ({ t: p.t, at: p.at, value: p.area, investigationId: p.assessmentId })),
});

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const cm2 = (n: number | null) => (n == null ? '—' : `${n >= 10 ? n.toFixed(0) : n.toFixed(1)} cm²`);

export const DraftBadge = () => (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="healing-tracker-draft">Draft rules</span>
);

const HealingTrackerPage: React.FC = () => {
  const data = useLiveQuery(() => loadTrackerWounds().catch(() => [] as TrackerWound[]), []);
  const [filter, setFilter] = useState<Filter>('flagged');
  const now = useMemo(() => new Date(), [data]);
  const rows = useMemo(() => {
    const list = (data ?? []).map(d => ({ d, row: trackWound(d.wound, d.assessments, now) }));
    return sortRows(list.map(x => ({ ...x.row, d: x.d })));
  }, [data, now]);
  const shown = filter === 'flagged' ? rows.filter(r => r.flags.length) : rows;
  const red = rows.filter(r => r.flags.some(f => f.level === 'red')).length;
  const amber = rows.filter(r => !r.flags.some(f => f.level === 'red') && r.flags.length).length;

  return (
    <div className="max-w-5xl mx-auto p-4 space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold text-gray-900">Wound healing tracker{!HEALING_TRACKER_CONFIRMED && <DraftBadge />}</h1>
        <p className="text-sm text-gray-600">
          Every open wound in the wound monitor. Expected: about 40% smaller by 4 weeks. Not healed at 12 weeks: biopsy.
          Area from the tracing, else length × width.
        </p>
        <p className="text-sm">
          <span className="font-semibold text-red-700">{red} red</span> · <span className="font-semibold text-amber-700">{amber} amber</span> · {rows.length} open
        </p>
      </header>

      <div className="flex gap-2" role="group" aria-label="Show">
        {(['flagged', 'all'] as Filter[]).map(f => (
          <button key={f} type="button" onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-sm ${filter === f ? 'border-sky-600 bg-sky-50 text-sky-900 font-semibold' : 'border-gray-300 text-gray-700'}`}>
            {f === 'flagged' ? 'Needs attention' : 'All open wounds'}
          </button>
        ))}
      </div>

      {data === undefined && <p className="text-sm text-gray-500">Loading…</p>}
      {data !== undefined && !shown.length && (
        <p className="text-sm text-gray-600">{filter === 'flagged' ? 'No open wound needs attention.' : 'No open wounds in the wound monitor.'}</p>
      )}

      <ul className="space-y-3">
        {shown.map(r => {
          const { wound, patient } = r.d;
          const name = [patient?.firstName, patient?.lastName].filter(Boolean).join(' ') || 'Patient';
          const level = r.flags.some(f => f.level === 'red') ? 'red' : r.flags.length ? 'amber' : 'none';
          return (
            <li key={r.woundId} data-testid="healing-tracker-row"
              className={`rounded-xl border p-3 ${level === 'red' ? 'border-red-300 bg-red-50/40' : level === 'amber' ? 'border-amber-300 bg-amber-50/40' : 'border-gray-200'}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-gray-900">
                    {name}{patient?.hospitalNumber ? <span className="font-normal text-gray-500"> · {patient.hospitalNumber}</span> : null}
                  </p>
                  <p className="text-sm text-gray-700">
                    {[wound.label, wound.woundType, wound.anatomicalLocation].filter(Boolean).join(' · ') || 'Wound'}
                  </p>
                  <p className="text-xs text-gray-600">
                    First measured {day(r.points[0]?.at ?? null)} ({cm2(r.baselineArea)}) · latest {cm2(r.latestArea)}
                    {r.pctSmaller != null && <> · <span className={r.pctSmaller >= 0 ? 'text-green-800' : 'text-red-800'}>{r.pctSmaller >= 0 ? `${Math.round(r.pctSmaller)}% smaller` : `${Math.round(-r.pctSmaller)}% bigger`}</span></>}
                    {r.daysInCare != null && <> · {Math.floor(r.daysInCare / 7)} weeks in care</>}
                    {r.mixedSources && <> · some sizes are length × width</>}
                  </p>
                </div>
                <Link to={`/wound-monitor?patientId=${encodeURIComponent(wound.patientId)}&woundId=${encodeURIComponent(wound.id)}`}
                  className="text-sm font-medium text-sky-700 underline">Open in wound monitor</Link>
              </div>
              {r.flags.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {r.flags.map(f => (
                    <li key={f.id} className={`text-sm ${f.level === 'red' ? 'text-red-800' : 'text-amber-800'}`} data-testid={`healing-flag-${f.id}`}>
                      <span className="font-semibold">{f.level === 'red' ? 'Red' : 'Amber'}:</span> {f.text}
                    </li>
                  ))}
                </ul>
              )}
              {r.points.length >= 2 && (
                <div className="mt-2 max-w-md">
                  <TrendChart series={areaSeries(r)} height={110} compact />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default HealingTrackerPage;
