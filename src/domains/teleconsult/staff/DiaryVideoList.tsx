/**
 * The diary's list view (the default on phones) has its own table of
 * appointments; video consultations sit above it as a short strip of the next
 * seven days, so they are not hidden from staff who never open the calendar.
 */

import { Video } from 'lucide-react';
import { lagosDateTime } from '../timezone';
import { isActiveBooking, PAYMENT_STATUS_LABEL, type TeleconsultBooking } from '../types';

export default function DiaryVideoList({ bookings, search, onOpen, now = new Date() }: {
  bookings: TeleconsultBooking[];
  search?: string;
  onOpen: (b: TeleconsultBooking) => void;
  now?: Date;
}) {
  const q = (search || '').trim().toLowerCase();
  const until = now.getTime() + 7 * 864e5;
  const rows = bookings
    .filter(b => isActiveBooking(b, now))
    .filter(b => { const t = new Date(b.starts_at).getTime(); return t >= now.getTime() - 3600e3 && t <= until; })
    .filter(b => !q || b.patient_name.toLowerCase().includes(q) || b.reference.toLowerCase().includes(q) || (b.phone || '').includes(q))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  if (rows.length === 0) return null;
  return (
    <section className="border-b border-gray-200 bg-teal-50/40 px-4 py-3 md:px-6" data-testid="diary-video-list" aria-labelledby="diary-video-title">
      <h2 id="diary-video-title" className="flex items-center gap-2 text-sm font-semibold text-teal-900">
        <Video size={16} aria-hidden="true" /> Video consultations, next 7 days ({rows.length})
      </h2>
      <ul className="mt-2 space-y-1.5">
        {rows.map(b => {
          const paid = b.payment_status === 'confirmed' || b.payment_status === 'waived';
          return (
            <li key={b.id}>
              <button type="button" onClick={() => onOpen(b)} data-testid="diary-teleconsult"
                className={`w-full min-h-[44px] rounded-lg border border-teal-300 ${b.booking_status === 'held' ? 'border-dashed' : ''} bg-white px-3 py-2 text-left text-sm hover:shadow-sm`}>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-teal-800">{lagosDateTime(b.starts_at)}</span>
                  <span className={`px-1.5 rounded-full text-[11px] font-semibold ${paid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{PAYMENT_STATUS_LABEL[b.payment_status]}</span>
                </span>
                <span className="block truncate font-medium text-gray-900">{b.patient_name}</span>
                <span className="block truncate text-xs text-gray-600">{b.clinician_name} · {b.reference}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
