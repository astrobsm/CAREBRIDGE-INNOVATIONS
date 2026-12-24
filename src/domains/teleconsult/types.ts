/**
 * Teleconsultation shapes. Three separate states, never one field:
 * the booking, its payment and its call (docs/TELECONSULT_PLAN.md §4).
 * No EMR imports: the patient's pages use this file too.
 */

export type BookingStatus =
  | 'held' | 'expired' | 'confirmed' | 'completed' | 'cancelled' | 'rescheduled'
  | 'no_show_patient' | 'no_show_clinician' | 'technical_failure';

export type PaymentStatus =
  | 'unpaid' | 'proof_submitted' | 'confirmed' | 'rejected' | 'underpaid' | 'waived' | 'refund_due' | 'refunded';

export type CallStatus = 'not_started' | 'patient_waiting' | 'in_progress' | 'ended';

export type VisitKind = 'new' | 'follow_up';

export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  held: 'Held, waiting for payment',
  expired: 'Hold ended',
  confirmed: 'Confirmed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  rescheduled: 'Moved to another time',
  no_show_patient: 'Patient did not join',
  no_show_clinician: 'Clinician did not join',
  technical_failure: 'Call failed',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  unpaid: 'Not paid',
  proof_submitted: 'Receipt sent, being checked',
  confirmed: 'Paid',
  rejected: 'Receipt not accepted',
  underpaid: 'Part paid',
  waived: 'No fee (waived)',
  refund_due: 'Refund due',
  refunded: 'Refunded',
};

export const VISIT_KIND_LABEL: Record<VisitKind, string> = {
  new: 'New consultation',
  follow_up: 'Follow-up',
};

/** A booking as staff read it (never the token or PIN hash). */
export interface TeleconsultBooking {
  id: string;
  reference: string;
  hospital_id: string;
  clinician_id: string;
  clinician_name: string;
  patient_id: string | null;
  appointment_id: string | null;
  visit_kind: VisitKind;
  patient_name: string;
  date_of_birth: string;
  sex: 'male' | 'female';
  phone: string;
  email: string | null;
  hospital_number: string | null;
  guardian_name: string | null;
  guardian_relationship: string | null;
  guardian_phone: string | null;
  reason: string;
  starts_at: string;
  ends_at: string;
  fee_quoted: number;
  hold_expires_at: string;
  booking_status: BookingStatus;
  payment_status: PaymentStatus;
  call_status: CallStatus;
  cancel_reason: string | null;
  revoked_at: string | null;
  /** 'revoked' (staff), 'pin_failures' (too many wrong PINs). */
  revoked_reason?: string | null;
  locked_until: string | null;
  // Phase 2: payment (20270108100000_teleconsult_payment.sql)
  amount_received: number;
  payment_confirmed_at: string | null;
  payment_confirmed_by_name: string | null;
  waive_reason: string | null;
  invoice_id: string | null;
  refund_note: string | null;
  refunded_at: string | null;
  refunded_by_name: string | null;
  /** Times the patient moved it (limit: max_reschedules), and times staff did. */
  reschedule_count?: number;
  staff_reschedule_count?: number;
  /** The time before the last move. */
  moved_from?: string | null;
  /** The call (Phase 1 columns, filled by the video functions). */
  call_mode?: 'video' | 'audio' | 'phone' | null;
  ended_at?: string | null;
  /** Phase 4 (20270111100000_teleconsult_clinical.sql). */
  encounter_id?: string | null;
  recording_consent?: boolean | null;
  signed_at?: string | null;
  signed_by_name?: string | null;
  summary_released_at?: string | null;
  /** A practice booking for staff training (20270117100000): never a real patient. */
  is_rehearsal?: boolean;
  outcome_note?: string | null;
  outcome_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export type ProofStatus = 'pending' | 'accepted' | 'rejected';

/** A receipt as staff read it (the picture is fetched on its own: proofImage). */
export interface TeleconsultProof {
  id: string;
  booking_id: string;
  hospital_id: string;
  payer_name: string;
  amount_claimed: number;
  paid_on: string;
  reference: string | null;
  note: string | null;
  mime: string;
  bytes: number;
  same_image_as: string | null;
  late: boolean;
  status: ProofStatus;
  decided_amount: number | null;
  for_refund: boolean;
  decided_at: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  created_at: string;
  /** Set when the picture was deleted after the keeping period (20270113100000). */
  image_deleted_at?: string | null;
}

export interface TeleconsultSettings {
  hospital_id: string;
  enabled: boolean;
  bank_name: string | null;
  account_name: string | null;
  account_number: string | null;
  slot_minutes: number;
  gap_minutes: number;
  min_lead_hours: number;
  max_days_ahead: number;
  pay_window_minutes: number;
  review_target_minutes: number;
  join_before_minutes: number;
  join_after_minutes: number;
  no_show_minutes: number;
  free_change_hours: number;
  max_reschedules: number;
  emergency_number: string;
  /** Booking by invitation only (absent until 20270115100000_teleconsult_pilot_invites.sql is run). */
  invite_only?: boolean;
  updated_by_name: string | null;
  updated_at: string;
}

export interface TeleconsultClinician {
  hospital_id: string;
  user_id: string;
  public_id: string;
  display_name: string;
  title: string | null;
  mdcn_number: string | null;
  fee_new: number | null;
  fee_follow_up: number | null;
  follows_weekly_sessions: boolean;
  active: boolean;
}

export type AvailabilityKind = 'weekly' | 'opening' | 'block';

export interface TeleconsultAvailability {
  id: string;
  hospital_id: string;
  clinician_id: string;
  kind: AvailabilityKind;
  weekday: number | null;
  on_date: string | null;
  until_date: string | null;
  start_time: string | null;
  end_time: string | null;
  note: string | null;
  active: boolean;
}

type HoldFacts = Pick<TeleconsultBooking, 'booking_status' | 'payment_status' | 'hold_expires_at'>;

/** Has this hold run out? Held, nothing waiting to be checked, past its time (app_teleconsult_hold_lapsed). */
export function holdLapsed(b: HoldFacts, now = new Date()): boolean {
  return b.booking_status === 'held' && ['unpaid', 'rejected', 'underpaid'].includes(b.payment_status) && new Date(b.hold_expires_at) <= now;
}

/**
 * Should the patient's page show the cancel / change-the-time rules? Only
 * while the booking can still change (held or confirmed): a finished,
 * cancelled, moved or missed booking showed "0 changes left" before.
 */
export function showsChangeRules(status: BookingStatus): boolean {
  return status === 'held' || status === 'confirmed';
}

/** Is this booking still holding its slot (app_teleconsult_is_active)? A receipt being checked keeps it. */
export function isActiveBooking(b: HoldFacts, now = new Date()): boolean {
  if (b.booking_status === 'confirmed') return true;
  return b.booking_status === 'held' && (b.payment_status === 'proof_submitted' || new Date(b.hold_expires_at) > now);
}

/** What the pages show for a hold. */
export function shownBookingStatus(b: HoldFacts, now = new Date()): BookingStatus {
  return holdLapsed(b, now) ? 'expired' : b.booking_status;
}
