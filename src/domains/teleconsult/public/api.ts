/**
 * The patient's pages talk to the server only through these anonymous RPCs,
 * with plain fetch and the anon key: no supabase-js, nothing of the EMR.
 * Every rule (fee, free slots, holds, PIN) is decided by the server
 * (supabase/migrations/20270107100000_teleconsult_booking.sql).
 */

import type { ProofPayload } from '../../home-care/paymentProof';
import type { BookingStatus, CallStatus, PaymentStatus, ProofStatus, VisitKind } from '../types';
import type { LateNotice } from '../content/runningLate';
import type { PaperContent, PaperKind } from '../content/papers';

export class TeleconsultApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'TeleconsultApiError';
  }
}

export interface ApiConfig {
  url: string;
  anonKey: string;
  fetchImpl?: typeof fetch;
}

export interface PublicClinician {
  id: string;
  name: string;
  title: string | null;
  mdcn_number: string | null;
  fee_new: number | null;
  fee_follow_up: number | null;
}

export interface PublicOptions {
  ok: true;
  open: boolean;
  hospitals: { id: string; name: string }[];
  hospital_id: string | null;
  clinicians?: PublicClinician[];
  slot_minutes?: number;
  pay_window_minutes?: number;
  min_lead_hours?: number;
  max_days_ahead?: number;
  free_change_hours?: number;
  emergency_number?: string;
  today?: string;
  server_now?: string;
  /** Booking by invitation only (absent until 20270115100000_teleconsult_pilot_invites.sql is run). */
  invite_only?: boolean;
}

/** What an invitation link fills in. Never the phone number: only its last 4 digits. */
export type InviteResult =
  | {
      ok: true; hospital_id: string; clinician_id: string | null; patient_name: string | null; phone_end: string; expires_at: string;
      /** A follow-up invitation from the doctor (20270118200000), with the suggested date (YYYY-MM-DD). */
      visit_kind?: 'follow_up' | null; around?: string | null;
    }
  | { ok: false; error: 'invalid' | 'closed' | 'rate_limited' };

export type SlotsResult =
  | { ok: true; from: string; to: string; slots: string[]; server_now: string }
  | { ok: false; error: 'closed' | 'clinician' };

export interface BankDetails {
  bank_name: string;
  account_name: string;
  account_number: string;
}

export interface ReservePayload {
  v: 1;
  hospitalId: string;
  clinicianId: string;
  visitKind: VisitKind;
  startsAt: string;
  patient: { fullName: string; dateOfBirth: string; sex: 'male' | 'female' | ''; phone: string; email: string; hospitalNumber: string };
  guardian?: { name: string; relationship: string; phone: string };
  reason: string;
  safetyConfirmed: boolean;
  consent: { accepted: boolean; version: string; hash: string };
  pin: string;
  website: string;
  fillSeconds: number;
  /** A pilot invitation's token (?invite=), when the patient came from one. */
  invite?: string;
}

export type ReserveResult =
  | {
      ok: true; reference: string; token: string; hold_expires_at: string;
      starts_at?: string; ends_at?: string; amount?: number; clinician_name?: string; bank?: BankDetails;
    }
  | { ok: false; error: 'closed' | 'rate_limited' | 'bad_payload' | 'slot_taken' | 'too_many_holds' | 'not_offered' | 'invite_required' | 'invite_invalid' | 'invite_clinician'; detail?: string };

export interface VisitView {
  ok: true;
  /** A practice booking (staff training, 20270117100000). */
  practice?: boolean;
  reference: string;
  patient_name: string;
  hospital_name: string | null;
  clinician: { name: string; title: string | null; mdcn_number: string | null };
  visit_kind: VisitKind;
  starts_at: string;
  ends_at: string;
  booking_status: BookingStatus;
  payment_status: PaymentStatus;
  call_status: CallStatus;
  amount: number;
  hold_expires_at: string;
  bank: BankDetails | null;
  can_cancel: boolean;
  emergency_number: string;
  server_now: string;
  // Phase 2: payment (absent until 20270108100000_teleconsult_payment.sql is run)
  amount_received?: number;
  balance?: number;
  can_upload?: boolean;
  proofs?: VisitProof[];
  review_target_minutes?: number;
  receipt?: VisitReceipt | null;
  refunded_at?: string | null;
  cancel_refunds?: boolean;
  free_change_hours?: number;
  // Rescheduling (absent until 20270109100000_teleconsult_reschedule.sql is run)
  can_reschedule?: boolean;
  reschedules_left?: number;
  moved_from?: string | null;
}

/** A receipt as the patient's page lists it (never the picture). */
export interface VisitProof {
  id: string;
  status: ProofStatus;
  amount: number;
  paid_on: string;
  reference: string | null;
  sent_at: string;
  decided_amount: number | null;
  /** Only when not accepted: the reason staff gave. */
  decision_note: string | null;
}

/** What the downloadable acknowledgement of payment is made from. */
export interface VisitReceipt {
  amount: number;
  payer_name: string | null;
  paid_on: string | null;
  reference: string | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
}

export type ProofResult =
  | VisitView
  | { ok: false; error: 'invalid' | 'pin_required' | 'already_confirmed' | 'closed' | 'rate_limited' }
  | { ok: false; error: 'bad_payload'; detail: string }
  | { ok: false; error: 'too_many'; max: number }
  | { ok: false; error: 'wrong_pin'; attempts_left: number }
  | { ok: false; error: 'locked'; locked_until: string }

export type VisitResult =
  | VisitView
  | { ok: false; error: 'invalid' | 'pin_required' | 'cannot_cancel' }
  | { ok: false; error: 'wrong_pin'; attempts_left: number }
  | { ok: false; error: 'locked'; locked_until: string };

/** Free times to move to (the booking's own time left out). */
export type MoveSlotsResult =
  | { ok: true; from: string; to: string; slots: string[]; current: string; server_now: string }
  | { ok: false; error: 'invalid' | 'pin_required' | 'cannot_reschedule' }
  | { ok: false; error: 'wrong_pin'; attempts_left: number }
  | { ok: false; error: 'locked'; locked_until: string };

export type RescheduleResult =
  | VisitView
  | { ok: false; error: 'invalid' | 'pin_required' | 'cannot_reschedule' | 'slot_taken' | 'same_time' }
  | { ok: false; error: 'wrong_pin'; attempts_left: number }
  | { ok: false; error: 'locked'; locked_until: string };

export const RPC = {
  options: 'app_teleconsult_public_options',
  slots: 'app_teleconsult_public_slots',
  reserve: 'app_teleconsult_reserve',
  visit: 'app_teleconsult_visit',
  cancel: 'app_teleconsult_patient_cancel',
  proof: 'app_teleconsult_submit_proof',
  moveSlots: 'app_teleconsult_reschedule_slots',
  reschedule: 'app_teleconsult_patient_reschedule',
  recording: 'app_teleconsult_patient_recording',
  summary: 'app_teleconsult_patient_summary',
  invite: 'app_teleconsult_public_invite',
  feedbackStatus: 'app_teleconsult_public_feedback_status',
  feedback: 'app_teleconsult_public_feedback',
  late: 'app_teleconsult_public_late',
  papers: 'app_teleconsult_patient_papers',
  photos: 'app_teleconsult_public_photos',
  sendPhoto: 'app_teleconsult_public_send_photo',
} as const;

/** Photos the patient sends before the visit (20270128100000). open false: hide the card. */
export interface SentPhoto { id: string; kind: 'wound' | 'clinical'; body_site: string | null; sent_at: string; thumb: string | null }
export type PhotosResult =
  | { ok: true; open: boolean; count: number; max: number; photos: SentPhoto[] }
  | { ok: false; error: string; detail?: string; max?: number; attempts_left?: number; locked_until?: string };
/** One photo; the photos of one send share seriesId. */
export interface SendPhotoPayload {
  id: string;
  seriesId: string;
  kind: 'wound' | 'clinical';
  bodySite?: string;
  consent: true;
  consentVersion: string;
  dataUrl: string;
  thumbDataUrl: string;
  width: number;
  height: number;
}

/** The prescriptions and test requests released to the patient's page (20270125100000). */
export type PapersResult =
  | {
      ok: true; patient_name: string; date_of_birth: string | null; clinician_name: string; clinician_title: string | null;
      mdcn_number: string | null; reference: string; starts_at: string;
      papers: { key: string; kind: PaperKind; version: number; content: PaperContent; sha256: string; released_at: string }[];
    }
  | { ok: false; error: string };

/** The patient's recording choice (null: not answered yet). */
export type RecordingResult =
  | { ok: true; recording: boolean | null }
  | { ok: false; error: 'invalid' | 'pin_required' | 'ended' | 'version'; recording?: boolean | null }
  | { ok: false; error: 'wrong_pin'; attempts_left: number }
  | { ok: false; error: 'locked'; locked_until: string };

/** The summary the clinician released (summary null: none yet). */
export type SummaryResult =
  | { ok: true; summary: null }
  | { ok: true; summary: string; released_at: string; clinician_name: string; reference: string; starts_at: string }
  | { ok: false; error: string };

/** Feedback after the call (20270122100000): whether to ask, and the answer. */
export type FeedbackState = 'due' | 'given' | 'skipped' | 'not_offered';
export type FeedbackStatusResult =
  | { ok: true; state: FeedbackState }
  | { ok: false; error: string; attempts_left?: number; locked_until?: string };
export type FeedbackPayload =
  | { skip: true }
  | { quality: number; dealtWith: 'yes' | 'partly' | 'no'; useAgain: 'yes' | 'maybe' | 'no'; comment?: string };
export type FeedbackResult =
  | { ok: true; state: 'given' | 'skipped' }
  | { ok: false; error: string; detail?: string; state?: FeedbackState };

/** "The doctor is running late" (20270123100000): late null means no notice. */
export type LateResult =
  | { ok: true; late: (LateNotice & { clinician_name: string }) | null }
  | { ok: false; error: string; attempts_left?: number; locked_until?: string };

export function envConfig(): ApiConfig {
  return {
    url: String(import.meta.env.VITE_SUPABASE_URL || ''),
    anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || ''),
  };
}

export function createTeleconsultApi(cfg: ApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function rpc<T>(fn: (typeof RPC)[keyof typeof RPC], body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new TeleconsultApiError('This page is not connected to the server.', false);
    let res: Response;
    try {
      res = await doFetch(`${base}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
    } catch {
      throw new TeleconsultApiError('No connection. What you typed is kept on this page. Check the connection and try again.', true);
    }
    if (!res.ok) throw new TeleconsultApiError(`The server could not answer (${res.status}). What you typed is kept. Try again in a moment.`, false);
    return (await res.json()) as T;
  }

  return {
    options: (hospitalId?: string | null) => rpc<PublicOptions>(RPC.options, { p_hospital: hospitalId ?? null }),
    slots: (hospitalId: string, clinicianId: string, from: string) =>
      rpc<SlotsResult>(RPC.slots, { p_hospital: hospitalId, p_clinician: clinicianId, p_from: from }),
    reserve: (payload: ReservePayload) => rpc<ReserveResult>(RPC.reserve, { p_payload: payload }),
    visit: (token: string, pin: string) => rpc<VisitResult>(RPC.visit, { p_token: token, p_pin: pin }),
    cancel: (token: string, pin: string) => rpc<VisitResult>(RPC.cancel, { p_token: token, p_pin: pin }),
    submitProof: (token: string, pin: string, proof: ProofPayload) =>
      rpc<ProofResult>(RPC.proof, { p_token: token, p_pin: pin, p_proof: proof }),
    moveSlots: (token: string, pin: string, from: string | null) =>
      rpc<MoveSlotsResult>(RPC.moveSlots, { p_token: token, p_pin: pin, p_from: from }),
    reschedule: (token: string, pin: string, startsAt: string) =>
      rpc<RescheduleResult>(RPC.reschedule, { p_token: token, p_pin: pin, p_starts: startsAt }),
    /** allow null only reads the current choice. */
    recording: (token: string, pin: string, allow: boolean | null, version: string | null = null) =>
      rpc<RecordingResult>(RPC.recording, { p_token: token, p_pin: pin, p_allow: allow, p_version: version }),
    summary: (token: string, pin: string) => rpc<SummaryResult>(RPC.summary, { p_token: token, p_pin: pin }),
    papers: (token: string, pin: string) => rpc<PapersResult>(RPC.papers, { p_token: token, p_pin: pin }),
    invite: (token: string) => rpc<InviteResult>(RPC.invite, { p_token: token }),
    feedbackStatus: (token: string, pin: string) => rpc<FeedbackStatusResult>(RPC.feedbackStatus, { p_token: token, p_pin: pin }),
    sendFeedback: (token: string, pin: string, payload: FeedbackPayload) =>
      rpc<FeedbackResult>(RPC.feedback, { p_token: token, p_pin: pin, p_payload: payload }),
    late: (token: string, pin: string) => rpc<LateResult>(RPC.late, { p_token: token, p_pin: pin }),
    photos: (token: string, pin: string) => rpc<PhotosResult>(RPC.photos, { p_token: token, p_pin: pin }),
    sendPhoto: (token: string, pin: string, photo: SendPhotoPayload) =>
      rpc<PhotosResult>(RPC.sendPhoto, { p_token: token, p_pin: pin, p_photo: photo }),
  };
}

export type TeleconsultApi = ReturnType<typeof createTeleconsultApi>;

/** DRAFT wording (pilot invitations), for the owner's review. */
export const INVITE_ONLY_TEXT = 'Video consultations are by invitation only at the moment. If the clinic has invited you, open the link they sent you. Otherwise, please call the clinic.';
export const INVITE_INVALID_TEXT = 'This invitation link cannot be used: it has been used already, has run out, or was for a different phone number. Use the phone number the clinic has for you, or ask the clinic for a new link.';
/** A follow-up invitation is with the doctor who saw the patient (20270126100000). DRAFT wording. */
export const INVITE_CLINICIAN_TEXT = 'This follow-up is with the doctor who saw you. Choose a time with that doctor. To see a different doctor, please call the clinic.';

/**
 * The doctors a booking page offers. A follow-up invitation offers only the
 * doctor who saw the patient, while that doctor still takes video
 * consultations (the server refuses another doctor then); otherwise everyone.
 */
export function cliniciansForInvite<T extends { id: string }>(clinicians: readonly T[], invite: { visit_kind?: string | null; clinician_id: string | null } | null | undefined): T[] {
  if (invite?.visit_kind !== 'follow_up' || !invite.clinician_id) return [...clinicians];
  const theirs = clinicians.filter(c => c.id === invite.clinician_id);
  return theirs.length ? theirs : [...clinicians];
}

/** Plain-English reasons for the server's refusals. */
export function reserveErrorText(r: Extract<ReserveResult, { ok: false }>, emergency = '112'): string {
  switch (r.error) {
    case 'closed': return 'Online video consultations are not open at the moment. Please call the clinic.';
    case 'rate_limited': return 'Too many bookings were made from this connection in the last hour. Try again later, or call the clinic.';
    case 'slot_taken': return 'Someone has just taken that time. Choose another time; everything else you typed is kept.';
    case 'too_many_holds': return 'This phone number already has two bookings waiting for payment. Pay for one, or wait for a hold to end, before booking another.';
    case 'not_offered': return 'This doctor does not offer that kind of consultation by video. Choose the other kind, or another doctor.';
    case 'invite_required': return INVITE_ONLY_TEXT;
    case 'invite_invalid': return INVITE_INVALID_TEXT;
    case 'invite_clinician': return INVITE_CLINICIAN_TEXT;
    case 'bad_payload': return detailText(r.detail, emergency);
    default: return 'The booking could not be made. Try again.';
  }
}

export function detailText(detail: string | undefined, emergency = '112'): string {
  switch (detail) {
    case 'name': return 'Enter the patient\'s full name.';
    case 'date_of_birth': case 'date': return 'Enter a correct date of birth.';
    case 'sex': return 'Choose the patient\'s sex.';
    case 'phone': return 'Enter a Nigerian mobile number, for example 0803 123 4567.';
    case 'email': return 'Check the email address, or leave it empty.';
    case 'hospital_number': return 'The hospital number is too long.';
    case 'reason': return 'Say briefly why you want the consultation (at least a few words).';
    case 'guardian': return 'For a patient under 18, enter the parent or guardian\'s name, relationship and mobile number.';
    case 'safety': return `Confirm that none of the emergency signs applies. If one does, call ${emergency}.`;
    case 'consent': return 'Read and accept the consent.';
    case 'pin': return 'Choose a 4-digit PIN.';
    case 'pin_weak': return 'Choose a PIN that is harder to guess (not 1111 or 1234).';
    case 'clinician': return 'Choose the doctor again.';
    case 'visit_kind': return 'Choose new consultation or follow-up.';
    default: return 'Some details need checking. Look at the form and try again.';
  }
}
