/**
 * Pure rules for appointment reminders after a reschedule (no database, no
 * browser), used by appointmentService and unit-tested.
 */
import { format } from 'date-fns';
import type { Appointment } from '../types';

/** true when the visit's date or time changed. Pure, so it is unit-tested. */
export function appointmentMoved(before: Pick<Appointment, 'appointmentDate' | 'appointmentTime'>, after: Pick<Appointment, 'appointmentDate' | 'appointmentTime'>): boolean {
  const day = (d: Date | string) => format(new Date(d), 'yyyy-MM-dd');
  return day(before.appointmentDate) !== day(after.appointmentDate) || before.appointmentTime !== after.appointmentTime;
}

/** The appointment's start as a Date (its date plus its HH:mm time). */
export function appointmentStart(a: Pick<Appointment, 'appointmentDate' | 'appointmentTime'>): Date {
  const [h, m] = String(a.appointmentTime || '00:00').split(':').map(Number);
  const d = new Date(a.appointmentDate);
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
}

/** A reminder worth sending: due, before the visit, and the visit still on. Pure, so it is unit-tested. */
export function reminderStillDue(reminderAt: Date, appointment: Pick<Appointment, 'appointmentDate' | 'appointmentTime' | 'status'> | undefined): boolean {
  if (!appointment) return false;
  if (['cancelled', 'no_show', 'completed', 'rescheduled'].includes(String(appointment.status))) return false;
  return reminderAt.getTime() < appointmentStart(appointment).getTime();
}

