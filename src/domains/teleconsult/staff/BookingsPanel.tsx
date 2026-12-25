/**
 * The bookings: waiting for payment, upcoming, and past. Each booking can be
 * matched to a patient record (staff choose; suggestions only) and cancelled
 * with a reason. WhatsApp messages are prepared for staff to send by hand.
 * Change the time (same clinician, with a reason; staff are not limited by
 * the patient's changes). Payments role: waive the fee, see the receipts, the acknowledgement of
 * payment. A paid booking matched to a patient gets its invoice (invoice.ts).
 * Practice bookings (staff training, 20270117100000) are hidden unless "Show
 * practice bookings" is on, carry a PRACTICE label, and never touch a
 * patient record, an invoice or a receipt.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { BadgePercent, CalendarClock, Camera, ClipboardCheck, Copy, FileText, GraduationCap, KeyRound, MessageCircle, Receipt, RefreshCw, UserCheck, Video, X } from 'lucide-react';
import { db } from '../../../database/db';
import { useAuth } from '../../../contexts/AuthContext';
import AckButtons from '../../home-care/components/AckButtons';
import { ackFromTeleconsultFacts, teleconsultAckProblem } from '../receipt';
import { ensureTeleconsultInvoice } from './invoice';
import { PatientSelector } from '../../../components/patient';
import { canTeleconsult } from '../permissions';
import { suggestPatients } from '../matching';
import { cancelledMessage, confirmedMessage, heldMessage, newLinkMessage, rescheduledMessage, waLink } from '../content/messages';
import { teleconsultVisitLink } from '../route';
import { SlotPicker } from '../public/ui';
import { canStartCall } from '../video/joinRules';
import SummaryHistory from '../notes/SummaryHistory';
import RunningLateControls from './RunningLateControls';
import PaperHistory from '../notes/PaperHistory';
import BookingPhotos from './BookingPhotos';
import { CLINIC_ZONE_LABEL, countdown, lagosDate, lagosDay, lagosLongDate, lagosTime, nairaAmount } from '../timezone';
import { BOOKING_STATUS_LABEL, PAYMENT_STATUS_LABEL, VISIT_KIND_LABEL, isActiveBooking, shownBookingStatus, type TeleconsultBooking, type TeleconsultClinician, type TeleconsultProof } from '../types';
import { cancelBooking, clinicalRefusal, createPractice, linkPatient, listBookings, listClinicians, listEvents, listPhotoCounts, listProofs, practiceRefusal, reissueLink, resetPin, revokeLink, setOutcome, staffMoveSlots, staffReschedule, waiveFee, type BookingPhotoCount, type OutcomeKind, type PracticeResult, type TeleconsultEvent } from '../teleconsultService';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';
const btnPrimary = 'min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50';

export default function BookingsPanel({ hospitalId, role, focusId, practice = false }: { hospitalId: string; role: string; focusId?: string | null; practice?: boolean }) {
  const [rows, setRows] = useState<TeleconsultBooking[] | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => new Date());
  const { user } = useAuth();
  const writesInvoices = canTeleconsult(role, 'payments') || canTeleconsult(role, 'book');
  const userId = user?.id;
  const [showPractice, setShowPractice] = useState(practice);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [photoCounts, setPhotoCounts] = useState<Map<string, BookingPhotoCount>>(() => new Map());
  const load = useCallback(async () => {
    setError('');
    try {
      const from = new Date(Date.now() - 30 * 864e5).toISOString();
      const to = new Date(Date.now() + 120 * 864e5).toISOString();
      const list = await listBookings({ hospitalId, fromIso: from, toIso: to, includePractice: showPractice });
      setRows(list);
      // Photos the patients sent (20270128100000). No badges if the server has not got that file yet.
      listPhotoCounts(hospitalId, list.map(b => b.id)).then(setPhotoCounts, () => setPhotoCounts(new Map()));
      // Paid and matched: make sure the invoice exists (once, under the server's id).
      if (writesInvoices && userId) for (const b of list) await ensureTeleconsultInvoice(b, userId).catch(() => false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [hospitalId, writesInvoices, userId, showPractice]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => { const t = setInterval(() => void load(), 60_000); return () => clearInterval(t); }, [load]);

  const groups = useMemo(() => {
    const list = rows ?? [];
    const held = list.filter(b => b.booking_status === 'held' && isActiveBooking(b, now));
    const upcoming = list.filter(b => b.booking_status === 'confirmed' && new Date(b.ends_at) >= now);
    const rest = list.filter(b => !held.includes(b) && !upcoming.includes(b)).sort((a, b) => b.starts_at.localeCompare(a.starts_at));
    return { held, upcoming, rest };
  }, [rows, now]);

  if (error) return <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert" data-testid="tc-staff-error">{error}</p>;
  if (!rows) return <p className="text-sm text-gray-600" role="status">Loading…</p>;

  return (
    <div className="space-y-4" data-testid="tc-bookings">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <label className="mr-auto flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={showPractice} onChange={e => setShowPractice(e.target.checked)} data-testid="tc-show-practice" /> Show practice bookings
        </label>
        {canTeleconsult(role, 'book') && <button type="button" className={btn} aria-expanded={practiceOpen} onClick={() => setPracticeOpen(o => !o)} data-testid="tc-practice-open"><GraduationCap size={16} aria-hidden="true" /> Practice booking</button>}
        <button type="button" className={btn} onClick={() => void load()}><RefreshCw size={16} aria-hidden="true" /> Refresh</button>
      </div>
      {practiceOpen && <PracticeBooking hospitalId={hospitalId} onMade={() => setShowPractice(true)} onClose={async () => { setPracticeOpen(false); await load(); }} />}
      <Group title="Waiting for payment" empty="No holds waiting for payment." list={groups.held} now={now} role={role} onChanged={load} focusId={focusId} photoCounts={photoCounts} testId="tc-group-held" />
      <Group title="Confirmed, coming up" empty="No confirmed video consultations coming up." list={groups.upcoming} now={now} role={role} onChanged={load} focusId={focusId} photoCounts={photoCounts} testId="tc-group-upcoming" />
      <Group title="Past, expired and cancelled (last 30 days)" empty="Nothing here." list={groups.rest} now={now} role={role} onChanged={load} focusId={focusId} photoCounts={photoCounts} collapsed testId="tc-group-rest" />
      <p className="text-xs text-gray-500">Times are {CLINIC_ZONE_LABEL}.</p>
    </div>
  );
}

function Group({ title, empty, list, now, role, onChanged, focusId, collapsed, testId, photoCounts }: {
  title: string; empty: string; list: TeleconsultBooking[]; now: Date; role: string; onChanged: () => Promise<void>; focusId?: string | null; collapsed?: boolean; testId: string;
  photoCounts?: Map<string, BookingPhotoCount>;
}) {
  const body = list.length === 0 ? <p className="text-sm text-gray-600">{empty}</p>
    : <ul className="space-y-2">{list.map(b => <li key={b.id}><BookingCard b={b} now={now} role={role} onChanged={onChanged} open={focusId === b.id} photos={photoCounts?.get(b.id)} /></li>)}</ul>;
  if (collapsed) {
    return (
      <details className="rounded-xl border border-gray-200 p-3" data-testid={testId} open={!!focusId && list.some(b => b.id === focusId)}>
        <summary className="cursor-pointer text-base font-semibold">{title} ({list.length})</summary>
        <div className="mt-2">{body}</div>
      </details>
    );
  }
  return (
    <section className="space-y-2" data-testid={testId}>
      <h2 className="text-base font-semibold">{title} ({list.length})</h2>
      {body}
    </section>
  );
}

const CALL_LABEL: Record<string, string> = { patient_waiting: 'Patient in the waiting room', in_progress: 'Call in progress', ended: 'Consultation ended' };

function BookingCard({ b, now, role, onChanged, open, photos }: { b: TeleconsultBooking; now: Date; role: string; onChanged: () => Promise<void>; open?: boolean; photos?: BookingPhotoCount }) {
  const { user } = useAuth();
  const startCall = canStartCall(b, user?.id, now);
  const [panel, setPanel] = useState<'' | 'match' | 'cancel' | 'trail' | 'waive' | 'receipts' | 'move' | 'outcome' | 'link' | 'late' | 'photos'>(open ? 'match' : '');
  const isClinician = !!user?.id && b.clinician_id === user.id;
  // No-show / technical failure: the clinician or a hospital admin, from 15 minutes before the start.
  const canOutcome = b.booking_status === 'confirmed' && (isClinician || canTeleconsult(role, 'manage'))
    && now.getTime() >= new Date(b.starts_at).getTime() - 15 * 60_000;
  const noteToSign = isClinician && b.call_status === 'ended' && !b.signed_at;
  // Running late (20270123100000): the doctor, or staff who may book, before the call starts.
  const canLate = b.booking_status === 'confirmed' && (b.call_status === 'not_started' || b.call_status === 'patient_waiting')
    && (isClinician || canTeleconsult(role, 'book'));
  const hospital = useLiveQuery(() => db.hospitals.get(b.hospital_id), [b.hospital_id]);
  const received = Number(b.amount_received ?? 0);
  const balance = Math.max(Number(b.fee_quoted) - received, 0);
  const paid = !teleconsultAckProblem({ paymentStatus: b.payment_status, amount: received });
  const canMove = canTeleconsult(role, 'book') && isActiveBooking(b, now) && b.call_status === 'not_started'
    && new Date(b.starts_at) > now && !['refund_due', 'refunded'].includes(b.payment_status);
  const canWaive = canTeleconsult(role, 'payments') && b.booking_status === 'held' && ['unpaid', 'rejected', 'underpaid'].includes(b.payment_status);
  const status = shownBookingStatus(b, now);
  const holdLeft = new Date(b.hold_expires_at).getTime() - now.getTime();
  const canAct = canTeleconsult(role, 'book') || canTeleconsult(role, 'payments');
  const active = b.booking_status === 'held' || b.booking_status === 'confirmed';
  const facts = { patientName: b.patient_name, reference: b.reference, clinicianName: b.clinician_name, startsAt: b.starts_at };
  const msg = b.booking_status === 'confirmed' ? confirmedMessage(facts, b.payment_status === 'waived') : heldMessage({ ...facts, amount: balance || Number(b.fee_quoted) });
  const practice = !!b.is_rehearsal;
  // A practice booking has a made-up phone: no WhatsApp message.
  const wa = practice ? null : waLink(b.phone, msg);
  return (
    <article className={`rounded-xl border p-3 space-y-2 ${open ? 'border-teal-600 ring-2 ring-teal-200' : practice ? 'border-dashed border-purple-400 bg-purple-50/40' : 'border-gray-200'}`} data-testid="tc-booking" data-practice={practice ? 'true' : undefined}>
      <div className="flex flex-wrap items-start gap-2">
        <Video size={18} className="mt-0.5 text-teal-700" aria-hidden="true" />
        <div className="flex-1 min-w-[12rem]">
          <p className="font-semibold">{b.patient_name} <span className="text-sm font-normal text-gray-600">· {b.reference}</span></p>
          <p className="text-sm text-gray-800">{lagosDate(b.starts_at)}, {lagosTime(b.starts_at)} · {b.clinician_name} · {VISIT_KIND_LABEL[b.visit_kind]} · {nairaAmount(b.fee_quoted)}</p>
          <p className="text-sm text-gray-600">{b.phone}{b.guardian_name ? ` · Guardian: ${b.guardian_name} (${b.guardian_relationship}), ${b.guardian_phone}` : ''}</p>
          <p className="text-sm text-gray-700">Reason: {b.reason}</p>
        </div>
        <div className="flex flex-wrap gap-1">
          {practice && <span className="rounded-full bg-purple-700 px-2 py-0.5 text-xs font-bold tracking-wide text-white" data-testid="tc-practice-badge">PRACTICE</span>}
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold" data-testid="tc-staff-booking-status">{BOOKING_STATUS_LABEL[status]}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${b.payment_status === 'confirmed' || b.payment_status === 'waived' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{PAYMENT_STATUS_LABEL[b.payment_status]}</span>
          {practice ? null : b.patient_id ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-900">Patient matched</span>
            : <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-700">Not matched</span>}
          {CALL_LABEL[b.call_status] && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${b.call_status === 'ended' ? 'bg-gray-100 text-gray-700' : 'bg-teal-100 text-teal-900'}`} data-testid="tc-staff-call-status">{CALL_LABEL[b.call_status]}{b.call_status === 'ended' && b.call_mode && b.call_mode !== 'video' ? ` (${b.call_mode === 'phone' ? 'by phone' : 'sound only'})` : ''}</span>}
        </div>
      </div>
      {practice && <p className="text-sm text-purple-900" data-testid="tc-practice-note">Practice booking for staff training, not a real patient. It is never put in a patient record, the accounts or the diary, and it is deleted automatically 7 days after its time.</p>}
      {b.booking_status === 'held' && ['unpaid', 'rejected', 'underpaid'].includes(b.payment_status) && holdLeft > 0 && (
        <p className="text-sm text-amber-900">Hold ends in {countdown(holdLeft)}.</p>
      )}
      {(received > 0 || b.payment_status === 'underpaid') && (
        <p className="text-sm text-gray-800" data-testid="tc-staff-received">Received {nairaAmount(received)}{balance > 0 && !['refund_due', 'refunded'].includes(b.payment_status) ? ` · still to pay ${nairaAmount(balance)}` : ''}{b.payment_confirmed_by_name ? ` · confirmed by ${b.payment_confirmed_by_name}` : ''}</p>
      )}
      {b.payment_status === 'waived' && b.waive_reason && <p className="text-sm text-gray-700">Fee waived: {b.waive_reason}{b.payment_confirmed_by_name ? ` (${b.payment_confirmed_by_name})` : ''}</p>}
      {b.payment_status === 'refunded' && b.refund_note && <p className="text-sm text-gray-700">Refunded: {b.refund_note}{b.refunded_by_name ? ` (${b.refunded_by_name})` : ''}</p>}
      {paid && !practice && b.invoice_id && !b.patient_id && <p className="text-sm text-gray-700" data-testid="tc-invoice-waiting">The invoice is made when the booking is matched to a patient record.</p>}
      {b.cancel_reason && <p className="text-sm text-gray-700">Cancelled: {b.cancel_reason}</p>}
      {b.signed_at && (
        <p className="text-sm text-emerald-800" data-testid="tc-staff-note-signed"><FileText size={14} className="inline mr-1" aria-hidden="true" />Note signed{b.signed_by_name ? ` by ${b.signed_by_name}` : ''}, {lagosDate(b.signed_at)} {lagosTime(b.signed_at)}{b.summary_released_at ? ' · summary released to the patient' : ' · summary not released yet'}{b.recording_consent ? ' · recorded for the note (patient agreed)' : ''}</p>
      )}
      {b.summary_released_at && (isClinician || canTeleconsult(role, 'manage')) && <SummaryHistory bookingId={b.id} refreshKey={b.summary_released_at} />}
      {b.signed_at && (isClinician || canTeleconsult(role, 'manage')) && <PaperHistory bookingId={b.id} />}
      {b.call_status === 'ended' && !b.signed_at && <p className="text-sm text-amber-900" data-testid="tc-staff-note-unsigned">The consultation note is not signed yet.</p>}
      {b.outcome_note && <p className="text-sm text-gray-700">Outcome note: {b.outcome_note}{b.outcome_by_name ? ` (${b.outcome_by_name})` : ''}</p>}
      {b.moved_from && (
        <p className="text-sm text-gray-700" data-testid="tc-staff-moved">
          Moved from {lagosDate(b.moved_from)}, {lagosTime(b.moved_from)}
          {` · changed by the patient ${b.reschedule_count ?? 0} ${b.reschedule_count === 1 ? 'time' : 'times'}, by staff ${b.staff_reschedule_count ?? 0}`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {startCall && <Link to={`/teleconsultations/call/${b.id}`} className="min-h-[44px] px-3 rounded-lg bg-teal-700 text-white text-sm font-semibold inline-flex items-center gap-1.5" data-testid="tc-start-call"><Video size={16} aria-hidden="true" /> {b.call_status === 'in_progress' ? 'Back to the call' : 'Start the video call'}</Link>}
        {noteToSign && <Link to={`/teleconsultations/call/${b.id}`} className="min-h-[44px] px-3 rounded-lg bg-teal-700 text-white text-sm font-semibold inline-flex items-center gap-1.5" data-testid="tc-open-note"><FileText size={16} aria-hidden="true" /> Finish and sign the note</Link>}
        {b.patient_id && <Link to={`/patients/${b.patient_id}`} className={btn}>Open patient</Link>}
        {canTeleconsult(role, 'book') && active && !practice && <button type="button" className={btn} onClick={() => setPanel(panel === 'match' ? '' : 'match')} data-testid="tc-match"><UserCheck size={16} aria-hidden="true" /> {b.patient_id ? 'Change patient' : 'Match patient'}</button>}
        {wa && active && <a className={btn} href={wa} target="_blank" rel="noopener noreferrer" data-testid="tc-wa"><MessageCircle size={16} aria-hidden="true" /> Prepare WhatsApp message (you send it)</a>}
        {canMove && <button type="button" className={btn} onClick={() => setPanel(panel === 'move' ? '' : 'move')} data-testid="tc-staff-move"><CalendarClock size={16} aria-hidden="true" /> Change time</button>}
        {canAct && active && <button type="button" className={btn} onClick={() => setPanel(panel === 'cancel' ? '' : 'cancel')} data-testid="tc-staff-cancel"><X size={16} aria-hidden="true" /> Cancel</button>}
        {canWaive && <button type="button" className={btn} onClick={() => setPanel(panel === 'waive' ? '' : 'waive')} data-testid="tc-waive"><BadgePercent size={16} aria-hidden="true" /> Waive the fee</button>}
        {(canTeleconsult(role, 'payments') || received > 0) && <button type="button" className={btn} onClick={() => setPanel(panel === 'receipts' ? '' : 'receipts')} data-testid="tc-receipts"><Receipt size={16} aria-hidden="true" /> Receipts sent</button>}
        {canAct && <button type="button" className={btn} onClick={() => setPanel(panel === 'link' ? '' : 'link')} data-testid="tc-link"><KeyRound size={16} aria-hidden="true" /> Patient's link and PIN</button>}
        {canLate && <button type="button" className={btn} aria-expanded={panel === 'late'} onClick={() => setPanel(panel === 'late' ? '' : 'late')} data-testid="tc-late-open"><CalendarClock size={16} aria-hidden="true" /> Running late?</button>}
        {canOutcome && <button type="button" className={btn} onClick={() => setPanel(panel === 'outcome' ? '' : 'outcome')} data-testid="tc-outcome"><ClipboardCheck size={16} aria-hidden="true" /> Did not happen?</button>}
        {photos && photos.count > 0 && (
          <button type="button" className={`${btn} border-teal-600 text-teal-900`} aria-expanded={panel === 'photos'} onClick={() => setPanel(panel === 'photos' ? '' : 'photos')} data-testid="tc-photos-badge">
            <Camera size={16} aria-hidden="true" /> Photos from the patient
            <span className="rounded-full bg-teal-700 px-2 py-0.5 text-xs font-bold text-white" data-testid="tc-photos-badge-count">{photos.count}</span>
          </button>
        )}
        <button type="button" className={btn} onClick={() => setPanel(panel === 'trail' ? '' : 'trail')}>History</button>
      </div>
      {photos && photos.not_filed > 0 && !b.patient_id && !practice && (
        <p className="text-sm text-amber-900" data-testid="tc-photos-unfiled">The patient sent {photos.not_filed} {photos.not_filed === 1 ? 'photo' : 'photos'}. Match the patient to put {photos.not_filed === 1 ? 'it' : 'them'} in their record.</p>
      )}
      {paid && !practice && (
        <AckButtons testId="tc-ack" make={() => ackFromTeleconsultFacts({
          reference: b.reference, patientName: b.patient_name, hospitalNumber: b.hospital_number, practiceName: hospital?.name,
          amount: received, confirmedAt: b.payment_confirmed_at, confirmedBy: b.payment_confirmed_by_name,
          clinicianName: b.clinician_name, startsAt: b.starts_at,
        }, new Date())} />
      )}
      {panel === 'match' && !practice && <MatchPatient b={b} onDone={async () => { setPanel(''); await onChanged(); }} />}
      {panel === 'cancel' && <CancelBooking b={b} onDone={async () => { setPanel(''); await onChanged(); }} />}
      {panel === 'trail' && <Trail bookingId={b.id} />}
      {panel === 'photos' && <BookingPhotos bookingId={b.id} />}
      {panel === 'move' && <MoveBooking b={b} onDone={async () => { setPanel(''); await onChanged(); }} />}
      {panel === 'waive' && <WaiveFee b={b} onDone={async () => { setPanel(''); await onChanged(); }} />}
      {panel === 'receipts' && <Receipts bookingId={b.id} />}
      {panel === 'link' && <LinkAndPin b={b} onChanged={onChanged} />}
      {panel === 'late' && canLate && <RunningLateControls bookingId={b.id} hospitalId={b.hospital_id} />}
      {panel === 'outcome' && <RecordOutcome b={b} manager={canTeleconsult(role, 'manage')} onDone={async () => { setPanel(''); await onChanged(); }} />}
    </article>
  );
}

/**
 * A practice booking: staff walk the whole patient path on a phone (pay, the
 * waiting room, the call) and the clinician writes and signs a note, with a
 * made-up patient. Its time can be any minute; it never takes a real time.
 */
function PracticeBooking({ hospitalId, onMade, onClose }: { hospitalId: string; onMade: () => void; onClose: () => Promise<void> }) {
  const { user } = useAuth();
  const [clinicians, setClinicians] = useState<TeleconsultClinician[] | null>(null);
  const [clinicianId, setClinicianId] = useState('');
  const [minutes, setMinutes] = useState('5');
  const [name, setName] = useState('Practice Patient');
  const [phone, setPhone] = useState('08000000000');
  const [kind, setKind] = useState<'new' | 'follow_up'>('new');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Extract<PracticeResult, { ok: true }> | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    listClinicians(hospitalId).then(list => {
      const active = list.filter(c => c.active);
      setClinicians(active);
      setClinicianId(cur => cur || (active.find(c => c.user_id === user?.id) ?? active[0])?.user_id || '');
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [hospitalId, user?.id]);
  const n = Number(minutes);
  const minutesOk = Number.isInteger(n) && n >= 1 && n <= 240;
  async function go() {
    setBusy(true);
    setError('');
    try {
      const r = await createPractice({ hospitalId, clinicianId, inMinutes: n, patientName: name, phone, visitKind: kind });
      if (!r.ok) { setError(practiceRefusal(r)); return; }
      setMade(r);
      onMade();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  if (made) {
    const link = teleconsultVisitLink(window.location.origin, made.token);
    return (
      <section className="rounded-xl border-2 border-dashed border-purple-400 bg-purple-50 p-3 space-y-2" data-testid="tc-practice-done" aria-labelledby="tc-practice-done-title">
        <h2 id="tc-practice-done-title" className="text-base font-semibold">Practice booking {made.reference}: {lagosTime(made.starts_at)} today</h2>
        <p className="text-sm">On the phone you are testing with, open this link and enter the PIN. Both are shown only now.</p>
        <p className="break-all rounded bg-white p-2 font-mono text-xs" data-testid="tc-practice-link">{link}</p>
        <p className="text-sm" data-testid="tc-practice-pin">PIN: <strong className="font-mono text-lg tracking-widest">{made.pin}</strong></p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => { void navigator.clipboard?.writeText(link).then(() => toast.success('Link copied.'), () => toast.error('Could not copy: select the link and copy it.')); }} data-testid="tc-practice-copy"><Copy size={16} aria-hidden="true" /> Copy the link</button>
          <a className={btn} href={link} target="_blank" rel="noopener noreferrer" data-testid="tc-practice-visit">Open the patient's page (new tab)</a>
        </div>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>On the patient's page, send any picture as the receipt (amount {nairaAmount(made.amount)}).</li>
          <li>Someone who checks payments confirms it under Payments (it is marked PRACTICE).</li>
          <li>From a few minutes before {lagosTime(made.starts_at)}, the patient enters the waiting room and the doctor starts the call from this list.</li>
          <li>After the call the doctor writes and signs the note. It is not put in any patient record.</li>
        </ol>
        <p className="text-xs text-gray-700">Practice bookings never take a real time, never reach a patient record, the accounts or the diary, and are deleted automatically 7 days after their time.</p>
        <button type="button" className={btnPrimary} onClick={() => void onClose()} data-testid="tc-practice-close">Done</button>
      </section>
    );
  }
  const field = 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base';
  return (
    <section className="rounded-xl border-2 border-dashed border-purple-400 bg-purple-50 p-3 space-y-3" data-testid="tc-practice-form" aria-labelledby="tc-practice-title">
      <h2 id="tc-practice-title" className="text-base font-semibold">Practice booking (staff training)</h2>
      <p className="text-sm">A made-up patient, for trying the whole booking, payment, call and note on a real phone before patients do. It never takes a real time and is deleted after 7 days.</p>
      {error && <p className="rounded-lg border border-red-300 bg-red-50 p-2 text-sm text-red-900" role="alert" data-testid="tc-practice-error">{error}</p>}
      {clinicians && clinicians.length === 0 && <p className="text-sm text-amber-900">Add a doctor who takes video consultations under Settings first.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium">Doctor
          <select className={field} value={clinicianId} onChange={e => setClinicianId(e.target.value)} disabled={!clinicians} data-testid="tc-practice-clinician">
            {(clinicians ?? []).map(c => <option key={c.user_id} value={c.user_id}>{c.display_name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">Starts in (minutes)
          <input className={field} type="number" inputMode="numeric" min={1} max={240} value={minutes} onChange={e => setMinutes(e.target.value)} aria-invalid={!minutesOk} data-testid="tc-practice-minutes" />
        </label>
        <label className="block text-sm font-medium">Patient name (made up)
          <input className={field} value={name} maxLength={120} onChange={e => setName(e.target.value)} data-testid="tc-practice-name" />
        </label>
        <label className="block text-sm font-medium">Phone (made up; nothing is sent to it)
          <input className={field} value={phone} inputMode="tel" maxLength={20} onChange={e => setPhone(e.target.value)} data-testid="tc-practice-phone" />
        </label>
        <label className="block text-sm font-medium">Visit
          <select className={field} value={kind} onChange={e => setKind(e.target.value === 'follow_up' ? 'follow_up' : 'new')} data-testid="tc-practice-kind">
            <option value="new">{VISIT_KIND_LABEL.new}</option>
            <option value="follow_up">{VISIT_KIND_LABEL.follow_up}</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={busy || !clinicianId || !minutesOk || name.trim().length < 2} onClick={() => void go()} data-testid="tc-practice-create">Make the practice booking</button>
        <button type="button" className={btn} onClick={() => void onClose()}>Cancel</button>
      </div>
    </section>
  );
}

function MatchPatient({ b, onDone }: { b: TeleconsultBooking; onDone: () => Promise<void> }) {
  const patients = useLiveQuery(() => db.patients.toArray(), []) ?? [];
  const suggestions = useMemo(() => suggestPatients(b, patients), [b, patients]);
  const [picked, setPicked] = useState<string | undefined>(b.patient_id ?? undefined);
  const [busy, setBusy] = useState(false);
  async function link(id: string) {
    setBusy(true);
    try {
      await linkPatient(b.id, id);
      toast.success('Booking matched to the patient record.');
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-2" data-testid="tc-match-panel">
      <p className="text-sm">Suggestions from the patient register (phone, date of birth {b.date_of_birth}, name). Check before matching: nothing is matched automatically.</p>
      {suggestions.length === 0 && <p className="text-sm text-gray-700">No likely match on this device.</p>}
      <ul className="space-y-1">
        {suggestions.map(s => (
          <li key={s.patient.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-2">
            <span className="flex-1 text-sm"><strong>{s.patient.firstName} {s.patient.lastName}</strong> · {s.patient.hospitalNumber} · {s.reasons.join(', ')}</span>
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => void link(s.patient.id)} data-testid="tc-match-suggestion">This is the patient</button>
          </li>
        ))}
      </ul>
      <PatientSelector value={picked} onChange={id => setPicked(id)} label="Or search the register" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={busy || !picked} onClick={() => picked && void link(picked)} data-testid="tc-match-save">Match to the chosen patient</button>
        <Link to="/patients/new" className={btn} target="_blank" rel="noopener">Register a new patient (new tab)</Link>
      </div>
      <p className="text-xs text-gray-600">After registering a new patient, let this device sync, then search for them here.</p>
    </div>
  );
}

const OUTCOME_WORDS: Record<OutcomeKind, string> = {
  no_show_patient: 'The patient did not join',
  technical_failure: 'The call failed (technical problem)',
  no_show_clinician: 'The clinician did not join',
};

/** No-show or technical failure. A completed consultation is recorded by signing its note, not here. */
function RecordOutcome({ b, manager, onDone }: { b: TeleconsultBooking; manager: boolean; onDone: () => Promise<void> }) {
  const choices = (['no_show_patient', 'technical_failure', 'no_show_clinician'] as OutcomeKind[])
    .filter(o => o !== 'no_show_clinician' || manager)
    .filter(o => o !== 'no_show_patient' || b.call_status === 'not_started');
  const [pick, setPick] = useState<OutcomeKind>(choices[0] ?? 'technical_failure');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const r = await setOutcome(b.id, pick, note);
      if (!r.ok) { toast.error(clinicalRefusal(r)); return; }
      toast.success('Recorded. Decide any refund in Payments.');
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-lg border border-gray-300 bg-gray-50 p-3 space-y-2" data-testid="tc-outcome-panel">
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">What happened?</legend>
        {choices.map(o => (
          <label key={o} className="flex items-center gap-2 text-sm min-h-[40px]"><input type="radio" name={`outcome-${b.id}`} checked={pick === o} onChange={() => setPick(o)} data-testid={`tc-outcome-${o}`} /> {OUTCOME_WORDS[o]}</label>
        ))}
      </fieldset>
      <label className="block text-sm font-medium">{pick === 'technical_failure' ? 'What went wrong (required)' : 'Note (optional)'}
        <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" value={note} maxLength={300} onChange={e => setNote(e.target.value)} data-testid="tc-outcome-note" />
      </label>
      <p className="text-xs text-gray-600">The patient is not told automatically. A consultation that happened is completed by signing its note.</p>
      <button type="button" className="min-h-[44px] px-4 rounded-lg bg-gray-900 text-white text-sm font-semibold disabled:opacity-50" disabled={busy || (pick === 'technical_failure' && note.trim().length < 3)} onClick={() => void go()} data-testid="tc-outcome-save">Record it</button>
    </div>
  );
}

/**
 * The patient lost the link or the PIN, the link is locked, or the phone was
 * lost. Staff check who they are talking to first. The new link or PIN is
 * shown here once; the server keeps only hashes. The PIN is said on a phone
 * call, never written in WhatsApp.
 */
function LinkAndPin({ b, onChanged }: { b: TeleconsultBooking; onChanged: () => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<{ link?: string; pin?: string; closed?: boolean } | null>(null);
  const closed = !!b.revoked_at;
  const locked = !!b.locked_until && new Date(b.locked_until) > new Date();
  async function go(what: 'pin' | 'link' | 'close') {
    setBusy(true);
    try {
      if (what === 'pin') {
        const r = await resetPin(b.id, reason);
        if (!r.ok) { toast.error('This link is closed. Issue a new link instead.'); return; }
        setShown({ pin: r.pin });
      } else if (what === 'link') {
        const r = await reissueLink(b.id, reason);
        setShown({ link: teleconsultVisitLink(window.location.origin, r.token), pin: r.pin });
      } else {
        await revokeLink(b.id, reason);
        setShown({ closed: true });
      }
      setReason('');
      await onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e), { duration: 8000 });
    } finally {
      setBusy(false);
    }
  }
  if (shown) {
    const wa = shown.link && !b.is_rehearsal ? waLink(b.phone, newLinkMessage({ patientName: b.patient_name, reference: b.reference, clinicianName: b.clinician_name, startsAt: b.starts_at, link: shown.link })) : null;
    return (
      <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 space-y-2" data-testid="tc-link-done">
        {shown.closed && <p className="text-sm">The link is closed. Whoever has it now sees the same answer as for a wrong link. Issue a new link when the patient needs one.</p>}
        {shown.link && (
          <div className="space-y-1">
            <p className="text-sm">New link (the old one no longer works). It is shown only now:</p>
            <p className="break-all rounded bg-white p-2 font-mono text-xs" data-testid="tc-link-new">{shown.link}</p>
            {wa && <a className={btn} href={wa} target="_blank" rel="noopener noreferrer" data-testid="tc-link-wa"><MessageCircle size={16} aria-hidden="true" /> Prepare WhatsApp message with the link (you send it)</a>}
          </div>
        )}
        {shown.pin && (
          <p className="text-sm" data-testid="tc-link-pin">New PIN: <strong className="font-mono text-lg tracking-widest">{shown.pin}</strong>. Tell the patient on a phone call. Do not write it in WhatsApp or SMS. It is shown only now.</p>
        )}
        <button type="button" className={btnPrimary} onClick={() => setShown(null)} data-testid="tc-link-close">Done</button>
      </div>
    );
  }
  const ready = reason.trim().length >= 3 && !busy;
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2" data-testid="tc-link-panel">
      <p className="text-sm">
        {closed ? 'This link is closed' + (b.revoked_reason === 'pin_failures' ? ' (too many wrong PINs)' : '') + '. Only a new link opens the booking again.'
          : locked ? 'This link is locked for a few minutes after wrong PINs.' : 'The link works.'}
        {' '}Before changing anything, check you are speaking to the patient (or their guardian): full name, date of birth and the booking reference {b.reference}.
      </p>
      <label className="block text-sm font-medium">Reason (kept in the history)
        <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} data-testid="tc-link-reason" />
      </label>
      <div className="flex flex-wrap gap-2">
        {!closed && <button type="button" className={btn} disabled={!ready} onClick={() => void go('pin')} data-testid="tc-link-reset-pin">New PIN, same link</button>}
        <button type="button" className={btn} disabled={!ready} onClick={() => void go('link')} data-testid="tc-link-reissue">New link and PIN</button>
        {!closed && <button type="button" className="min-h-[44px] px-3 rounded-lg border border-red-300 bg-white text-sm font-medium text-red-800 disabled:opacity-50" disabled={!ready} onClick={() => void go('close')} data-testid="tc-link-revoke">Close the link</button>}
      </div>
      <p className="text-xs text-gray-600">Close the link if the phone was lost or someone else has the link. A new link stops the old one at once.</p>
    </div>
  );
}

function CancelBooking({ b, onDone }: { b: TeleconsultBooking; onDone: () => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const wa = b.is_rehearsal ? null : waLink(b.phone, cancelledMessage({ patientName: b.patient_name, reference: b.reference, clinicianName: b.clinician_name, startsAt: b.starts_at }, reason));
  async function go() {
    setBusy(true);
    try {
      await cancelBooking(b.id, reason);
      toast.success(b.payment_status === 'confirmed' ? 'Cancelled. The payment is now marked refund due.' : 'Cancelled.');
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2" data-testid="tc-cancel-panel">
      <label className="block text-sm font-medium">Reason (the patient is told)
        <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} data-testid="tc-cancel-reason" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-[44px] px-4 rounded-lg bg-red-700 text-white text-sm font-semibold disabled:opacity-50" disabled={busy || reason.trim().length < 3} onClick={() => void go()} data-testid="tc-cancel-confirm">Cancel the booking</button>
        {wa && reason.trim().length >= 3 && <a className={btn} href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} aria-hidden="true" /> Prepare WhatsApp message (you send it)</a>}
      </div>
    </div>
  );
}

function MoveBooking({ b, onDone }: { b: TeleconsultBooking; onDone: () => Promise<void> }) {
  const [picked, setPicked] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [moved, setMoved] = useState<{ from: string; to: string } | null>(null);
  const load = useCallback(async (from: string) => (await staffMoveSlots(b.id, from)).slots, [b.id]);
  async function go() {
    setBusy(true);
    try {
      const r = await staffReschedule(b.id, picked, reason.trim());
      setMoved({ from: r.moved_from, to: r.starts_at });
      toast.success('Time changed. Prepare the message to tell the patient.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e), { duration: 8000 });
      setPicked('');
    } finally {
      setBusy(false);
    }
  }
  if (moved) {
    const wa = b.is_rehearsal ? null : waLink(b.phone, rescheduledMessage({ patientName: b.patient_name, reference: b.reference, clinicianName: b.clinician_name, startsAt: moved.to }, moved.from));
    return (
      <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 space-y-2" data-testid="tc-move-done">
        <p className="text-sm">Moved to <strong>{lagosLongDate(moved.to)} at {lagosTime(moved.to)}</strong>. The patient's page shows the new time. Tell the patient:</p>
        <div className="flex flex-wrap gap-2">
          {wa && <a className={btn} href={wa} target="_blank" rel="noopener noreferrer" data-testid="tc-move-wa"><MessageCircle size={16} aria-hidden="true" /> Prepare WhatsApp message (you send it)</a>}
          <button type="button" className={btnPrimary} onClick={() => void onDone()} data-testid="tc-move-close">Done</button>
        </div>
      </div>
    );
  }
  return (
    <div className="min-w-0 rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-2" data-testid="tc-move-panel">
      <p className="text-sm">Free times with {b.clinician_name}. Payment, receipts and the patient's link stay with the booking. Staff changes do not use up the patient's changes.</p>
      <SlotPicker load={load} today={lagosDay(new Date())} maxDays={62} value={picked} onChange={setPicked} title="New time" testId="tc-staff-move-slots" />
      <label className="block text-sm font-medium">Reason (staff only)
        <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} data-testid="tc-move-reason" />
      </label>
      {picked && <p className="text-sm font-semibold">Move from {lagosDate(b.starts_at)}, {lagosTime(b.starts_at)} to {lagosLongDate(picked)} at {lagosTime(picked)}?</p>}
      <button type="button" className={btnPrimary} disabled={busy || !picked || reason.trim().length < 3} onClick={() => void go()} data-testid="tc-move-confirm">Change the time</button>
    </div>
  );
}

function WaiveFee({ b, onDone }: { b: TeleconsultBooking; onDone: () => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      await waiveFee(b.id, reason.trim());
      toast.success('Fee waived. The booking is confirmed.');
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e), { duration: 8000 });
      await onDone();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-2" data-testid="tc-waive-panel">
      <p className="text-sm">The booking is confirmed with no fee. Anything already received stays recorded. No invoice or receipt is made.</p>
      <label className="block text-sm font-medium">Reason (staff only)
        <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} data-testid="tc-waive-reason" />
      </label>
      <button type="button" className={btnPrimary} disabled={busy || reason.trim().length < 3} onClick={() => void go()} data-testid="tc-waive-confirm">Waive the fee and confirm</button>
    </div>
  );
}

const PROOF_STATUS_LABEL: Record<TeleconsultProof['status'], string> = { pending: 'Waiting to be checked', accepted: 'Accepted', rejected: 'Not accepted' };

function Receipts({ bookingId }: { bookingId: string }) {
  const [list, setList] = useState<TeleconsultProof[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { listProofs(bookingId).then(setList).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e))); }, [bookingId]);
  if (error) return <p className="text-sm text-red-800">{error}</p>;
  if (!list) return <p className="text-sm text-gray-600">Loading…</p>;
  if (list.length === 0) return <p className="text-sm text-gray-600" data-testid="tc-receipts-list">No receipts sent.</p>;
  return (
    <ul className="rounded-lg bg-gray-50 p-3 text-sm space-y-1" data-testid="tc-receipts-list">
      {list.map(p => (
        <li key={p.id}>
          {lagosDate(p.created_at)} {lagosTime(p.created_at)} · {nairaAmount(p.amount_claimed)} from {p.payer_name} · <strong>{PROOF_STATUS_LABEL[p.status]}</strong>
          {p.status === 'accepted' && p.decided_amount != null ? ` (${nairaAmount(p.decided_amount)}${p.for_refund ? ', to pay back' : ''})` : ''}
          {p.decided_by_name ? ` · ${p.decided_by_name}` : ''}{p.decision_note ? ` · ${p.decision_note}` : ''}{p.late ? ' · sent late' : ''}
        </li>
      ))}
    </ul>
  );
}

const EVENT_LABEL: Record<string, string> = {
  reserved: 'Booked online (time held)', opened: 'Patient opened the page', wrong_pin: 'Wrong PIN', link_locked: 'Link locked (wrong PINs)',
  link_revoked_pin: 'Link closed (too many wrong PINs)', hold_expired: 'Hold ended (not paid in time)', cancelled_by_patient: 'Cancelled by the patient',
  cancelled_by_staff: 'Cancelled by staff', patient_linked: 'Matched to a patient record', patient_relinked: 'Matched to a different patient record',
  rescheduled_by_patient: 'Time changed by the patient', rescheduled_by_staff: 'Time changed by staff',
  proof_submitted: 'Receipt sent by the patient', payment_part: 'Part payment confirmed', payment_confirmed: 'Payment confirmed',
  payment_rejected: 'Receipt not accepted', payment_for_refund: 'Money received, to pay back', refunded: 'Refund paid back', fee_waived: 'Fee waived',
  patient_waiting: 'Patient entered the waiting room', clinician_joined: 'Clinician opened the call', patient_admitted: 'Patient let into the call',
  call_mode: 'Call switched', call_ended: 'Consultation ended',
  recording_allowed: 'Patient agreed to recording for the note', recording_declined: 'Patient said no to recording (or stopped it)',
  transcript_started: 'Recording for the note started', identity_checked: 'Identity confirmed on the call',
  note_signed: 'Note signed into the record', summary_released: 'Summary released to the patient', outcome: 'Outcome recorded',
  link_revoked_by_staff: 'Link closed by staff', link_reissued: 'New link and PIN issued', pin_reset: 'New PIN issued',
  receipt_viewed: 'Receipt picture viewed', safety_checked: 'Safety checks done on the call', emergency_opened: 'Emergency details opened during the call', in_person_needed: 'In-person review needed',
  practice_created: 'Practice booking made (staff training)',
  video_participant_joined: 'Joined the video', video_participant_left: 'Left the video', video_room_started: 'Video room opened', video_room_finished: 'Video room closed',
};

const CALL_MODE_WORDS: Record<string, string> = { video: 'video', audio: 'sound only', phone: 'phone call' };

/** "from … to …" (and the reason) of a change of time, for the history. */
function moveDetail(d: Record<string, unknown> | null): string {
  if (d && typeof d.who === 'string') return ` · ${d.who === 'patient' ? 'the patient' : d.who === 'clinician' ? 'the clinician' : 'someone else'}`;
  if (d && typeof d.mode === 'string') return ` · ${CALL_MODE_WORDS[d.mode] ?? d.mode}`;
  if (d && typeof d.outcome === 'string') return ` · ${OUTCOME_WORDS[d.outcome as OutcomeKind] ?? d.outcome}${typeof d.note === 'string' ? ` · ${d.note}` : ''}`;
  if (d && d.again === true) return ' · correction';
  if (!d || typeof d.from !== 'string' || typeof d.to !== 'string') return '';
  return ` · ${lagosDate(d.from)} ${lagosTime(d.from)} → ${lagosDate(d.to)} ${lagosTime(d.to)}${typeof d.reason === 'string' ? ` · ${d.reason}` : ''}`;
}

function Trail({ bookingId }: { bookingId: string }) {
  const [events, setEvents] = useState<TeleconsultEvent[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { listEvents(bookingId).then(setEvents).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e))); }, [bookingId]);
  if (error) return <p className="text-sm text-red-800">{error}</p>;
  if (!events) return <p className="text-sm text-gray-600">Loading…</p>;
  return (
    <ol className="rounded-lg bg-gray-50 p-3 text-sm space-y-1" data-testid="tc-trail">
      {events.map(e => (
        <li key={e.id}>{lagosDate(e.at)} {lagosTime(e.at)} · {EVENT_LABEL[e.event] ?? e.event.replace(/_/g, ' ')}{e.actor_name ? ` · ${e.actor_name}` : ''}{moveDetail(e.detail)}</li>
      ))}
    </ol>
  );
}
