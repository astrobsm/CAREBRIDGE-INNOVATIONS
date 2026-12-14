/**
 * Receipts uploaded by a family, for staff to check against the bank: the
 * picture (on demand), what the payer says, and Confirm / Not accepted (with
 * the reason the family sees). Used for the assessment fee (Applications)
 * and for the plan fees (the enrolment page).
 */
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { RefreshCw } from 'lucide-react';
import { AsyncButton } from '../../../components/motion';
import { naira } from '../fees';
import { PROOF_STATUS_TEXT, type ProofRow } from '../paymentProof';
import { listProofs, proofErrorMessage, proofImage, rejectProof } from '../proofService';
import { Text, btn, btnPrimary } from './ui';

const when = (s: string) => new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function useProofs(q: { applicationId?: string; enrolmentId?: string }, enabled = true) {
  const [proofs, setProofs] = useState<ProofRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const key = q.applicationId ?? q.enrolmentId ?? '';
  const reload = useCallback(async () => {
    if (!enabled || !key) return;
    setLoading(true);
    try { setProofs(await listProofs(q)); setError(null); } catch (e) { setError(proofErrorMessage(e)); } finally { setLoading(false); }
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void reload(); }, [reload]);
  return { proofs, error, loading, reload };
}

function ProofCard({ p, canDecide, confirmLabel, onConfirm, onChanged, actor }: {
  p: ProofRow; canDecide: boolean; confirmLabel: string; actor: { id: string; name: string };
  onConfirm: (p: ProofRow) => Promise<void>; onChanged: () => void;
}) {
  const [img, setImg] = useState<string | null>(null);
  const [loadingImg, setLoadingImg] = useState(false);
  const [mode, setMode] = useState<'view' | 'reject'>('view');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const show = async () => {
    setLoadingImg(true);
    try { setImg(await proofImage(p.id)); } catch (e) { toast.error(proofErrorMessage(e)); } finally { setLoadingImg(false); }
  };
  useEffect(() => { if (p.status === 'pending') void show(); }, [p.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const confirm = async () => {
    setBusy(true);
    try { await onConfirm(p); onChanged(); } catch (e) { toast.error(e instanceof Error && !/refused|fetch/i.test(e.message) ? e.message : proofErrorMessage(e)); } finally { setBusy(false); }
  };
  const reject = async () => {
    setBusy(true);
    try { await rejectProof(p.id, reason, actor); toast.success('Receipt marked not accepted — the family sees the reason on their page'); onChanged(); }
    catch (e) { toast.error(proofErrorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <li className={`rounded-lg border p-2.5 space-y-2 ${p.status === 'pending' ? 'border-amber-300 bg-amber-50' : p.status === 'confirmed' ? 'border-teal-200 bg-teal-50' : 'border-gray-200 bg-gray-50'}`} data-testid="hc-proof">
      <div className="text-sm">
        <p className="font-semibold">{naira(p.amount)} paid {day(p.paid_on)} by {p.payer_name}</p>
        <p className="text-gray-700">{p.reference ? `Ref ${p.reference} · ` : ''}sent {when(p.created_at)}{p.note ? ` · “${p.note}”` : ''}</p>
        <p className="text-xs text-gray-600">{PROOF_STATUS_TEXT[p.status]}{p.decided_by_name ? ` · ${p.decided_by_name}` : ''}{p.decided_at ? ` · ${when(p.decided_at)}` : ''}{p.decision_note ? ` — ${p.decision_note}` : ''}</p>
      </div>
      {img ? <a href={img} target="_blank" rel="noreferrer"><img src={img} alt={`Receipt from ${p.payer_name}`} className="max-h-72 rounded border bg-white object-contain" /></a>
        : <button type="button" className={btn} onClick={() => void show()} disabled={loadingImg}>{loadingImg ? 'Loading the receipt…' : 'Show the receipt'}</button>}
      {canDecide && p.status === 'pending' && mode === 'view' && (
        <div className="flex flex-wrap gap-2">
          <AsyncButton type="button" className={btnPrimary} busy={busy} onClick={() => void confirm()} data-testid="hc-proof-confirm">{confirmLabel}</AsyncButton>
          <button type="button" className={btn} onClick={() => setMode('reject')}>Not received…</button>
        </div>
      )}
      {canDecide && p.status === 'pending' && mode === 'reject' && (
        <div className="space-y-2">
          <Text label="Reason (the family sees it)" value={reason} onChange={setReason} placeholder="e.g. No transfer with this reference reached the account" />
          <div className="flex gap-2">
            <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={!reason.trim()} onClick={() => void reject()}>Mark not accepted</AsyncButton>
            <button type="button" className={btn} onClick={() => setMode('view')}>Back</button>
          </div>
        </div>
      )}
    </li>
  );
}

export default function ProofReview({ proofs, error, loading, reload, canDecide, confirmLabel, onConfirm, actor, empty }: {
  proofs: ProofRow[] | null; error: string | null; loading: boolean; reload: () => Promise<void>;
  canDecide: boolean; confirmLabel: string; actor: { id: string; name: string };
  /** Confirm the receipt (and whatever it unlocks). Throw to report a problem. */
  onConfirm: (p: ProofRow) => Promise<void>;
  empty: string;
}) {
  return (
    <div className="space-y-2" data-testid="hc-proof-review">
      <div className="flex items-center gap-2">
        <p className="text-sm font-semibold flex-1">Receipts from the family</p>
        <button type="button" className={btn} onClick={() => void reload()} disabled={loading} aria-label="Refresh the receipts"><RefreshCw size={16} /></button>
      </div>
      {error && <p className="rounded-lg bg-red-50 border border-red-200 p-2 text-sm text-red-800">{error}</p>}
      {!error && proofs && proofs.length === 0 && <p className="text-sm text-gray-600">{empty}</p>}
      {!error && !proofs && <p className="text-sm text-gray-600">{loading ? 'Loading…' : 'Connect to the internet to see the receipts.'}</p>}
      <ul className="space-y-2">
        {(proofs ?? []).map(p => <ProofCard key={p.id} p={p} canDecide={canDecide} confirmLabel={confirmLabel} onConfirm={onConfirm} onChanged={() => void reload()} actor={actor} />)}
      </ul>
    </div>
  );
}
