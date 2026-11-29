/**
 * A compact substance-use card for the patient hub: the latest assessment, an
 * active monitoring episode with its next-due state and red flags, and links.
 * Renders nothing when the patient has no substance-use record.
 *
 * Mount: <PatientSubstanceUseCard patientId={patient.id} />
 */
import { Link } from 'react-router-dom';
import { Pill } from 'lucide-react';
import { useSubstanceUseSummary } from '../hooks';
import { substanceUseHref } from '../services/tasks';
import { DueBadge, RedFlagList } from './monitoringUi';

export default function PatientSubstanceUseCard({ patientId }: { patientId: string }) {
  const s = useSubstanceUseSummary(patientId);
  if (!s || (!s.assessments.length && !s.episodes.length)) return null;
  const latest = [...s.assessments].sort((a, b) => new Date(b.assessmentDate).getTime() - new Date(a.assessmentDate).getTime())[0];
  return (
    <div className="rounded-xl border bg-white p-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-gray-900 flex items-center gap-2"><Pill size={16} className="text-purple-600" />Substance use</h3>
        <Link to={substanceUseHref(patientId, s.activeEpisode?.id, s.activeEpisode ? 'monitoring' : 'assessments')} className="text-sm text-purple-700 hover:underline">Open</Link>
      </div>
      {latest && <p className="text-sm text-gray-700">Last assessed {new Date(latest.assessmentDate).toLocaleDateString()}: {latest.primarySubstance} ({latest.addictionSeverityScore?.severityLevel})</p>}
      {s.activeEpisode && s.due && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>Withdrawal monitoring ({s.activeEpisode.scale})</span>
            <DueBadge status={s.due.status} minutesLate={s.due.minutesLate} dueAt={s.due.dueAt} />
            {s.due.lastBand && <span className="text-gray-600">last {s.due.lastScore}: {s.due.lastBand}</span>}
          </div>
          <RedFlagList flags={s.due.redFlags} compact />
        </div>
      )}
      <p className="text-xs text-gray-500">Confidential: share only with clinicians involved in this patient's care.</p>
    </div>
  );
}
