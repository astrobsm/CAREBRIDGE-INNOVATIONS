/**
 * /teleconsult/visit/<token> — the patient's private page for one booking.
 * Opened with the 4-digit PIN chosen when booking (5 wrong tries lock it for
 * 15 minutes). It carries the whole visit: payment details while money is
 * expected, the receipt upload and what staff decided, the acknowledgement of
 * payment, the status, change the time (same clinician, within the clinic's
 * limits), cancel (a paid booking: refund), add to calendar, and the Join
 * button from 15 minutes before the start (Phase 3: the camera check, the
 * waiting room and the call load only when it is pressed).
 * The PIN is kept only in this page's memory, never stored.
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, CalendarPlus, CheckCircle2, Clock, FileText, Lock, Printer, RefreshCw, Video, XCircle } from 'lucide-react';
import { Card, Input } from '../../home-care/public/intakeUi';
import PaymentProofForm from '../../home-care/public/PaymentProofForm';
import ReceiptDownload from '../../home-care/public/ReceiptDownload';
import { proofProblemInWords, type ProofPayload } from '../../home-care/paymentProof';
import { ackFromTeleconsultFacts } from '../receipt';
import { teleconsultTokenFromPath } from '../route';
import { CLINIC_ZONE_LABEL, deviceUsesClinicTime, lagosDate, lagosDay, lagosLongDate, lagosTime, nairaAmount } from '../timezone';
import { BOOKING_STATUS_LABEL, PAYMENT_STATUS_LABEL, VISIT_KIND_LABEL, showsChangeRules } from '../types';
import PatientPapers from './PatientPapers';
import { createTeleconsultApi, envConfig, TeleconsultApiError, type MoveSlotsResult, type ProofResult, type RescheduleResult, type PapersResult, type SummaryResult, type TeleconsultApi, type VisitProof, type VisitResult, type VisitView } from './api';
import { BankCard, PageShell, SlotPicker, btnPlain, btnPrimary, useNow } from './ui';
import { joinWindow, JOIN_OPENS_MIN } from '../video/joinRules';
import FeedbackCard from './FeedbackCard';
import RunningLateNotice from './RunningLateNotice';
import PatientPhotosCard from './PatientPhotosCard';
import { showsPatientPhotos } from '../content/patientPhotos';

// The call (camera check, waiting room, video) loads only when Join is pressed.
const PatientCall = lazy(() => import('../video/PatientCall'));

/**
 * Printing the summary: only the summary section is shown on paper (or in the
 * PDF the phone's print dialog saves). The class is set just before printing
 * and removed after printing (it affects only print, so if a browser never
 * says printing ended, the screen is unchanged).
 */
export const SUMMARY_PRINT_CSS = '@media print { body.tc-printing-summary * { visibility: hidden; } '
  + 'body.tc-printing-summary [data-print-summary], body.tc-printing-summary [data-print-summary] * { visibility: visible; } '
  + 'body.tc-printing-summary [data-print-summary] { position: absolute; left: 0; top: 0; width: 100%; border: 0; background: #fff; } }';
export function printSummary() {
  const body = document.body;
  body.classList.add('tc-printing-summary');
  const done = () => { body.classList.remove('tc-printing-summary'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}


function JoinCard({ view, offset, onJoin }: { view: VisitView; offset: number; onJoin: () => void }) {
  const now = useNow(offset).getTime();
  const w = joinWindow(view, now);
  if (w === 'not_yet_confirmed' || w === 'after') return null;
  if (w === 'ended') return <p className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm" data-testid="tc-call-was-ended">This consultation has ended.</p>;
  const opens = new Date(new Date(view.starts_at).getTime() - JOIN_OPENS_MIN * 60_000).toISOString();
  return (
    <section className="rounded-xl border-2 border-teal-700 p-3 space-y-2" data-testid="tc-join-card">
      <h2 className="flex items-center gap-2 text-base font-semibold"><Video size={20} className="text-teal-700" aria-hidden="true" /> Join the video consultation</h2>
      {w === 'before'
        ? <p className="text-sm" data-testid="tc-join-later">You can join from {lagosTime(opens)} ({CLINIC_ZONE_LABEL}), 15 minutes before your appointment. Open this page again then.</p>
        : <>
            <p className="text-sm">Use a phone or computer with a camera, in a quiet private place. You will check your camera, then wait until {view.clinician.name} lets you in.</p>
            <button type="button" className={`${btnPrimary} w-full inline-flex items-center justify-center gap-2`} onClick={onJoin} data-testid="tc-join">
              <Video size={18} aria-hidden="true" /> Join now
            </button>
          </>}
    </section>
  );
}

export const VISIT_TITLE = 'Your video consultation';

export function icsFor(v: Pick<VisitView, 'reference' | 'starts_at' | 'ends_at' | 'clinician'>, link: string): string {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Teleconsultation//EN', 'BEGIN:VEVENT',
    `UID:${v.reference}@teleconsult`, `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(v.starts_at)}`, `DTEND:${stamp(v.ends_at)}`,
    // No patient details in the calendar entry: only the reference and the private link.
    `SUMMARY:Video consultation ${v.reference}`,
    `DESCRIPTION:Open your private page 10 minutes before: ${link}`,
    // The patient's own phone reminds them: the practice never messages them automatically.
    'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:Video consultation tomorrow', 'END:VALARM',
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:Video consultation in 15 minutes', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
}

/** Why the time could not be changed, in words for the patient. */
export function rescheduleRefusalText(r: Exclude<RescheduleResult | MoveSlotsResult, VisitView | { ok: true }>): string {
  switch (r.error) {
    case 'slot_taken': return 'That time has just been taken. Please choose another.';
    case 'same_time': return 'That is already your appointment time.';
    case 'cannot_reschedule': return 'This booking can no longer be changed here. Please call the clinic.';
    case 'wrong_pin': case 'pin_required': case 'locked': return 'The PIN was not accepted. Reload the page and enter your PIN again.';
    default: return 'This link no longer opens the booking. Please call the clinic.';
  }
}

/** A refusal of a receipt, in words for the patient. */
export function proofRefusalText(r: Exclude<ProofResult, VisitView>): string {
  switch (r.error) {
    case 'bad_payload': return proofProblemInWords(r.detail);
    case 'too_many': return `You have sent ${r.max} receipts already. Please call the clinic.`;
    case 'already_confirmed': return 'Your payment has already been confirmed. Nothing more to send.';
    case 'closed': return 'This booking is closed, so no receipt can be sent here. Please call the clinic.';
    case 'rate_limited': return 'Too many receipts were sent from this connection. Try again in an hour, or call the clinic.';
    case 'wrong_pin': case 'pin_required': case 'locked': return 'The PIN was not accepted. Reload the page and enter your PIN again.';
    default: return 'This link no longer opens the booking. Please call the clinic.';
  }
}

const hoursText = (minutes: number) => (minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`);

function ProofList({ proofs, reviewMinutes }: { proofs: VisitProof[]; reviewMinutes: number }) {
  if (proofs.length === 0) return null;
  return (
    <ul className="space-y-2" data-testid="tc-proofs">
      {proofs.map(p => (
        <li key={p.id} data-testid="tc-proof" className={`rounded-lg border p-2.5 text-sm ${p.status === 'accepted' ? 'border-emerald-300 bg-emerald-50' : p.status === 'rejected' ? 'border-red-200 bg-red-50' : 'border-gray-200 bg-white'}`}>
          <p className="flex items-center gap-1.5 font-semibold">
            {p.status === 'accepted' ? <CheckCircle2 size={16} className="text-emerald-700" aria-hidden="true" /> : p.status === 'rejected' ? <XCircle size={16} className="text-red-700" aria-hidden="true" /> : <Clock size={16} className="text-gray-500" aria-hidden="true" />}
            {p.status === 'accepted' ? `Accepted: ${nairaAmount(p.decided_amount ?? p.amount)} received` : p.status === 'rejected' ? 'Not accepted' : 'Being checked'}
          </p>
          <p className="text-gray-700">{nairaAmount(p.amount)} paid {lagosDate(`${p.paid_on}T12:00:00Z`)}{p.reference ? ` · ref ${p.reference}` : ''}</p>
          {p.status === 'pending' && <p className="text-gray-600">The clinic checks the account, usually within {hoursText(reviewMinutes)} in working hours.</p>}
          {p.status === 'rejected' && p.decision_note && <p className="text-red-800">Reason: {p.decision_note}</p>}
        </li>
      ))}
    </ul>
  );
}

export default function VisitApp({ api: injected, token: givenToken }: { api?: TeleconsultApi; token?: string }) {
  const api = useMemo(() => injected ?? createTeleconsultApi(envConfig()), [injected]);
  const token = givenToken ?? teleconsultTokenFromPath(window.location.pathname);
  const [pin, setPin] = useState('');
  const [view, setView] = useState<VisitView | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [moving, setMoving] = useState(false);
  const [picked, setPicked] = useState('');
  const [moveError, setMoveError] = useState('');
  const [movedNote, setMovedNote] = useState('');
  const [inCall, setInCall] = useState(false);
  const [summary, setSummary] = useState<Extract<SummaryResult, { summary: string }> | null>(null);
  const [papers, setPapers] = useState<Extract<PapersResult, { ok: true }> | null>(null);
  // The recording question in the call (the server keeps the answer and its wording version).
  const recording = useMemo(() => ({
    ask: async () => { const r = await api.recording(token ?? '', pin, null); return r.ok ? r.recording : null; },
    set: async (allow: boolean, version: string) => {
      const r = await api.recording(token ?? '', pin, allow, version);
      if (!r.ok) throw new Error(r.error);
      return r.recording;
    },
  }), [api, token, pin]);
  const loadMoveSlots = useCallback(async (from: string) => {
    if (!token) return [];
    const r = await api.moveSlots(token, pin, from);
    if (r.ok) return r.slots;
    throw new Error(rescheduleRefusalText(r));
  }, [api, token, pin]);
  const offset = view ? new Date(view.server_now).getTime() - Date.now() : 0;

  const explain = (r: Exclude<VisitResult, VisitView>): string => {
    switch (r.error) {
      case 'wrong_pin': return `That PIN is not right. ${r.attempts_left} ${r.attempts_left === 1 ? 'try' : 'tries'} left before the page locks for 15 minutes.`;
      case 'locked': return `Too many wrong PINs. The page is locked until ${lagosTime(r.locked_until)} (${CLINIC_ZONE_LABEL}).`;
      case 'pin_required': return 'Enter your 4-digit PIN.';
      case 'cannot_cancel': return 'This booking can no longer be cancelled here. Please call the clinic.';
      default: return 'This link does not open a booking. Check that you copied the whole link, or call the clinic.';
    }
  };

  async function open(e?: React.FormEvent) {
    e?.preventDefault();
    if (!token) return;
    if (!/^\d{4}$/.test(pin)) { setMessage('Enter your 4-digit PIN.'); return; }
    setBusy(true); setMessage('');
    try {
      const r = await api.visit(token, pin);
      if (r.ok) setView(r); else { setView(null); setMessage(explain(r)); }
      // The clinician's summary, once released (older servers without it: nothing shown).
      if (r.ok) void api.summary(token, pin).then(s => setSummary(s.ok && s.summary ? s as Extract<SummaryResult, { summary: string }> : null)).catch(() => undefined);
      // Prescriptions and test requests, once released (older servers without them: nothing shown).
      if (r.ok) void api.papers(token, pin).then(p => setPapers(p.ok && p.papers.length ? p : null)).catch(() => undefined);
    } catch (err) {
      setMessage(err instanceof TeleconsultApiError ? err.message : 'The page could not load. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function sendProof(p: ProofPayload): Promise<string | null> {
    if (!token) return 'This link is not complete.';
    setBusy(true);
    try {
      const r = await api.submitProof(token, pin, p);
      if (r.ok) { setView(r); return null; }
      return proofRefusalText(r);
    } catch (err) {
      return err instanceof TeleconsultApiError ? err.message : 'The receipt could not be sent. Try again.';
    } finally {
      setBusy(false);
    }
  }

  async function reschedule() {
    if (!token || !picked) return;
    setBusy(true); setMoveError('');
    try {
      const r = await api.reschedule(token, pin, picked);
      if (r.ok) {
        setView(r); setMoving(false); setPicked('');
        setMovedNote(`Your appointment is now on ${lagosLongDate(r.starts_at)} at ${lagosTime(r.starts_at)} (${CLINIC_ZONE_LABEL}).`);
      } else {
        setMoveError(rescheduleRefusalText(r));
        if (r.error === 'cannot_reschedule') { setMoving(false); void open(); }
        if (r.error === 'slot_taken') setPicked('');
      }
    } catch (err) {
      setMoveError(err instanceof TeleconsultApiError ? err.message : 'The time could not be changed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!token) return;
    setBusy(true); setMessage('');
    try {
      const r = await api.cancel(token, pin);
      if (r.ok) { setView(r); setConfirmCancel(false); } else setMessage(explain(r));
    } catch (err) {
      setMessage(err instanceof TeleconsultApiError ? err.message : 'The booking could not be cancelled. Try again.');
    } finally {
      setBusy(false);
    }
  }

  // Refresh every minute while the page is open and money is awaited.
  useEffect(() => {
    if (!view || !token || inCall) return;
    const t = setInterval(() => { void api.visit(token, pin).then(r => { if (r.ok) setView(r); }).catch(() => undefined); }, 60_000);
    return () => clearInterval(t);
  }, [api, token, pin, view, inCall]);

  if (!token) {
    return <PageShell title={VISIT_TITLE}><p className="text-sm" role="alert">This link is not complete. Check that you copied the whole link, or call the clinic.</p></PageShell>;
  }

  if (!view) {
    return (
      <PageShell title={VISIT_TITLE}>
        <form onSubmit={e => void open(e)} className="space-y-3" data-testid="tc-pin-form">
          <Card title="Enter your PIN">
            <p className="flex items-center gap-2 text-sm text-gray-700"><Lock size={16} aria-hidden="true" /> Enter the 4-digit PIN you chose when you booked.</p>
            <Input label="PIN" value={pin} onChange={v => setPin(v.replace(/\D/g, '').slice(0, 4))} type="password" inputMode="numeric" autoComplete="current-password" maxLength={4} required testId="tc-visit-pin" />
            {message && <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert" data-testid="tc-visit-error">{message}</p>}
            <button type="submit" className={`${btnPrimary} w-full`} disabled={busy} data-testid="tc-visit-open">{busy ? 'Opening…' : 'Open'}</button>
          </Card>
        </form>
      </PageShell>
    );
  }

  if (inCall) {
    return (
      <PageShell title={VISIT_TITLE}>
        {view.practice && <p className="rounded-lg border-2 border-dashed border-purple-400 bg-purple-50 p-3 text-sm font-semibold text-purple-900" role="note" data-testid="tc-visit-practice">Practice booking: not a real appointment. The clinic is testing this page.</p>}
        <p className="text-sm text-gray-700">{lagosLongDate(view.starts_at)} at {lagosTime(view.starts_at)} with {view.clinician.name}</p>
        <Suspense fallback={<p className="text-sm text-gray-600" role="status">Loading…</p>}>
          <PatientCall token={token} pin={pin} clinicianName={view.clinician.name}
            clock={iso => `${lagosTime(iso)} (${CLINIC_ZONE_LABEL})`}
            onClose={() => { setInCall(false); void open(); }} recording={recording}
            waitingExtra={<RunningLateNotice api={api} token={token} pin={pin} enabled intervalMs={15_000}
              doctor={view.clinician.name} clock={iso => `${lagosTime(iso)} (${CLINIC_ZONE_LABEL})`} where="waiting" />} />
        </Suspense>
        <p className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="note">
          <AlertTriangle size={18} className="flex-none" aria-hidden="true" /> A video consultation is not for emergencies. If you become very unwell, call {view.emergency_number} or go to the nearest emergency department.
        </p>
      </PageShell>
    );
  }

  const link = window.location.href.split('#')[0];
  const awaitingMoney = (view.booking_status === 'held' || view.booking_status === 'expired') && view.bank;
  return (
    <PageShell title={VISIT_TITLE}>
      {view.practice && <p className="rounded-lg border-2 border-dashed border-purple-400 bg-purple-50 p-3 text-sm font-semibold text-purple-900" role="note" data-testid="tc-visit-practice">Practice booking: not a real appointment. The clinic is testing this page.</p>}
      {!deviceUsesClinicTime() && <p className="rounded-lg border border-sky-200 bg-sky-50 p-2.5 text-sm">All times are {CLINIC_ZONE_LABEL}.</p>}
      <section className="rounded-xl border border-gray-200 p-3 space-y-1.5" data-testid="tc-visit">
        <p className="text-sm text-gray-600">Reference <strong className="tracking-wider text-gray-900">{view.reference}</strong></p>
        <p className="text-base font-semibold">{lagosLongDate(view.starts_at)} at {lagosTime(view.starts_at)} <span className="text-sm font-normal text-gray-600">({CLINIC_ZONE_LABEL})</span></p>
        <p className="text-sm">{VISIT_KIND_LABEL[view.visit_kind]} with {view.clinician.name}{view.clinician.title ? `, ${view.clinician.title}` : ''}</p>
        {view.clinician.mdcn_number && <p className="text-xs text-gray-600">MDCN registration {view.clinician.mdcn_number}</p>}
        <p className="text-sm">For: {view.patient_name}</p>
        {view.moved_from && <p className="text-xs text-gray-600" data-testid="tc-moved-from">Changed from {lagosLongDate(view.moved_from)} at {lagosTime(view.moved_from)}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold" data-testid="tc-booking-status">{BOOKING_STATUS_LABEL[view.booking_status]}</span>
          <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-semibold" data-testid="tc-payment-status">{PAYMENT_STATUS_LABEL[view.payment_status]}</span>
        </div>
      </section>

      {summary && (
        <section className="rounded-xl border border-teal-300 bg-teal-50 p-3 space-y-2" data-testid="tc-patient-summary" data-print-summary="">
          {/* Printing from this button shows only this section (the rest of the page is hidden on paper). */}
          <style>{SUMMARY_PRINT_CSS}</style>
          <h2 className="flex items-center gap-2 text-base font-semibold"><FileText size={18} aria-hidden="true" /> Your consultation summary</h2>
          <p className="text-xs text-gray-700">From {summary.clinician_name}, {lagosLongDate(summary.released_at)} at {lagosTime(summary.released_at)}. Video consultation {summary.reference || view.reference}.</p>
          <p className="whitespace-pre-wrap break-words text-sm" data-testid="tc-patient-summary-text">{summary.summary}</p>
          <p className="text-xs text-gray-700">If the doctor corrects this summary, the new version replaces it here.</p>
          <button type="button" className={`${btnPlain} print:hidden`} onClick={printSummary} data-testid="tc-patient-summary-print"><Printer size={16} className="inline mr-1" aria-hidden="true" />Print or save as PDF</button>
        </section>
      )}

      {papers && <PatientPapers data={papers} fallbackReference={view.reference} />}

      {/* Feedback after the call (20270122100000): the server decides whether it is due. */}
      {token && view.booking_status === 'completed' && !view.practice && <FeedbackCard api={api} token={token} pin={pin} />}

      {view.booking_status === 'held' && view.bank && view.payment_status !== 'proof_submitted' && (
        <BankCard amount={view.balance && view.balance > 0 ? view.balance : view.amount} bank={view.bank} reference={view.reference} holdUntil={view.hold_expires_at} offsetMs={offset} />
      )}
      {view.payment_status === 'underpaid' && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="status" data-testid="tc-underpaid">
          We received {nairaAmount(view.amount_received ?? 0)} of {nairaAmount(view.amount)}. Please pay the remaining {nairaAmount(view.balance ?? 0)} and send its receipt.
        </p>
      )}
      {view.payment_status === 'proof_submitted' && view.booking_status === 'held' && (
        <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm" role="status" data-testid="tc-checking">
          Thank you. Your receipt is being checked against our account, usually within {hoursText(view.review_target_minutes ?? 120)} in working hours. Your time stays held while we check. Your appointment is confirmed only when we have seen the money.
        </p>
      )}

      {view.booking_status === 'expired' && awaitingMoney && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="status" data-testid="tc-expired">
          {view.payment_status === 'proof_submitted'
            ? 'Your receipt arrived after the time to pay had ended. The clinic will confirm your appointment if the time is still free; if not, they will call you to agree a new time or refund you. Your money is not lost.'
            : `The time to pay for this booking has ended, so the time may now be given to someone else. If you have already paid, send the receipt below: the clinic will confirm the appointment if the time is still free, or refund you. Your money is not lost. Otherwise you can book again.`}
        </p>
      )}

      {view.can_upload === undefined && view.booking_status === 'held' && view.bank && (
        <p className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm" data-testid="tc-receipt-soon">After paying, keep your bank receipt or a screenshot of the transfer. You will send it to the clinic from this page.</p>
      )}

      {(view.can_upload || (view.proofs?.length ?? 0) > 0) && (
        <section className="rounded-xl border border-gray-200 p-3 space-y-3" data-testid="tc-payment">
          <h2 className="text-base font-semibold">Your payment receipts</h2>
          <ProofList proofs={view.proofs ?? []} reviewMinutes={view.review_target_minutes ?? 120} />
          {view.can_upload && (
            <>
              <p className="text-sm text-gray-700">After paying by transfer, send a picture or screenshot of the bank receipt here. Do not send it by any other way, and never pay a staff member directly.</p>
              <PaymentProofForm amount={view.balance && view.balance > 0 ? view.balance : view.amount} payerName={view.patient_name} busy={busy} onSend={sendProof} testId="tc-proof-form" />
            </>
          )}
        </section>
      )}

      {view.payment_status === 'waived' && <p className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm" data-testid="tc-waived">There is no fee to pay for this consultation.</p>}

      {view.receipt && (
        <section className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 space-y-2" data-testid="tc-paid">
          <p className="flex items-center gap-1.5 font-semibold text-emerald-900"><CheckCircle2 size={18} aria-hidden="true" /> {nairaAmount(view.receipt.amount)} received. Thank you.</p>
          {view.practice ? <p className="text-sm text-purple-900" data-testid="tc-practice-no-receipt">Practice booking: no receipt is made.</p> : <ReceiptDownload testId="tc-receipt-download" make={() => ackFromTeleconsultFacts({
            reference: view.reference, patientName: view.patient_name, practiceName: view.hospital_name,
            amount: view.receipt!.amount, payerName: view.receipt!.payer_name, paidOn: view.receipt!.paid_on,
            transferReference: view.receipt!.reference, confirmedAt: view.receipt!.confirmed_at, confirmedBy: view.receipt!.confirmed_by,
            clinicianName: view.clinician.name, startsAt: view.starts_at,
          }, new Date())} />}
        </section>
      )}

      {view.payment_status === 'refund_due' && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="status" data-testid="tc-refund-due">
          A refund of {nairaAmount(view.amount_received ?? view.amount)} is due to you. The clinic will transfer it back to the account it came from. Call the clinic if you need it sent elsewhere.
        </p>
      )}
      {view.payment_status === 'refunded' && (
        <p className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm" data-testid="tc-refunded">
          Your payment was refunded{view.refunded_at ? ` on ${lagosDate(view.refunded_at)}` : ''}.
        </p>
      )}

      {/* "The doctor is running late" (20270123100000): only while the booking is confirmed. */}
      {token && <RunningLateNotice api={api} token={token} pin={pin} enabled={view.booking_status === 'confirmed'} intervalMs={30_000}
        doctor={view.clinician.name} clock={iso => `${lagosTime(iso)} (${CLINIC_ZONE_LABEL})`} where="page" />}
      <JoinCard view={view} offset={offset} onJoin={() => setInCall(true)} />

      {/* Photos before the visit (20270128100000): confirmed, paid and not ended; the server decides again. */}
      {token && showsPatientPhotos(view) && <PatientPhotosCard api={api} token={token} pin={pin} emergencyNumber={view.emergency_number} />}

      {view.booking_status === 'confirmed' && (
        <a className={`${btnPlain} inline-flex items-center justify-center gap-2 w-full`} data-testid="tc-ics"
          href={`data:text/calendar;charset=utf-8,${encodeURIComponent(icsFor(view, link))}`} download={`${view.reference}.ics`}>
          <CalendarPlus size={18} aria-hidden="true" /> Add to my calendar
        </a>
      )}

      {movedNote && <p className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm" role="status" data-testid="tc-moved">{movedNote} Anything you have paid stays with this booking.</p>}

      {view.can_reschedule && !moving && (
        <button type="button" className={`${btnPlain} inline-flex items-center justify-center gap-2 w-full`} onClick={() => { setMoving(true); setMovedNote(''); setMoveError(''); }} data-testid="tc-reschedule">
          <CalendarClock size={18} aria-hidden="true" /> Change the time
        </button>
      )}
      {moving && (
        <section className="space-y-2" data-testid="tc-reschedule-panel">
          <p className="text-sm text-gray-700">
            Choose a new time with {view.clinician.name}. {view.reschedules_left === 1 ? 'This is the last change you can make here.' : `You can change the time ${view.reschedules_left} more times here.`} Anything you have paid stays with the booking.
          </p>
          <SlotPicker load={loadMoveSlots} today={lagosDay(new Date(Date.now() + offset))} maxDays={62} value={picked} onChange={setPicked} title="Choose the new time" testId="tc-move-slots" />
          {moveError && <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert" data-testid="tc-move-error">{moveError}</p>}
          {picked && <p className="text-sm font-semibold" data-testid="tc-move-question">Move your appointment to {lagosLongDate(picked)} at {lagosTime(picked)}?</p>}
          <div className="flex gap-2">
            <button type="button" className={btnPlain} onClick={() => { setMoving(false); setPicked(''); setMoveError(''); }} disabled={busy}>Keep my time</button>
            <button type="button" className={`${btnPrimary} flex-1`} onClick={() => void reschedule()} disabled={busy || !picked} data-testid="tc-reschedule-yes">{busy ? 'Changing…' : 'Change to this time'}</button>
          </div>
        </section>
      )}

      {view.booking_status === 'cancelled' && <p className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm" data-testid="tc-cancelled">This booking is cancelled.</p>}

      {message && <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">{message}</p>}

      {view.can_cancel && !confirmCancel && (
        <button type="button" className={`${btnPlain} w-full`} onClick={() => setConfirmCancel(true)} data-testid="tc-cancel">Cancel this booking</button>
      )}
      {view.can_cancel && confirmCancel && (
        <div className="rounded-xl border border-red-300 p-3 space-y-2">
          <p className="text-sm" data-testid="tc-cancel-question">{view.cancel_refunds
            ? `Cancel this booking? The time will be given to someone else, and your payment of ${nairaAmount(view.amount_received ?? view.amount)} will be refunded by bank transfer.`
            : 'Cancel this booking? The time will be given to someone else.'}</p>
          <div className="flex gap-2">
            <button type="button" className={btnPlain} onClick={() => setConfirmCancel(false)} disabled={busy}>Keep it</button>
            <button type="button" className="min-h-[48px] px-4 rounded-xl bg-red-700 text-white font-semibold flex-1 disabled:opacity-50" onClick={() => void cancel()} disabled={busy} data-testid="tc-cancel-yes">Yes, cancel</button>
          </div>
        </div>
      )}

      <button type="button" className={`${btnPlain} inline-flex items-center justify-center gap-2 w-full`} onClick={() => void open()} disabled={busy}>
        <RefreshCw size={16} aria-hidden="true" /> Check for updates
      </button>

      <p className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="note">
        <AlertTriangle size={18} className="flex-none" aria-hidden="true" /> A video consultation is not for emergencies. If you become very unwell, call {view.emergency_number} or go to the nearest emergency department.
      </p>
      {showsChangeRules(view.booking_status) && <p className="text-xs text-gray-500" data-testid="tc-rules">
        Fee {nairaAmount(view.amount)}. You can cancel here up to {view.free_change_hours ?? 12} hours before the appointment; a paid fee is then refunded.
        {view.can_reschedule === undefined
          ? ' To change the time, call the clinic.'
          : ` You can change the time here up to ${view.free_change_hours ?? 12} hours before${typeof view.reschedules_left === 'number' ? ` (${view.reschedules_left} ${view.reschedules_left === 1 ? 'change' : 'changes'} left)` : ''}. After that, call the clinic.`}
      </p>}
    </PageShell>
  );
}
