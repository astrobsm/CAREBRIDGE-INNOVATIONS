/**
 * On the patient's Ward round tab: "Share link" for today's round, today's
 * links (with Revoke), and shared reviews — pending ones first, to review and
 * approve. Online only; offline it says so and the rest of the tab works.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Link2, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Admission, Patient } from '../../../types';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { lagosClock, lagosDayKey } from '../lagosTime';
import { roleLabel, type WardSubmissionRow } from '../approval';
import { useWardSubmissions } from '../useWardSubmissions';
import { explainWardShareError, listWardShares, revokeWardShare, wardShareState, type WardShareRow } from '../wardShareService';
import WardShareSheet from './WardShareSheet';
import SubmissionReviewSheet from './SubmissionReviewSheet';
import { patientFullName } from '../../../utils/patientName';

interface Props {
  patient: Pick<Patient, 'id' | 'firstName' | 'lastName' | 'hospitalNumber'>;
  admission?: Admission | null;
  problems: { id: string; label: string }[];
}

const STATE_LABEL: Record<ReturnType<typeof wardShareState>, string> = {
  active: 'Waiting for the review', locked: 'Locked (wrong PINs)', submitted: 'Review received', expired: 'Expired', revoked: 'Revoked',
};

export default function WardSharePanel({ patient, admission, problems }: Props) {
  const online = useOnline();
  const [params, setParams] = useSearchParams();
  const [sharing, setSharing] = useState(false);
  const [links, setLinks] = useState<WardShareRow[]>([]);
  const [linkProblem, setLinkProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<WardSubmissionRow | null>(null);
  const { rows, problem, reload } = useWardSubmissions({ patientId: patient.id, enabled: online });
  const name = patientFullName(patient) || 'Patient';
  const where = [admission?.wardName, admission?.bedNumber && `Bed ${admission.bedNumber}`].filter(Boolean).join(' · ');
  const today = lagosDayKey(new Date());

  const loadLinks = useCallback(async () => {
    if (!online) return;
    try { setLinks((await listWardShares(patient.id)).filter(l => l.round_day === today)); setLinkProblem(null); } catch (e) { setLinkProblem(explainWardShareError(e).message); }
  }, [online, patient.id, today]);
  useEffect(() => { void loadLinks(); }, [loadLinks]);

  // Opened from the Today task: ?wardShare=<submission id>.
  const wanted = params.get('wardShare');
  useEffect(() => {
    if (!wanted) return;
    const row = rows.find(r => r.id === wanted);
    if (row) {
      setOpen(row);
      const next = new URLSearchParams(params);
      next.delete('wardShare');
      setParams(next, { replace: true });
    }
  }, [wanted, rows, params, setParams]);

  const sorted = useMemo(() => [...rows].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.submitted_at.localeCompare(a.submitted_at)).slice(0, 10), [rows]);

  const revoke = async (id: string) => {
    try { await revokeWardShare(id); toast.success('Link revoked'); void loadLinks(); } catch (e) { toast.error(explainWardShareError(e).message); }
  };

  return (
    <section className="rounded-xl border border-teal-200 bg-teal-50/40 p-3 space-y-2" aria-label="Shared ward round" data-testid="ward-share-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-gray-900">Shared ward round <span className="font-normal text-xs text-gray-500">· when you cannot see the patient today</span></h4>
        <div className="flex gap-2">
          <button type="button" onClick={() => { void reload(); void loadLinks(); }} disabled={!online} className="p-1.5 rounded border text-gray-600 disabled:opacity-40" aria-label="Refresh"><RefreshCw size={14} /></button>
          <button type="button" onClick={() => setSharing(true)} disabled={!online || admission?.status !== 'active'}
            className="px-2.5 py-1 text-xs rounded border border-teal-700 text-teal-800 inline-flex items-center gap-1 disabled:opacity-40" data-testid="ward-share-open">
            <Link2 size={14} aria-hidden="true" /> Share link
          </button>
        </div>
      </div>
      {!online && <p className="text-xs text-gray-600">Offline — shared links and reviews show when you are back online.</p>}
      {(problem || linkProblem) && online && <p className="text-xs text-red-700">{problem || linkProblem}</p>}

      {links.length > 0 && (
        <ul className="text-xs space-y-1">
          {links.map(l => {
            const st = wardShareState(l);
            return (
              <li key={l.id} className="flex items-center gap-2">
                <span className="flex-1">Link {lagosClock(l.created_at)}{l.invitee_name ? ` to ${l.invitee_name}` : ''} · {STATE_LABEL[st]}{l.access_count ? ` · opened ${l.access_count}×` : ''}{l.patient_agreed_at ? ` · Patient agreed ${lagosClock(l.patient_agreed_at)}` : ''}</span>
                {(st === 'active' || st === 'locked') && <button type="button" onClick={() => void revoke(l.id)} className="text-red-700 underline">Revoke</button>}
              </li>
            );
          })}
        </ul>
      )}

      {sorted.length > 0 && (
        <ul className="divide-y divide-teal-100">
          {sorted.map(s => (
            <li key={s.id} className="py-1.5 flex items-center gap-2 text-sm">
              <span className="flex-1 min-w-0">
                <span className="font-medium">{s.reviewer_name}</span> <span className="text-xs text-gray-500">({roleLabel(s.reviewer_role).toLowerCase()}) · {s.round_day === today ? 'today' : s.round_day} {lagosClock(s.submitted_at)}</span>
                <span className={`ml-2 text-[11px] px-1.5 py-0.5 rounded-full ${s.status === 'pending' ? 'bg-amber-100 text-amber-800' : s.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>{s.status}</span>
              </span>
              <button type="button" onClick={() => setOpen(s)} className="px-2.5 py-1 text-xs rounded border border-sky-600 text-sky-700">{s.status === 'pending' ? 'Review & approve' : 'View'}</button>
            </li>
          ))}
        </ul>
      )}

      <WardShareSheet open={sharing} patientId={patient.id} patientName={name} where={where} admissionId={admission?.id}
        onClose={() => setSharing(false)} onCreated={() => void loadLinks()} />
      <SubmissionReviewSheet submission={open} patient={patient} admission={admission} problems={problems}
        onClose={() => setOpen(null)} onDecided={() => { void reload(); void loadLinks(); }} />
    </section>
  );
}
