// An online (public page) booking opened from the diary: details and every
// action the old Clinic Bookings page had, plus confirm and reschedule.

import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Globe,
  MessageCircle,
  Phone,
  XCircle,
} from 'lucide-react';
import { Sheet } from '../../../components/motion';
import {
  CLINIC_LOCATIONS,
  DEFAULT_SLOT_DURATION,
  formatDateForDisplay,
  formatTime12Hour,
  generateTimeSlots,
} from '../../../data/clinicLocations';
import type { PublicClinicBooking } from '../../../types';
import { dateFromDayKey, dayKeyOf, isAwaitingConfirmation, weekdayOfKey } from '../timetable';
import {
  ONLINE_STATUS_COLORS,
  ONLINE_STATUS_LABELS,
  confirmOnlineBooking,
  onlineConfirmationUrl,
  onlineReminderUrl,
  onlineSlotTaken,
  rescheduleOnlineBooking,
  setOnlineBookingStatus,
  type OnlineBookingStatus,
} from '../onlineBookingActions';

/** "Booked" until someone confirms it with the patient, then "Confirmed". */
export function onlineStatusLabel(b: PublicClinicBooking): string {
  if (b.status === 'confirmed') return b.confirmationSentAt ? 'Confirmed' : ONLINE_STATUS_LABELS.confirmed;
  return ONLINE_STATUS_LABELS[b.status];
}

interface Props {
  booking: PublicClinicBooking | null;
  onClose: () => void;
}

export default function OnlineBookingSheet({ booking, onClose }: Props) {
  const [rescheduling, setRescheduling] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRescheduling(false);
    setNewDate(booking?.appointmentDate || '');
    setNewTime(booking?.timeSlot || '');
  }, [booking?.id]);

  // The clinic session for this booking's hospital (its slots and weekday).
  const clinic = useMemo(
    () => (booking ? CLINIC_LOCATIONS.find(c => c.hospitalCode === booking.hospitalCode) : undefined),
    [booking],
  );
  const slotMinutes = clinic?.slotDuration || DEFAULT_SLOT_DURATION;
  const slots = useMemo(
    () => (clinic ? generateTimeSlots(clinic.startTime, clinic.endTime, slotMinutes) : []),
    [clinic, slotMinutes],
  );
  const wrongDay = !!(clinic && newDate && weekdayOfKey(newDate) !== clinic.dayOfWeek);

  const today = dayKeyOf(new Date())!;
  const awaiting = booking ? isAwaitingConfirmation(booking, today) : false;

  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
    } catch (error) {
      console.error('Online booking update failed:', error);
      toast.error('Failed to update the booking');
    } finally {
      setBusy(false);
    }
  };

  const setStatus = (status: OnlineBookingStatus) => {
    if (!booking) return;
    if (status === 'cancelled' && !window.confirm(`Cancel ${booking.fullName}'s booking ${booking.bookingNumber}?`)) return;
    void run(async () => {
      await setOnlineBookingStatus(booking, status);
      onClose();
    }, `Status updated to ${ONLINE_STATUS_LABELS[status]}`);
  };

  const confirm = () => {
    if (!booking) return;
    window.open(onlineConfirmationUrl(booking), '_blank');
    void run(() => confirmOnlineBooking(booking), 'Booking confirmed');
  };

  const saveReschedule = async () => {
    if (!booking || !newDate || !newTime) return;
    if (newDate === booking.appointmentDate && newTime === booking.timeSlot) {
      setRescheduling(false);
      return;
    }
    if (await onlineSlotTaken(booking, newDate, newTime)) {
      if (!window.confirm(`Another online booking already holds ${formatTime12Hour(newTime)} on that day. Book this one there as well?`)) return;
    }
    void run(async () => {
      await rescheduleOnlineBooking(booking, newDate, newTime, slotMinutes);
      setRescheduling(false);
    }, `Moved to ${format(dateFromDayKey(newDate), 'EEE d MMM')} at ${formatTime12Hour(newTime)} — confirm it with the patient`);
  };

  const active = booking ? ['confirmed', 'checked_in'].includes(booking.status) : false;

  return (
    <Sheet open={!!booking} onClose={onClose} label="Online booking" size="lg">
      {close => booking && (
        <div className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <Globe className="h-5 w-5 text-indigo-600" />
              Online booking
            </h2>
            <button onClick={close} className="p-2 hover:bg-gray-100 rounded-lg" title="Close" aria-label="Close">
              <XCircle className="h-5 w-5 text-gray-500" />
            </button>
          </div>

          {awaiting && (
            <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Awaiting confirmation — booked by the patient on the public page and not yet confirmed with them.
            </div>
          )}

          <div className="space-y-4">
            <div className="bg-indigo-50 p-4 rounded-xl">
              <div className="text-sm text-gray-600">Booking reference</div>
              <div className="text-xl font-mono font-bold text-indigo-700">{booking.bookingNumber}</div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-sm text-gray-600">Patient name</div>
                <div className="font-medium">{booking.fullName}</div>
              </div>
              <div>
                <div className="text-sm text-gray-600">Phone</div>
                <div className="font-medium">{booking.phoneNumber}</div>
              </div>
              <div>
                <div className="text-sm text-gray-600">Hospital</div>
                <div className="font-medium">{booking.hospitalName}</div>
              </div>
              <div>
                <div className="text-sm text-gray-600">Status</div>
                <span className={`inline-flex px-2 py-1 rounded-full text-xs font-medium ${ONLINE_STATUS_COLORS[booking.status]}`}>
                  {onlineStatusLabel(booking)}
                </span>
              </div>
              <div>
                <div className="text-sm text-gray-600">Date</div>
                <div className="font-medium">{formatDateForDisplay(dateFromDayKey(booking.appointmentDate))}</div>
              </div>
              <div>
                <div className="text-sm text-gray-600">Time</div>
                <div className="font-medium">
                  {formatTime12Hour(booking.timeSlot)} - {formatTime12Hour(booking.slotEndTime)}
                </div>
              </div>
            </div>

            <div className="border-t pt-4 text-sm text-gray-500 space-y-1">
              <div>Booked: {format(new Date(booking.createdAt), 'PPp')}</div>
              {booking.confirmationSentAt && <div>Confirmed: {format(new Date(booking.confirmationSentAt), 'PPp')}</div>}
              {booking.checkedInAt && <div>Checked in: {format(new Date(booking.checkedInAt), 'PPp')}</div>}
              {booking.completedAt && <div>Attended: {format(new Date(booking.completedAt), 'PPp')}</div>}
              {booking.cancelledAt && <div>Cancelled: {format(new Date(booking.cancelledAt), 'PPp')}</div>}
            </div>

            {/* Reschedule */}
            {active && rescheduling && (
              <div className="border-t pt-4 space-y-3">
                <div className="text-sm font-medium text-gray-700">Reschedule</div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="date"
                    value={newDate}
                    min={today}
                    onChange={e => setNewDate(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                    aria-label="New date"
                    title="New date"
                  />
                  <select
                    value={newTime}
                    onChange={e => setNewTime(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg"
                    aria-label="New time"
                    title="New time"
                  >
                    {!slots.includes(newTime) && newTime && <option value={newTime}>{formatTime12Hour(newTime)}</option>}
                    {slots.map(s => (
                      <option key={s} value={s}>{formatTime12Hour(s)}</option>
                    ))}
                  </select>
                </div>
                {wrongDay && clinic && (
                  <p className="text-xs text-amber-700 flex items-center gap-1">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    This clinic runs on {clinic.dayName}s.
                  </p>
                )}
                <div className="flex gap-2">
                  <button onClick={() => setRescheduling(false)} className="flex-1 px-4 py-2 border border-gray-300 rounded-lg">
                    Back
                  </button>
                  <button
                    onClick={saveReschedule}
                    disabled={busy || !newDate || !newTime}
                    className="flex-1 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Save new time
                  </button>
                </div>
              </div>
            )}

            {/* Actions */}
            {!rescheduling && (
              <div className="border-t pt-4 space-y-3">
                <div className="text-sm font-medium text-gray-700 mb-2">Update status</div>
                <div className="flex flex-wrap gap-2">
                  {awaiting && (
                    <button onClick={confirm} disabled={busy} className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">
                      <CheckCircle2 className="h-4 w-4" />
                      Confirm
                    </button>
                  )}
                  {booking.status === 'confirmed' && (
                    <button onClick={() => setStatus('checked_in')} disabled={busy} className="flex items-center gap-2 px-4 py-2 bg-amber-500 text-white rounded-lg hover:bg-amber-600">
                      <CheckCircle2 className="h-4 w-4" />
                      Check in
                    </button>
                  )}
                  {active && (
                    <button onClick={() => setStatus('completed')} disabled={busy} className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700">
                      <CheckCircle2 className="h-4 w-4" />
                      Mark attended
                    </button>
                  )}
                  {active && (
                    <>
                      <button onClick={() => setStatus('no_show')} disabled={busy} className="flex items-center gap-2 px-4 py-2 bg-red-100 text-red-700 rounded-lg hover:bg-red-200">
                        <AlertTriangle className="h-4 w-4" />
                        No show
                      </button>
                      <button onClick={() => setRescheduling(true)} disabled={busy} className="flex items-center gap-2 px-4 py-2 bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100">
                        <CalendarClock className="h-4 w-4" />
                        Reschedule
                      </button>
                      <button onClick={() => setStatus('cancelled')} disabled={busy} className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200">
                        <XCircle className="h-4 w-4" />
                        Cancel
                      </button>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={`tel:${booking.phoneNumber}`}
                    className="flex items-center gap-2 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 justify-center"
                  >
                    <Phone className="h-5 w-5" />
                    Call
                  </a>
                  <button
                    onClick={() => window.open(onlineReminderUrl(booking), '_blank')}
                    className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 justify-center"
                  >
                    <MessageCircle className="h-5 w-5" />
                    WhatsApp reminder
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
