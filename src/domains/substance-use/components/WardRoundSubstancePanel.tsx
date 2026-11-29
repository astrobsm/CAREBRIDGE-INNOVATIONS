/**
 * Withdrawal monitoring on the ward round: observations due / overdue and red
 * flags for this patient's active episodes. Renders nothing without one.
 *
 * Mount: <WardRoundSubstancePanel patientId={patient.id} />
 */
import { Link } from 'react-router-dom';
import { useSubstanceMonitoringDue } from '../hooks';
import { substanceUseHref } from '../services/tasks';
import { DueBadge, RedFlagList } from './monitoringUi';

export default function WardRoundSubstancePanel({ patientId }: { patientId: string }) {
  const due = useSubstanceMonitoringDue([patientId]);
  if (!due?.length) return null;
  return (
    <section className="rounded-xl border border-purple-200 bg-purple-50/40 p-3 space-y-2" aria-label="Withdrawal monitoring">
      <h4 className="text-sm font-semibold text-gray-900">Withdrawal monitoring</h4>
      <ul className="space-y-2">
        {due.map(d => (
          <li key={d.episodeId} className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{d.scale === 'none' ? 'Vital signs' : d.scale}</span>
              <DueBadge status={d.status} minutesLate={d.minutesLate} dueAt={d.dueAt} />
              {d.lastScore != null && d.lastBand && <span className="text-xs text-gray-600">last {d.lastScore}: {d.lastBand}</span>}
              <Link to={substanceUseHref(d.patientId, d.episodeId)} className="text-xs text-purple-700 underline">Record observation</Link>
            </div>
            <p className="text-xs text-gray-500">{d.basis}</p>
            <RedFlagList flags={d.redFlags} compact />
          </li>
        ))}
      </ul>
    </section>
  );
}
