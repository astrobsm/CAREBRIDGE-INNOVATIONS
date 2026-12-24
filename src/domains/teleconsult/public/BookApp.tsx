/**
 * /teleconsult/book — a patient books a video consultation with no login.
 *
 *   1. Safety check first: emergency signs; if any applies, no slot is offered.
 *   2. Doctor, new or follow-up, then a day and a time. The fee shows here,
 *      before any personal details.
 *   3. The patient's details (and a parent or guardian for a child).
 *   4. The consent (version + hash recorded by the server).
 *   5. A 4-digit PIN, then "Hold this time". The server holds the slot and
 *      returns the private link, the reference and the bank details.
 *
 * What the patient types is kept in this tab (sessionStorage) until the
 * booking is made, so a dropped network loses nothing.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, Check as CheckIcon, Video } from 'lucide-react';
import { Card, Check, Honeypot, Input, TextArea, field, useDraft } from '../../home-care/public/intakeUi';
import { inviteTokenFromSearch, teleconsultVisitLink } from '../route';
import { CLINIC_ZONE_LABEL, addDays, deviceUsesClinicTime, lagosDate, lagosDay, lagosDayLong, lagosLongDate, lagosTime, nairaAmount } from '../timezone';
import { EMERGENCY_SIGNS, SAFETY_CONTENT_STATUS, SAFETY_INTRO, SAFETY_NONE_APPLY, SAFETY_SOME_APPLY, SAFETY_STOP_TEXT, SAFETY_STOP_TITLE, SAFETY_TITLE, withEmergency } from '../content/safety';
import { CONSENT_ACCEPT, CONSENT_SECTIONS, CONSENT_STATUS, CONSENT_TITLE, CONSENT_VERSION, consentHash } from '../content/consent';
import { VISIT_KIND_LABEL, type VisitKind } from '../types';
import { createTeleconsultApi, envConfig, INVITE_INVALID_TEXT, INVITE_ONLY_TEXT, cliniciansForInvite, reserveErrorText, TeleconsultApiError, type InviteResult, type PublicClinician, type PublicOptions, type ReserveResult, type TeleconsultApi } from './api';
import { BankCard, PageShell, SlotPicker, rememberBooking, savedBookings, btnPrimary, btnPlain } from './ui';
import { bookingProblem, isMinorOn, pinProblem, type BookingDraft } from './validate';

export const BOOK_TITLE = 'Book a video consultation';
const DRAFT_KEY = 'tc-book-draft-v1';

const emptyDraft = (): BookingDraft => ({
  safety: '', hospitalId: '', clinicianId: '', visitKind: '', startsAt: '',
  fullName: '', dateOfBirth: '', sex: '', phone: '', email: '', hospitalNumber: '', reason: '',
  guardianName: '', guardianRelationship: '', guardianPhone: '',
  consent: false,
});

function loadDraft(store: Storage | null): BookingDraft {
  try {
    const raw = store?.getItem(DRAFT_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<BookingDraft> & Record<string, unknown>;
      const keep = emptyDraft();
      for (const k of Object.keys(keep) as (keyof BookingDraft)[]) if (k in saved) (keep as unknown as Record<string, unknown>)[k] = saved[k];
      return keep;
    }
  } catch { /* ignore */ }
  return emptyDraft();
}

const session = (): Storage | null => { try { return window.sessionStorage; } catch { return null; } };

const currentSearch = (): string => { try { return window.location.search; } catch { return ''; } };

export default function BookApp({ api: injected, search }: { api?: TeleconsultApi; search?: string }) {
  const api = useMemo(() => injected ?? createTeleconsultApi(envConfig()), [injected]);
  const store = useMemo(session, []);
  const [draft, setDraft, clearDraft] = useDraft<BookingDraft>(DRAFT_KEY, store, () => loadDraft(store));
  // Never kept in the tab: the PIN and the honeypot.
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [website, setWebsite] = useState('');
  const startedAt = useRef(Date.now());
  const [options, setOptions] = useState<PublicOptions | null>(null);
  const [loadError, setLoadError] = useState('');
  const [step, setStep] = useState<'safety' | 'slot' | 'details' | 'consent' | 'pin' | 'done'>(draft.safety === 'none' ? 'slot' : 'safety');
  const [result, setResult] = useState<Extract<ReserveResult, { ok: true }> | null>(null);
  const [error, setErrorText] = useState('');
  // Counts each error shown, so the same error shown again is brought into view again.
  const [errorShown, setErrorShown] = useState(0);
  const setError = (text: string) => { setErrorText(text); if (text) setErrorShown(n => n + 1); };
  const [busy, setBusy] = useState(false);
  // A pilot invitation (?invite=): checked by the server, used up by the booking.
  const inviteToken = useMemo(() => inviteTokenFromSearch(search ?? currentSearch()), [search]);
  const [invite, setInvite] = useState<Extract<InviteResult, { ok: true }> | null>(null);
  const [inviteNote, setInviteNote] = useState('');
  const [inviteChecked, setInviteChecked] = useState(!inviteToken);

  const load = (hospitalId?: string, inv: Extract<InviteResult, { ok: true }> | null = invite) => {
    setLoadError('');
    api.options(hospitalId ?? (draft.hospitalId || null))
      .then(o => {
        setOptions(o);
        if (o.hospital_id && o.hospital_id !== draft.hospitalId) setDraft({ hospitalId: o.hospital_id, clinicianId: '', startsAt: '' });
        // The invitation's doctor, when they still take video consultations here.
        const c = inv && inv.hospital_id === o.hospital_id && inv.clinician_id ? o.clinicians?.find(x => x.id === inv.clinician_id) : null;
        if (c && (draft.clinicianId === '' || o.hospital_id !== draft.hospitalId)) {
          setDraft({ hospitalId: o.hospital_id ?? '', clinicianId: c.id, startsAt: '', visitKind: c.fee_follow_up != null ? 'follow_up' : 'new' });
        }
      })
      .catch((e: unknown) => setLoadError(e instanceof TeleconsultApiError ? e.message : 'The page could not load. Try again.'));
  };
  const start = async () => {
    if (!inviteToken) { load(); return; }
    try {
      const r = await api.invite(inviteToken);
      if (r.ok) {
        setInvite(r);
        if (r.patient_name && !draft.fullName) setDraft({ fullName: r.patient_name });
        setInviteChecked(true);
        load(r.hospital_id, r);
        return;
      }
      setInviteNote(r.error === 'rate_limited' ? 'Too many tries from this connection. Wait an hour, or call the clinic.' : r.error === 'closed' ? '' : INVITE_INVALID_TEXT);
    } catch {
      setInviteNote('The invitation could not be checked. If booking is by invitation only, reload the page to try again.');
    }
    setInviteChecked(true);
    load();
  };
  useEffect(() => { void start(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const emergency = options?.emergency_number || '112';
  const clinician = options?.clinicians?.find(c => c.id === draft.clinicianId) ?? null;
  const fee = clinician ? (draft.visitKind === 'new' ? clinician.fee_new : draft.visitKind === 'follow_up' ? clinician.fee_follow_up : null) : null;
  const slotHospital = draft.hospitalId, slotClinician = clinician?.id ?? '';
  const loadSlots = useCallback(async (from: string) => {
    const r = await api.slots(slotHospital, slotClinician, from);
    if (!r.ok) throw new Error('These times could not be loaded. Choose the doctor again.');
    return r.slots;
  }, [api, slotHospital, slotClinician]);
  const top = () => { try { window.scrollTo({ top: 0 }); } catch { /* jsdom */ } };
  const go = (s: typeof step) => { setError(''); setStep(s); top(); };
  // The new step takes the focus (and is read out): the pressed button has gone.
  const stepNow = useRef<HTMLParagraphElement>(null);
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    stepNow.current?.focus({ preventScroll: true });
  }, [step]);
  const stepIndex = STEP_NAMES.findIndex(([k]) => k === step);
  // An error is shown at the top: bring it into view and move the focus there,
  // so the next Tab goes back into the form.
  const errorBox = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!error) return;
    const el = errorBox.current;
    try { el?.scrollIntoView({ block: 'center' }); } catch { /* jsdom */ }
    el?.focus({ preventScroll: true });
  }, [error, errorShown]);

  async function submit() {
    const problem = bookingProblem(draft, { requireConsent: true }) ?? pinProblem(pin, pin2);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try {
      const hash = await consentHash();
      const minor = isMinorOn(draft.dateOfBirth, draft.startsAt);
      const r = await api.reserve({
        v: 1, hospitalId: draft.hospitalId, clinicianId: draft.clinicianId, visitKind: draft.visitKind as VisitKind, startsAt: draft.startsAt,
        patient: { fullName: draft.fullName.trim(), dateOfBirth: draft.dateOfBirth, sex: draft.sex, phone: draft.phone.trim(), email: draft.email.trim(), hospitalNumber: draft.hospitalNumber.trim() },
        ...(minor ? { guardian: { name: draft.guardianName.trim(), relationship: draft.guardianRelationship.trim(), phone: draft.guardianPhone.trim() } } : {}),
        reason: draft.reason.trim(), safetyConfirmed: draft.safety === 'none',
        consent: { accepted: draft.consent, version: CONSENT_VERSION, hash },
        pin, website, fillSeconds: Math.round((Date.now() - startedAt.current) / 1000),
        ...(invite && inviteToken ? { invite: inviteToken } : {}),
      });
      if (!r.ok) {
        setError(reserveErrorText(r, emergency));
        // A spent or wrong invitation: book without it (when the clinic allows that).
        if (r.error === 'invite_invalid') { setInvite(null); setInviteNote(INVITE_INVALID_TEXT); }
        if (r.error === 'slot_taken') { setDraft({ startsAt: '' }); setStep('slot'); top(); }
        return;
      }
      rememberBooking({ reference: r.reference, token: r.token, startsAt: r.starts_at ?? draft.startsAt });
      clearDraft();
      setPin(''); setPin2('');
      setResult(r);
      setStep('done');
      top();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The booking could not be made. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const otherZone = !deviceUsesClinicTime();
  const saved = savedBookings();

  if (loadError) {
    return (
      <PageShell title={BOOK_TITLE}>
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="alert">{loadError}</p>
        <button type="button" className={btnPrimary} onClick={() => load()}>Try again</button>
      </PageShell>
    );
  }
  if (!options || !inviteChecked) return <PageShell title={BOOK_TITLE}><p className="text-sm text-gray-600" role="status">Loading…</p></PageShell>;

  if (!options.open) {
    return (
      <PageShell title={BOOK_TITLE}>
        <p className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm" data-testid="tc-closed">Online video consultations are not open at the moment. Please call the clinic to book.</p>
        <SavedBookings saved={saved} />
      </PageShell>
    );
  }

  // Pilot: booking by invitation only, and no usable invitation.
  if (options.invite_only && !invite && step !== 'done') {
    return (
      <PageShell title={BOOK_TITLE}>
        {inviteNote && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="alert" data-testid="tc-invite-note">{inviteNote}</p>}
        <p className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm" data-testid="tc-invite-only">{INVITE_ONLY_TEXT}</p>
        <SavedBookings saved={saved} />
      </PageShell>
    );
  }

  if (step === 'done' && result) {
    const link = teleconsultVisitLink(window.location.origin, result.token);
    return (
      <PageShell title="Your time is held">
        <section className="rounded-xl border border-teal-300 bg-teal-50 p-3 space-y-2" data-testid="tc-held">
          <p className="text-sm">Reference <strong className="text-lg tracking-wider" data-testid="tc-reference">{result.reference}</strong></p>
          {result.starts_at && <p className="text-sm">{result.clinician_name} · {lagosLongDate(result.starts_at)} at {lagosTime(result.starts_at)} <span className="text-gray-600">({CLINIC_ZONE_LABEL})</span></p>}
          <p className="text-sm font-semibold">Your appointment is confirmed only when we have seen the money in our account.</p>
        </section>
        {result.bank && result.amount != null && (
          <BankCard amount={result.amount} bank={result.bank} reference={result.reference} holdUntil={result.hold_expires_at} />
        )}
        <section className="rounded-xl border border-gray-200 p-3 space-y-2">
          <h2 className="text-base font-semibold">Keep your private page</h2>
          <p className="text-sm text-gray-700">Everything about this booking is on your private page: payment, confirmation, and the Join button on the day. Bookmark it or save the link. Open it with the PIN you chose. We will never ask you for your PIN.</p>
          <a href={link} className={`${btnPrimary} inline-flex items-center justify-center w-full`} data-testid="tc-open-visit">Open my private page</a>
        </section>
      </PageShell>
    );
  }

  return (
    <PageShell title={BOOK_TITLE}>
      {otherZone && <p className="rounded-lg border border-sky-200 bg-sky-50 p-2.5 text-sm" data-testid="tc-zone-note">All times are {CLINIC_ZONE_LABEL}.</p>}
      {invite && (
        <p className="rounded-lg border border-teal-300 bg-teal-50 p-2.5 text-sm" data-testid="tc-invited">
          {invite.visit_kind === 'follow_up'
            ? <span data-testid="tc-invited-followup">Your doctor invited you to book a follow-up{invite.around ? <>, around <strong>{lagosDayLong(invite.around)}</strong> (a suggestion: choose any time that suits you)</> : ''}. </span>
            : 'The clinic invited you to book. '}
          Use the mobile number ending <strong>{invite.phone_end}</strong>; the invitation works once.
        </p>
      )}
      {!invite && inviteNote && <p className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-sm" role="status" data-testid="tc-invite-note">{inviteNote}</p>}
      <Steps step={step} />
      {stepIndex >= 0 && <p ref={stepNow} tabIndex={-1} className="sr-only" data-testid="tc-step-now">Step {stepIndex + 1} of {STEP_NAMES.length}: {STEP_NAMES[stepIndex][1]}</p>}
      {error && <p ref={errorBox} tabIndex={-1} className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert" data-testid="tc-error">{error}</p>}

      {step === 'safety' && (
        <Card title={SAFETY_TITLE} testId="tc-safety">
          <p className="text-xs font-semibold text-amber-800">{SAFETY_CONTENT_STATUS}</p>
          <p className="text-sm text-gray-800">{withEmergency(SAFETY_INTRO, emergency)}</p>
          <ul className="list-disc pl-5 space-y-1 text-sm text-gray-900">{EMERGENCY_SIGNS.map(s => <li key={s}>{s}</li>)}</ul>
          <fieldset className="space-y-2">
            <legend className="sr-only">Does any of these apply now?</legend>
            {([['none', SAFETY_NONE_APPLY], ['some', SAFETY_SOME_APPLY]] as const).map(([v, label]) => (
              <label key={v} className={`flex items-center gap-3 min-h-[48px] rounded-xl border px-3 ${draft.safety === v ? 'border-teal-700 bg-teal-50' : 'border-gray-300'}`}>
                <input type="radio" name="safety" className="h-5 w-5" checked={draft.safety === v} onChange={() => setDraft({ safety: v })} data-testid={`tc-safety-${v}`} />
                <span className="text-sm font-medium">{label}</span>
              </label>
            ))}
          </fieldset>
          {draft.safety === 'some' && (
            <div className="rounded-xl border-2 border-red-500 bg-red-50 p-3 space-y-2" role="alert" data-testid="tc-safety-stop">
              <p className="flex items-center gap-2 font-semibold text-red-900"><AlertTriangle size={20} aria-hidden="true" /> {SAFETY_STOP_TITLE}</p>
              <p className="text-sm text-red-900">{withEmergency(SAFETY_STOP_TEXT, emergency)}</p>
              <a href={`tel:${emergency.replace(/[^\d+]/g, '')}`} className="inline-flex items-center justify-center min-h-[48px] px-4 rounded-xl bg-red-700 text-white font-semibold">Call {emergency}</a>
            </div>
          )}
          <button type="button" className={btnPrimary} disabled={draft.safety !== 'none'} onClick={() => go('slot')} data-testid="tc-safety-next">Continue</button>
        </Card>
      )}

      {step === 'slot' && (
        <>
          {options.hospitals.length > 1 && (
            <Card title="Clinic">
              <select className={field} value={draft.hospitalId} onChange={e => { setDraft({ hospitalId: e.target.value, clinicianId: '', startsAt: '' }); load(e.target.value); }} aria-label="Clinic" data-testid="tc-hospital">
                <option value="">Choose…</option>
                {options.hospitals.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            </Card>
          )}
          {options.hospital_id && (
            <ClinicianPicker clinicians={cliniciansForInvite(options.clinicians ?? [], invite)} draft={draft} setDraft={setDraft} followUp={invite?.visit_kind === 'follow_up'} />
          )}
          {clinician && draft.visitKind && fee != null && (
            <>
              <p className="rounded-xl border border-teal-300 bg-teal-50 p-3 text-sm" data-testid="tc-fee">
                Fee: <strong className="text-lg">{nairaAmount(fee)}</strong> for a {VISIT_KIND_LABEL[draft.visitKind as VisitKind].toLowerCase()} by video ({options.slot_minutes} minutes), paid by bank transfer.
              </p>
              <SlotPicker load={loadSlots} today={options.today ?? lagosDay(new Date())}
                maxDays={options.max_days_ahead ?? 30} value={draft.startsAt} onChange={startsAt => setDraft({ startsAt })} />
            </>
          )}
          <div className="flex gap-2">
            <button type="button" className={btnPlain} onClick={() => go('safety')}>Back</button>
            <button type="button" className={`${btnPrimary} flex-1`} disabled={!draft.startsAt || fee == null} onClick={() => go('details')} data-testid="tc-slot-next">Continue</button>
          </div>
        </>
      )}

      {step === 'details' && (
        <DetailsStep draft={draft} setDraft={setDraft} onBack={() => go('slot')}
          onNext={() => { const p = bookingProblem(draft); if (p) setError(p); else go('consent'); }} />
      )}

      {step === 'consent' && (
        <Card title={CONSENT_TITLE} testId="tc-consent">
          <p className="text-xs font-semibold text-amber-800">{CONSENT_STATUS}</p>
          <div className="space-y-2 text-sm text-gray-800 max-h-[55vh] overflow-y-auto rounded-lg border border-gray-200 p-3" tabIndex={0} role="region" aria-label="Consent text">
            {CONSENT_SECTIONS.map(s => <div key={s.title}><h3 className="font-semibold text-gray-900">{s.title}</h3><p>{s.text}</p></div>)}
          </div>
          <Check checked={draft.consent} onChange={v => setDraft({ consent: v })} testId="tc-consent-accept">{CONSENT_ACCEPT}</Check>
          <div className="flex gap-2">
            <button type="button" className={btnPlain} onClick={() => go('details')}>Back</button>
            <button type="button" className={`${btnPrimary} flex-1`} disabled={!draft.consent} onClick={() => go('pin')} data-testid="tc-consent-next">Continue</button>
          </div>
        </Card>
      )}

      {step === 'pin' && (
        <Card title="Choose a PIN and hold your time" testId="tc-pin">
          <Summary draft={draft} clinician={clinician} fee={fee} />
          <p className="text-sm text-gray-700">You will open your private page with this PIN. Choose 4 digits you will remember and nobody else knows. We will never ask you for it.</p>
          <div className="grid grid-cols-2 gap-2">
            <Input label="PIN" value={pin} onChange={v => setPin(v.replace(/\D/g, '').slice(0, 4))} type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} required testId="tc-pin1" />
            <Input label="PIN again" value={pin2} onChange={v => setPin2(v.replace(/\D/g, '').slice(0, 4))} type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} required testId="tc-pin2" />
          </div>
          <Honeypot value={website} onChange={setWebsite} />
          <p className="text-sm text-gray-700">After you press the button you will have {options.pay_window_minutes ?? 60} minutes to pay by bank transfer and send the receipt. The time is held for you meanwhile.</p>
          <div className="flex gap-2">
            <button type="button" className={btnPlain} onClick={() => go('consent')} disabled={busy}>Back</button>
            <button type="button" className={`${btnPrimary} flex-1`} disabled={busy} onClick={() => void submit()} data-testid="tc-reserve">{busy ? 'Holding your time…' : 'Hold this time'}</button>
          </div>
        </Card>
      )}

      {step === 'safety' && <SavedBookings saved={saved} />}
    </PageShell>
  );
}

const STEP_NAMES = [['safety', 'Safety'], ['slot', 'Time'], ['details', 'Details'], ['consent', 'Consent'], ['pin', 'Hold']] as const;

function Steps({ step }: { step: string }) {
  const all = STEP_NAMES;
  const at = all.findIndex(([k]) => k === step);
  return (
    <ol className="flex gap-1 text-xs" aria-label="Steps">
      {all.map(([k, label], i) => (
        <li key={k} className={`flex-1 rounded-full px-2 py-1 text-center ${i < at ? 'bg-teal-100 text-teal-900' : i === at ? 'bg-teal-700 text-white font-semibold' : 'bg-gray-100 text-gray-600'}`}
          aria-current={i === at ? 'step' : undefined}>
          {i < at ? <CheckIcon size={12} className="inline" aria-hidden="true" /> : null} {label}
        </li>
      ))}
    </ol>
  );
}

/** The kind of visit when a doctor is picked: one they offer; a follow-up invitation picks follow-up. */
export function pickKind(c: Pick<PublicClinician, 'fee_new' | 'fee_follow_up'>, current: string, followUp: boolean): VisitKind {
  if (c.fee_follow_up == null) return 'new';
  if (c.fee_new == null || followUp) return 'follow_up';
  return current === 'follow_up' ? 'follow_up' : 'new';
}

function ClinicianPicker({ clinicians, draft, setDraft, followUp = false }: {
  clinicians: PublicClinician[]; draft: BookingDraft; setDraft: (p: Partial<BookingDraft>) => void;
  /** A follow-up invitation: only the follow-up kind, when the doctor offers it. */
  followUp?: boolean;
}) {
  return (
    <Card title="Doctor" testId="tc-clinicians">
      {clinicians.length === 0 && <p className="text-sm text-gray-600">No doctor has video times at the moment. Please call the clinic.</p>}
      <div className="space-y-2">
        {clinicians.map(c => (
          <label key={c.id} className={`block rounded-xl border p-3 cursor-pointer ${draft.clinicianId === c.id ? 'border-teal-700 bg-teal-50' : 'border-gray-300'}`}>
            <span className="flex items-start gap-3">
              <input type="radio" name="clinician" className="mt-1 h-5 w-5" checked={draft.clinicianId === c.id}
                onChange={() => setDraft({ clinicianId: c.id, startsAt: '', visitKind: pickKind(c, draft.visitKind, followUp) })} data-testid="tc-clinician" />
              <span className="text-sm">
                <span className="block font-semibold text-gray-900">{c.name}</span>
                {c.title && <span className="block text-gray-700">{c.title}</span>}
                {c.mdcn_number && <span className="block text-gray-600">MDCN registration {c.mdcn_number}</span>}
                <span className="block text-gray-700">
                  {c.fee_new != null && <>New: {nairaAmount(c.fee_new)}</>}{c.fee_new != null && c.fee_follow_up != null && ' · '}
                  {c.fee_follow_up != null && <>Follow-up: {nairaAmount(c.fee_follow_up)}</>}
                </span>
              </span>
            </span>
          </label>
        ))}
      </div>
      {draft.clinicianId && (() => {
        const c = clinicians.find(x => x.id === draft.clinicianId);
        if (!c) return null;
        const kinds = ([['new', c.fee_new], ['follow_up', c.fee_follow_up]] as const)
          .filter(([k, f]) => f != null && !(followUp && c.fee_follow_up != null && k === 'new'));
        return (
          <fieldset>
            <legend className="text-sm font-medium text-gray-800">Kind of consultation</legend>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {kinds.map(([k]) => (
                <label key={k} className={`flex items-center gap-2 min-h-[48px] rounded-xl border px-3 ${draft.visitKind === k ? 'border-teal-700 bg-teal-50' : 'border-gray-300'}`}>
                  <input type="radio" name="kind" className="h-5 w-5" checked={draft.visitKind === k} onChange={() => setDraft({ visitKind: k })} data-testid={`tc-kind-${k}`} />
                  <span className="text-sm">{VISIT_KIND_LABEL[k]}</span>
                </label>
              ))}
            </div>
            {draft.visitKind === 'follow_up' && <p className="mt-1 text-xs text-gray-600">Follow-up is for patients this doctor has already seen. If the clinic finds it is your first visit, the new-consultation fee applies.</p>}
          </fieldset>
        );
      })()}
    </Card>
  );
}

function DetailsStep({ draft, setDraft, onBack, onNext }: { draft: BookingDraft; setDraft: (p: Partial<BookingDraft>) => void; onBack: () => void; onNext: () => void }) {
  const minor = draft.dateOfBirth && draft.startsAt ? isMinorOn(draft.dateOfBirth, draft.startsAt) : false;
  return (
    <Card title="The patient" testId="tc-details">
      <Input label="Full name" value={draft.fullName} onChange={v => setDraft({ fullName: v })} autoComplete="name" maxLength={120} required testId="tc-name" />
      <label className="block">
        <span className="text-sm font-medium text-gray-800">Date of birth<span className="text-red-700" aria-hidden="true"> *</span></span>
        <input type="date" className={field} value={draft.dateOfBirth} max={lagosDay(new Date())} onChange={e => setDraft({ dateOfBirth: e.target.value })} aria-required="true" data-testid="tc-dob" />
      </label>
      <fieldset>
        <legend className="text-sm font-medium text-gray-800">Sex<span className="text-red-700" aria-hidden="true"> *</span><span className="sr-only"> (required)</span></legend>
        <div className="mt-1 grid grid-cols-2 gap-2">
          {(['female', 'male'] as const).map(s => (
            <label key={s} className={`flex items-center gap-2 min-h-[48px] rounded-xl border px-3 ${draft.sex === s ? 'border-teal-700 bg-teal-50' : 'border-gray-300'}`}>
              <input type="radio" name="sex" className="h-5 w-5" checked={draft.sex === s} onChange={() => setDraft({ sex: s })} data-testid={`tc-sex-${s}`} />
              <span className="text-sm capitalize">{s}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Input label="Phone or WhatsApp number" value={draft.phone} onChange={v => setDraft({ phone: v })} type="tel" inputMode="tel" autoComplete="tel" maxLength={20}
        help="A Nigerian mobile number. The clinic will call this number if the video fails." required testId="tc-phone" />
      <Input label="Email" value={draft.email} onChange={v => setDraft({ email: v })} type="email" inputMode="email" autoComplete="email" maxLength={120} testId="tc-email" />
      <Input label="Hospital number, if you know it" value={draft.hospitalNumber} onChange={v => setDraft({ hospitalNumber: v })} maxLength={40} testId="tc-hospno" />
      <TextArea label="Reason for the consultation" value={draft.reason} onChange={v => setDraft({ reason: v })} maxLength={500} rows={3} required
        help="A few words, for example: review of leg wound after discharge." />
      {minor && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2" data-testid="tc-guardian">
          <h3 className="text-sm font-semibold">The patient is under 18</h3>
          <p className="text-sm text-gray-800">A parent or guardian books, gives consent and must be present for the whole call.</p>
          <Input label="Parent or guardian's full name" value={draft.guardianName} onChange={v => setDraft({ guardianName: v })} maxLength={120} required testId="tc-guardian-name" />
          <Input label="Relationship to the patient" value={draft.guardianRelationship} onChange={v => setDraft({ guardianRelationship: v })} maxLength={40} placeholder="Mother, father, aunt…" required testId="tc-guardian-rel" />
          <Input label="Parent or guardian's mobile number" value={draft.guardianPhone} onChange={v => setDraft({ guardianPhone: v })} type="tel" inputMode="tel" maxLength={20} required testId="tc-guardian-phone" />
        </section>
      )}
      <div className="flex gap-2">
        <button type="button" className={btnPlain} onClick={onBack}>Back</button>
        <button type="button" className={`${btnPrimary} flex-1`} onClick={onNext} data-testid="tc-details-next">Continue</button>
      </div>
    </Card>
  );
}

function Summary({ draft, clinician, fee }: { draft: BookingDraft; clinician: PublicClinician | null; fee: number | null }) {
  return (
    <dl className="rounded-lg bg-gray-50 p-3 text-sm space-y-1" data-testid="tc-summary">
      <div className="flex gap-2"><dt className="w-20 text-gray-600">Doctor</dt><dd className="font-medium">{clinician?.name}</dd></div>
      <div className="flex gap-2"><dt className="w-20 text-gray-600">When</dt><dd className="font-medium">{draft.startsAt ? `${lagosLongDate(draft.startsAt)}, ${lagosTime(draft.startsAt)}` : '—'}</dd></div>
      <div className="flex gap-2"><dt className="w-20 text-gray-600">Patient</dt><dd className="font-medium">{draft.fullName}</dd></div>
      <div className="flex gap-2"><dt className="w-20 text-gray-600">Fee</dt><dd className="font-medium">{fee != null ? nairaAmount(fee) : '—'}</dd></div>
    </dl>
  );
}

function SavedBookings({ saved }: { saved: { reference: string; token: string; startsAt: string }[] }) {
  if (saved.length === 0) return null;
  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2" data-testid="tc-saved">
      <h2 className="flex items-center gap-2 text-base font-semibold"><CalendarClock size={18} aria-hidden="true" /> Bookings made on this phone</h2>
      <ul className="space-y-1">
        {saved.map(b => (
          <li key={b.token}>
            <a className="flex items-center gap-2 min-h-[44px] text-sm text-teal-800 underline" href={teleconsultVisitLink(window.location.origin, b.token)}>
              <Video size={16} aria-hidden="true" /> {b.reference} · {lagosDateTime(b.startsAt)}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function lagosDateTime(at: string) { return `${lagosDate(at)}, ${lagosTime(at)}`; }
