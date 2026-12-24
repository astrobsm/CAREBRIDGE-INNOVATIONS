/**
 * Staff alerts for teleconsultations (master prompt section 11; owner's
 * choice 23 Dec 2026: no new keys).
 *
 * What patients did lately comes from app_teleconsult_alerts (server checks
 * who sees what). The first open staff device to see a new alert claims it
 * (app_teleconsult_claim_alert) and pushes it to the people the server names.
 * Alerts carry the booking reference, the doctor and the time: never the
 * patient's name, phone or reason, because a push passes through the phone
 * makers' push services and shows on a locked screen.
 *
 * Nothing here ever messages a patient.
 */

import type { PushNotificationPayload } from '../../../services/webPushService';
import { lagosDateTime } from '../timezone';

export const ALERT_EVENTS = ['reserved', 'proof_submitted', 'cancelled_by_patient', 'rescheduled_by_patient', 'patient_waiting'] as const;
export type AlertEvent = (typeof ALERT_EVENTS)[number];

export interface TeleAlert {
  id: number;
  at: string;
  event: AlertEvent;
  booking_id: string;
  reference: string;
  starts_at: string;
  clinician_id: string;
  clinician_name: string;
  for_me: boolean;
  /** A practice booking (staff training, 20270117100000). */
  practice?: boolean;
}

/** How often an open staff device asks for new alerts. */
export const ALERT_POLL_MS = 60_000;
/** Alerts older than this are shown in the bell but never pushed (the server refuses too). */
export const PUSH_FRESH_MS: Record<AlertEvent, number> = {
  reserved: 6 * 3600_000,
  proof_submitted: 6 * 3600_000,
  cancelled_by_patient: 6 * 3600_000,
  rescheduled_by_patient: 6 * 3600_000,
  patient_waiting: 20 * 60_000,
};
/** The bell keeps a week (the server returns no more). */
export const ALERT_KEEP_MS = 7 * 24 * 3600_000;
export const ALERT_MAX = 50;

export function isTeleAlert(x: unknown): x is TeleAlert {
  const a = x as Partial<TeleAlert> | null;
  return !!a && typeof a.id === 'number' && typeof a.at === 'string' && typeof a.reference === 'string'
    && typeof a.booking_id === 'string' && (ALERT_EVENTS as readonly string[]).includes(String(a.event));
}

export function alertTitle(a: TeleAlert): string {
  return a.practice ? `Practice: ${baseTitle(a)}` : baseTitle(a);
}

function baseTitle(a: TeleAlert): string {
  switch (a.event) {
    case 'reserved': return 'New teleconsultation booking';
    case 'proof_submitted': return 'Receipt to check';
    case 'cancelled_by_patient': return 'Teleconsultation cancelled';
    case 'rescheduled_by_patient': return 'Teleconsultation moved';
    case 'patient_waiting': return 'Patient waiting in the call';
  }
}

export function alertText(a: TeleAlert): string {
  return a.practice ? `Practice booking. ${baseText(a)}` : baseText(a);
}

function baseText(a: TeleAlert): string {
  const when = a.starts_at ? lagosDateTime(a.starts_at) : '';
  const doctor = a.for_me ? 'with you' : `with ${a.clinician_name}`;
  switch (a.event) {
    case 'reserved': return `${a.reference} ${doctor}, ${when}. Waiting for payment.`;
    case 'proof_submitted': return `${a.reference} (${when}): the patient sent a receipt. Check it under Payments.`;
    case 'cancelled_by_patient': return `${a.reference} ${doctor}, ${when}, was cancelled by the patient.`;
    case 'rescheduled_by_patient': return `${a.reference} ${doctor} was moved by the patient to ${when}.`;
    case 'patient_waiting': return `${a.reference}: the patient is waiting for you to join the call.`;
  }
}

/** Where a tap on the alert goes (inside the app only). */
export function alertLink(a: TeleAlert): string {
  const id = encodeURIComponent(a.booking_id);
  switch (a.event) {
    case 'proof_submitted': return '/teleconsultations?tab=payments';
    case 'patient_waiting': return `/teleconsultations/call/${id}`;
    default: return `/teleconsultations?tab=bookings&booking=${id}`;
  }
}

/** Worth asking the server to push (it checks again). */
export function pushable(a: TeleAlert, now: number = Date.now()): boolean {
  const age = now - new Date(a.at).getTime();
  return Number.isFinite(age) && age >= -60_000 && age <= PUSH_FRESH_MS[a.event];
}

export function pushPayload(a: TeleAlert): PushNotificationPayload {
  return {
    title: alertTitle(a),
    body: alertText(a),
    tag: `tc-alert-${a.id}`,
    data: { url: alertLink(a) },
    requireInteraction: a.event === 'patient_waiting',
  };
}

/** New items first; one per id; at most a week and ALERT_MAX items. */
export function mergeAlerts(old: TeleAlert[], incoming: TeleAlert[], now: number = Date.now()): TeleAlert[] {
  const byId = new Map<number, TeleAlert>();
  for (const a of [...incoming, ...old]) if (isTeleAlert(a) && !byId.has(a.id)) byId.set(a.id, a);
  return [...byId.values()]
    .filter(a => now - new Date(a.at).getTime() <= ALERT_KEEP_MS)
    .sort((x, y) => y.id - x.id)
    .slice(0, ALERT_MAX);
}

export const unreadCount = (items: TeleAlert[], seenId: number): number => items.filter(a => a.id > seenId).length;

/** The last alert this person has seen, per user on this device. */
export const seenKey = (userId: string) => `tc-alerts-seen:${userId}`;
export function readSeen(userId: string, store: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): number {
  try { const n = Number(store?.getItem(seenKey(userId)) ?? 0); return Number.isFinite(n) && n > 0 ? n : 0; } catch { return 0; }
}
export function writeSeen(userId: string, id: number, store: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try { store?.setItem(seenKey(userId), String(id)); } catch { /* private mode: the count resets */ }
}
