/**
 * Today's video clinic board: what each of the day's video consultations is
 * waiting for, in words. Pure, so it can be tested without a server.
 */

import type { BoardBooking, StaffLate } from '../teleconsultService';
import { staffLateLabel } from '../content/runningLate';

/** Minutes past the start, with nobody in the call, before a booking is overdue. */
export const OVERDUE_AFTER_MIN = 10;

export type BoardPayment = 'paid' | 'waived' | 'receipt' | 'unpaid' | 'refund_due' | 'refunded';
export type BoardCall = 'not_started' | 'waiting' | 'in_call' | 'ended' | 'did_not_happen' | 'cancelled';

export interface BoardRow {
  id: string;
  startsAt: string;
  patient: string;
  doctor: string;
  practice: boolean;
  payment: BoardPayment;
  call: BoardCall;
  /** Since when the patient has been waiting (the call state is 'waiting'). */
  waitingSince: string | null;
  overdue: boolean;
  late: string | null;
  signed: boolean;
}

export const PAYMENT_WORDS: Record<BoardPayment, string> = {
  paid: 'Paid', waived: 'Fee waived', receipt: 'Receipt to check', unpaid: 'Not paid', refund_due: 'Refund due', refunded: 'Refunded',
};
export const CALL_WORDS: Record<BoardCall, string> = {
  not_started: 'Not started', waiting: 'Patient waiting', in_call: 'In the call', ended: 'Ended',
  did_not_happen: 'Did not happen', cancelled: 'Cancelled',
};

export function boardPayment(b: Pick<BoardBooking, 'payment_status'>): BoardPayment {
  switch (b.payment_status) {
    case 'confirmed': return 'paid';
    case 'waived': return 'waived';
    case 'proof_submitted': return 'receipt';
    case 'refund_due': return 'refund_due';
    case 'refunded': return 'refunded';
    default: return 'unpaid';
  }
}

export function boardCall(b: Pick<BoardBooking, 'booking_status' | 'call_status'>): BoardCall {
  if (b.booking_status === 'cancelled' || b.booking_status === 'expired' || b.booking_status === 'rescheduled') return 'cancelled';
  if (['no_show_patient', 'no_show_clinician', 'technical_failure'].includes(b.booking_status)) return 'did_not_happen';
  switch (b.call_status) {
    case 'patient_waiting': return 'waiting';
    case 'in_progress': return 'in_call';
    case 'ended': return 'ended';
    default: return b.booking_status === 'completed' ? 'ended' : 'not_started';
  }
}

export function boardRow(b: BoardBooking, late: StaffLate | undefined, now: Date): BoardRow {
  const call = boardCall(b);
  const live = call === 'not_started' || call === 'waiting';
  return {
    id: b.id,
    startsAt: b.starts_at,
    patient: b.patient_name,
    doctor: b.clinician_name,
    practice: !!b.is_rehearsal,
    payment: boardPayment(b),
    call,
    waitingSince: call === 'waiting' ? b.patient_waiting_at : null,
    // Overdue: a confirmed booking whose time passed 10+ minutes ago and nobody is in the call yet.
    overdue: b.booking_status === 'confirmed' && live && now.getTime() - new Date(b.starts_at).getTime() >= OVERDUE_AFTER_MIN * 60_000,
    late: live && late ? staffLateLabel(late.minutes) : null,
    signed: !!b.signed_at,
  };
}

/** The day's rows by start time; held bookings whose hold ran out (expired) are left off. */
export function boardRows(list: BoardBooking[], late: Map<string, StaffLate>, now: Date): BoardRow[] {
  return list
    .filter(b => b.booking_status !== 'expired')
    .map(b => boardRow(b, late.get(b.id), now))
    .sort((a, z) => a.startsAt.localeCompare(z.startsAt));
}

/** The day's counts for the line at the top of the board. */
export function boardCounts(rows: BoardRow[]): { total: number; waiting: number; inCall: number; overdue: number; unsigned: number } {
  return {
    total: rows.filter(r => r.call !== 'cancelled').length,
    waiting: rows.filter(r => r.call === 'waiting').length,
    inCall: rows.filter(r => r.call === 'in_call').length,
    overdue: rows.filter(r => r.overdue).length,
    unsigned: rows.filter(r => r.call === 'ended' && !r.signed).length,
  };
}

/** The Lagos clinic day (fixed UTC+1, no summer time) as an ISO range. */
export function lagosDayRange(day: string): { fromIso: string; toIso: string } {
  const from = new Date(`${day}T00:00:00+01:00`);
  return { fromIso: from.toISOString(), toIso: new Date(from.getTime() + 864e5).toISOString() };
}
