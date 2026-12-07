/**
 * The public consent link, /consent-link/<token>: no login.
 *
 * status -> PIN -> open (the consent as frozen when the link was made) ->
 * read the whole consent -> who is signing, the teach-back in their own
 * words, questions, the anaesthetic, photography / blood / specimen (only
 * those the consent asks about), name and phone, a drawn signature ->
 * submit -> "Sent — the surgeon will countersign".
 *
 * After the PIN the link shows the surgeon's decision on the latest signature
 * (owner, 7 Dec 2026): pending -> "the surgeon will countersign" (no new
 * signature); accepted -> "Countersigned" with the date and the surgeon's
 * name; rejected -> "Not accepted" with the surgeon's reason, and the patient
 * may read and sign again on the same link (up to 5 signatures per link). A
 * server without 20261214100000_consent_link_reject_resign.sql sends no
 * decision: the page then behaves as before (one signature per link).
 * A thumbprint is not offered here: it needs a witness. Nothing is final
 * until the surgeon countersigns on the staff device. The answers are kept in
 * this tab's sessionStorage until sent (never the PIN or the signature).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Lock, ShieldAlert } from 'lucide-react';
import SignaturePad, { type SignatureValue } from '../../surgery/preop/components/SignaturePad';
import { consentLinkTokenFromPath } from '../route';
import {
  CONSENT_LIMITS, QUESTIONS_CHOICE_LABEL, REPRESENTATIVE_CAPACITY_LABEL, TEACH_BACK_QUESTION,
  type ConsentShareSnapshot, type QuestionsChoice, type RepresentativeCapacity,
} from '../types';
import { consentPayloadProblem, consentProblemInWords, requirementsOf } from '../validate';
import { ConsentApiError, createConsentApi, envConfig, type ConsentApi, type ConsentShareMeta } from './api';
import { clearForm, describeDevice, draftKey, formToPayload, loadForm, saveForm, type ConsentDraftForm } from './draft';
import { linkSigningState, mayShowForm, type LinkSigningState } from './linkState';

export const CONSENT_PAGE_TITLE = 'AstroHEALTH — consent for your operation';
export const INVALID_MESSAGE = 'This link is not available. It may have expired (links last 7 days), been replaced by a newer link, or been withdrawn, or the address may be incomplete. Please ask the surgeon who sent it for a new link.';
export const SENT_MESSAGE = 'Sent — the surgeon will countersign. Your consent is not final until the surgeon has countersigned it.';
export const SIGN_AGAIN_MESSAGE = 'Please read the consent again, then answer the questions and sign again below. Your new signature goes to the surgeon to countersign.';
export const NO_MORE_SIGNATURES_MESSAGE = 'This link cannot take another signature. Please ask the surgeon for a new link.';

type Screen =
  | { name: 'loading' }
  | { name: 'pin'; message?: string; lockedUntil?: string }
  | { name: 'invalid' }
  | { name: 'error'; message: string }
  | { name: 'consent'; share: ConsentShareMeta; snapshot: ConsentShareSnapshot }
  | { name: 'sent'; at: string; share: ConsentShareMeta; snapshot: ConsentShareSnapshot };

const fmt = (v?: string | null, withTime = true) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
};

const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base sm:text-sm';
const card = 'rounded-xl border border-gray-200 p-3 space-y-2';
const h2 = 'text-base font-semibold text-gray-900';
const chip = (on: boolean) => `min-h-[44px] rounded-lg border px-3 text-sm font-medium text-left ${on ? 'border-indigo-700 bg-indigo-700 text-white' : 'border-gray-300 bg-white text-gray-800'}`;

function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-indigo-900 text-white px-4 py-3 text-sm font-semibold">AstroHEALTH · Consent for your operation</header>
      <main className={`flex-1 flex ${wide ? '' : 'items-start sm:items-center'} justify-center p-3 sm:p-4`}>
        <div className={`w-full ${wide ? 'max-w-2xl' : 'max-w-sm'} rounded-2xl bg-white border border-gray-200 shadow-sm p-4 sm:p-5`}>{children}</div>
      </main>
      <footer className="p-4 text-center text-xs text-gray-500">Confidential patient information. Do not forward this page or its PIN.</footer>
    </div>
  );
}

function PinScreen({ message, lockedUntil, busy, onSubmit }: { message?: string; lockedUntil?: string; busy: boolean; onSubmit: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, [message]);
  const locked = !!lockedUntil && new Date(lockedUntil).getTime() > Date.now();
  const submit = (e: FormEvent) => { e.preventDefault(); if (/^\d{4}$/.test(pin)) { onSubmit(pin); setPin(''); } };
  return (
    <Shell>
      <form onSubmit={submit} className="space-y-4" data-testid="cl-pin">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-indigo-50 p-2.5 text-indigo-800"><Lock size={22} aria-hidden="true" /></span>
          <div>
            <h1 className="text-lg font-bold text-gray-900">Enter the PIN</h1>
            <p className="text-sm text-gray-600">The surgeon sent you a 4-digit PIN separately from this link.</p>
          </div>
        </div>
        <input ref={ref} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          inputMode="numeric" autoComplete="one-time-code" maxLength={4} aria-label="4-digit PIN" placeholder="••••"
          className="w-full rounded-xl border border-gray-300 px-4 py-3 text-center font-mono text-3xl tracking-[0.5em]" disabled={busy || locked} />
        {message && <p role="alert" className={`rounded-lg p-2.5 text-sm ${locked ? 'bg-amber-50 text-amber-900 border border-amber-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>{message}</p>}
        <button type="submit" disabled={busy || locked || pin.length !== 4} className="w-full min-h-[48px] rounded-xl bg-indigo-800 font-semibold text-white disabled:opacity-50">
          {busy ? 'Opening…' : 'Open'}
        </button>
        <p className="text-xs text-gray-500">Five wrong PINs lock the link for 15 minutes.</p>
      </form>
    </Shell>
  );
}

function Notice({ icon, title, text, testId, children }: { icon: ReactNode; title: string; text: string; testId: string; children?: ReactNode }) {
  return (
    <Shell>
      <div className="space-y-3 text-center" data-testid={testId}>
        <span className="mx-auto inline-flex rounded-full bg-gray-100 p-3 text-gray-700">{icon}</span>
        <h1 className="text-lg font-bold text-gray-900">{title}</h1>
        <p className="text-sm text-gray-600">{text}</p>
        {children}
      </div>
    </Shell>
  );
}

/** The surgeon's decision on the latest signature: countersigned, or not accepted with the reason. */
export function DecisionBanner({ state }: { state: LinkSigningState }) {
  if (state.kind === 'accepted') {
    return (
      <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950 space-y-1" data-testid="cl-countersigned">
        <p className="flex items-center gap-2 font-semibold"><CheckCircle2 size={18} className="text-emerald-700" aria-hidden="true" /> Countersigned</p>
        <p>
          {state.decidedBy ? `${state.decidedBy} countersigned` : 'The surgeon countersigned'} this consent{state.decidedAt ? ` on ${fmt(state.decidedAt)}` : ''}. Your consent is complete; there is nothing more to sign on this link.
          If you have changed your mind or have questions, contact the surgeon.
        </p>
      </div>
    );
  }
  if (state.kind === 'rejected') {
    return (
      <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 space-y-2" data-testid="cl-rejected">
        <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={18} className="text-amber-700" aria-hidden="true" /> Not accepted</p>
        <p>The surgeon did not accept the consent signed{state.submittedAt ? ` on ${fmt(state.submittedAt)}` : ''}{state.decidedAt ? ` (decided ${fmt(state.decidedAt)})` : ''}.</p>
        {state.reason && (
          <div className="rounded-lg border border-amber-200 bg-white p-2.5" data-testid="cl-rejected-reason">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">The surgeon's reason</p>
            <p className="whitespace-pre-wrap text-gray-900">{state.reason}</p>
          </div>
        )}
        <p className="font-medium">{state.canSignAgain ? SIGN_AGAIN_MESSAGE : NO_MORE_SIGNATURES_MESSAGE}</p>
      </div>
    );
  }
  return null;
}

/** The consent text: the same sections, in the same order, as the on-screen consent sheet. */
export function ConsentText({ share, snapshot }: { share: ConsentShareMeta; snapshot: ConsentShareSnapshot }) {
  const c = snapshot.consent;
  return (
    <section className="space-y-3" data-testid="cl-consent-text">
      <div className="rounded-xl bg-indigo-50 border border-indigo-100 p-3 space-y-1 text-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-indigo-800">Consent for an operation{snapshot.hospitalName ? ` · ${snapshot.hospitalName}` : ''}</p>
        <h1 className="text-lg font-bold text-gray-900">{c.procedureName}</h1>
        <p className="text-gray-800">For: <strong>{snapshot.patient.name}</strong>{snapshot.scheduledDate ? ` · planned ${fmt(snapshot.scheduledDate, false)}` : ''}{snapshot.surgeonName ? ` · ${snapshot.surgeonName}` : ''}</p>
        <p className="text-xs text-gray-600">Sent by {snapshot.sharedBy || share.shared_by || 'the surgeon'} · link open until {fmt(share.expires_at)} · language: English</p>
      </div>
      <p className="text-sm text-gray-700">Please read all of it carefully before you answer the questions and sign. If anything is unclear, ask to speak to the surgeon.</p>
      <div className="space-y-3 text-sm">
        {c.sections.map((s, i) => (
          <div key={i}>
            <h2 className="font-semibold text-gray-900">{s.title}</h2>
            {s.body && <p className="text-gray-800 whitespace-pre-wrap">{s.body}</p>}
            {s.bullets?.length ? <ul className="list-disc pl-5 text-gray-800">{s.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul> : null}
          </div>
        ))}
        {c.anaesthesiaOptions.length > 0 && (
          <div>
            <h2 className="font-semibold text-gray-900">Anaesthetic options</h2>
            <ul className="list-disc pl-5 text-gray-800">{c.anaesthesiaOptions.map(o => <li key={o}>{o}</li>)}</ul>
          </div>
        )}
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
          <h2 className="font-semibold text-gray-900">Patient declaration</h2>
          <p className="text-gray-800">{snapshot.declaration}</p>
        </div>
      </div>
    </section>
  );
}

function Radio<T extends string>({ legend, options, value, onPick, labels, name }: { legend: ReactNode; options: readonly T[]; value: string; onPick: (v: T) => void; labels?: Record<string, string>; name: string }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium text-gray-900">{legend}</legend>
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
        {options.map(o => (
          <button key={o} type="button" role="radio" aria-checked={value === o} name={name} className={chip(value === o)} onClick={() => onPick(o)}>{labels?.[o] ?? o}</button>
        ))}
      </div>
    </fieldset>
  );
}

function SigningForm({ snapshot, form, onChange }: { snapshot: ConsentShareSnapshot; form: ConsentDraftForm; onChange: (f: ConsentDraftForm) => void }) {
  const set = (x: Partial<ConsentDraftForm>) => onChange({ ...form, ...x });
  const c = snapshot.consent;
  const minor = snapshot.patient.minor;
  const rep = form.signedBy === 'representative';
  const sig: SignatureValue = { method: 'signature', imageDataUrl: form.signatureDataUrl };
  return (
    <div className="space-y-5" data-testid="cl-form">
      <section className={card}>
        <h2 className={h2}>Who is signing?</h2>
        {minor
          ? <p className="text-sm text-gray-700">The patient is under 18, so a parent or guardian signs.</p>
          : <Radio name="signedBy" legend="" options={['patient', 'representative'] as const} value={form.signedBy}
              onPick={v => set({ signedBy: v, ...(v === 'patient' ? { relationship: '', reason: '', capacity: '' } : {}) })}
              labels={{ patient: `I am the patient (${snapshot.patient.name})`, representative: 'I am a parent / guardian / representative' }} />}
        <label className="block text-sm">Your full name
          <input className={field} value={form.name} onChange={e => set({ name: e.target.value })} maxLength={CONSENT_LIMITS.name} autoComplete="name" /></label>
        <label className="block text-sm">Your phone number
          <input className={field} type="tel" inputMode="tel" value={form.phone} onChange={e => set({ phone: e.target.value })} maxLength={24} autoComplete="tel" placeholder="0803 123 4567" /></label>
        {rep && (
          <>
            <label className="block text-sm">Your relationship to the patient
              <input className={field} value={form.relationship} onChange={e => set({ relationship: e.target.value })} maxLength={CONSENT_LIMITS.relationship} placeholder="Mother, father, guardian…" /></label>
            {!minor && (
              <Radio name="capacity" legend="Why are you signing for the patient?" options={['child', 'lacks_capacity'] as const} value={form.capacity}
                onPick={(v: RepresentativeCapacity) => set({ capacity: v })} labels={REPRESENTATIVE_CAPACITY_LABEL} />
            )}
            <label className="block text-sm">The reason, in a few words
              <input className={field} value={form.reason} onChange={e => set({ reason: e.target.value })} maxLength={CONSENT_LIMITS.reason} /></label>
          </>
        )}
      </section>

      <section className={card}>
        <label className="block text-sm font-medium text-gray-900">{TEACH_BACK_QUESTION}
          <textarea className={`${field} mt-1 font-normal`} rows={4} value={form.teachBack} onChange={e => set({ teachBack: e.target.value })} maxLength={CONSENT_LIMITS.text} data-testid="cl-teachback" /></label>
        <p className="text-xs text-gray-600">Write it yourself; the surgeon reads it before countersigning.</p>
      </section>

      <section className={card}>
        <label className="block text-sm font-medium text-gray-900">Do you have any questions? Write them here.
          <textarea className={`${field} mt-1 font-normal`} rows={3} value={form.questions} onChange={e => set({ questions: e.target.value })} maxLength={CONSENT_LIMITS.text} /></label>
        <Radio name="questionsChoice" legend="" options={['none', 'speak_to_surgeon'] as const} value={form.questionsChoice}
          onPick={(v: QuestionsChoice) => set({ questionsChoice: v })} labels={QUESTIONS_CHOICE_LABEL} />
        {form.questionsChoice === 'speak_to_surgeon' && <p className="text-xs text-amber-900 rounded-lg bg-amber-50 border border-amber-200 p-2">You can still sign and send. The surgeon will contact you, and will not countersign until your questions are answered.</p>}
      </section>

      <section className={card}>
        {c.anaesthesiaOptions.length > 0
          ? <Radio name="anaesthesia" legend="The anaesthetic you agree to" options={c.anaesthesiaOptions} value={form.anaesthesiaAgreed} onPick={v => set({ anaesthesiaAgreed: v })} />
          : <label className="block text-sm font-medium text-gray-900">The anaesthetic you agree to
              <input className={`${field} mt-1 font-normal`} value={form.anaesthesiaAgreed} onChange={e => set({ anaesthesiaAgreed: e.target.value })} maxLength={CONSENT_LIMITS.anaesthesia} /></label>}
        {c.photography && (
          <Radio name="photo" legend="Clinical photography" options={['yes', 'no'] as const} value={form.photographyConsent} onPick={v => set({ photographyConsent: v })} labels={{ yes: 'Yes', no: 'No' }} />
        )}
        {c.bloodProducts !== 'unlikely' && (
          <Radio name="blood" legend={`Blood transfusion if needed (${c.bloodProducts})`} options={['yes', 'no'] as const} value={form.bloodConsent} onPick={v => set({ bloodConsent: v })} labels={{ yes: 'Yes', no: 'No' }} />
        )}
        {c.specimen && (
          <label className="flex min-h-[44px] items-start gap-3 text-sm text-gray-900">
            <input type="checkbox" className="mt-1 h-5 w-5" checked={form.specimenAcknowledged} onChange={e => set({ specimenAcknowledged: e.target.checked })} />
            I understand tissue will be sent for laboratory examination
          </label>
        )}
      </section>

      <section className="space-y-2">
        <h2 className={h2}>Your signature</h2>
        <p className="text-xs text-gray-600">By signing you agree to the patient declaration above. Sign with your finger in the box.</p>
        <SignaturePad label={rep ? 'Parent / guardian / representative' : 'Patient'} value={sig}
          onChange={v => set({ signatureDataUrl: v.method === 'signature' ? v.imageDataUrl : undefined })} />
      </section>
    </div>
  );
}

export default function ConsentLinkApp({ api: apiProp, pathname, storage }: { api?: ConsentApi; pathname?: string; storage?: Storage | null }) {
  const api = useMemo(() => apiProp ?? createConsentApi(envConfig()), [apiProp]);
  const token = consentLinkTokenFromPath(pathname ?? window.location.pathname);
  const store = storage === undefined ? (typeof window !== 'undefined' ? window.sessionStorage : null) : storage;
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const [form, setForm] = useState<ConsentDraftForm | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const refusal = useCallback((r: { error: string; attempts_left?: number; locked_until?: string }) => {
    if (r.error === 'invalid') setScreen({ name: 'invalid' });
    else if (r.error === 'locked') setScreen({ name: 'pin', lockedUntil: r.locked_until, message: `Too many wrong PINs. The link is locked until ${fmt(r.locked_until)}. Check the PIN with the surgeon who sent it.` });
    else if (r.error === 'wrong_pin') setScreen({ name: 'pin', message: `That PIN is not right. ${r.attempts_left ?? 0} ${r.attempts_left === 1 ? 'try' : 'tries'} left before the link locks for 15 minutes.` });
    else setScreen({ name: 'pin' });
  }, []);

  const open = useCallback(async (p: string) => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    setBusy(true);
    try {
      const r = await api.open(token, p);
      if (r.ok) {
        setPin(p);
        setForm(loadForm(store, draftKey(token), r.snapshot));
        setScreen({ name: 'consent', share: r.share, snapshot: r.snapshot });
      } else refusal(r);
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof ConsentApiError ? e.message : 'Something went wrong. Please try again.' });
    } finally { setBusy(false); }
  }, [api, token, store, refusal]);

  const start = useCallback(async () => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    setScreen({ name: 'loading' });
    try {
      const s = await api.status(token);
      setScreen(s.expired_or_invalid ? { name: 'invalid' } : { name: 'pin' });
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof ConsentApiError ? e.message : 'Something went wrong. Please try again.' });
    }
  }, [api, token]);

  useEffect(() => { void start(); }, [start]);
  useEffect(() => { document.title = CONSENT_PAGE_TITLE; }, []);

  const change = (f: ConsentDraftForm) => {
    setForm(f);
    if (token) saveForm(store, draftKey(token), f);
  };

  const submit = async () => {
    if (!token || !pin || !form || screen.name !== 'consent') return;
    const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } } : undefined;
    const payload = formToPayload(form, screen.snapshot, describeDevice(nav));
    const problem = consentPayloadProblem(payload, requirementsOf(screen.snapshot));
    if (problem) { setSubmitError(consentProblemInWords(problem)); return; }
    setBusy(true); setSubmitError(null);
    try {
      const r = await api.submit(token, pin, payload);
      if (r.ok) {
        clearForm(store, draftKey(token));
        const share = {
          ...screen.share, submitted: true, submitted_at: r.submitted_at,
          // Only when the server reports decisions; an older server keeps today's shape.
          ...(screen.share.decision !== undefined ? { decision: { status: 'pending' as const, submitted_at: r.submitted_at }, can_sign: false } : {}),
        };
        setScreen({ name: 'sent', at: r.submitted_at, share, snapshot: screen.snapshot });
        return;
      }
      if (r.error === 'bad_payload') { setSubmitError(consentProblemInWords(('detail' in r && r.detail) || '')); return; }
      if (r.error === 'already_signed') {
        const submittedAt = ('submitted_at' in r && r.submitted_at) || screen.share.submitted_at;
        const decision = r.decision ?? (screen.share.decision !== undefined ? { status: 'pending' as const, submitted_at: submittedAt } : undefined);
        setScreen({ name: 'consent', share: { ...screen.share, submitted: true, submitted_at: submittedAt, ...(decision ? { decision, can_sign: false } : {}) }, snapshot: screen.snapshot });
        return;
      }
      if (r.error === 'too_many_submissions') {
        setScreen({ name: 'consent', share: { ...screen.share, decision: r.decision ?? screen.share.decision, can_sign: false }, snapshot: screen.snapshot });
        return;
      }
      refusal(r);
    } catch (e) {
      setSubmitError(e instanceof ConsentApiError ? e.message : 'Sending failed. Your answers are kept — try again.');
    } finally { setBusy(false); }
  };

  if (screen.name === 'invalid') return <Notice testId="cl-invalid" icon={<ShieldAlert size={28} aria-hidden="true" />} title="Link not available" text={INVALID_MESSAGE} />;
  if (screen.name === 'pin') return <PinScreen message={screen.message} lockedUntil={screen.lockedUntil} busy={busy} onSubmit={p => void open(p)} />;
  if (screen.name === 'error') {
    return (
      <Notice testId="cl-error" icon={<ShieldAlert size={28} aria-hidden="true" />} title="Could not open the link" text={screen.message}>
        <button type="button" onClick={() => void start()} className="w-full min-h-[48px] rounded-xl bg-indigo-800 font-semibold text-white">Try again</button>
      </Notice>
    );
  }
  if (screen.name === 'sent') {
    return (
      <Notice testId="cl-sent" icon={<CheckCircle2 size={32} className="text-emerald-700" aria-hidden="true" />} title="Sent — thank you" text={`Signed and sent at ${fmt(screen.at)}. ${SENT_MESSAGE}`}>
        <button type="button" onClick={() => setScreen({ name: 'consent', share: screen.share, snapshot: screen.snapshot })} className="w-full min-h-[48px] rounded-xl border border-indigo-300 font-semibold text-indigo-800">Read the consent again</button>
        <p className="text-xs text-gray-500">You can close this page.</p>
      </Notice>
    );
  }
  if (screen.name === 'consent' && form) {
    const state = linkSigningState(screen.share);
    return (
      <Shell wide>
        <div className="space-y-5">
          <DecisionBanner state={state} />
          <ConsentText share={screen.share} snapshot={screen.snapshot} />
          {state.kind === 'pending' && (
            <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="cl-already-signed">
              This consent was signed and sent{state.submittedAt ? ` on ${fmt(state.submittedAt)}` : ''}. The surgeon will countersign; it cannot be signed again on this link. If you have changed your mind or have questions, contact the surgeon.
            </p>
          )}
          {mayShowForm(state) && (
            <form className="space-y-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
              <SigningForm snapshot={screen.snapshot} form={form} onChange={change} />
              {submitError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-800">{submitError}</p>}
              <button type="submit" disabled={busy} className="w-full min-h-[52px] rounded-xl bg-indigo-800 text-base font-semibold text-white disabled:opacity-50" data-testid="cl-submit">
                {busy ? 'Sending…' : state.kind === 'rejected' ? 'Sign again and send to the surgeon' : 'Sign and send to the surgeon'}
              </button>
              <p className="text-xs text-gray-600">Nothing is final until the surgeon countersigns.</p>
            </form>
          )}
        </div>
      </Shell>
    );
  }
  return (
    <Shell>
      <p className="text-center text-sm text-gray-600" role="status" data-testid="cl-loading">Opening the link…</p>
    </Shell>
  );
}
