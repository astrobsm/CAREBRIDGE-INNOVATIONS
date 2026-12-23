/**
 * When the Join / Start buttons show. The database decides again on every
 * join (app_teleconsult_join_refusal); these only keep the screens in step.
 */
import type { BookingStatus, CallStatus, PaymentStatus } from '../types';

/** Opens 15 minutes before the start, closes 30 minutes after the end. */
export const JOIN_OPENS_MIN = 15;
export const JOIN_CLOSES_MIN = 30;

export type JoinWindow = 'not_yet_confirmed' | 'before' | 'open' | 'after' | 'ended';

interface CallFacts {
  booking_status: BookingStatus;
  payment_status: PaymentStatus;
  call_status: CallStatus;
  starts_at: string;
  ends_at: string;
}

/** Where the patient's Join button stands. */
export function joinWindow(v: CallFacts, now: number): JoinWindow {
  if (v.call_status === 'ended') return 'ended';
  if (v.booking_status !== 'confirmed' || (v.payment_status !== 'confirmed' && v.payment_status !== 'waived')) return 'not_yet_confirmed';
  if (now < new Date(v.starts_at).getTime() - JOIN_OPENS_MIN * 60_000) return 'before';
  if (now > new Date(v.ends_at).getTime() + JOIN_CLOSES_MIN * 60_000) return 'after';
  return 'open';
}

/** May this person start the video call for this booking now? Only its own clinician. */
export function canStartCall(b: CallFacts & { clinician_id: string }, userId: string | undefined, now: Date): boolean {
  if (!userId || userId !== b.clinician_id) return false;
  return joinWindow(b, now.getTime()) === 'open';
}
