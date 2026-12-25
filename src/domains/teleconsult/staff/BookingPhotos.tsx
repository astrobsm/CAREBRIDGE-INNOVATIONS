/**
 * Photos the patient sent before the video visit (20270128100000), on the
 * staff side: the booking card (behind the "Photos from the patient" badge)
 * and the call page. Thumbnails first; a tap loads the full photo.
 *
 * Once the booking is matched to a patient record the photos are also in that
 * record's "To analyse" list (Wounds & photos), where they are analysed and
 * marked done; until then they wait with the booking.
 */

import { useEffect, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { lagosDate, lagosTime } from '../timezone';
import { getBookingPhoto, listBookingPhotos, type StaffBookingPhoto, type StaffBookingPhotos } from '../teleconsultService';

export const PHOTO_KIND_LABEL: Record<StaffBookingPhoto['kind'], string> = { wound: 'Wound or ulcer', clinical: 'Skin, swelling or other' };

/** Where a photo is now, in words. */
export function photoWhereText(p: Pick<StaffBookingPhoto, 'filed' | 'analysis_status'>, linked: boolean): string {
  if (p.filed) return p.analysis_status === 'analysed' ? 'In the patient\'s record · analysed' : 'In the patient\'s record · to analyse';
  return linked ? 'Being filed in the patient\'s record' : 'Waiting with the booking: match the patient to file it in their record';
}

export default function BookingPhotos({ bookingId, quiet = false }: { bookingId: string; quiet?: boolean }) {
  const [data, setData] = useState<StaffBookingPhotos | null>(null);
  const [error, setError] = useState('');
  const [big, setBig] = useState<{ id: string; url: string | null; loading: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    listBookingPhotos(bookingId)
      .then(r => { if (live) setData(r); })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [bookingId]);

  async function open(p: StaffBookingPhoto) {
    setBig({ id: p.id, url: null, loading: true });
    try {
      const r = await getBookingPhoto(p.id);
      setBig({ id: p.id, url: r.ok ? r.data_url : null, loading: false });
    } catch {
      setBig({ id: p.id, url: null, loading: false });
    }
  }

  // On the call page, nothing is shown unless there are photos.
  if (quiet && (error || !data || data.photos.length === 0)) return null;
  if (error) return <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="alert" data-testid="tc-photos-staff-error">{error}</p>;
  if (!data) return <p className="text-sm text-gray-600" role="status">Loading the photos…</p>;

  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2" data-testid="tc-photos-staff">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Camera size={16} className="text-teal-700" aria-hidden="true" /> Photos from the patient ({data.photos.length})</h3>
      {data.photos.length === 0 ? <p className="text-sm text-gray-600">The patient has not sent any photos.</p> : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {data.photos.map((p, i) => (
            <li key={p.id} className="space-y-1">
              <button type="button" className="block aspect-square w-full overflow-hidden rounded-lg border border-gray-300 bg-gray-50 focus-visible:ring-2 focus-visible:ring-teal-700"
                onClick={() => void open(p)} aria-label={`Open photo ${i + 1} at full size`} data-testid="tc-photos-staff-thumb">
                {p.thumb ? <img src={p.thumb} alt="" className="h-full w-full object-cover" /> : <Camera size={20} className="m-auto text-gray-400" aria-hidden="true" />}
              </button>
              <p className="text-xs text-gray-800">{PHOTO_KIND_LABEL[p.kind]}{p.body_site ? `: ${p.body_site}` : ''}</p>
              <p className="text-xs text-gray-600">Sent {lagosDate(p.sent_at)}, {lagosTime(p.sent_at)}</p>
              <p className="text-xs text-gray-600" data-testid="tc-photos-staff-where">{photoWhereText(p, data.patient_linked)}</p>
            </li>
          ))}
        </ul>
      )}
      {big && (
        <div className="space-y-2 rounded-lg border border-gray-300 bg-gray-50 p-2" data-testid="tc-photos-staff-big">
          <div className="flex justify-end">
            <button type="button" className="min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm inline-flex items-center gap-1.5" onClick={() => setBig(null)}><X size={16} aria-hidden="true" /> Close</button>
          </div>
          {big.loading ? <p className="text-sm text-gray-600" role="status">Loading the photo…</p>
            : big.url ? <img src={big.url} alt="Photo from the patient at full size" className="mx-auto max-h-[80vh] w-auto rounded" />
            : <p className="text-sm text-amber-900" role="alert">The photo could not be loaded. Check the connection and try again.</p>}
        </div>
      )}
      {data.photos.length > 0 && <p className="text-xs text-gray-500">The consent the patient ticked is saved with each photo ({data.photos[0].consent_version}).</p>}
    </section>
  );
}
