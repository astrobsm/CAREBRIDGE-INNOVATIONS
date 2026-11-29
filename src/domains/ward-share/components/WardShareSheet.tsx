/**
 * "Share link" for today's ward round: a public link for ONE patient, valid
 * until midnight today, with a 4-digit PIN to send separately. Whoever opens
 * it (doctor, nurse or other clinician) records today's review; it comes back
 * to the owner as pending, to approve or reject.
 */

import { useEffect, useRef, useState } from 'react';
import { BedDouble, Check, Copy, Link2, MessageCircle, ShieldCheck, WifiOff, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { AsyncButton, Sheet, useActionStatus } from '../../../components/motion';
import { useAuth } from '../../../contexts/AuthContext';
import { whatsappNumber } from '../../patients/patientTimeline';
import { copyText, sharedByName, useOnline } from '../../review-share/components/ShareForReviewSheet';
import { createWardShare, OFFLINE_MESSAGE, type CreatedWardShare } from '../wardShareService';
import { initialsOf, wardShareWhatsApp } from '../whatsapp';
import { canCreateShare, PATIENT_AGREES_LABEL } from '../shareRules';

export const WARD_SHARE_NOTICE = 'The person you send this to sees a focused summary for today\'s ward round only (clerking findings, problems, wounds, vitals, investigations and the plan) and can enter today\'s review. Nothing they enter reaches the record until you approve it.';
export const WARD_PIN_HINT = 'Send the PIN separately — by a call, an SMS or another chat — never in the same message as the link.';

interface Props {
  open: boolean;
  patientId: string;
  patientName: string;
  /** Bed / ward line, shown in the header and (initials only) in the WhatsApp text. */
  where?: string;
  admissionId?: string;
  onClose: () => void;
  onCreated?: () => void;
}

export default function WardShareSheet({ open, patientId, patientName, where, admissionId, onClose, onCreated }: Props) {
  const { user } = useAuth();
  const online = useOnline();
  const [inviteeName, setInviteeName] = useState('');
  const [inviteePhone, setInviteePhone] = useState('');
  const [patientAgreed, setPatientAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CreatedWardShare | null>(null);
  const [copied, setCopied] = useState<'link' | 'pin' | null>(null);
  const status = useActionStatus();
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setInviteeName(''); setInviteePhone(''); setPatientAgreed(false); setBusy(false); setError(null); setResult(null); setCopied(null);
  }, [open, patientId]);

  const generate = async () => {
    if (busy || !patientAgreed) return;
    if (!online) { setError(OFFLINE_MESSAGE); status.error(); return; }
    setBusy(true); setError(null);
    try {
      const created = await createWardShare({
        patientId, admissionId, inviteeName, inviteePhone, patientAgreed,
        sharedBy: { id: user?.id ?? 'unknown', name: sharedByName(user) },
      });
      setResult(created);
      status.done();
      onCreated?.();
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

  // Initials only in the chat message: the name is on the page behind the PIN.
  const initials = initialsOf(patientName);
  const wa = result ? wardShareWhatsApp(result.link, {
    inviteeName, sharedBy: sharedByName(user), patientLabel: [initials, where].filter(Boolean).join(', '), phoneDigits: whatsappNumber(inviteePhone),
  }) : '';

  return (
    <Sheet open={open} onClose={onClose} labelledBy="ward-share-title" size="md" closeOnBackdrop={!busy} dismissible={!busy}
      hasUnsavedInput={!result && (!!inviteeName || !!inviteePhone || patientAgreed)} initialFocusRef={firstRef}>
      {close => (
        <div className="flex flex-col">
          <div className="flex items-start justify-between gap-3 px-4 pt-2 sm:pt-4 pb-2 border-b border-gray-100">
            <div className="min-w-0">
              <h2 id="ward-share-title" className="text-lg font-semibold text-gray-900 flex items-center gap-2"><BedDouble size={20} className="text-teal-700" aria-hidden="true" /> Share today's ward round</h2>
              <p className="text-sm text-gray-500 truncate">{patientName}{where ? ` · ${where}` : ''}</p>
            </div>
            <button type="button" onClick={close} disabled={busy} className="p-2 -mr-2 rounded-full hover:bg-gray-100 disabled:opacity-40" aria-label="Close"><X size={20} /></button>
          </div>

          {!result ? (
            <form className="p-4 space-y-4" onSubmit={e => { e.preventDefault(); void generate(); }} data-testid="ward-share-form">
              {!online && (
                <div role="alert" className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <WifiOff size={18} className="flex-none mt-0.5" aria-hidden="true" /> <span>{OFFLINE_MESSAGE}</span>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="label">Sending to <span className="text-gray-400 font-normal">(optional)</span></span>
                  <input ref={firstRef} className="input" value={inviteeName} onChange={e => setInviteeName(e.target.value)} placeholder="e.g. Dr Chidi, Nurse Ada" maxLength={120} />
                </label>
                <label className="block">
                  <span className="label">Their WhatsApp <span className="text-gray-400 font-normal">(optional)</span></span>
                  <input className="input" type="tel" inputMode="tel" value={inviteePhone} onChange={e => setInviteePhone(e.target.value)} placeholder="0803 123 4567" maxLength={30} />
                </label>
              </div>
              <p className="flex gap-2 rounded-lg bg-teal-50 p-3 text-sm text-teal-900">
                <ShieldCheck size={18} className="flex-none mt-0.5" aria-hidden="true" /> <span>{WARD_SHARE_NOTICE}</span>
              </p>
              <ul className="text-xs text-gray-600 list-disc pl-5 space-y-0.5">
                <li>Works until midnight today, for one review.</li>
                <li>A 4-digit PIN is required; five wrong PINs lock it for 15 minutes.</li>
                <li>The reviewer gives their name, role and phone before starting.</li>
              </ul>
              <label className="flex items-start gap-3 rounded-xl border border-gray-300 p-3 cursor-pointer">
                <input type="checkbox" className="mt-1 h-5 w-5" checked={patientAgreed} onChange={e => setPatientAgreed(e.target.checked)} required data-testid="ward-share-agreed" />
                <span className="text-sm text-gray-900">
                  <span className="font-medium">{PATIENT_AGREES_LABEL}.</span>
                  <span className="block text-gray-500">Required. Recorded with the link, with your name and the time.</span>
                </span>
              </label>
              {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <button type="button" onClick={close} disabled={busy} className="btn btn-secondary">Cancel</button>
                <AsyncButton type="submit" className="btn btn-primary" busy={busy} status={status.status} disabled={!canCreateShare({ patientAgreed, online, busy })}
                  workingLabel="Preparing…" doneLabel="Link ready" errorLabel="Not shared" data-testid="ward-share-generate">
                  <Link2 size={18} aria-hidden="true" /> Create today's link
                </AsyncButton>
              </div>
            </form>
          ) : (
            <div className="p-4 space-y-4" data-testid="ward-share-result">
              <div>
                <p className="label">Ward-round link</p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input className="input font-mono text-xs sm:text-sm min-w-0 flex-1" readOnly value={result.link} onFocus={e => e.currentTarget.select()} aria-label="Ward-round link" />
                  <button type="button" className="btn btn-secondary flex-none" onClick={() => void copy('link', result.link)}>
                    {copied === 'link' ? <Check size={18} /> : <Copy size={18} />} Copy
                  </button>
                </div>
                <p className="mt-1 text-xs text-gray-500">Works until {result.expiresAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} ({result.expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}) · one review.</p>
              </div>
              <a href={wa} target="_blank" rel="noopener noreferrer" className="btn w-full justify-center bg-emerald-600 text-white hover:bg-emerald-700" data-testid="ward-share-whatsapp">
                <MessageCircle size={18} aria-hidden="true" /> Send link on WhatsApp
              </a>
              <p className="-mt-2 text-xs text-gray-500 text-center">WhatsApp gets the link only, never the PIN.</p>
              <div className="rounded-2xl border-2 border-teal-200 bg-teal-50 p-4 text-center">
                <p className="text-sm font-medium text-teal-900">PIN</p>
                <p className="my-1 font-mono text-5xl font-bold tracking-[0.35em] text-teal-950 pl-[0.35em]" data-testid="ward-share-pin" aria-label={`PIN ${result.pin.split('').join(' ')}`}>{result.pin}</p>
                <button type="button" className="btn btn-secondary mx-auto" onClick={() => void copy('pin', result.pin)}>
                  {copied === 'pin' ? <Check size={18} /> : <Copy size={18} />} Copy PIN
                </button>
                <p className="mt-2 text-sm text-teal-900">{WARD_PIN_HINT}</p>
                <p className="mt-1 text-xs text-teal-700">Shown only now.</p>
              </div>
              <div className="flex justify-end"><button type="button" className="btn btn-primary" onClick={close}>Done</button></div>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
