/**
 * The owner's review of a shared ward round: who sent it (name, role, phone,
 * time, device, IP), what they suggested — editable — and Approve or Reject.
 *
 * Approve applies it on this device exactly like "Save ward round" (with the
 * provenance line), plus the vitals, wound assessments, results and photos.
 * Plan suggestions are applied only where ticked, as the round's tasks.
 * Reject needs a reason and applies nothing.
 */

import { useEffect, useMemo, useState } from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { AsyncButton, Sheet, useActionStatus } from '../../../components/motion';
import { useAuth } from '../../../contexts/AuthContext';
import type { Admission, Patient } from '../../../types';
import { photoSrc } from '../public/api';
import { lagosClock, lagosDayKey } from '../lagosTime';
import { provenanceLine, approverName, rejectionProblem, roleLabel, type WardSubmissionRow } from '../approval';
import {
  EXUDATE_AMOUNTS, PROBLEM_TREND_LABEL, PROBLEM_TRENDS, RESULT_FLAGS, VITAL_LABEL,
  type WardReviewPayload, type WardReviewVitals,
} from '../types';
import { approveSubmission, loadSubmissionPhotos, rejectSubmission, type SubmissionPhotoRow } from '../wardShareService';

interface Props {
  submission: WardSubmissionRow | null;
  patient: Pick<Patient, 'id' | 'firstName' | 'lastName' | 'hospitalNumber'>;
  admission?: Admission | null;
  problems: { id: string; label: string }[];
  onClose: () => void;
  onDecided: () => void;
}

const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm';
const card = 'rounded-xl border border-gray-200 p-3 space-y-2';
const h = 'text-sm font-semibold text-gray-900';
const numOrUndef = (s: string) => { const t = s.trim().replace(',', '.'); if (!t) return undefined; const n = Number(t); return Number.isFinite(n) ? n : undefined; };
const VITAL_KEYS = Object.keys(VITAL_LABEL) as (keyof typeof VITAL_LABEL)[];

export default function SubmissionReviewSheet({ submission, patient, admission, problems, onClose, onDecided }: Props) {
  const { user } = useAuth();
  const [edited, setEdited] = useState<WardReviewPayload | null>(null);
  const [accepted, setAccepted] = useState<Set<number>>(new Set());
  const [photos, setPhotos] = useState<SubmissionPhotoRow[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fx = useActionStatus();

  useEffect(() => {
    if (!submission) return;
    setEdited(JSON.parse(JSON.stringify(submission.payload ?? {})) as WardReviewPayload);
    setAccepted(new Set()); setRejecting(false); setReason(''); setError(null); setPhotos([]); setPhotoError(null);
    if (submission.photo_count > 0) {
      loadSubmissionPhotos(submission.id).then(setPhotos).catch(e => setPhotoError(e instanceof Error ? e.message : 'Photos could not be loaded'));
    }
  }, [submission]);

  const label = useMemo(() => new Map(problems.map(p => [p.id, p.label])), [problems]);
  if (!submission || !edited) return null;
  const pending = submission.status === 'pending';
  const set = (patch: Partial<WardReviewPayload>) => setEdited({ ...edited, ...patch });
  const v: WardReviewVitals = edited.vitals ?? {};
  const photosReady = submission.photo_count === 0 || photos.length > 0 || !!photoError;

  const approve = async () => {
    if (!user) { toast.error('Sign in to approve'); return; }
    if (submission.photo_count > 0 && !photos.length && !photoError) { setError('The photos are still loading.'); return; }
    setBusy(true); setError(null); fx.start();
    try {
      const out = await approveSubmission({ submission, edited, accepted, photos, patient, admission }, user);
      fx.done();
      toast.success(out.alreadyApplied ? 'Approval recorded (it was already applied on this device)' : 'Shared ward round approved and applied');
      onDecided();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not approve'); fx.error();
    } finally { setBusy(false); }
  };

  const reject = async () => {
    if (!user) { toast.error('Sign in to reject'); return; }
    const problem = rejectionProblem(reason);
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    try {
      await rejectSubmission(submission.id, reason, user);
      toast.success('Shared ward round rejected');
      onDecided();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reject');
    } finally { setBusy(false); }
  };

  return (
    <Sheet open={!!submission} onClose={onClose} labelledBy="ward-sub-title" size="lg" closeOnBackdrop={!busy} dismissible={!busy}>
      {close => (
        <div className="flex flex-col">
          <div className="flex items-start justify-between gap-3 px-4 pt-2 sm:pt-4 pb-2 border-b border-gray-100">
            <div className="min-w-0">
              <h2 id="ward-sub-title" className="text-lg font-semibold text-gray-900">Shared ward round · {submission.reviewer_name}</h2>
              <p className="text-sm text-gray-600">{roleLabel(submission.reviewer_role)} · {submission.reviewer_phone} · {lagosDayKey(submission.submitted_at)} {lagosClock(submission.submitted_at)}</p>
              <p className="text-xs text-gray-500 truncate">{[submission.reviewer_device, submission.ip && `IP ${submission.ip}`].filter(Boolean).join(' · ')}</p>
            </div>
            <button type="button" onClick={close} disabled={busy} className="p-2 -mr-2 rounded-full hover:bg-gray-100" aria-label="Close"><X size={20} /></button>
          </div>

          <div className="p-4 space-y-3" data-testid="ward-sub-review">
            {pending
              ? <p className="flex gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-sm text-amber-900"><ShieldAlert size={18} className="flex-none" aria-hidden="true" /> Nothing has been actioned. Check and edit, then approve to apply it as today's ward round — or reject it.</p>
              : <p className="rounded-lg bg-gray-50 border p-2.5 text-sm text-gray-700">{submission.status === 'approved' ? `Approved by ${submission.decided_by_name || 'the doctor'}` : `Rejected by ${submission.decided_by_name || 'the doctor'}: ${submission.decision_note || ''}`}</p>}

            <section className={card} aria-label="Vitals">
              <h3 className={h}>Vitals</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {VITAL_KEYS.map(k => (
                  <label key={k} className="block"><span className="text-[11px] text-gray-500">{VITAL_LABEL[k]}</span>
                    <input className={field} inputMode="decimal" disabled={!pending} defaultValue={v[k] ?? ''} onChange={e => set({ vitals: { ...v, [k]: numOrUndef(e.target.value) } })} /></label>
                ))}
              </div>
              {v.note && <p className="text-xs text-gray-600">Note: {v.note}</p>}
            </section>

            {(edited.problems ?? []).length > 0 && (
              <section className={card} aria-label="Problems">
                <h3 className={h}>Problems</h3>
                {(edited.problems ?? []).map((p, i) => (
                  <div key={p.problemId} className="space-y-1 border-t border-gray-100 pt-2">
                    <p className="text-sm font-medium">{label.get(p.problemId) || 'Problem no longer on this record'}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <select className={field} disabled={!pending} value={p.status} aria-label="Trend"
                        onChange={e => set({ problems: (edited.problems ?? []).map((x, j) => (j === i ? { ...x, status: e.target.value as typeof x.status } : x)) })}>
                        {PROBLEM_TRENDS.map(t => <option key={t} value={t}>{PROBLEM_TREND_LABEL[t]}</option>)}
                      </select>
                      <input className={field} disabled={!pending} value={p.note ?? ''} aria-label="Note"
                        onChange={e => set({ problems: (edited.problems ?? []).map((x, j) => (j === i ? { ...x, note: e.target.value } : x)) })} />
                    </div>
                  </div>
                ))}
              </section>
            )}

            {(edited.wounds ?? []).length > 0 && (
              <section className={card} aria-label="Wounds">
                <h3 className={h}>Wounds</h3>
                {(edited.wounds ?? []).map((w, i) => {
                  const setW = (patch: Partial<typeof w>) => set({ wounds: (edited.wounds ?? []).map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                  return (
                    <div key={i} className="space-y-1 border-t border-gray-100 pt-2">
                      <p className="text-sm font-medium">{w.label || 'Wound'}</p>
                      <div className="grid grid-cols-4 gap-2">
                        {(['lengthCm', 'widthCm', 'depthCm'] as const).map(k => (
                          <input key={k} className={field} disabled={!pending} inputMode="decimal" defaultValue={w[k] ?? ''} aria-label={k} placeholder={k.replace('Cm', ' cm')} onChange={e => setW({ [k]: numOrUndef(e.target.value) })} />
                        ))}
                        <select className={field} disabled={!pending} value={w.exudateAmount ?? ''} aria-label="Exudate" onChange={e => setW({ exudateAmount: (e.target.value || undefined) as typeof w.exudateAmount })}>
                          <option value="">Exudate…</option>{EXUDATE_AMOUNTS.map(x => <option key={x} value={x}>{x}</option>)}
                        </select>
                      </div>
                      <p className="text-xs text-gray-600">{[w.woundBed?.length && `Bed: ${w.woundBed.join(', ')}`, w.infectionSigns?.length ? `Infection signs: ${w.infectionSigns.join(', ')}` : 'No infection signs ticked'].filter(Boolean).join(' · ')}</p>
                      <input className={field} disabled={!pending} value={w.note ?? ''} aria-label="Wound note" onChange={e => setW({ note: e.target.value })} />
                    </div>
                  );
                })}
              </section>
            )}

            {submission.photo_count > 0 && (
              <section className={card} aria-label="Photos">
                <h3 className={h}>Photos ({submission.photo_count})</h3>
                {photoError && <p className="text-xs text-red-700">{photoError}</p>}
                <div className="flex flex-wrap gap-2">
                  {photos.map(ph => { const src = photoSrc(ph); return src ? <img key={ph.id} src={src} alt={ph.caption || 'Photo'} className="h-24 w-24 rounded-lg object-cover border" /> : null; })}
                </div>
                <p className="text-xs text-gray-500">{edited.photoConsent ? 'The reviewer recorded the patient\'s consent. Saved to the patient\'s photos on approval.' : 'No consent recorded — the photos will not be saved.'}</p>
              </section>
            )}

            {(edited.results ?? []).length > 0 && (
              <section className={card} aria-label="Results">
                <h3 className={h}>New results</h3>
                {(edited.results ?? []).map((r, i) => {
                  const setR = (patch: Partial<typeof r>) => set({ results: (edited.results ?? []).map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                  return (
                    <div key={i} className="grid grid-cols-4 gap-2">
                      <input className={field} disabled={!pending} value={r.name} aria-label="Test" onChange={e => setR({ name: e.target.value })} />
                      <input className={field} disabled={!pending} value={String(r.value)} aria-label="Value" onChange={e => setR({ value: e.target.value })} />
                      <input className={field} disabled={!pending} value={r.unit ?? ''} aria-label="Unit" onChange={e => setR({ unit: e.target.value })} />
                      <select className={field} disabled={!pending} value={r.flag ?? ''} aria-label="Flag" onChange={e => setR({ flag: (e.target.value || undefined) as typeof r.flag })}>
                        <option value="">—</option>{RESULT_FLAGS.map(f => <option key={f} value={f}>{f}</option>)}
                      </select>
                    </div>
                  );
                })}
                <p className="text-xs text-gray-500">Each is saved as a completed investigation on approval.</p>
              </section>
            )}

            {(edited.planSuggestions ?? []).length > 0 && (
              <section className={card} aria-label="Plan suggestions">
                <h3 className={h}>Suggested plan changes <span className="font-normal text-xs text-gray-500">· tick to accept as today's tasks</span></h3>
                {(edited.planSuggestions ?? []).map((s, i) => (
                  <label key={i} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-0.5 h-4 w-4" disabled={!pending} checked={accepted.has(i)}
                      onChange={e => setAccepted(a => { const n = new Set(a); if (e.target.checked) n.add(i); else n.delete(i); return n; })} />
                    <span>{s}</span>
                  </label>
                ))}
                <p className="text-xs text-gray-500">Unticked suggestions are recorded in the note, not actioned.</p>
              </section>
            )}

            {edited.generalNote && <section className={card}><h3 className={h}>Reviewer's note</h3><p className="text-sm whitespace-pre-wrap">{edited.generalNote}</p></section>}

            {pending && user && <p className="text-xs text-gray-500">Recorded as: “{provenanceLine(submission, approverName(user))}”.</p>}

            {rejecting && (
              <label className="block">
                <span className="text-sm font-medium">Reason for rejecting</span>
                <textarea rows={2} className={field} value={reason} onChange={e => setReason(e.target.value)} maxLength={500} />
              </label>
            )}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

            {pending && (
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                {rejecting
                  ? <>
                      <button type="button" className="btn btn-secondary" onClick={() => setRejecting(false)} disabled={busy}>Back</button>
                      <button type="button" className="btn bg-red-600 text-white" onClick={() => void reject()} disabled={busy}>Reject</button>
                    </>
                  : <>
                      <button type="button" className="btn btn-secondary" onClick={() => setRejecting(true)} disabled={busy}>Reject…</button>
                      <AsyncButton type="button" className="btn btn-primary" status={fx.status} busy={busy} disabled={!photosReady} workingLabel="Applying…" doneLabel="Approved" onClick={() => void approve()} data-testid="ward-sub-approve">
                        <Check size={16} aria-hidden="true" /> Approve and apply
                      </AsyncButton>
                    </>}
              </div>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
