/**
 * The staff side of teleconsultations: online only, straight from Supabase.
 * These tables are NOT in the device database or sync: a payment must never
 * be confirmed from an out-of-date offline copy. Every change goes through a
 * server function that checks the role, the hospital and the state.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../../services/supabaseClient';
import type { TeleconsultAvailability, TeleconsultBooking, TeleconsultClinician, TeleconsultProof, TeleconsultSettings } from './types';
import type { StaffCallView } from './video/callApi';
import type { PushNotificationPayload } from '../../services/webPushService';
import { isTeleAlert, type TeleAlert } from './alerts/alerts';
import { READINESS_MIGRATION_FILE } from './readiness';
import { REPORT_MIGRATION_FILE, isTeleReport, type TeleReport } from './report/report';
import { lagosDateTime } from './timezone';
import type { LateMinutes, LateNotice } from './content/runningLate';
import type { PaperContent, PaperKind, ReleasePaper } from './content/papers';

export const TELECONSULT_MIGRATION_FILE = 'supabase/migrations/20270107100000_teleconsult_booking.sql';
export const PAYMENT_MIGRATION_FILE = 'supabase/migrations/20270108100000_teleconsult_payment.sql';
export const RESCHEDULE_MIGRATION_FILE = 'supabase/migrations/20270109100000_teleconsult_reschedule.sql';
export const VIDEO_MIGRATION_FILE = 'supabase/migrations/20270110100000_teleconsult_video.sql';
export const CLINICAL_MIGRATION_FILE = 'supabase/migrations/20270111100000_teleconsult_clinical.sql';
export const HARDENING_MIGRATION_FILE = 'supabase/migrations/20270112100000_teleconsult_hardening.sql';
export const NOTIFY_MIGRATION_FILE = 'supabase/migrations/20270113100000_teleconsult_notify_retention.sql';
export const PILOT_MIGRATION_FILE = 'supabase/migrations/20270115100000_teleconsult_pilot_invites.sql';
export const FOLLOWUP_MIGRATION_FILE = 'supabase/migrations/20270118200000_teleconsult_followup.sql';
/** The server enforces the follow-up kind and fee for follow-up invitations (reserve only; no new names to report). */
export const TIDY_MIGRATION_FILE = 'supabase/migrations/20270120100000_teleconsult_tidy.sql';
/** Every released summary kept, with its sha256 (teleconsult_summary_releases, app_teleconsult_summary_history). */
export const VISIT_SUMMARY_MIGRATION_FILE = 'supabase/migrations/20270121100000_teleconsult_visit_summary.sql';
export const FEEDBACK_MIGRATION_FILE = 'supabase/migrations/20270122100000_teleconsult_feedback.sql';
/** "The doctor is running late" (teleconsult_running_late, app_teleconsult_set_late / late_list / public_late). */
export const LATE_MIGRATION_FILE = 'supabase/migrations/20270123100000_teleconsult_running_late.sql';
/** Prescriptions and test requests released to the patient's page (teleconsult_paper_releases, app_teleconsult_*_paper*). */
export const PAPERS_MIGRATION_FILE = 'supabase/migrations/20270125100000_teleconsult_patient_papers.sql';
/** A follow-up invitation books only with the same doctor (reserve only; refusal 'invite_clinician'). */
export const FOLLOWUP_LOCK_MIGRATION_FILE = 'supabase/migrations/20270126100000_teleconsult_followup_lock.sql';
/** Photos the patient sends before the visit (teleconsult_patient_photos, app_teleconsult_*photo*). */
export const PATIENT_PHOTOS_MIGRATION_FILE = 'supabase/migrations/20270128100000_teleconsult_patient_photos.sql';
export const REHEARSAL_MIGRATION_FILE = 'supabase/migrations/20270117100000_teleconsult_rehearsal.sql';
export { READINESS_MIGRATION_FILE, REPORT_MIGRATION_FILE };
export const OFFLINE_MESSAGE = 'Teleconsultations need an internet connection. Connect and try again. Nothing was changed.';

type Sb = SupabaseClient;

export class TeleconsultError extends Error {
  constructor(message: string, readonly kind: 'offline' | 'not_configured' | 'not_signed_in' | 'not_installed' | 'forbidden' | 'server') {
    super(message);
    this.name = 'TeleconsultError';
  }
}

export interface Deps {
  supabase: Sb | null;
  online: () => boolean;
}

export const defaultDeps = (): Deps => ({
  supabase: defaultSupabase as Sb | null,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
});

/** An error in words. The server's own messages (role, hospital, state) are shown as they are. */
export function explainTeleconsultError(e: unknown): TeleconsultError {
  if (e instanceof TeleconsultError) return e;
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = String(err.message ?? e ?? '');
  if (err.code === 'PGRST205' || err.code === '42P01' || err.code === 'PGRST202' || err.code === '42703' || /does not exist|schema cache/i.test(msg)) {
    // Payment and rescheduling are their own files: name the one that is missing.
    const file = /teleconsult_patient_photos|public_photos|send_photo|photo_counts|patient_photos_staff|app_teleconsult_patient_photo/i.test(msg) ? PATIENT_PHOTOS_MIGRATION_FILE
      : /paper_releases|release_papers|withdraw_paper|paper_history|patient_papers/i.test(msg) ? PAPERS_MIGRATION_FILE
      : /running_late|set_late|late_list|public_late/i.test(msg) ? LATE_MIGRATION_FILE
      : /feedback/i.test(msg) ? FEEDBACK_MIGRATION_FILE
      : /summary_history|summary_releases/i.test(msg) ? VISIT_SUMMARY_MIGRATION_FILE
      : /app_teleconsult_report/i.test(msg) ? REPORT_MIGRATION_FILE
      : /followup|from_booking|follow_up_around/i.test(msg) ? FOLLOWUP_MIGRATION_FILE
      : /is_rehearsal|create_rehearsal/i.test(msg) ? REHEARSAL_MIGRATION_FILE
      : /invite|invitation/i.test(msg) ? PILOT_MIGRATION_FILE
      : /alerts|claim_alert|retention_status|image_deleted_at|alert_pushes|purge/i.test(msg) ? NOTIFY_MIGRATION_FILE
      : /app_teleconsult_readiness/i.test(msg) ? READINESS_MIGRATION_FILE
      : /revoke_link|reissue_link|reset_pin|call_event|proof_image/i.test(msg) ? HARDENING_MIGRATION_FILE
      : /recording|signed_at|signed_by|summary_|outcome_|transcript|note_draft|identity_checked|clinical_state|release_summary|set_outcome|app_teleconsult_sign/i.test(msg) ? CLINICAL_MIGRATION_FILE
      : /moved_from|staff_reschedule|reschedule|move_slots/i.test(msg) ? RESCHEDULE_MIGRATION_FILE
      : /payment|proof|amount_received|refund|waive|invoice_id/i.test(msg) ? PAYMENT_MIGRATION_FILE : TELECONSULT_MIGRATION_FILE;
    return new TeleconsultError(`Teleconsultations are not set up on the server yet. An administrator must run ${file} in Supabase.`, 'not_installed');
  }
  if (err.code === '42501' && msg && !/permission denied/i.test(msg)) return new TeleconsultError(msg, 'forbidden');
  if (err.code === '42501' || /permission denied|row-level security|JWT|not authorized|401|403/i.test(msg)) {
    return new TeleconsultError('Your session is not signed in to the cloud. Sign out and sign in again while online, then retry.', 'not_signed_in');
  }
  if (/Failed to fetch|NetworkError|network|timeout|ECONN/i.test(msg)) return new TeleconsultError(OFFLINE_MESSAGE, 'offline');
  return new TeleconsultError(msg || 'The server refused the change.', 'server');
}

function ready(d: Deps): Sb {
  if (!d.online()) throw new TeleconsultError(OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new TeleconsultError('Teleconsultations need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explainTeleconsultError(e); }
  if (res.error) throw explainTeleconsultError(res.error);
  return res.data;
}

export const BOOKING_COLUMNS = 'id, reference, hospital_id, clinician_id, clinician_name, patient_id, appointment_id, visit_kind, patient_name, date_of_birth, sex, phone, email, hospital_number, guardian_name, guardian_relationship, guardian_phone, reason, starts_at, ends_at, fee_quoted, hold_expires_at, booking_status, payment_status, call_status, cancel_reason, revoked_at, revoked_reason, locked_until, amount_received, payment_confirmed_at, payment_confirmed_by_name, waive_reason, invoice_id, refund_note, refunded_at, refunded_by_name, reschedule_count, staff_reschedule_count, moved_from, call_mode, ended_at, encounter_id, recording_consent, signed_at, signed_by_name, summary_released_at, outcome_note, outcome_by_name, created_at, updated_at, is_rehearsal';

/** Practice bookings (staff training) are left out unless asked for: the diary never shows them. */
export async function listBookings(q: { hospitalId: string; fromIso: string; toIso: string; includePractice?: boolean }, deps: Partial<Deps> = {}): Promise<TeleconsultBooking[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  let query = sb.from('teleconsult_bookings').select(BOOKING_COLUMNS)
    .eq('hospital_id', q.hospitalId).gte('starts_at', q.fromIso).lte('starts_at', q.toIso);
  if (!q.includePractice) query = query.eq('is_rehearsal', false);
  const rows = await check(query.order('starts_at', { ascending: true }).limit(500));
  return ((rows ?? []) as unknown as TeleconsultBooking[]).map(numbers);
}

const numbers = (b: TeleconsultBooking): TeleconsultBooking => ({ ...b, fee_quoted: Number(b.fee_quoted), amount_received: Number(b.amount_received ?? 0) });

/** The clinic board also needs when the patient started waiting and when the call began. */
export const BOARD_COLUMNS = `${BOOKING_COLUMNS}, patient_waiting_at, admitted_at`;
export type BoardBooking = TeleconsultBooking & { patient_waiting_at: string | null; admitted_at: string | null };

/** One clinic day's video consultations (practice ones included; the board tags them). */
export async function listBoardBookings(q: { hospitalId: string; fromIso: string; toIso: string }, deps: Partial<Deps> = {}): Promise<BoardBooking[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_bookings').select(BOARD_COLUMNS)
    .eq('hospital_id', q.hospitalId).gte('starts_at', q.fromIso).lt('starts_at', q.toIso)
    .order('starts_at', { ascending: true }).limit(300));
  return ((rows ?? []) as unknown as BoardBooking[]).map(b => numbers(b) as BoardBooking);
}

/** Bookings by id (for the receipts queue). */
export async function getBookings(ids: string[], deps: Partial<Deps> = {}): Promise<TeleconsultBooking[]> {
  if (ids.length === 0) return [];
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_bookings').select(BOOKING_COLUMNS).in('id', ids.slice(0, 200)));
  return ((rows ?? []) as unknown as TeleconsultBooking[]).map(numbers);
}

/** Bookings whose money must be paid back. */
export async function listRefundsDue(hospitalId: string, deps: Partial<Deps> = {}): Promise<TeleconsultBooking[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_bookings').select(BOOKING_COLUMNS)
    .eq('hospital_id', hospitalId).eq('payment_status', 'refund_due').order('updated_at', { ascending: true }).limit(200));
  return ((rows ?? []) as unknown as TeleconsultBooking[]).map(numbers);
}

export const PROOF_COLUMNS = 'id, booking_id, hospital_id, payer_name, amount_claimed, paid_on, reference, note, mime, bytes, same_image_as, late, status, decided_amount, for_refund, decided_at, decided_by_name, decision_note, created_at, image_deleted_at';
const proofNumbers = (p: TeleconsultProof): TeleconsultProof => ({ ...p, amount_claimed: Number(p.amount_claimed), decided_amount: p.decided_amount == null ? null : Number(p.decided_amount) });

/** Receipts waiting to be checked, oldest first (the queue). */
export async function listPendingProofs(hospitalId: string, deps: Partial<Deps> = {}): Promise<TeleconsultProof[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_payment_proofs').select(PROOF_COLUMNS)
    .eq('hospital_id', hospitalId).eq('status', 'pending').order('created_at', { ascending: true }).limit(200));
  return ((rows ?? []) as unknown as TeleconsultProof[]).map(proofNumbers);
}

/** Every receipt of one booking, newest first. */
export async function listProofs(bookingId: string, deps: Partial<Deps> = {}): Promise<TeleconsultProof[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_payment_proofs').select(PROOF_COLUMNS)
    .eq('booking_id', bookingId).order('created_at', { ascending: false }).limit(20));
  return ((rows ?? []) as unknown as TeleconsultProof[]).map(proofNumbers);
}

/** The receipt's picture as an <img> source (only a real image type). */
export async function proofImage(id: string, deps: Partial<Deps> = {}): Promise<string | null> {
  const sb = ready({ ...defaultDeps(), ...deps });
  // The payments roles only: the server checks the role and logs the view (Phase 5).
  const r = (await check(sb.rpc('app_teleconsult_proof_image', { p_proof: id }))) as unknown as { ok: boolean; mime: string; data: string; error?: string } | null;
  if (r && !r.ok && r.error === 'deleted') throw new TeleconsultError(RECEIPT_PICTURE_DELETED, 'server');
  if (!r?.ok) return null;
  if (!r || !['image/jpeg', 'image/png', 'image/webp'].includes(r.mime) || !/^[A-Za-z0-9+/]+={0,2}$/.test(r.data)) return null;
  return `data:${r.mime};base64,${r.data}`;
}

export async function getSettings(hospitalId: string, deps: Partial<Deps> = {}): Promise<TeleconsultSettings | null> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_settings').select('*').eq('hospital_id', hospitalId).limit(1));
  return ((rows ?? []) as unknown as TeleconsultSettings[])[0] ?? null;
}

export async function listClinicians(hospitalId: string, deps: Partial<Deps> = {}): Promise<TeleconsultClinician[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_clinicians').select('*').eq('hospital_id', hospitalId).order('display_name'));
  return (rows ?? []) as unknown as TeleconsultClinician[];
}

export async function listAvailability(hospitalId: string, clinicianId: string, deps: Partial<Deps> = {}): Promise<TeleconsultAvailability[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_availability').select('*')
    .eq('hospital_id', hospitalId).eq('clinician_id', clinicianId).eq('active', true)
    .order('kind').order('weekday').order('on_date').order('start_time'));
  return (rows ?? []) as unknown as TeleconsultAvailability[];
}

export interface TeleconsultEvent { id: number; at: string; actor_kind: string; actor_name: string | null; event: string; detail: Record<string, unknown> | null }

export async function listEvents(bookingId: string, deps: Partial<Deps> = {}): Promise<TeleconsultEvent[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_events').select('id, at, actor_kind, actor_name, event, detail').eq('booking_id', bookingId).order('id'));
  return (rows ?? []) as unknown as TeleconsultEvent[];
}

export type StaffLate = LateNotice & { booking_id: string };
export type SetLateResult = { ok: true; late: StaffLate | null } | { ok: false; error: string };

/** Running late: 10, 20 or 30 minutes, 0 for "ready now", null to clear. The doctor, or staff who may book. */
export function setRunningLate(bookingId: string, minutes: LateMinutes | null, deps: Partial<Deps> = {}): Promise<SetLateResult> {
  return rpc<SetLateResult>('app_teleconsult_set_late', { p_booking: bookingId, p_minutes: minutes }, deps);
}

/** The notices that still apply, for some bookings of one hospital. */
export async function listRunningLate(hospitalId: string, bookingIds: string[], deps: Partial<Deps> = {}): Promise<Map<string, StaffLate>> {
  if (bookingIds.length === 0) return new Map();
  const rows = await rpc<StaffLate[] | null>('app_teleconsult_late_list', { p_hospital: hospitalId, p_bookings: bookingIds.slice(0, 500) }, deps);
  return new Map((rows ?? []).map(r => [r.booking_id, r]));
}

/** Photos the patient sent before the visit (20270128100000). */
export interface BookingPhotoCount { booking_id: string; count: number; not_filed: number }
export interface StaffBookingPhoto {
  id: string; series_id: string; kind: 'wound' | 'clinical'; body_site: string | null; sent_at: string; consent_version: string;
  width: number; height: number; bytes: number; filed: boolean; filed_at: string | null;
  analysis_status: 'to_analyse' | 'analysed' | null; thumb: string | null;
}
export type StaffBookingPhotos = { ok: true; patient_linked: boolean; photos: StaffBookingPhoto[] };

/** How many photos each booking has (the badge). Empty when the server has not got the file yet. */
export async function listPhotoCounts(hospitalId: string, bookingIds: string[], deps: Partial<Deps> = {}): Promise<Map<string, BookingPhotoCount>> {
  if (bookingIds.length === 0) return new Map();
  const rows = await rpc<BookingPhotoCount[] | null>('app_teleconsult_photo_counts', { p_hospital: hospitalId, p_bookings: bookingIds.slice(0, 500) }, deps);
  return new Map((rows ?? []).map(r => [r.booking_id, r]));
}

export const listBookingPhotos = (bookingId: string, deps: Partial<Deps> = {}) =>
  rpc<StaffBookingPhotos>('app_teleconsult_patient_photos_staff', { p_booking: bookingId }, deps);

export const getBookingPhoto = (photoId: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: boolean; data_url: string | null }>('app_teleconsult_patient_photo', { p_photo: photoId }, deps);

async function rpc<T>(fn: string, args: Record<string, unknown>, deps: Partial<Deps>): Promise<T> {
  const sb = ready({ ...defaultDeps(), ...deps });
  return check(sb.rpc(fn, args)) as Promise<T>;
}

export interface SettingsInput {
  hospitalId: string; enabled?: boolean; bankName?: string; accountName?: string; accountNumber?: string;
  slotMinutes?: number; gapMinutes?: number; minLeadHours?: number; maxDaysAhead?: number; payWindowMinutes?: number;
  reviewTargetMinutes?: number; joinBeforeMinutes?: number; joinAfterMinutes?: number; noShowMinutes?: number;
  freeChangeHours?: number; maxReschedules?: number; emergencyNumber?: string;
}

export const saveSettings = (p: SettingsInput, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; ready: boolean; enabled: boolean }>('app_teleconsult_save_settings', { p }, deps);

export interface ClinicianInput {
  hospitalId: string; userId: string; displayName: string; title?: string; mdcnNumber?: string;
  feeNew?: string; feeFollowUp?: string; followsWeeklySessions?: boolean; active?: boolean;
}

export const saveClinician = (p: ClinicianInput, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; ready: boolean }>('app_teleconsult_save_clinician', { p }, deps);

export interface AvailabilityInput {
  id?: string; hospitalId: string; clinicianId: string; kind: 'weekly' | 'opening' | 'block';
  weekday?: number | null; onDate?: string | null; untilDate?: string | null; startTime?: string | null; endTime?: string | null;
  note?: string; remove?: boolean;
}

export const saveAvailability = (p: AvailabilityInput, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; id: string; removed?: boolean }>('app_teleconsult_save_availability', { p }, deps);

export const linkPatient = (bookingId: string, patientId: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true }>('app_teleconsult_link_patient', { p_booking: bookingId, p_patient: patientId }, deps);

export const cancelBooking = (bookingId: string, reason: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true }>('app_teleconsult_staff_cancel', { p_booking: bookingId, p_reason: reason }, deps);

// ── The patient's link (master prompt section 10). Each change is logged. ──
// The new link and PIN come back ONCE: the server keeps only their hashes.

/** Close the link: it answers like an unknown link from now on. */
export const revokeLink = (bookingId: string, reason: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true }>('app_teleconsult_revoke_link', { p_booking: bookingId, p_reason: reason.trim() }, deps);
/** A new link and a new PIN; the old link stops working at once. */
export const reissueLink = (bookingId: string, reason: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; token: string; pin: string }>('app_teleconsult_reissue_link', { p_booking: bookingId, p_reason: reason.trim() }, deps);
/** A new PIN on the same link (refused for a closed link: issue a new link instead). */
export const resetPin = (bookingId: string, reason: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; pin: string } | { ok: false; error: 'link_closed' }>('app_teleconsult_reset_pin', { p_booking: bookingId, p_reason: reason.trim() }, deps);

/** Logged from the call page, with no patient details. */
export type CallEvent = 'safety_checked' | 'emergency_opened' | 'in_person_needed';
export const logCallEvent = (bookingId: string, event: CallEvent, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; at: string } | { ok: false; error: string }>('app_teleconsult_call_event', { p_booking: bookingId, p_event: event }, deps);

// ── Payments (the payments role; the server checks it) ──────────────────────

/** A refusal that changed nothing, in words for staff. */
export function decisionRefusal(r: { error: string; by?: string | null; payment_status?: string }): string {
  switch (r.error) {
    case 'already_decided': return `This receipt has already been decided${r.by ? ` by ${r.by}` : ''}. Refresh.`;
    case 'already_paid': return 'This booking is already paid. If this is the same transfer sent twice, choose Not accepted with the reason "Already paid". If it really is a second transfer, pay it back by hand and say so in the reason.';
    case 'not_waiting': return 'This booking is no longer waiting for a payment decision. Refresh.';
    case 'slot_gone': return 'The patient paid after the hold ended, and the time has since been given to someone else. Nothing was changed. Use Refund for this receipt, then agree a new time with the patient.';
    case 'time_passed': return 'The appointment time has passed. Nothing was changed. Use Refund for this receipt.';
    case 'booking_closed': return 'This booking was cancelled. Nothing was changed. Use Refund for this receipt.';
    case 'booking_active': return 'This booking can still go ahead, so the money is not refunded: confirm the receipt instead.';
    case 'receipt_waiting': return 'A receipt is waiting to be checked. Decide it first (Payments tab).';
    case 'already_refunded': return `The refund was already marked as paid${r.by ? ` by ${r.by}` : ''}.`;
    case 'not_refund_due': return 'No refund is due on this booking.';
    default: return 'Nothing was changed. Refresh and try again.';
  }
}

type Decision = { ok: true; payment_status?: string; booking_status?: string; received?: number; balance?: number; invoice_id?: string | null } | { ok: false; error: string; by?: string | null; payment_status?: string };

async function decide(fn: string, args: Record<string, unknown>, deps: Partial<Deps>) {
  const r = await rpc<Decision>(fn, args, deps);
  if (!r.ok) throw new TeleconsultError(decisionRefusal(r), 'server');
  return r;
}

/** The money is in the account. `amount` = what reached the account (null: what the patient wrote). */
export const confirmPayment = (proofId: string, amount: number | null, note: string, deps: Partial<Deps> = {}) =>
  decide('app_teleconsult_confirm_payment', { p_proof: proofId, p_amount: amount, p_note: note || null }, deps);

export const rejectPayment = (proofId: string, reason: string, deps: Partial<Deps> = {}) =>
  decide('app_teleconsult_reject_payment', { p_proof: proofId, p_reason: reason }, deps);

/** Money received for a booking that cannot go ahead: kept as a refund to pay back. */
export const refundProof = (proofId: string, amount: number | null, note: string, deps: Partial<Deps> = {}) =>
  decide('app_teleconsult_refund_proof', { p_proof: proofId, p_amount: amount, p_note: note || null }, deps);

export const waiveFee = (bookingId: string, reason: string, deps: Partial<Deps> = {}) =>
  decide('app_teleconsult_waive', { p_booking: bookingId, p_reason: reason }, deps);

export const markRefunded = (bookingId: string, note: string, deps: Partial<Deps> = {}) =>
  decide('app_teleconsult_mark_refunded', { p_booking: bookingId, p_note: note }, deps);

// ── Rescheduling (the 'book' role; the server checks it) ────────────────────

export type MoveSlots = { ok: true; from: string; to: string; slots: string[]; current: string; server_now: string };

/** Free times for moving this booking: seven days from `from` (YYYY-MM-DD, Lagos), its current time left out. */
export const staffMoveSlots = (bookingId: string, from: string | null, deps: Partial<Deps> = {}) =>
  rpc<MoveSlots>('app_teleconsult_staff_move_slots', { p_booking: bookingId, p_from: from }, deps);

/** A refusal to move, in words for staff (nothing was changed). */
export function moveRefusal(r: { error: string; booking_status?: string }): string {
  switch (r.error) {
    case 'reason': return 'Give the reason for the change (3 to 300 characters). The patient does not see it.';
    case 'slot_taken': return 'That time has just been taken, or is no longer free. Nothing was changed. Choose another time.';
    case 'same_time': return 'That is the booking\'s current time.';
    case 'started': return 'The appointment time has started or passed, so it cannot be moved.';
    case 'not_movable': return 'Only a held or confirmed booking can be moved. A lapsed hold is booked again; a cancelled or refunded one cannot be moved.';
    default: return 'Nothing was changed. Refresh and try again.';
  }
}

type MoveResult = { ok: true; starts_at: string; ends_at: string; moved_from: string } | { ok: false; error: string; booking_status?: string };

/** Move a booking to a free time of the same clinician. Throws a TeleconsultError with the reason if refused. */
export async function staffReschedule(bookingId: string, startsAt: string, reason: string, deps: Partial<Deps> = {}) {
  const r = await rpc<MoveResult>('app_teleconsult_staff_reschedule', { p_booking: bookingId, p_starts: startsAt, p_reason: reason }, deps);
  if (!r.ok) throw new TeleconsultError(moveRefusal(r), 'server');
  return r;
}


// ── Phase 4: the clinical side (the booking's clinician; the server checks it) ──

export interface ClinicalState {
  ok: true;
  booking_status: string;
  recording_consent: boolean | null;
  recording_consent_at: string | null;
  /** NULL: the sound may be turned into text now; otherwise why not. */
  recording_refusal: 'no_consent' | 'signed' | 'phone' | 'not_in_call' | null;
  identity_checked_at: string | null;
  identity_checked_by_name: string | null;
  note_draft: Record<string, unknown> | null;
  note_draft_at: string | null;
  encounter_id: string | null;
  signed_at: string | null;
  signed_by_name: string | null;
  summary_text: string | null;
  summary_released_at: string | null;
  transcript_parts: number;
  transcript_seconds: number | string;
  /** The number for the next recorded minute. */
  transcript_next_seq: number;
  call: StaffCallView;
}

export type ClinicalResult = ClinicalState | { ok: false; error: string; booking_status?: string };

export interface TranscriptPart { seq: number; seconds: number | string; utterances: { who: 'clinician' | 'patient'; start: number; text: string }[] }

export const clinicalState = (bookingId: string, deps: Partial<Deps> = {}) =>
  rpc<ClinicalState>('app_teleconsult_clinical_state', { p_booking: bookingId }, deps);
export const markIdentityChecked = (bookingId: string, deps: Partial<Deps> = {}) =>
  rpc<ClinicalResult>('app_teleconsult_identity_checked', { p_booking: bookingId }, deps);
export const saveNoteDraft = (bookingId: string, draft: Record<string, unknown>, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; saved_at: string } | { ok: false; error: string }>('app_teleconsult_save_note_draft', { p_booking: bookingId, p_draft: draft }, deps);
export async function getTranscript(bookingId: string, deps: Partial<Deps> = {}): Promise<TranscriptPart[]> {
  const r = await rpc<{ ok: true; parts: TranscriptPart[] }>('app_teleconsult_transcript', { p_booking: bookingId }, deps);
  return r.parts ?? [];
}
export const signTeleconsult = (bookingId: string, encounterId: string, deps: Partial<Deps> = {}) =>
  rpc<ClinicalResult>('app_teleconsult_sign', { p_booking: bookingId, p_encounter: encounterId }, deps);
export const releaseSummary = (bookingId: string, text: string, deps: Partial<Deps> = {}) =>
  rpc<ClinicalResult>('app_teleconsult_release_summary', { p_booking: bookingId, p_text: text }, deps);

/** One release of the patient's summary (20270121100000). */
export interface SummaryVersion {
  version: number;
  text: string;
  sha256: string;
  released_at: string;
  released_by_name: string | null;
  /** Released before the history was kept: copied in when the file ran. */
  backfilled: boolean;
}
/** One paper as it stands now, or one version of it (20270125100000). */
export interface PaperRelease {
  key: string;
  kind: PaperKind;
  version: number;
  withdrawn: boolean;
  content: PaperContent | null;
  sha256: string | null;
  released_at: string;
  released_by_name: string | null;
}
export type PapersResult = { ok: true; papers: PaperRelease[]; released?: number } | { ok: false; error: string; detail?: string };
/** Release papers to the patient's page (the signing clinician, after signing). Unchanged papers are not released again. */
export const releasePapers = (bookingId: string, papers: ReleasePaper[], deps: Partial<Deps> = {}) =>
  rpc<PapersResult>('app_teleconsult_release_papers', { p_booking: bookingId, p_papers: papers }, deps);
/** Take a paper off the patient's page (the history keeps it). */
export const withdrawPaper = (bookingId: string, key: string, deps: Partial<Deps> = {}) =>
  rpc<PapersResult>('app_teleconsult_withdraw_paper', { p_booking: bookingId, p_key: key }, deps);
/** Every version of every paper, newest first (the booking's clinician or a hospital admin). */
export async function getPaperHistory(bookingId: string, deps: Partial<Deps> = {}): Promise<PaperRelease[]> {
  const r = await rpc<{ ok: true; versions: PaperRelease[] }>('app_teleconsult_paper_history', { p_booking: bookingId }, deps);
  return Array.isArray(r.versions) ? r.versions : [];
}
/** A refusal of the papers functions, in words for the clinician. */
export function papersRefusal(r: { error: string; detail?: string }): string {
  switch (r.error) {
    case 'not_signed': return 'Sign the note first; then release the papers.';
    case 'too_many': return 'At most 20 papers can be on the patient\'s page for one consultation. Take one off first.';
    case 'not_released': return 'That paper is not on the patient\'s page.';
    case 'bad_payload': return `A paper could not be released (${r.detail ?? 'damaged'}). Check it has at least one line, and try again.`;
    default: return 'The papers could not be released. Try again.';
  }
}

/** Every summary released for a booking, newest first (the booking's clinician or a hospital admin). */
export async function getSummaryHistory(bookingId: string, deps: Partial<Deps> = {}): Promise<SummaryVersion[]> {
  const r = await rpc<{ ok: true; versions: SummaryVersion[] }>('app_teleconsult_summary_history', { p_booking: bookingId }, deps);
  return Array.isArray(r.versions) ? r.versions : [];
}

export type OutcomeKind = 'no_show_patient' | 'no_show_clinician' | 'technical_failure';
export const setOutcome = (bookingId: string, outcome: OutcomeKind, note: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; booking_status: string } | { ok: false; error: string; booking_status?: string }>(
    'app_teleconsult_set_outcome', { p_booking: bookingId, p_outcome: outcome, p_note: note.trim() || null }, deps);

/** A refusal of the clinical functions, in words for the clinician. */
export function clinicalRefusal(r: { error: string; booking_status?: string }): string {
  switch (r.error) {
    case 'not_in_call': return 'The patient has not been let into the call yet.';
    case 'signed': case 'already_signed': return 'This note is already signed. Add anything further as a new entry in the patient\'s record.';
    case 'call_open': return 'End the consultation first, then sign the note.';
    case 'identity_not_checked': return 'Confirm the patient\'s identity (name and date of birth) before signing.';
    case 'not_matched': return 'Match this booking to the patient\'s record first.';
    case 'not_signed': return 'Sign the note first; then release the summary.';
    case 'length': return 'The summary must be 20 to 6,000 characters.';
    case 'shape': return 'The note could not be saved (too long or damaged). Shorten it and try again.';
    case 'too_early': return 'It is too early to record that: wait until 15 minutes after the start time.';
    case 'patient_came': return 'The patient joined, so this was not a no-show.';
    case 'clinician_came': return 'The clinician joined, so this was not a clinician no-show.';
    case 'note': return 'Say what went wrong (3 to 300 characters).';
    case 'outcome': return 'Choose an outcome.';
    case 'status': return `Nothing was changed: the booking is already "${(r.booking_status ?? 'closed').replace(/_/g, ' ')}".`;
    default: return 'Nothing was changed. Refresh and try again.';
  }
}

// ── Staff alerts and the keeping periods (20270113100000) ─────────────────────

export const RECEIPT_PICTURE_DELETED = 'This receipt picture was deleted 90 days after the payment was decided, as the practice keeps them. The payer, amount, date and bank reference are kept.';

/** Recent patient actions this person should know about (newer than `after`). */
export async function fetchAlerts(after: number, deps: Partial<Deps> = {}): Promise<TeleAlert[]> {
  const r = await rpc<{ ok: boolean; items?: unknown[] }>('app_teleconsult_alerts', { p_after: Math.max(0, Math.floor(after || 0)) }, deps);
  return (r?.items ?? []).filter(isTeleAlert);
}

/** The first device to claim an alert pushes it; everyone else gets ok: false. */
export const claimAlert = (eventId: number, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; recipients: string[] } | { ok: false; error: string }>('app_teleconsult_claim_alert', { p_event: eventId }, deps);

/** Push to staff phones through the existing push function. Never to patients. Failure is silent: the bell still shows it. */
export async function pushToStaff(userIds: string[], payload: PushNotificationPayload, deps: Partial<Deps> = {}): Promise<boolean> {
  const d = { ...defaultDeps(), ...deps };
  if (!d.supabase || !d.online() || userIds.length === 0) return false;
  try {
    const { error } = await d.supabase.functions.invoke('send-push-notification', { body: { userIds: userIds.slice(0, 100), payload } });
    return !error;
  } catch {
    return false;
  }
}

export interface RetentionStatus {
  ok: true;
  receipt_picture_days: number;
  transcript_days: number;
  unfinished_days: number;
  last_run_at: string | null;
  last_run: { receipt_pictures: number; transcripts: number; bookings: number } | null;
  nightly: boolean;
}
export const retentionStatus = (hospitalId: string, deps: Partial<Deps> = {}) =>
  rpc<RetentionStatus>('app_teleconsult_retention_status', { p_hospital: hospitalId }, deps);

/** "Ready to open?": the lockdown and how many staff can check receipts (20270114100000). */
export const serverReadiness = (hospitalId: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; lockdown: boolean | null; payment_checkers: number }>('app_teleconsult_readiness', { p_hospital: hospitalId }, deps);

// ── Practice bookings (20270117100000) ────────────────────────────────────

export interface PracticeInput { hospitalId: string; clinicianId: string; inMinutes: number; patientName?: string; phone?: string; visitKind?: 'new' | 'follow_up' }
export type PracticeResult =
  | { ok: true; id: string; reference: string; token: string; pin: string; starts_at: string; ends_at: string; amount: number }
  | { ok: false; error: 'payload' | 'not_set_up' | 'clinician' | 'too_many'; detail?: string };

/** A practice booking: the link token and PIN come back once. */
export function createPractice(p: PracticeInput, deps: Partial<Deps> = {}) {
  const body: Record<string, string | number> = { hospitalId: p.hospitalId, clinicianId: p.clinicianId, inMinutes: p.inMinutes };
  if (p.patientName?.trim()) body.patientName = p.patientName.trim();
  if (p.phone?.trim()) body.phone = p.phone.trim();
  if (p.visitKind) body.visitKind = p.visitKind;
  return rpc<PracticeResult>('app_teleconsult_create_rehearsal', { p: body }, deps);
}

export function practiceRefusal(r: Extract<PracticeResult, { ok: false }>): string {
  switch (r.error) {
    case 'not_set_up': return 'Save the video consultation settings first (Settings tab).';
    case 'clinician': return 'That doctor does not take video consultations. Add them under Settings first.';
    case 'too_many': return 'Fifty practice bookings have been made today. Use one of those, or try again tomorrow.';
    default: return r.detail === 'phone' ? 'Enter a Nigerian mobile number, or leave the made-up one.'
      : r.detail === 'patientName' ? 'Enter a name of 2 to 120 letters.'
      : r.detail === 'inMinutes' ? 'Choose a start from 1 to 240 minutes from now.' : 'Check the form and try again.';
  }
}

/** The mark a signed practice note carries instead of a record entry (the server checks it). */
export const practiceNoteId = (encounterId: string) => `practice-${encounterId}`.slice(0, 64);

// ── Pilot: booking by invitation (20270115100000) ──────────────────────────

export const INVITE_DAYS = 14;
export type InviteStatus = 'open' | 'used' | 'expired' | 'revoked';
export interface TeleInvite {
  id: string;
  phone: string;
  patient_name: string | null;
  patient_id: string | null;
  clinician_id: string | null;
  clinician_name: string | null;
  created_by_name: string | null;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  booking_id: string | null;
  booking_reference: string | null;
  revoked_at: string | null;
  revoked_by_name: string | null;
  status: InviteStatus;
  /** A follow-up invitation made from a signed booking (20270118200000); absent before that file. */
  visit_kind?: 'follow_up' | null;
  /** The suggested date (YYYY-MM-DD, Lagos), shown to the patient. */
  around?: string | null;
  from_booking_id?: string | null;
  from_reference?: string | null;
}
export interface InviteInput { hospitalId: string; phone: string; patientName?: string; patientId?: string; clinicianId?: string }

/** A Nigerian mobile number, as the server checks it (app_teleconsult_phone_key). */
export function invitePhoneOk(phone: string): boolean {
  return /^(\+234|234|0)?[789][01]\d{8}$/.test((phone || '').replace(/[\s().-]/g, ''));
}

export const setInviteOnly = (hospitalId: string, on: boolean, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; invite_only: boolean }>('app_teleconsult_set_invite_only', { p_hospital: hospitalId, p_on: on }, deps);

/** The token comes back once: build the link from it straight away. */
export function createInvite(p: InviteInput, deps: Partial<Deps> = {}) {
  const body: Record<string, string> = { hospitalId: p.hospitalId, phone: p.phone.trim() };
  if (p.patientName?.trim()) body.patientName = p.patientName.trim();
  if (p.patientId) body.patientId = p.patientId;
  if (p.clinicianId) body.clinicianId = p.clinicianId;
  return rpc<{ ok: true; id: string; token: string; expires_at: string }>('app_teleconsult_create_invite', { p: body }, deps);
}

export async function listInvites(hospitalId: string, deps: Partial<Deps> = {}): Promise<TeleInvite[]> {
  const r = await rpc<{ ok: true; items: TeleInvite[] }>('app_teleconsult_invites', { p_hospital: hospitalId }, deps);
  return r?.items ?? [];
}

/**
 * Invite the patient of a signed booking for a follow-up by video (20270118200000).
 * The server takes the phone, name, record and doctor from the booking. The token
 * comes back once: build the link from it straight away.
 */
export type FollowUpInviteResult =
  | { ok: true; id: string; token: string; expires_at: string; around: string; phone: string; patient_name: string; clinician_name: string | null }
  | { ok: false; error: 'open'; id: string; expires_at: string; around: string | null }
  | { ok: false; error: 'practice' | 'not_signed' | 'weeks' | 'phone' };
export const followUpInvite = (bookingId: string, weeks: number, deps: Partial<Deps> = {}) =>
  rpc<FollowUpInviteResult>('app_teleconsult_followup_invite', { p_booking: bookingId, p_weeks: weeks }, deps);

/** Why a follow-up invitation could not be made, in plain words. */
export function followUpRefusal(r: Exclude<FollowUpInviteResult, { ok: true }>): string {
  switch (r.error) {
    case 'open': return `An invitation for this follow-up is already open (works until ${lagosDateTime(r.expires_at)}). Revoke it on the Invitations tab to make a new one.`;
    case 'practice': return 'This is a practice booking: no real invitation is made.';
    case 'not_signed': return 'Sign the note first.';
    case 'weeks': return 'Choose 1, 2, 4 or 6 weeks.';
    case 'phone': return 'The booking has no usable mobile number. Invite the patient from the Invitations tab instead.';
  }
}

export const revokeInvite = (id: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; already?: boolean } | { ok: false; error: 'used' }>('app_teleconsult_revoke_invite', { p_id: id }, deps);

/** Days after signing that the transcript is kept (mirrors app_teleconsult_keep). */
// ── The Report tab (20270119100000) ───────────────────────────────────────

/** The report for Lagos days from..to (both included), optionally one clinician. Practice bookings are left out by the server. */
export async function fetchReport(q: { hospitalId: string; from: string; to: string; clinicianId?: string | null }, deps: Partial<Deps> = {}): Promise<TeleReport> {
  const r = await rpc<unknown>('app_teleconsult_report', { p_hospital: q.hospitalId, p_from: q.from, p_to: q.to, p_clinician: q.clinicianId || null }, deps);
  if (!isTeleReport(r)) throw new TeleconsultError('The server sent a report this app cannot read. Refresh the app and try again.', 'server');
  return r;
}

export const TRANSCRIPT_KEEP_DAYS = 30;
export function transcriptDeleted(signedAt: string | null | undefined, parts: number, now: number = Date.now()): boolean {
  if (!signedAt || parts > 0) return false;
  return now - new Date(signedAt).getTime() > TRANSCRIPT_KEEP_DAYS * 86_400_000;
}
