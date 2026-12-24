/**
 * A patient's video consultations, for the patient record and the team
 * briefing. Read straight from the cloud tables, the way the Bookings tab
 * reads them (row-level security keeps them to the staff member's hospital).
 *
 * The signed note is already in the record: signing writes a 'telemedicine'
 * encounter (notes/TeleNotePanel.tsx), so this adds what the record does not
 * have: upcoming visits, visits that did not happen, payment, the outcome and
 * any follow-up invitation. Practice bookings are never shown. Nothing here
 * reads a transcript.
 */
import {
  BOOKING_COLUMNS, defaultDeps, explainTeleconsultError, TeleconsultError, type Deps,
} from '../teleconsultService';
import {
  BOOKING_STATUS_LABEL, isActiveBooking, PAYMENT_STATUS_LABEL, shownBookingStatus, VISIT_KIND_LABEL,
  type BookingStatus, type PaymentStatus, type TeleconsultBooking,
} from '../types';

/** One video consultation, as the record shows it. */
export interface PatientVideoVisit {
  id: string;
  reference: string;
  startsAt: string;
  clinicianName: string;
  kindLabel: string;
  status: BookingStatus;
  statusLabel: string;
  payment: PaymentStatus;
  paymentLabel: string;
  /** Still to happen (paid or waiting for payment, and not yet over). */
  upcoming: boolean;
  /** The note is signed: it is in the record as a 'telemedicine' encounter. */
  signedAt: string | null;
  signedByName: string | null;
  encounterId: string | null;
  /** What the clinician wrote when the call did not happen as planned. */
  outcomeNote: string | null;
  /** A follow-up invitation was made: the suggested date (YYYY-MM-DD). */
  followUpAround: string | null;
  /** The clinician recorded that the patient must be seen in person. */
  inPersonNeeded: boolean;
  /** The booking on the Teleconsultations page. */
  link: string;
}

/** The booking events the record uses (never the call's sound or text). */
export const VISIT_EVENTS = ['followup_invited', 'in_person_needed'] as const;
export interface VisitEvent { booking_id: string; event: string; detail: Record<string, unknown> | null }

/** A moved booking lives on as its new booking; an abandoned hold never happened. */
const HIDDEN: ReadonlySet<BookingStatus> = new Set(['rescheduled', 'expired']);

export const MAX_VISITS = 100;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const text = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null);

/** Upcoming visits first (soonest first), then past ones (newest first). */
export function toPatientVisits(bookings: TeleconsultBooking[], events: VisitEvent[], now = new Date()): PatientVideoVisit[] {
  const byBooking = new Map<string, VisitEvent[]>();
  for (const e of events) byBooking.set(e.booking_id, [...(byBooking.get(e.booking_id) ?? []), e]);
  const rows = bookings
    .filter(b => !b.is_rehearsal)
    .map(b => {
      const status = shownBookingStatus(b, now);
      const evs = byBooking.get(b.id) ?? [];
      const around = evs.filter(e => e.event === 'followup_invited').map(e => text(e.detail?.around)).filter((d): d is string => !!d && DAY_RE.test(d));
      const upcoming = isActiveBooking(b, now) && new Date(b.ends_at).getTime() > now.getTime();
      return {
        id: b.id,
        reference: b.reference,
        startsAt: b.starts_at,
        clinicianName: b.clinician_name,
        kindLabel: VISIT_KIND_LABEL[b.visit_kind] ?? 'Video consultation',
        status,
        statusLabel: BOOKING_STATUS_LABEL[status] ?? status,
        payment: b.payment_status,
        paymentLabel: PAYMENT_STATUS_LABEL[b.payment_status] ?? b.payment_status,
        upcoming,
        signedAt: b.signed_at ?? null,
        signedByName: text(b.signed_by_name),
        encounterId: b.encounter_id ?? null,
        outcomeNote: text(b.outcome_note),
        followUpAround: around.sort().at(-1) ?? null,
        inPersonNeeded: evs.some(e => e.event === 'in_person_needed'),
        link: `/teleconsultations?tab=bookings&booking=${encodeURIComponent(b.id)}`,
      } satisfies PatientVideoVisit;
    })
    .filter(v => !HIDDEN.has(v.status));
  const t = (v: PatientVideoVisit) => new Date(v.startsAt).getTime();
  return [
    ...rows.filter(v => v.upcoming).sort((a, b) => t(a) - t(b)),
    ...rows.filter(v => !v.upcoming).sort((a, b) => t(b) - t(a)),
  ];
}

function client(d: Deps) {
  if (!d.online()) throw new TeleconsultError('Needs internet: video consultations are kept online, not on this device.', 'offline');
  if (!d.supabase) throw new TeleconsultError('Teleconsultations need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

async function rows<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explainTeleconsultError(e); }
  if (res.error) throw explainTeleconsultError(res.error);
  return res.data;
}

/** The patient's video consultations (practice bookings left out on the server and again here). */
export async function fetchPatientVisits(patientId: string, deps: Partial<Deps> = {}, now = new Date()): Promise<PatientVideoVisit[]> {
  if (!patientId) return [];
  const sb = client({ ...defaultDeps(), ...deps });
  const bookings = ((await rows(sb.from('teleconsult_bookings').select(BOOKING_COLUMNS)
    .eq('patient_id', patientId).eq('is_rehearsal', false)
    .order('starts_at', { ascending: false }).limit(MAX_VISITS))) ?? []) as unknown as TeleconsultBooking[];
  if (bookings.length === 0) return [];
  const events = ((await rows(sb.from('teleconsult_events').select('booking_id, event, detail')
    .in('booking_id', bookings.map(b => b.id)).in('event', [...VISIT_EVENTS]))) ?? []) as unknown as VisitEvent[];
  return toPatientVisits(bookings, events, now);
}
