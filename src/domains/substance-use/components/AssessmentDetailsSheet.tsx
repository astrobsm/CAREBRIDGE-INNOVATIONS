/**
 * One assessment's details (the Assessments list's "view"), with its
 * monitoring episodes and the way into the patient's record.
 */
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Sheet } from '../../../components/motion';
import { db } from '../../../database';
import type { SubstanceUseAssessment } from '../../../types';
import { OUTCOME_LABEL } from '../episodeTypes';
import { DSM5_CRITERIA, DSM5_SEVERITY_LABEL, dsm5Count, dsm5Severity } from '../services/dsm5';
import { ConfidentialityNotice, fmtTime } from './monitoringUi';
import { useAuth } from '../../../contexts/AuthContext';
import { maySignOff } from '../../../utils/clinicianSignOff';
import { SubstanceUseOps } from '../../../services/substanceUseService';
import toast from 'react-hot-toast';
import { approvedLine, lateApprovalAuditEntry, savedApprovalState, savedSummaryKey } from '../summarySignOff';

const words = (s?: string) => (s || '').replace(/[_-]+/g, ' ');

export default function AssessmentDetailsSheet({ assessment, patientName, canStart, onClose, onStartMonitoring, onOpenEpisode }: {
  assessment: SubstanceUseAssessment;
  patientName: string;
  canStart: boolean;
  onClose: () => void;
  onStartMonitoring: () => void;
  onOpenEpisode: (episodeId: string) => void;
}) {
  const episodes = useLiveQuery(() => db.detoxEpisodes.where('assessmentId').equals(assessment.id).toArray(), [assessment.id]) ?? [];
  // Read the record live, so a later approval shows at once.
  const a = useLiveQuery(() => db.substanceUseAssessments.get(assessment.id), [assessment.id]) ?? assessment;
  const { user } = useAuth();
  const hasActive = episodes.some(e => e.status === 'active');
  const setting = a.clinicianOverride?.overriddenTo ?? a.careSettingDecision?.recommendation;
  const approval = savedApprovalState(a);
  const canApprove = maySignOff(user?.role) && approval.state !== 'approved';
  const approveNow = async () => {
    if (!user || !canApprove) return;
    if (!window.confirm('Approve this saved clinical summary? It will name you as the approving doctor. A later change to the assessment needs a new approval.')) return;
    const signOff = { byId: user.id, byName: [user.firstName, user.lastName].filter(Boolean).join(' ') || 'Doctor', role: user.role, at: new Date().toISOString(), key: savedSummaryKey(a) };
    try {
      await SubstanceUseOps.update(a.id, { auditLog: [...(a.auditLog ?? []), lateApprovalAuditEntry(signOff)] });
      toast.success('Clinical summary approved');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the approval');
    }
  };
  return (
    <Sheet onClose={onClose} label="Assessment details" size="2xl" dragToDismiss>
      {(close) => (
        <div>
          <div className="px-4 py-3 border-b flex items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold">{patientName}</h2>
              <p className="text-sm text-gray-600">Assessed {fmtTime(a.assessmentDate)}{a.assessedByName ? ` by ${a.assessedByName}` : ''} · {words(a.status)}</p>
              {approval.state === 'approved'
                ? <p className="text-xs font-semibold text-emerald-700" data-testid="substance-saved-approval">Clinical summary: {approvedLine(approval.signOff)}</p>
                : approval.state === 'lapsed'
                  ? <p className="text-xs text-amber-700" data-testid="substance-saved-lapsed">Clinical summary approval lapsed: the assessment changed after {approvedLine(approval.signOff).replace(/\.$/, '')}.</p>
                  : <p className="text-xs text-amber-700" data-testid="substance-saved-unapproved">Clinical summary not yet approved by a doctor.</p>}
              {canApprove && (
                <button type="button" onClick={() => void approveNow()} data-testid="substance-approve-later"
                  className="mt-1 text-xs px-2.5 py-1 rounded-lg border border-emerald-300 text-emerald-800 bg-emerald-50">Approve the clinical summary</button>
              )}
            </div>
            <button type="button" onClick={close} className="px-3 py-1.5 rounded-lg text-sm hover:bg-gray-100">Close</button>
          </div>
          <div className="p-4 space-y-4 text-sm">
            <ConfidentialityNotice />
            <section>
              <h3 className="font-semibold mb-1">Substances</h3>
              <ul className="list-disc pl-5">
                {(a.substances ?? []).map(s => (
                  <li key={s.id}>{s.substanceName} ({words(s.substanceCategory)}), {s.averageDailyDose} {s.doseUnit}/day, {words(s.routeOfAdministration)}, {s.durationOfUseMonths} months; last use {fmtTime(s.lastUseDateTime)}{s.isPrimaryConcern ? ' · primary' : ''}</li>
                ))}
              </ul>
            </section>
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div><span className="text-gray-500">Composite severity:</span> {a.addictionSeverityScore?.totalCompositeScore}/88 ({a.addictionSeverityScore?.severityLevel})</div>
              <div><span className="text-gray-500">DSM-5:</span> {Array.isArray(a.dsmCriteria) ? `${dsm5Count(a.dsmCriteria)}/11 — ${DSM5_SEVERITY_LABEL[dsm5Severity(a.dsmCriteria)]}` : 'not recorded'}</div>
              <div><span className="text-gray-500">Withdrawal risk:</span> {words(a.withdrawalRiskPrediction?.overallRisk)}</div>
              <div><span className="text-gray-500">Care setting:</span> {words(setting)}{a.clinicianOverride ? ' (override)' : ''}</div>
            </section>
            {Array.isArray(a.dsmCriteria) && a.dsmCriteria.length > 0 && (
              <section>
                <h3 className="font-semibold mb-1">DSM-5 criteria met</h3>
                <ul className="list-disc pl-5">{DSM5_CRITERIA.filter(c => a.dsmCriteria!.includes(c.id)).map(c => <li key={c.id}>{c.label}</li>)}</ul>
              </section>
            )}
            {(a.withdrawalRiskPrediction?.redFlagComplications ?? []).length > 0 && (
              <section>
                <h3 className="font-semibold mb-1">Red flags to watch</h3>
                <ul className="list-disc pl-5">{a.withdrawalRiskPrediction.redFlagComplications.map(r => <li key={r}>{r}</li>)}</ul>
              </section>
            )}
            <section>
              <h3 className="font-semibold mb-1">Monitoring episodes</h3>
              {episodes.length === 0 ? <p className="text-gray-500">None.</p> : (
                <ul className="space-y-1">
                  {episodes.map(e => (
                    <li key={e.id}>
                      <button type="button" className="text-purple-700 hover:underline text-left" onClick={() => onOpenEpisode(e.id)}>
                        {e.scale} from {fmtTime(e.startedAt)} · {e.status === 'active' ? 'active' : e.outcome ? OUTCOME_LABEL[e.outcome] : 'closed'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h3 className="font-semibold mb-1">Audit trail</h3>
              <ul className="text-xs text-gray-600 space-y-0.5">
                {(a.auditLog ?? []).map((l, i) => <li key={i}>{fmtTime(l.performedAt)} · {l.action}{l.details ? `: ${l.details}` : ''}</li>)}
              </ul>
            </section>
            <div className="flex flex-wrap gap-2 pt-2">
              {canStart && !hasActive && (
                <button type="button" onClick={onStartMonitoring} className="px-4 py-2 rounded-lg bg-purple-600 text-white">Start monitoring</button>
              )}
              <Link to={`/patients/${encodeURIComponent(a.patientId)}`} className="px-4 py-2 rounded-lg border">Open patient record</Link>
            </div>
          </div>
        </div>
      )}
    </Sheet>
  );
}
