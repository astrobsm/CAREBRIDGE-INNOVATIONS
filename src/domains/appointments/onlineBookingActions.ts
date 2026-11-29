/**
 * What staff can do to an online (public page) booking from the diary.
 * Carried over from the old Clinic Bookings page, with the same data
 * effects: a status change stamps checkedInAt / completedAt / cancelledAt
 * and updatedAt on the publicClinicBookings row (cloud sync pushes it).
 * New here: confirm (stamps confirmationSentAt) and reschedule (moves the
 * booking's own date and time).
 */

import { db } from '../../database';
import { calculateSlotEndTime, formatDateForDisplay, formatTime12Hour } from '../../data/clinicLocations';
import type { PublicClinicBooking } from '../../types';
import { dateFromDayKey, whatsappNumber, type DayKey } from './timetable';

export type OnlineBookingStatus = PublicClinicBooking['status'];

export const ONLINE_STATUS_LABELS: Record<OnlineBookingStatus, string> = {
  confirmed: 'Booked',
  checked_in: 'Checked in',
  completed: 'Attended',
  no_show: 'No show',
  cancelled: 'Cancelled',
  rescheduled: 'Rescheduled',
};

export const ONLINE_STATUS_COLORS: Record<OnlineBookingStatus, string> = {
  confirmed: 'bg-blue-100 text-blue-700',
  checked_in: 'bg-amber-100 text-amber-700',
  completed: 'bg-green-100 text-green-700',
  no_show: 'bg-red-100 text-red-700',
  cancelled: 'bg-gray-100 text-gray-500',
  rescheduled: 'bg-purple-100 text-purple-700',
};

/** Same effects as the old page's updateBookingStatus. */
export async function setOnlineBookingStatus(booking: PublicClinicBooking, status: OnlineBookingStatus): Promise<void> {
  const now = new Date();
  const updates: Partial<PublicClinicBooking> = { status, updatedAt: now };
  switch (status) {
    case 'checked_in':
      updates.checkedInAt = now;
      break;
    case 'completed':
      updates.completedAt = now;
      break;
    case 'cancelled':
      updates.cancelledAt = now;
      break;
  }
  await db.publicClinicBookings.update(booking.id, updates);
}

/** Marks the booking as confirmed with the patient. */
export async function confirmOnlineBooking(booking: PublicClinicBooking): Promise<void> {
  const now = new Date();
  await db.publicClinicBookings.update(booking.id, { confirmationSentAt: now, updatedAt: now });
}

/** Is another active online booking already holding this clinic slot? */
export async function onlineSlotTaken(booking: PublicClinicBooking, date: DayKey, time: string): Promise<boolean> {
  const rows = await db.publicClinicBookings
    .where('[hospitalCode+appointmentDate+timeSlot]')
    .equals([booking.hospitalCode, date, time])
    .toArray()
    .catch(() => [] as PublicClinicBooking[]);
  return rows.some(r => r.id !== booking.id && (r.status === 'confirmed' || r.status === 'checked_in'));
}

/**
 * Moves the booking itself to a new date/time (same clinic, same booking
 * number). It needs confirming with the patient again afterwards.
 */
export async function rescheduleOnlineBooking(booking: PublicClinicBooking, date: DayKey, time: string, slotMinutes: number): Promise<void> {
  await db.publicClinicBookings.update(booking.id, {
    appointmentDate: date,
    timeSlot: time,
    slotEndTime: calculateSlotEndTime(time, slotMinutes),
    confirmationSentAt: undefined,
    updatedAt: new Date(),
  });
}

/** The old page's WhatsApp reminder, unchanged. */
export function onlineReminderUrl(booking: PublicClinicBooking): string {
  const message = encodeURIComponent(
    `⏰ APPOINTMENT REMINDER\n\n` +
    `Dear ${booking.fullName},\n\n` +
    `This is a reminder for your upcoming appointment:\n\n` +
    `📋 Reference: ${booking.bookingNumber}\n` +
    `🏥 Hospital: ${booking.hospitalName}\n` +
    `📅 Date: ${formatDateForDisplay(dateFromDayKey(booking.appointmentDate))}\n` +
    `🕐 Time: ${formatTime12Hour(booking.timeSlot)} - ${formatTime12Hour(booking.slotEndTime)}\n\n` +
    `⚠️ Please arrive within 5 minutes of your scheduled time.\n\n` +
    `CareBridge Health`
  );
  return `https://wa.me/${whatsappNumber(booking.phoneNumber)}?text=${message}`;
}

/** WhatsApp message confirming the booking with the patient. */
export function onlineConfirmationUrl(booking: PublicClinicBooking): string {
  const message = encodeURIComponent(
    `✅ APPOINTMENT CONFIRMED\n\n` +
    `Dear ${booking.fullName},\n\n` +
    `Your appointment is confirmed:\n\n` +
    `📋 Reference: ${booking.bookingNumber}\n` +
    `🏥 Hospital: ${booking.hospitalName}\n` +
    `📅 Date: ${formatDateForDisplay(dateFromDayKey(booking.appointmentDate))}\n` +
    `🕐 Time: ${formatTime12Hour(booking.timeSlot)} - ${formatTime12Hour(booking.slotEndTime)}\n\n` +
    `⚠️ Please arrive within 5 minutes of your scheduled time.\n\n` +
    `CareBridge Health`
  );
  return `https://wa.me/${whatsappNumber(booking.phoneNumber)}?text=${message}`;
}
