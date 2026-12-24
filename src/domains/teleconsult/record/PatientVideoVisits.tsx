/**
 * "Video consultations" in the patient record (Visits tab): upcoming video
 * visits, past ones with their outcome and payment, and any follow-up
 * invitation. Signed notes are in the record already, as 'Telemedicine'
 * visit notes; this list points to them.
 */
import { Link } from 'react-router-dom';
import { RefreshCw, Video } from 'lucide-react';
import { lagosDate, lagosDateTime } from '../timezone';
import { usePatientVideoVisits } from './usePatientVideoVisits';
import type { PatientVideoVisit } from './patientVisits';

const chip = 'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold';
const paidTone = (v: PatientVideoVisit) =>
  v.payment === 'confirmed' || v.payment === 'waived' ? 'bg-emerald-100 text-emerald-800'
    : v.payment === 'refund_due' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900';

function VisitRow({ v }: { v: PatientVideoVisit }) {
  return (
    <li className="px-4 py-3" data-testid="patient-video-visit">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm font-medium text-gray-900">{lagosDateTime(v.startsAt)}</span>
        {v.upcoming && <span className={`${chip} bg-sky-100 text-sky-800`}>Upcoming</span>}
        <span className={`${chip} bg-gray-100 text-gray-800`}>{v.statusLabel}</span>
        <span className={`${chip} ${paidTone(v)}`}>{v.paymentLabel}</span>
      </div>
      <p className="mt-0.5 text-sm text-gray-700">{v.kindLabel} with {v.clinicianName} <span className="text-gray-500">· {v.reference}</span></p>
      {v.signedAt && (
        <p className="mt-0.5 text-xs text-gray-600" data-testid="patient-video-signed">
          Note signed{v.signedByName ? ` by ${v.signedByName}` : ''}: it is with the visit notes above (Telemedicine).
        </p>
      )}
      {v.outcomeNote && <p className="mt-0.5 text-xs text-gray-600">Outcome: {v.outcomeNote}</p>}
      {v.inPersonNeeded && <p className="mt-0.5 text-xs font-medium text-amber-800" data-testid="patient-video-in-person">The doctor asked for an in-person review.</p>}
      {v.followUpAround && <p className="mt-0.5 text-xs text-gray-600" data-testid="patient-video-follow-up">Follow-up invitation made, suggested around {lagosDate(`${v.followUpAround}T12:00:00+01:00`)}.</p>}
      <Link to={v.link} className="mt-1 inline-flex min-h-[44px] items-center text-sm font-medium text-teal-700 hover:underline" data-testid="patient-video-open">
        Open the booking<span className="sr-only"> {v.reference}</span>
      </Link>
    </li>
  );
}

export default function PatientVideoVisits({ patientId }: { patientId: string }) {
  const { state, reload, canManage } = usePatientVideoVisits(patientId);
  if (state.kind === 'hidden') return null;
  if (state.kind === 'error' && state.notInstalled && !canManage) return null;
  const visits = state.kind === 'ready' ? state.visits : [];
  const upcoming = visits.filter(v => v.upcoming).length;
  return (
    <section className="rounded-xl border border-teal-200" aria-labelledby="patient-video-title" data-testid="patient-video-visits">
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <h3 id="patient-video-title" className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <Video size={16} aria-hidden="true" className="text-teal-700" />
          Video consultations{state.kind === 'ready' && visits.length ? ` (${visits.length}${upcoming ? `, ${upcoming} upcoming` : ''})` : ''}
        </h3>
        {state.kind !== 'offline' && (
          <button type="button" onClick={reload} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100" aria-label="Refresh video consultations" data-testid="patient-video-refresh">
            <RefreshCw size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div aria-live="polite">
        {state.kind === 'offline' && <p className="px-4 pb-3 text-sm text-gray-600" data-testid="patient-video-offline">Needs internet: video consultations are kept online, not on this device.</p>}
        {state.kind === 'loading' && <p className="px-4 pb-3 text-sm text-gray-500">Loading video consultations…</p>}
        {state.kind === 'error' && <p className="px-4 pb-3 text-sm text-red-700" data-testid="patient-video-error">{state.message}</p>}
        {state.kind === 'ready' && visits.length === 0 && <p className="px-4 pb-3 text-sm text-gray-500" data-testid="patient-video-none">No video consultations for this patient.</p>}
      </div>
      {visits.length > 0 && <ul className="divide-y divide-gray-100">{visits.map(v => <VisitRow key={v.id} v={v} />)}</ul>}
    </section>
  );
}
