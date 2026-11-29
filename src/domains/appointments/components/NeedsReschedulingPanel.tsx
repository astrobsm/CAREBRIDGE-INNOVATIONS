// Visits still on a Thursday at a clinic that moved to Tuesday. Nothing is
// moved automatically: each row offers the patient the Tuesday on WhatsApp,
// and "Move to Tuesday" applies it to that one visit after a confirmation.

import { useState } from 'react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { AlertTriangle, ArrowRight, MessageCircle, Phone } from 'lucide-react';
import { db } from '../../../database';
import { formatTime12Hour } from '../../../data/clinicLocations';
import { updateAppointment } from '../../../services/appointmentService';
import { dateFromDayKey, rescheduleWhatsAppUrl, shortHospitalName, type RescheduleItem } from '../timetable';
import { rescheduleOnlineBooking } from '../onlineBookingActions';

const dayText = (key: string) => format(dateFromDayKey(key), 'EEE d MMM');

async function moveToTuesday(item: RescheduleItem, userId: string): Promise<void> {
  const { date, time } = item.suggestion;
  if (item.kind === 'online') {
    const booking = await db.publicClinicBookings.get(item.id);
    if (!booking) throw new Error('Booking not found');
    await rescheduleOnlineBooking(booking, date, time, item.clinic.slotDuration);
  } else {
    // Same day convention as the booking form: new Date('YYYY-MM-DD').
    const updated = await updateAppointment(item.id, { appointmentDate: new Date(date), appointmentTime: time }, userId);
    if (!updated) throw new Error('Appointment not found');
  }
}

export default function NeedsReschedulingPanel({ items, userId }: { items: RescheduleItem[]; userId?: string }) {
  const [moving, setMoving] = useState<string | null>(null);
  if (items.length === 0) return null;

  const move = async (item: RescheduleItem) => {
    if (!userId) return;
    const { date, time } = item.suggestion;
    const ok = window.confirm(
      `Move ${item.patientName} from ${dayText(item.oldDate)} ${formatTime12Hour(item.oldTime)} ` +
      `to ${dayText(date)} ${formatTime12Hour(time)} at ${item.clinic.hospitalName}?` +
      (item.suggestion.clash ? '\n\nEvery slot in that session is already taken.' : ''),
    );
    if (!ok) return;
    setMoving(item.key);
    try {
      await moveToTuesday(item, userId);
      toast.success(`Moved to ${dayText(date)} at ${formatTime12Hour(time)}`);
    } catch (error) {
      console.error('Move to Tuesday failed:', error);
      toast.error('Could not move this visit');
    } finally {
      setMoving(null);
    }
  };

  return (
    <section className="card card-compact border border-amber-300 bg-amber-50 p-3 sm:p-4" aria-label="Needs rescheduling">
      <h2 className="font-semibold text-amber-900 flex items-center gap-2">
        <AlertTriangle className="w-5 h-5" />
        Needs rescheduling ({items.length})
      </h2>
      <p className="text-sm text-amber-800 mt-0.5">
        These clinics now run on Tuesday. Offer each patient the Tuesday, then move the visit.
      </p>
      <ul className="mt-3 divide-y divide-amber-200">
        {items.map(item => (
          <li key={item.key} className="py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-medium text-gray-900">
                {item.patientName}
                <span className="ml-2 text-xs font-normal text-gray-500">{item.kind === 'online' ? 'Online' : 'Diary'}</span>
              </p>
              <p className="text-sm text-gray-600 flex flex-wrap items-center gap-x-2">
                {item.phone && (
                  <a href={`tel:${item.phone}`} className="inline-flex items-center gap-1 text-blue-700">
                    <Phone className="w-3.5 h-3.5" />
                    {item.phone}
                  </a>
                )}
                <span>{shortHospitalName(item.clinic.hospitalName)}</span>
              </p>
              <p className="text-sm text-gray-700 flex flex-wrap items-center gap-1">
                <span className="line-through text-gray-500">{dayText(item.oldDate)} {formatTime12Hour(item.oldTime)}</span>
                <ArrowRight className="w-3.5 h-3.5" />
                <span className="font-medium">{dayText(item.suggestion.date)} {formatTime12Hour(item.suggestion.time)}</span>
                {item.suggestion.nextWeek && <span className="text-xs text-amber-700">(that week's Tuesday has passed)</span>}
              </p>
            </div>
            <div className="flex gap-2 sm:flex-shrink-0">
              {item.phone && (
                <a
                  href={rescheduleWhatsAppUrl(item)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-green-600 text-white text-sm font-medium hover:bg-green-700"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp
                </a>
              )}
              <button
                onClick={() => move(item)}
                disabled={!userId || moving === item.key}
                className="flex-1 sm:flex-none px-3 py-2 rounded-lg border border-amber-400 bg-white text-sm font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              >
                Move to Tuesday
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
