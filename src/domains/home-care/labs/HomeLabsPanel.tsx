/**
 * On the enrolment page: the plan's lab tests (next due, and the request each
 * due date made, with its status on the Laboratory page), trend charts of the
 * results of the scheduled tests, and the latest swab and culture results.
 * Makes the due requests when the page opens (useDueLabRequests).
 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import type { LabRequest } from '../../../types';
import { labRequestsAsInvestigations } from '../../clinician-assistant/services/recordExtraction';
import { allSeries, buildSeries } from '../../results/series';
import { resolveAnalyte } from '../../results/labPanels';
import { TrendGrid } from '../../results/components/ResultsInsights';
import type { HomeCareEnrolment } from '../types';
import { dayLabel } from '../visits/schedule';
import { labTestOf } from './labProtocol';
import { autoRequestPrefix, collectorName, labEveryText, nextDue, requestsDue, scheduleOf, todayInLagos } from './labSchedule';
import { useDueLabRequests } from './useDueLabRequests';

const STATUS_TEXT: Record<LabRequest['status'], string> = {
  pending: 'requested', collected: 'sample taken', processing: 'at the lab', completed: 'results in', cancelled: 'cancelled',
};
const STATUS_TONE: Record<LabRequest['status'], string> = {
  pending: 'text-amber-800', collected: 'text-sky-800', processing: 'text-sky-800', completed: 'text-teal-800', cancelled: 'text-gray-500',
};

export default function HomeLabsPanel({ e }: { e: HomeCareEnrolment }) {
  const { user } = useAuth();
  const items = scheduleOf(e);
  const made = useDueLabRequests([e], user ? { id: user.id, hospitalId: user.hospitalId } : null);
  const today = todayInLagos();
  const due = useMemo(() => requestsDue(e, today), [e, today]);
  const data = useLiveQuery(async () => {
    const [inv, labs, patient] = await Promise.all([
      db.investigations.where('patientId').equals(e.patientId).toArray(),
      db.labRequests.where('patientId').equals(e.patientId).toArray(),
      db.patients.get(e.patientId),
    ]);
    return { inv, labs, sex: patient?.gender };
  }, [e.patientId, made?.made.length]);

  const auto = useMemo(() => (data?.labs ?? []).filter(r => r.id.startsWith(autoRequestPrefix(e.id))), [data, e.id]);
  const byId = useMemo(() => new Map(auto.map(r => [r.id, r])), [auto]);

  // The analytes of the scheduled tests, so only those are charted.
  const keys = useMemo(() => new Set(items.flatMap(i => labTestOf(i.test)?.lines ?? []).map(l => resolveAnalyte(l.name)?.key).filter(Boolean) as string[]), [items]);
  const series = useMemo(() => {
    if (!data || !keys.size) return [];
    const all = allSeries(buildSeries([...data.inv, ...labRequestsAsInvestigations(data.labs)], { sex: data.sex }));
    return all.filter(s => keys.has(s.key) && s.points.length > 0);
  }, [data, keys]);

  // Swab and culture results (free text), newest first.
  const cultures = useMemo(() => (data?.labs ?? [])
    .flatMap(r => (r.tests ?? []).filter(t => t.category === 'microbiology' && t.result).map(t => ({ r, t })))
    .sort((a, b) => Date.parse(String(b.r.completedAt ?? b.r.requestedAt)) - Date.parse(String(a.r.completedAt ?? a.r.requestedAt)))
    .slice(0, 5), [data]);

  if (!items.length) return null;
  return (
    <div className="rounded-xl border border-gray-200 p-2 space-y-2" data-testid="hc-labs-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-sm">Lab tests in the plan</p>
        <Link to="/laboratory" className="text-sm underline text-teal-800">Laboratory page</Link>
      </div>
      {made && made.waiting.length > 0 && <p className="text-xs text-amber-800" data-testid="hc-labs-waiting">{made.waiting.length} lab request{made.waiting.length === 1 ? '' : 's'} due: will be made when this device is online.</p>}
      {made && made.failed.length > 0 && <p className="text-xs text-red-700">A lab request could not be made. It will be tried again.</p>}
      <ul className="text-sm divide-y">
        {items.map(i => {
          const t = labTestOf(i.test)!;
          const d = due.find(x => x.item.id === i.id);
          const req = d ? byId.get(d.id) : undefined;
          const next = nextDue(i, today);
          return (
            <li key={i.id} className="py-1 flex flex-wrap justify-between gap-2" data-testid={`hc-labs-row-${i.test}`}>
              <span>{t.label}{t.needsSite && i.site ? ` (${i.site})` : ''} <span className="text-gray-500">· {labEveryText(i)} · {collectorName(e, i)}</span></span>
              <span className="font-medium">
                {d && req ? <span className={STATUS_TONE[req.status]}>{dayLabel(d.due)}: {STATUS_TEXT[req.status]}</span>
                  : d ? <span className="text-amber-800">{dayLabel(d.due)}: not yet requested</span>
                    : next ? <span className="text-gray-600">next {dayLabel(next)}</span> : <span className="text-gray-500">done</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {series.length > 0 && (
        <div data-testid="hc-labs-trends">
          <p className="text-sm font-medium">Results over time</p>
          <TrendGrid series={series} compact />
        </div>
      )}
      {cultures.length > 0 && (
        <div data-testid="hc-labs-cultures">
          <p className="text-sm font-medium">Swab and culture results</p>
          <ul className="text-sm space-y-1">
            {cultures.map(({ r, t }) => (
              <li key={`${r.id}:${t.id}`}><span className="text-gray-500">{new Date(r.completedAt ?? r.requestedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' })} · {t.name}{t.notes ? ` (${t.notes})` : ''}:</span> {t.result}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
