/**
 * "Send to patient to sign": the surgeon's side of a consent link for ONE
 * operation.
 *
 *   New link   link + 4-digit PIN (shown once) + WhatsApp text with the link
 *              and the patient's initials only, never the PIN. 7 days. A new
 *              link replaces the previous one for this operation.
 *   Received   what the patient signed: who signed, their teach-back in their
 *              own words, their questions (prominent when they asked to speak
 *              to the surgeon), their answers and their signature. The
 *              surgeon draws their own signature and presses "Countersign
 *              and file", which runs the same signing path as on-screen
 *              signing (signConsent). Refused when the consent text changed
 *              since the link was made. Reject needs a reason, which the
 *              patient sees on the link; they may then sign again there (a
 *              new submission, pending again here).
 *   Links      live and past links, with Revoke.
 */
import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Check, Copy, Link2, MessageCircle, RefreshCw, ShieldCheck, Smartphone, WifiOff, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { db } from '../../../database';
import { AsyncButton, Sheet, useActionStatus } from '../../../components/motion';
import { useAuth } from '../../../contexts/AuthContext';
import { whatsappNumber } from '../../patients/patientTimeline';
import { copyText, sharedByName, useOnline } from '../../review-share/components/ShareForReviewSheet';
import { actorName } from '../../surgery/journey/surgeryWrite';
import SignaturePad, { type SignatureValue } from '../../surgery/preop/components/SignaturePad';
import { signConsent } from '../../surgery/preop/preopPackageService';
import { hashOf } from '../../surgery/preop/sha256';
import { patientFullName } from '../../../utils/patientName';
import {
  countersignProblems, DRAFT_CHANGED_MESSAGE, draftChangedSince, recordFromSubmission, remoteSigningInput,
} from '../accept';
import {
  consentShareState, createConsentShare, listConsentShares, listConsentSubmissions, markConsentDecided, OFFLINE_MESSAGE,
  revokeConsentShare, type ConsentShareRow, type ConsentSubmissionRow, type CreatedConsentShare,
} from '../consentShareService';
import { loadConsentSnapshot } from '../loadSnapshot';
import { CONSENT_LINK_DAYS, QUESTIONS_CHOICE_LABEL, REPRESENTATIVE_CAPACITY_LABEL, TEACH_BACK_QUESTION } from '../types';
import { consentLinkExpiry, consentShareWhatsApp, initialsOf } from '../whatsapp';

export const REJECT_HINT = 'The patient sees this reason on their link and can read and sign again on the same link while it is still valid.';
export const PIN_HINT = 'Send the PIN separately — by a call, an SMS or another chat — never in the same message as the link.';
export const SHEET_NOTICE = 'The patient reads the whole consent on their own phone, writes the teach-back in their own words, can ask questions or ask to speak to you, chooses the anaesthetic and answers the photography / blood / specimen items, and signs with a finger. Nothing is final until you countersign it here. Thumbprints are not offered on the link (they need a witness): use on-screen or paper signing for a patient who cannot write.';
const fmt = (v?: string | Date | null) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
const staffDevice = () => (typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 160) : 'unknown device');

type Tab = 'new' | 'received' | 'links';

export default function ConsentShareSheet({ open, surgeryId, onClose, onChanged }: { open: boolean; surgeryId: string; onClose: () => void; onChanged?: () => void }) {
  const { user } = useAuth();
  const online = useOnline();
  const surgery = useLiveQuery(() => db.surgeries.get(surgeryId), [surgeryId]);
  const patient = useLiveQuery(() => (surgery ? db.patients.get(surgery.patientId) : undefined), [surgery?.patientId]);
  const patientName = patient ? patientFullName(patient).trim() : '';
  const draft = surgery?.preopPackage?.consent ?? null;
  const currentHash = draft ? hashOf(draft) : null;
  const [tab, setTab] = useState<Tab>('new');
  const [shares, setShares] = useState<ConsentShareRow[]>([]);
  const [subs, setSubs] = useState<ConsentSubmissionRow[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true); setLoadError(null);
    try {
      const [sh, su] = await Promise.all([listConsentShares(surgeryId), listConsentSubmissions(surgeryId)]);
      setShares(sh); setSubs(su);
    } catch (e) { setLoadError(e instanceof Error ? e.message : String(e)); } finally { setLoading(false); }
  }, [surgeryId]);

  useEffect(() => { if (open) void reload(); }, [open, reload]);
  const pending = subs.filter(s => s.status === 'pending').length;
  useEffect(() => { if (open && pending > 0) setTab('received'); }, [open, pending > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const tabBtn = (t: Tab, label: string) => (
    <button type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
      className={`min-h-[40px] flex-1 rounded-lg px-3 text-sm font-medium ${tab === t ? 'bg-indigo-700 text-white' : 'text-gray-700 hover:bg-gray-100'}`}>{label}</button>
  );
  const live = shares.find(s => consentShareState(s) === 'active' || consentShareState(s) === 'locked');

  return (
    <Sheet open={open} onClose={onClose} labelledBy="consent-share-title" size="lg" closeOnBackdrop={false}>
      {close => (
        <div className="flex flex-col">
          <div className="flex items-start justify-between gap-3 px-4 pt-2 sm:pt-4 pb-2 border-b border-gray-100">
            <div className="min-w-0">
              <h2 id="consent-share-title" className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                <Smartphone size={20} className="text-indigo-700" aria-hidden="true" /> Send to patient to sign
              </h2>
              <p className="text-sm text-gray-500 truncate">{patientName} · {draft?.procedureName ?? surgery?.procedureName ?? 'Operation'}</p>
            </div>
            <button type="button" onClick={close} className="p-2 -mr-2 rounded-full hover:bg-gray-100" aria-label="Close"><X size={20} /></button>
          </div>
          <div className="flex gap-1 p-2 border-b border-gray-100" role="tablist">
            {tabBtn('new', 'New link')}
            {tabBtn('received', `Signed by the patient${pending ? ` (${pending})` : ''}`)}
            {tabBtn('links', 'Links')}
          </div>
          {!online && (
            <div role="alert" className="m-4 mb-0 flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <WifiOff size={18} className="flex-none mt-0.5" aria-hidden="true" /> <span>{OFFLINE_MESSAGE}</span>
            </div>
          )}
          {live && currentHash && live.draft_hash !== currentHash && (
            <p role="alert" className="m-4 mb-0 flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertTriangle size={18} className="flex-none mt-0.5" aria-hidden="true" /> The consent text has changed since the live link was made: the patient would read and sign the old text. Make a new link.
            </p>
          )}
          {loadError && tab !== 'new' && <p role="alert" className="m-4 mb-0 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{loadError}</p>}
          {tab === 'new' && (
            !surgery || !draft || !patient
              ? <p className="p-4 text-sm text-gray-600">Build the pre-op package first: there is no consent to send.</p>
              : <NewLinkTab surgeryId={surgeryId} patientId={surgery.patientId} hospitalId={surgery.hospitalId || null} patientName={patientName}
                  procedureName={draft.procedureName} patientPhone={patient.phone} online={online} userName={sharedByName(user)} userId={user?.id ?? 'unknown'}
                  onCreated={() => { void reload(); onChanged?.(); }} onDone={close} />
          )}
          {tab === 'received' && (
            <div className="p-4 space-y-3" data-testid="consent-share-received">
              <div className="flex justify-end"><button type="button" className="btn btn-secondary btn-sm" onClick={() => void reload()} disabled={loading}><RefreshCw size={16} aria-hidden="true" /> Refresh</button></div>
              {!subs.length && !loading && <p className="text-sm text-gray-600">Nothing signed through a link yet.</p>}
              {subs.map(s => <SubmissionCard key={s.id} s={s} surgeryId={surgeryId} onDecided={() => { void reload(); onChanged?.(); }} />)}
            </div>
          )}
          {tab === 'links' && (
            <div className="p-4 space-y-2" data-testid="consent-share-links">
              {!shares.length && !loading && <p className="text-sm text-gray-600">No links made yet.</p>}
              {shares.map(s => {
                const state = consentShareState(s);
                return (
                  <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 p-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-gray-900">Consent link <span className={`ml-1 rounded-full px-2 py-0.5 text-xs ${state === 'active' || state === 'signed' ? 'bg-emerald-100 text-emerald-800' : state === 'locked' ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600'}`}>{state}</span>
                        {currentHash && s.draft_hash !== currentHash && <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800">older consent text</span>}</p>
                      <p className="text-xs text-gray-500">Made {fmt(s.created_at)} by {s.created_by_name || '—'} · until {fmt(s.expires_at)} · opened {s.access_count}×{s.last_submitted_at ? ` · signed ${fmt(s.last_submitted_at)}` : ''}</p>
                    </div>
                    {(state === 'active' || state === 'locked' || state === 'signed') && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={async () => {
                        try { await revokeConsentShare(s.id); toast.success('Link revoked'); void reload(); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not revoke'); }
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

function NewLinkTab(p: {
  surgeryId: string; patientId: string; hospitalId: string | null; patientName: string; procedureName: string; patientPhone?: string;
  online: boolean; userName: string; userId: string; onCreated: () => void; onDone: () => void;
}) {
  const [phone, setPhone] = useState(p.patientPhone ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CreatedConsentShare | null>(null);
  const [copied, setCopied] = useState<'link' | 'pin' | null>(null);
  const status = useActionStatus();

  const generate = async () => {
    if (busy) return;
    if (!p.online) { setError(OFFLINE_MESSAGE); status.error(); return; }
    setBusy(true); setError(null);
    try {
      const snapshot = await loadConsentSnapshot(p.surgeryId, p.userName);
      const created = await createConsentShare({
        surgeryId: p.surgeryId, patientId: p.patientId, hospitalId: p.hospitalId, patientName: p.patientName,
        procedureName: p.procedureName, inviteePhone: phone, expiresAt: consentLinkExpiry(new Date(), CONSENT_LINK_DAYS),
        snapshot, sharedBy: { id: p.userId, name: p.userName },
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
      <form className="p-4 space-y-4" onSubmit={e => { e.preventDefault(); void generate(); }} data-testid="consent-share-form">
        <label className="block">
          <span className="label">Patient's WhatsApp <span className="text-gray-400 font-normal">(optional)</span></span>
          <input className="input" type="tel" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="0803 123 4567" maxLength={30} />
        </label>
        <p className="flex gap-2 rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900">
          <ShieldCheck size={18} className="flex-none mt-0.5" aria-hidden="true" /> <span>{SHEET_NOTICE}</span>
        </p>
        <ul className="text-xs text-gray-600 list-disc pl-5 space-y-0.5">
          <li>Works for {CONSENT_LINK_DAYS} days. A 4-digit PIN is required; five wrong PINs lock it for 15 minutes.</li>
          <li>It takes one signed consent at a time. If you reject it, the patient sees your reason on the link and can sign again (up to 5 signatures per link); the patient can always reopen it to read.</li>
          <li>A new link replaces the previous one for this operation.</li>
          <li>The consent text is fixed now: if you edit it, the link must be made again.</li>
        </ul>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <button type="button" onClick={p.onDone} disabled={busy} className="btn btn-secondary">Cancel</button>
          <AsyncButton type="submit" className="btn btn-primary" busy={busy} status={status.status} disabled={!p.online || busy}
            workingLabel="Preparing…" doneLabel="Link ready" errorLabel="Not shared" data-testid="consent-share-generate">
            <Link2 size={18} aria-hidden="true" /> Create link
          </AsyncButton>
        </div>
      </form>
    );
  }

  const wa = consentShareWhatsApp(result.link, {
    sharedBy: p.userName, patientInitials: initialsOf(p.patientName), expiresAt: result.expiresAt, phoneDigits: whatsappNumber(phone),
  });
  return (
    <div className="p-4 space-y-4" data-testid="consent-share-result">
      <div>
        <p className="label">Link</p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input className="input font-mono text-xs sm:text-sm min-w-0 flex-1" readOnly value={result.link} onFocus={e => e.currentTarget.select()} aria-label="Consent link" />
          <button type="button" className="btn btn-secondary flex-none" onClick={() => void copy('link', result.link)}>
            {copied === 'link' ? <Check size={18} /> : <Copy size={18} />} Copy
          </button>
        </div>
        <p className="mt-1 text-xs text-gray-500">Works until {fmt(result.expiresAt)}.</p>
      </div>
      <a href={wa} target="_blank" rel="noopener noreferrer" className="btn w-full justify-center bg-emerald-600 text-white hover:bg-emerald-700" data-testid="consent-share-whatsapp">
        <MessageCircle size={18} aria-hidden="true" /> Send link on WhatsApp
      </a>
      <p className="-mt-2 text-xs text-gray-500 text-center">WhatsApp gets the link and the patient's initials only, never the PIN.</p>
      <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50 p-4 text-center">
        <p className="text-sm font-medium text-indigo-900">PIN</p>
        <p className="my-1 font-mono text-5xl font-bold tracking-[0.35em] text-indigo-950 pl-[0.35em]" data-testid="consent-share-pin" aria-label={`PIN ${result.pin.split('').join(' ')}`}>{result.pin}</p>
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

function SubmissionCard({ s, surgeryId, onDecided }: { s: ConsentSubmissionRow; surgeryId: string; onDecided: () => void }) {
  const { user } = useAuth();
  const surgery = useLiveQuery(() => db.surgeries.get(surgeryId), [surgeryId]);
  const pkg = surgery?.preopPackage;
  const draft = pkg?.consent ?? null;
  const p = s.payload;
  const pending = s.status === 'pending';
  const changed = draftChangedSince(draft, s.draft_hash);
  const [teachBackConfirmed, setTeachBackConfirmed] = useState(false);
  const [questionsAnswered, setQuestionsAnswered] = useState(false);
  const [note, setNote] = useState('');
  const [surgeonName, setSurgeonName] = useState(() => actorName(user) ?? '');
  const [sig, setSig] = useState<SignatureValue>({ method: 'signature' });
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const by = { id: user?.id ?? 'unknown', name: sharedByName(user) };
  const speak = p.questionsChoice === 'speak_to_surgeon';
  const countersign = { teachBackConfirmed, questionsAnswered, surgeonNote: note, surgeon: { name: surgeonName, imageDataUrl: sig.imageDataUrl } };
  const problems = pending ? countersignProblems(s, draft, countersign) : [];

  const accept = async () => {
    if (!user || !draft || problems.length) return;
    setBusy(true); setError(null);
    try {
      // A retry after the cloud update failed: the consent is already filed on this device.
      const already = recordFromSubmission(pkg, s.id);
      const record = already ?? await signConsent(surgeryId, remoteSigningInput(s, draft, countersign, staffDevice(), new Date().toISOString()), user, { expectDraftHash: s.draft_hash });
      await markConsentDecided(s.id, 'accepted', by, { note: note.trim() || undefined, consentRecordId: record.id });
      toast.success(`Consent version ${record.version} countersigned and filed`);
      onDecided();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not countersign'); } finally { setBusy(false); }
  };
  const reject = async () => {
    if (!reason.trim()) { setError('Give a reason for rejecting.'); return; }
    setBusy(true); setError(null);
    try { await markConsentDecided(s.id, 'rejected', by, { note: reason }); toast.success('Rejected'); onDecided(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not reject'); } finally { setBusy(false); }
  };

  return (
    <article className={`rounded-xl border p-3 space-y-3 text-sm ${pending ? 'border-indigo-300' : 'border-gray-200 opacity-80'}`} data-testid="consent-share-submission">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium text-gray-900">{s.signer_name} {p.signedBy === 'representative' && p.representative ? `(${p.representative.relationship}, for the patient)` : '(the patient)'} <a className="text-indigo-700 underline" href={`tel:${s.signer_phone}`}>{s.signer_phone}</a></p>
        <p className="text-xs text-gray-500">Signed {fmt(s.submitted_at)} · <span className={pending ? 'text-indigo-800 font-semibold' : s.status === 'accepted' ? 'text-emerald-700' : 'text-red-700'}>{pending ? 'waiting for your countersignature' : s.status === 'accepted' ? 'countersigned' : 'rejected'}</span>{s.decided_by_name ? ` by ${s.decided_by_name}` : ''}</p>
      </header>
      {s.status === 'rejected' && s.decision_note && <p className="text-xs text-red-700">Reason: {s.decision_note}</p>}
      {pending && changed && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-800">{DRAFT_CHANGED_MESSAGE}</p>}
      {speak && (
        <div role="alert" className="rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-amber-950" data-testid="consent-share-speak">
          <p className="font-semibold flex items-center gap-1"><AlertTriangle size={16} aria-hidden="true" /> {QUESTIONS_CHOICE_LABEL.speak_to_surgeon}</p>
          {p.questions && <p className="mt-1 whitespace-pre-wrap">"{p.questions}"</p>}
          <p className="mt-1 text-xs">Contact them and answer their questions before you countersign.</p>
        </div>
      )}
      <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1">
        {p.signedBy === 'representative' && p.representative && (
          <><dt className="text-gray-500">Representative</dt><dd>{p.representative.relationship} — {REPRESENTATIVE_CAPACITY_LABEL[p.representative.capacity]}; {p.representative.reason}</dd></>
        )}
        <dt className="text-gray-500 col-span-2">{TEACH_BACK_QUESTION}</dt>
        <dd className="col-span-2 rounded-lg bg-gray-50 border border-gray-200 p-2 whitespace-pre-wrap" data-testid="consent-share-teachback">{p.teachBack}</dd>
        {!speak && <><dt className="text-gray-500">Questions</dt><dd className="whitespace-pre-wrap">{p.questions || '—'} · {QUESTIONS_CHOICE_LABEL.none}</dd></>}
        <dt className="text-gray-500">Anaesthetic</dt><dd>{p.anaesthesiaAgreed}</dd>
        {p.photographyConsent && <><dt className="text-gray-500">Photography</dt><dd>{p.photographyConsent}</dd></>}
        {p.bloodConsent && <><dt className="text-gray-500">Blood transfusion</dt><dd>{p.bloodConsent}</dd></>}
        {p.specimenAcknowledged && <><dt className="text-gray-500">Specimen</dt><dd>Tissue for laboratory examination acknowledged</dd></>}
        <dt className="text-gray-500">Device</dt><dd className="text-xs">{s.signer_device || '—'}{s.ip ? ` · ${s.ip}` : ''}</dd>
      </dl>
      <figure>
        <img src={`data:image/png;base64,${s.signature_png}`} alt={`Signature of ${s.signer_name}`} className="h-24 rounded border border-gray-200 bg-white" />
        <figcaption className="text-xs text-gray-500">{p.signedBy === 'patient' ? 'Patient' : 'Representative'}'s signature, drawn on their phone</figcaption>
      </figure>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-800">{error}</p>}
      {pending && !rejecting && (
        <div className="space-y-2 border-t border-gray-100 pt-3">
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={teachBackConfirmed} onChange={e => setTeachBackConfirmed(e.target.checked)} />
            I have read their own words: they show the {p.signedBy === 'patient' ? 'patient' : 'representative'} understands the operation and its main risks</label>
          {speak && (
            <>
              <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={questionsAnswered} onChange={e => setQuestionsAnswered(e.target.checked)} />
                I spoke with them and their questions were answered</label>
            </>
          )}
          <textarea className="input" rows={2} value={note} onChange={e => setNote(e.target.value)} aria-label="Note on answering the questions"
            placeholder={speak ? 'How and when the questions were answered (required)' : 'Note (optional)'} />
          <input className="input" value={surgeonName} onChange={e => setSurgeonName(e.target.value)} placeholder="Surgeon: full name" aria-label="Surgeon's name" />
          <SignaturePad label="Surgeon" value={sig} onChange={setSig} />
          {problems.length > 0 && <ul className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 list-disc pl-5">{problems.map(x => <li key={x}>{x}</li>)}</ul>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRejecting(true)} disabled={busy}>Reject…</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void accept()} disabled={busy || problems.length > 0} data-testid="consent-share-countersign">{busy ? 'Filing…' : 'Countersign and file'}</button>
          </div>
        </div>
      )}
      {pending && rejecting && (
        <div className="space-y-2">
          <textarea className="input" rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="Why are you rejecting this signed consent? (recorded)" aria-label="Reason for rejecting" />
          <p className="text-xs text-gray-600" data-testid="consent-share-reject-hint">{REJECT_HINT}</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRejecting(false)} disabled={busy}>Back</button>
            <button type="button" className="btn btn-sm bg-red-600 text-white hover:bg-red-700" onClick={() => void reject()} disabled={busy}>Reject</button>
          </div>
        </div>
      )}
    </article>
  );
}
