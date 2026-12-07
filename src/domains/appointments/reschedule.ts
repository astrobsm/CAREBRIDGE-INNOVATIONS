/**
 * Rescheduling an appointment from its details sheet: the same appointment
 * (same number) moves to a new date and time, and the reason is kept in its
 * notes, the way a cancellation reason is. Reminders move with it
 * (updateAppointment re-times them).
 */
import { format } from 'date-fns';
import { formatTime12Hour } from '../../data/clinicLocations';
import { whatsappNumber } from './timetable';

export const RESCHEDULE_REASONS = [
  'Patient asked to change the date',
  'Patient is unwell',
  'Patient is travelling',
  'Surgeon is unavailable',
  'Clinic closed or public holiday',
  'Clash with theatre or an emergency',
  'Results or investigations not ready',
  'Missed the appointment',
  'Other',
] as const;
export type RescheduleReason = (typeof RESCHEDULE_REASONS)[number];

/** Statuses that can still be moved to another day. */
const MOVABLE = new Set(['scheduled', 'confirmed', 'no_show']);
export const canReschedule = (status: string): boolean => MOVABLE.has(status);

/** "2026-12-09" → local midnight on that day (null if not a real date). */
export function dateFromInput(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

/** A Date → "2026-12-09" for a date input, in local time. */
export function dateToInput(d: Date | string): string {
  return format(new Date(d), 'yyyy-MM-dd');
}

function startOf(date: Date, time: string): Date | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time || '');
  if (!m) return null;
  const at = new Date(date);
  at.setHours(Number(m[1]), Number(m[2]), 0, 0);
  return at;
}

export interface RescheduleInput {
  date: string; // yyyy-MM-dd
  time: string; // HH:mm
  reason: string;
  details: string;
}

/** Why the form can't be saved yet, or null when it can. */
export function rescheduleProblem(
  input: RescheduleInput,
  current: { appointmentDate: Date | string; appointmentTime: string },
  now: Date = new Date(),
): string | null {
  const date = dateFromInput(input.date);
  if (!date) return 'Choose the new date.';
  const at = startOf(date, input.time);
  if (!at) return 'Choose the new time.';
  if (at.getTime() <= now.getTime()) return 'The new date and time must be in the future.';
  if (dateToInput(current.appointmentDate) === input.date && current.appointmentTime === input.time) {
    return 'That is the current date and time. Choose a different one.';
  }
  if (!input.reason) return 'Choose a reason for rescheduling.';
  if (input.reason === 'Other' && !input.details.trim()) return 'Write the reason for rescheduling.';
  return null;
}

/** "Patient is travelling — back on the 10th" / "Clinic closed" / the details alone for Other. */
export function reasonText(reason: string, details: string): string {
  const d = details.trim();
  if (reason === 'Other') return d;
  return d ? `${reason} — ${d}` : reason;
}

const when = (date: Date | string, time: string) =>
  `${format(new Date(date), 'EEE d MMM yyyy')} ${formatTime12Hour(time)}`;

/** The line kept in the appointment's notes. */
export function rescheduleNoteLine(args: {
  from: { appointmentDate: Date | string; appointmentTime: string };
  to: { date: Date; time: string };
  reason: string;
  by?: string;
  at?: Date;
}): string {
  const at = args.at ?? new Date();
  return `Rescheduled on ${format(at, 'd MMM yyyy')}${args.by ? ` by ${args.by}` : ''}: `
    + `${when(args.from.appointmentDate, args.from.appointmentTime)} → ${when(args.to.date, args.to.time)}. `
    + `Reason: ${args.reason}`;
}

/** WhatsApp message telling the patient the new time. */
export function rescheduleWhatsAppText(args: {
  patientName: string;
  reference: string;
  place?: string;
  to: { date: Date; time: string };
  reason?: string;
}): string {
  const first = (args.patientName || '').trim().split(/\s+/)[0] || 'there';
  return [
    `Dear ${first},`,
    '',
    `Your appointment${args.reference ? ` (ref ${args.reference})` : ''} has been moved to:`,
    `📅 ${format(args.to.date, 'EEEE, d MMMM yyyy')}`,
    `🕐 ${formatTime12Hour(args.to.time)}`,
    ...(args.place ? [`🏥 ${args.place}`] : []),
    ...(args.reason ? ['', `Reason: ${args.reason}`] : []),
    '',
    'Please reply to confirm, or tell us if this time does not suit you. We apologise for the change.',
    '',
    'CareBridge Health',
  ].join('\n');
}

export function rescheduleWhatsAppUrl(phone: string, text: string): string {
  return `https://wa.me/${whatsappNumber(phone)}?text=${encodeURIComponent(text)}`;
}
