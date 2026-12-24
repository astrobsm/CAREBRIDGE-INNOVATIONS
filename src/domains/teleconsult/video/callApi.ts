/**
 * The call endpoint (/api/teleconsult-token). Plain fetch, no EMR imports, so
 * the patient's page stays small. The server and the database decide
 * everything; this only carries the answers.
 */

export const CALL_ENDPOINT = '/api/teleconsult-token';

export type CallMode = 'video' | 'audio' | 'phone';

/** The call as the clinician's screen sees it (never the room or identities). */
export interface StaffCallView {
  booking_id: string;
  reference: string;
  starts_at: string;
  ends_at: string;
  call_status: 'not_started' | 'patient_waiting' | 'in_progress' | 'ended';
  call_mode: CallMode;
  patient_waiting_at: string | null;
  admitted_at: string | null;
  ended_at: string | null;
  patient_joined_at: string | null;
  clinician_joined_at: string | null;
  join_opens_at: string;
  join_closes_at: string;
  refusal: JoinRefusal | null;
  server_now: string;
}

export type JoinRefusal = 'not_confirmed' | 'not_paid' | 'too_early' | 'too_late' | 'ended';

export type PatientCallResult =
  | { ok: true; state: 'waiting'; clinician_name: string; clinician_here: boolean; starts_at: string; server_now: string }
  | { ok: true; state: 'admitted'; url: string; token: string; ttl: number; call_mode: CallMode; clinician_name: string; ends_at: string; server_now: string }
  | { ok: true; state: 'phone'; clinician_name: string; server_now: string }
  | { ok: false; error: JoinRefusal; opens_at?: string; server_now?: string }
  | { ok: false; error: 'wrong_pin'; attempts_left: number }
  | { ok: false; error: 'locked'; locked_until: string }
  | { ok: false; error: 'invalid' | 'pin_required' | 'video_not_configured' | 'not_installed' | 'server' | 'not_configured'; message?: string };

export type StaffCallResult =
  | { ok: true; call: StaffCallView; url?: string; token?: string; ttl?: number; room_closed?: boolean }
  | { ok: false; error: JoinRefusal | 'not_matched' | 'not_waiting' | 'not_started' | 'mode'; call?: StaffCallView }
  | { ok: false; error: 'not_allowed' | 'sign_in' | 'not_found' | 'video_not_configured' | 'not_installed' | 'server' | 'not_configured' | 'action' | 'booking'; message?: string };

export type { CaptionResult } from './captions';
import type { CaptionResult } from './captions';

export class CallApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'CallApiError';
  }
}

export interface CallApiConfig {
  fetchImpl?: typeof fetch;
  /** The staff member's access token (staff calls only). */
  bearer?: () => Promise<string | null>;
}

async function post<T>(cfg: CallApiConfig, body: Record<string, unknown>, bearer?: string | null): Promise<T> {
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  let res: Response;
  try {
    res = await doFetch(CALL_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new CallApiError('No connection. Check the internet connection; this page keeps trying.', true);
  }
  let data: unknown = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (data && typeof data === 'object' && 'ok' in data) return data as T;
  if (res.status === 404) return { ok: false, error: 'not_installed' } as T;
  throw new CallApiError(`The call service could not answer (${res.status}). Try again in a moment.`, false);
}

export function createCallApi(cfg: CallApiConfig = {}) {
  return {
    patient: (token: string, pin: string) => post<PatientCallResult>(cfg, { who: 'patient', token, pin }),
    /** Live captions: a 30-second streaming token, only while the patient's yes stands and the call is on. */
    patientCaptions: (token: string, pin: string) => post<CaptionResult>(cfg, { who: 'patient', token, pin, captions: true }),
    staffCaptions: async (bookingId: string) => {
      const bearer = cfg.bearer ? await cfg.bearer() : null;
      if (!bearer) return { ok: false, error: 'sign_in', message: 'Sign in online to use captions.' } as CaptionResult;
      return post<CaptionResult>(cfg, { who: 'staff', action: 'captions', bookingId }, bearer);
    },
    staff: async (action: 'join' | 'state' | 'admit' | 'end' | 'mode', bookingId: string, mode?: CallMode) => {
      const bearer = cfg.bearer ? await cfg.bearer() : null;
      if (!bearer) return { ok: false, error: 'sign_in', message: 'Sign in online to hold a video consultation.' } as StaffCallResult;
      return post<StaffCallResult>(cfg, { who: 'staff', action, bookingId, ...(mode ? { mode } : {}) }, bearer);
    },
  };
}

export type CallApi = ReturnType<typeof createCallApi>;

/** Why the patient cannot join yet, in words. */
export function patientRefusalText(r: Extract<PatientCallResult, { ok: false }>, clock: (iso: string) => string): string {
  switch (r.error) {
    case 'too_early': return r.opens_at ? `You can join from ${clock(r.opens_at)}, 15 minutes before your appointment.` : 'It is too early to join. Come back 15 minutes before your appointment.';
    case 'too_late': return 'The time for this consultation has passed. Please call the clinic.';
    case 'ended': return 'This consultation has ended.';
    case 'not_confirmed': case 'not_paid': return 'Your appointment is not confirmed yet, so the call cannot start. Check the payment section above, or call the clinic.';
    case 'wrong_pin': case 'pin_required': case 'locked': return 'The PIN was not accepted. Reload the page and enter your PIN again.';
    case 'video_not_configured': case 'not_installed': case 'not_configured':
      return 'Video calls are not available right now. Stay by your phone: the doctor will call you on the number you gave.';
    case 'server': return 'The call service did not answer. This page keeps trying.';
    default: return 'This link no longer opens the booking. Please call the clinic.';
  }
}

/** Why the clinician cannot do that, in words. */
export function staffRefusalText(r: Extract<StaffCallResult, { ok: false }>, clock: (iso: string) => string): string {
  switch (r.error) {
    case 'too_early': return r.call ? `The call opens at ${clock(r.call.join_opens_at)} (15 minutes before the start).` : 'It is too early to start the call.';
    case 'too_late': return 'The time for this consultation has passed (30 minutes after the end). Book a new time, or phone the patient.';
    case 'ended': return 'This consultation has been ended.';
    case 'not_confirmed': case 'not_paid': return 'This booking is not confirmed and paid (or waived), so the call cannot start.';
    case 'not_matched': return 'Match this booking to the patient\'s record first (Bookings → Match the patient record), so the consultation is documented in the right chart.';
    case 'not_waiting': return 'The patient is not in the waiting room yet.';
    case 'not_started': return 'The call has not started yet.';
    case 'mode': return 'Choose video, audio or phone.';
    case 'not_allowed': return r.message || 'Only the booked clinician can hold this video consultation.';
    case 'sign_in': return r.message || 'Sign in again to hold the video consultation.';
    case 'not_found': return 'That booking was not found.';
    case 'video_not_configured': return 'Video is not set up on the server yet (the LiveKit keys). Phone the patient instead.';
    case 'not_installed': return 'Video consultations are not switched on in the database yet (run 20270110100000_teleconsult_video.sql).';
    default: return 'The call service did not answer. Try again in a moment.';
  }
}
