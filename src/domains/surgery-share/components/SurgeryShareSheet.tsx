/**
 * The surgeon's side of a surgery link, for ONE operation:
 *
 *   New link     link + 4-digit PIN (shown once) + WhatsApp text without the
 *                PIN; valid until the end of the day after the operation.
 *                Making a new link replaces the previous one of the same kind.
 *   Received     what came back, newest first. Each pending submission shows
 *                exactly what accepting would change (results old → new,
 *                vital-sign sets with out-of-range values flagged, consumables
 *                ticked, ECG photos, the anaesthetist's review) with Accept or
 *                Reject (a reason is required). The page applies an accepted
 *                submission (onAccept) before the decision is recorded.
 *   Links        live and past links, with Revoke.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ClipboardCheck, Copy, Link2, MessageCircle, RefreshCw, ShieldCheck, Stethoscope, WifiOff, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { AsyncButton, Sheet, useActionStatus } from '../../../components/motion';
import { useAuth } from '../../../contexts/AuthContext';
import { whatsappNumber } from '../../patients/patientTimeline';
import { copyText, sharedByName, useOnline } from '../../review-share/components/ShareForReviewSheet';
import {
  createSurgeryShare, listSurgeryShares, listSurgerySubmissions, loadSubmissionPhotos, markDecided, OFFLINE_MESSAGE,
  revokeSurgeryShare, surgeryShareState,
  type CreatedSurgeryShare, type SubmissionPhotoRow, type SurgeryShareRow, type SurgerySubmissionRow,
} from '../surgeryShareService';
import { initialsOf, linkExpiry, surgeryShareWhatsApp } from '../whatsapp';
import { anaesthetistApplication, mergeResults, nurseSummary, PLAN_LABEL, vitalsConcerns, vitalsLine, vitalsOutsideWindow } from '../apply';
import type { AnaesthetistPayload, NursePayload, SurgeryShareKind, SurgeryShareSnapshot } from '../types';

export const KIND_LABEL: Record<SurgeryShareKind, string> = { anaesthetist: 'anaesthetist', nurse: 'nurses' };
export const PIN_HINT = 'Send the PIN separately — by a call, an SMS or another chat — never in the same message as the link.';
const NOTICE: Record<SurgeryShareKind, string> = {
  anaesthetist: 'The anaesthetist sees the patient summary for this operation (age, sex, weight, conditions, allergies, results, recent vital signs) and fills in the pre-anaesthetic review. Nothing reaches the record until you accept it.',
  nurse: 'The nurses see the patient summary, the tests requested and the consumables to prepare. They can enter results, vital signs of the last 48 hours and ECG photos, and tick the consumables as prepared. Nothing reaches the record until you accept it.',
};
const FITNESS_LABEL: Record<string, string> = { fit: 'Fit for surgery', optimize: 'Needs optimisation', defer: 'Defer surgery' };
const fmt = (v?: string | Date | null) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export interface SurgeryShareSheetProps {
  open: boolean;
  kind: SurgeryShareKind;
  surgeryId: string;
  patientId: string;
  hospitalId?: string | null;
  patientName: string;
  procedureName: string;
  operationDate?: Date | string | null;
  /** Built on this device when the link is made. */
  buildSnapshot: () => Promise<SurgeryShareSnapshot>;
  /** Nurse link: a warning shown before making the link (e.g. no consumables listed yet). */
  warning?: string | null;
  /** Step 2's result boxes as they are now, to show what accepting would change. */
  currentResults: Record<string, string>;
  /** Apply an accepted submission on this device. Throw to stop the decision being recorded. */
  onAccept: (s: SurgerySubmissionRow, photos: SubmissionPhotoRow[]) => Promise<void>;
  /** Open an ECG photo in the ECG reader. */
  onReadEcg?: (dataUrl: string) => void;
  onClose: () => void;
  onChanged?: () => void;
}

type Tab = 'new' | 'received' | 'links';

export default function SurgeryShareSheet(props: SurgeryShareSheetProps) {
  const { open, kind, surgeryId, patientName, procedureName, onClose } = props;
  const { user } = useAuth();
  const online = useOnline();
  const [tab, setTab] = useState<Tab>('new');
  const [shares, setShares] = useState<SurgeryShareRow[]>([]);
  const [subs, setSubs] = useState<SurgerySubmissionRow[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!surgeryId) return;
    setLoading(true); setLoadError(null);
    try {
      const [sh, su] = await Promise.all([listSurgeryShares(surgeryId), listSurgerySubmissions(surgeryId)]);
      setShares(sh.filter(s => s.kind === kind));
      setSubs(su.filter(s => s.kind === kind));
    } catch (e) { setLoadError(e instanceof Error ? e.message : String(e)); } finally { setLoading(false); }
  }, [surgeryId, kind]);

  useEffect(() => {
    if (!open) return;
    void reload();
  }, [open, reload]);

  const pending = subs.filter(s => s.status === 'pending').length;
  useEffect(() => { if (open && pending > 0) setTab('received'); }, [open, pending > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const tabBtn = (t: Tab, label: string) => (
    <button type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
      className={`min-h-[40px] flex-1 rounded-lg px-3 text-sm font-medium ${tab === t ? 'bg-indigo-700 text-white' : 'text-gray-700 hover:bg-gray-100'}`}>{label}</button>
  );

  return (
    <Sheet open={open} onClose={onClose} labelledBy="surgery-share-title" size="lg">
      {close => (
        <div className="flex flex-col">
          <div className="flex items-start justify-between gap-3 px-4 pt-2 sm:pt-4 pb-2 border-b border-gray-100">
            <div className="min-w-0">
              <h2 id="surgery-share-title" className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                {kind === 'anaesthetist' ? <Stethoscope size={20} className="text-indigo-700" aria-hidden="true" /> : <ClipboardCheck size={20} className="text-indigo-700" aria-hidden="true" />}
                Share with the {KIND_LABEL[kind]}
              </h2>
              <p className="text-sm text-gray-500 truncate">{patientName} · {procedureName || 'Operation'}</p>
            </div>
            <button type="button" onClick={close} className="p-2 -mr-2 rounded-full hover:bg-gray-100" aria-label="Close"><X size={20} /></button>
          </div>
          <div className="flex gap-1 p-2 border-b border-gray-100" role="tablist">
            {tabBtn('new', 'New link')}
            {tabBtn('received', `Received${pending ? ` (${pending})` : ''}`)}
            {tabBtn('links', 'Links')}
          </div>
          {!online && (
            <div role="alert" className="m-4 mb-0 flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <WifiOff size={18} className="flex-none mt-0.5" aria-hidden="true" /> <span>{OFFLINE_MESSAGE}</span>
            </div>
          )}
          {loadError && tab !== 'new' && <p role="alert" className="m-4 mb-0 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{loadError}</p>}
          {tab === 'new' && <NewLinkTab {...props} online={online} userName={sharedByName(user)} userId={user?.id ?? 'unknown'} onCreated={() => { void reload(); props.onChanged?.(); }} onDone={close} />}
          {tab === 'received' && (
            <div className="p-4 space-y-3" data-testid="surgery-share-received">
              <div className="flex justify-end"><button type="button" className="btn btn-secondary btn-sm" onClick={() => void reload()} disabled={loading}><RefreshCw size={16} aria-hidden="true" /> Refresh</button></div>
              {!subs.length && !loading && <p className="text-sm text-gray-600">Nothing received yet.</p>}
              {subs.map(s => (
                <SubmissionCard key={s.id} s={s} kind={kind} currentResults={props.currentResults} onAccept={props.onAccept} onReadEcg={props.onReadEcg}
                  onDecided={() => { void reload(); props.onChanged?.(); }} />
              ))}
            </div>
          )}
          {tab === 'links' && (
            <div className="p-4 space-y-2" data-testid="surgery-share-links">
              {!shares.length && !loading && <p className="text-sm text-gray-600">No links made yet.</p>}
              {shares.map(s => {
                const state = surgeryShareState(s);
                return (
                  <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 p-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-gray-900">{s.invitee_name || 'Link'} <span className={`ml-1 rounded-full px-2 py-0.5 text-xs ${state === 'active' ? 'bg-emerald-100 text-emerald-800' : state === 'locked' ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600'}`}>{state}</span></p>
                      <p className="text-xs text-gray-500">Made {fmt(s.created_at)} by {s.created_by_name || '—'} · until {fmt(s.expires_at)} · opened {s.access_count}× · {s.submission_count} sent</p>
                    </div>
                    {(state === 'active' || state === 'locked') && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={async () => {
                        try { await revokeSurgeryShare(s.id); toast.success('Link revoked'); void reload(); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not revoke'); }
                      }}>Revoke</button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

function NewLinkTab(p: SurgeryShareSheetProps & { online: boolean; userName: string; userId: string; onCreated: () => void; onDone: () => void }) {
  const [inviteeName, setInviteeName] = useState('');
  const [inviteePhone, setInviteePhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CreatedSurgeryShare | null>(null);
  const [copied, setCopied] = useState<'link' | 'pin' | null>(null);
  const status = useActionStatus();
  const firstRef = useRef<HTMLInputElement>(null);
  const opDate = p.operationDate ? new Date(p.operationDate) : null;
  const expiry = linkExpiry(opDate);

  const generate = async () => {
    if (busy) return;
    if (!p.online) { setError(OFFLINE_MESSAGE); status.error(); return; }
    setBusy(true); setError(null);
    try {
      const snapshot = await p.buildSnapshot();
      const created = await createSurgeryShare({
        kind: p.kind, surgeryId: p.surgeryId, patientId: p.patientId, hospitalId: p.hospitalId ?? null,
        patientName: p.patientName, procedureName: p.procedureName, inviteeName, inviteePhone,
        expiresAt: linkExpiry(opDate), snapshot, sharedBy: { id: p.userId, name: p.userName },
      });
      setResult(created);
      status.done();
      p.onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      status.error();
    } finally { setBusy(false); }
  };

  const copy = async (what: 'link' | 'pin', text: string) => {
    if (await copyText(text)) {
      setCopied(what);
      toast.success(what === 'link' ? 'Link copied' : 'PIN copied');
      setTimeout(() => setCopied(c => (c === what ? null : c)), 2000);
    } else toast.error('Could not copy — select and copy it by hand');
  };

  if (!result) {
    return (
      <form className="p-4 space-y-4" onSubmit={e => { e.preventDefault(); void generate(); }} data-testid="surgery-share-form">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Sending to <span className="text-gray-400 font-normal">(optional)</span></span>
            <input ref={firstRef} className="input" value={inviteeName} onChange={e => setInviteeName(e.target.value)} placeholder={p.kind === 'anaesthetist' ? 'e.g. Dr Obi' : 'e.g. Ward 3 nurses'} maxLength={120} />
          </label>
          <label className="block">
            <span className="label">Their WhatsApp <span className="text-gray-400 font-normal">(optional)</span></span>
            <input className="input" type="tel" inputMode="tel" value={inviteePhone} onChange={e => setInviteePhone(e.target.value)} placeholder="0803 123 4567" maxLength={30} />
          </label>
        </div>
        <p className="flex gap-2 rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900">
          <ShieldCheck size={18} className="flex-none mt-0.5" aria-hidden="true" /> <span>{NOTICE[p.kind]}</span>
        </p>
        <ul className="text-xs text-gray-600 list-disc pl-5 space-y-0.5">
          <li>Works until {fmt(expiry)}{opDate ? ' (the end of the day after the operation)' : ' (7 days: no operation date is set)'}.</li>
          <li>A 4-digit PIN is required; five wrong PINs lock it for 15 minutes.</li>
          <li>A new {KIND_LABEL[p.kind]} link replaces the previous one for this operation.</li>
          <li>What it shows is fixed now: make a new link if the plan changes.</li>
        </ul>
        {p.warning && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{p.warning}</p>}
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <button type="button" onClick={p.onDone} disabled={busy} className="btn btn-secondary">Cancel</button>
          <AsyncButton type="submit" className="btn btn-primary" busy={busy} status={status.status} disabled={!p.online || busy}
            workingLabel="Preparing…" doneLabel="Link ready" errorLabel="Not shared" data-testid="surgery-share-generate">
            <Link2 size={18} aria-hidden="true" /> Create link
          </AsyncButton>
        </div>
      </form>
    );
  }

  const wa = surgeryShareWhatsApp(result.link, p.kind, {
    inviteeName, sharedBy: p.userName, patientInitials: initialsOf(p.patientName), procedure: p.procedureName,
    expiresAt: result.expiresAt, phoneDigits: whatsappNumber(inviteePhone),
  });
  return (
    <div className="p-4 space-y-4" data-testid="surgery-share-result">
      <div>
        <p className="label">Link</p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input className="input font-mono text-xs sm:text-sm min-w-0 flex-1" readOnly value={result.link} onFocus={e => e.currentTarget.select()} aria-label="Surgery link" />
          <button type="button" className="btn btn-secondary flex-none" onClick={() => void copy('link', result.link)}>
            {copied === 'link' ? <Check size={18} /> : <Copy size={18} />} Copy
          </button>
        </div>
        <p className="mt-1 text-xs text-gray-500">Works until {fmt(result.expiresAt)}.</p>
      </div>
      <a href={wa} target="_blank" rel="noopener noreferrer" className="btn w-full justify-center bg-emerald-600 text-white hover:bg-emerald-700" data-testid="surgery-share-whatsapp">
        <MessageCircle size={18} aria-hidden="true" /> Send link on WhatsApp
      </a>
      <p className="-mt-2 text-xs text-gray-500 text-center">WhatsApp gets the link only, never the PIN.</p>
      <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50 p-4 text-center">
        <p className="text-sm font-medium text-indigo-900">PIN</p>
        <p className="my-1 font-mono text-5xl font-bold tracking-[0.35em] text-indigo-950 pl-[0.35em]" data-testid="surgery-share-pin" aria-label={`PIN ${result.pin.split('').join(' ')}`}>{result.pin}</p>
        <button type="button" className="btn btn-secondary mx-auto" onClick={() => void copy('pin', result.pin)}>
          {copied === 'pin' ? <Check size={18} /> : <Copy size={18} />} Copy PIN
        </button>
        <p className="mt-2 text-sm text-indigo-900">{PIN_HINT}</p>
        <p className="mt-1 text-xs text-indigo-700">Shown only now.</p>
      </div>
      <div className="flex justify-end"><button type="button" className="btn btn-primary" onClick={p.onDone}>Done</button></div>
    </div>
  );
}

function SubmissionCard({ s, kind, currentResults, onAccept, onReadEcg, onDecided }: {
  s: SurgerySubmissionRow; kind: SurgeryShareKind; currentResults: Record<string, string>;
  onAccept: SurgeryShareSheetProps['onAccept']; onReadEcg?: (dataUrl: string) => void; onDecided: () => void;
}) {
  const { user } = useAuth();
  const [photos, setPhotos] = useState<SubmissionPhotoRow[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = s.status === 'pending';

  useEffect(() => {
    if (s.photo_count > 0) loadSubmissionPhotos(s.id).then(setPhotos).catch(e => setPhotoError(e instanceof Error ? e.message : 'Photos could not be loaded'));
  }, [s.id, s.photo_count]);

  const by = { id: user?.id ?? 'unknown', name: sharedByName(user) };
  const accept = async () => {
    if (s.photo_count > 0 && !photos.length && !photoError) { setError('The photos are still loading.'); return; }
    setBusy(true); setError(null);
    try {
      await onAccept(s, photos);
      await markDecided(s.id, 'accepted', by);
      toast.success('Accepted');
      onDecided();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not accept'); } finally { setBusy(false); }
  };
  const reject = async () => {
    if (!reason.trim()) { setError('Give a reason for rejecting.'); return; }
    setBusy(true); setError(null);
    try { await markDecided(s.id, 'rejected', by, reason); toast.success('Rejected'); onDecided(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not reject'); } finally { setBusy(false); }
  };

  return (
    <article className={`rounded-xl border p-3 space-y-2 text-sm ${pending ? 'border-indigo-300' : 'border-gray-200 opacity-80'}`} data-testid="surgery-share-submission">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium text-gray-900">{s.reviewer_name} <a className="text-indigo-700 underline" href={`tel:${s.reviewer_phone}`}>{s.reviewer_phone}</a></p>
        <p className="text-xs text-gray-500">{fmt(s.submitted_at)} · <span className={s.status === 'pending' ? 'text-indigo-800 font-semibold' : s.status === 'accepted' ? 'text-emerald-700' : 'text-red-700'}>{s.status}</span>{s.decided_by_name ? ` by ${s.decided_by_name}` : ''}</p>
      </header>
      {s.status === 'rejected' && s.decision_note && <p className="text-xs text-red-700">Reason: {s.decision_note}</p>}
      {kind === 'anaesthetist'
        ? <AnaesthetistView p={s.payload as AnaesthetistPayload} submittedAt={new Date(s.submitted_at)} />
        : <NurseView p={s.payload as NursePayload} submittedAt={new Date(s.submitted_at)} currentResults={currentResults} photos={photos} photoError={photoError} onReadEcg={onReadEcg} />}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-800">{error}</p>}
      {pending && (rejecting ? (
        <div className="space-y-2">
          <textarea className="input" rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="Why are you rejecting this?" aria-label="Reason for rejecting" />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRejecting(false)} disabled={busy}>Back</button>
            <button type="button" className="btn btn-sm bg-red-600 text-white hover:bg-red-700" onClick={() => void reject()} disabled={busy}>Reject</button>
          </div>
        </div>
      ) : (
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRejecting(true)} disabled={busy}>Reject…</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void accept()} disabled={busy} data-testid="surgery-share-accept">{busy ? 'Applying…' : 'Accept'}</button>
        </div>
      ))}
    </article>
  );
}

function AnaesthetistView({ p, submittedAt }: { p: AnaesthetistPayload; submittedAt: Date }) {
  const a = anaesthetistApplication(p, submittedAt);
  const r = p.review;
  return (
    <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1">
      <dt className="text-gray-500">ASA</dt><dd>{a.asaClass}{r.asaEmergency ? 'E' : ''}</dd>
      <dt className="text-gray-500">Mallampati</dt><dd>Class {a.mallampati}</dd>
      <dt className="text-gray-500">Fitness</dt><dd className={a.fitness === 'fit' ? 'text-emerald-700' : 'text-amber-800 font-medium'}>{FITNESS_LABEL[a.fitness]}</dd>
      {r.plannedAnaesthesia && <><dt className="text-gray-500">Plan</dt><dd>{PLAN_LABEL[r.plannedAnaesthesia]}{r.planNotes ? ` — ${r.planNotes}` : ''}</dd></>}
      {a.airwayNotes && <><dt className="text-gray-500">Airway</dt><dd className="whitespace-pre-wrap">{a.airwayNotes}</dd></>}
      {r.conditions && <><dt className="text-gray-500">To address</dt><dd className="whitespace-pre-wrap">{r.conditions}</dd></>}
      {r.notes && <><dt className="text-gray-500">Notes</dt><dd className="whitespace-pre-wrap">{r.notes}</dd></>}
      <dd className="col-span-2 text-xs text-gray-500">Accepting replaces the review in step 8 with this one and saves it.</dd>
    </dl>
  );
}

function NurseView({ p, submittedAt, currentResults, photos, photoError, onReadEcg }: {
  p: NursePayload; submittedAt: Date; currentResults: Record<string, string>; photos: SubmissionPhotoRow[]; photoError: string | null; onReadEcg?: (dataUrl: string) => void;
}) {
  const { added, changed } = mergeResults(currentResults, p.results);
  const outside = new Set(vitalsOutsideWindow(p.vitals ?? [], submittedAt).map(v => v.at));
  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-600">{nurseSummary(p).join(' · ') || 'A note only'}</p>
      {(added.length > 0 || changed.length > 0) && (
        <div>
          <p className="font-medium text-gray-800">Results</p>
          <ul className="list-disc pl-5">
            {added.map(r => <li key={r.key}>{r.label}: <strong>{r.to}</strong></li>)}
            {changed.map(r => <li key={r.key} className="text-amber-900">{r.label}: {r.from} → <strong>{r.to}</strong> (replaces the value in step 2)</li>)}
          </ul>
        </div>
      )}
      {!!p.vitals?.length && (
        <div>
          <p className="font-medium text-gray-800">Vital signs</p>
          <ul className="list-disc pl-5">
            {p.vitals.map((v, i) => {
              const c = vitalsConcerns(v);
              return (
                <li key={i}>{fmt(v.at)}: {vitalsLine(v)}{v.note ? ` — ${v.note}` : ''}
                  {c.length > 0 && <span className="ml-1 rounded bg-amber-100 px-1 text-xs text-amber-900">check: {c.join(', ')}</span>}
                  {outside.has(v.at) && <span className="ml-1 rounded bg-gray-100 px-1 text-xs text-gray-700">older than 48 h</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {!!p.prepared?.length && <p><span className="font-medium text-gray-800">Prepared:</span> {p.prepared.length} item{p.prepared.length === 1 ? '' : 's'} ticked</p>}
      {p.consumablesNote && <p><span className="font-medium text-gray-800">Consumables note:</span> {p.consumablesNote}</p>}
      {p.note && <p><span className="font-medium text-gray-800">Note:</span> {p.note}</p>}
      {photoError && <p className="text-xs text-red-700">{photoError}</p>}
      {photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {photos.map(ph => {
            const src = `data:${ph.mime};base64,${ph.data}`;
            return (
              <figure key={ph.id} className="space-y-1">
                <a href={src} target="_blank" rel="noopener noreferrer"><img src={src} alt={`ECG photo ${ph.seq + 1}`} className="h-28 rounded-lg border border-gray-200 object-cover" /></a>
                {onReadEcg && <button type="button" className="btn btn-secondary btn-sm w-full" onClick={() => onReadEcg(src)}>Read this ECG</button>}
              </figure>
            );
          })}
        </div>
      )}
      <p className="text-xs text-gray-500">Accepting fills the results in step 2 (save the step to keep them), and adds the vital-sign sets to the patient's record. The consumables ticked stay listed here.</p>
    </div>
  );
}
