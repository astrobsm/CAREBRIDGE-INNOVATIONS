/**
 * /teleconsultations — the staff screen for video consultations.
 *   Today         the clinic day's video consultations, live (the front desk's board)
 *   Bookings      held (waiting for payment), upcoming, past; match the patient, cancel, waive
 *   Payments      receipts to check, refunds to pay back (payments role)
 *   Invitations   pilot: invite a patient by link (book role)
 *   Availability  weekly times, one-off openings and blocked dates per clinician
 *   Settings      fee, bank account, clinicians, the rules (hospital admin)
 *   Report        appointments, payments, takings, receipt waits, calls (payments role)
 * Online only (no device copy): see teleconsultService.ts.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Video, WifiOff } from 'lucide-react';
import { db } from '../../../database/db';
import { useAuth } from '../../../contexts/AuthContext';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { canTeleconsult } from '../permissions';
import { teleconsultBookLink } from '../route';
import BookingsPanel from './BookingsPanel';
import PaymentsPanel from './PaymentsPanel';
import { listPendingProofs } from '../teleconsultService';
import AvailabilityPanel from './AvailabilityPanel';
import SettingsPanel from './SettingsPanel';
import InvitesPanel from './InvitesPanel';
import ReportPanel from './ReportPanel';
import ClinicBoard from './ClinicBoard';

type Tab = 'today' | 'bookings' | 'payments' | 'invitations' | 'availability' | 'settings' | 'report';

export default function TeleconsultPage() {
  const { user } = useAuth();
  const online = useOnline();
  const [params, setParams] = useSearchParams();
  const role = user?.role;
  const hospitals = useLiveQuery(() => db.hospitals.toArray(), []) ?? [];
  const [hospitalId, setHospitalId] = useState<string>(user?.hospitalId ?? '');
  useEffect(() => { if (!hospitalId && user?.hospitalId) setHospitalId(user.hospitalId); }, [user?.hospitalId, hospitalId]);
  useEffect(() => { if (!hospitalId && hospitals.length === 1) setHospitalId(hospitals[0].id); }, [hospitals, hospitalId]);

  const tab: Tab = (['today', 'bookings', 'payments', 'invitations', 'availability', 'settings', 'report'] as const).find(t => t === params.get('tab')) ?? 'bookings';
  const setTab = (t: Tab) => { const p = new URLSearchParams(params); p.set('tab', t); setParams(p, { replace: true }); };
  const tabs = useMemo(() => ([
    ['today', 'Today', canTeleconsult(role, 'view')],
    ['bookings', 'Bookings', canTeleconsult(role, 'view')],
    ['payments', 'Payments', canTeleconsult(role, 'payments')],
    ['invitations', 'Invitations', canTeleconsult(role, 'book')],
    ['availability', 'Availability', canTeleconsult(role, 'manage') || canTeleconsult(role, 'book')],
    ['settings', 'Settings', canTeleconsult(role, 'manage')],
    ['report', 'Report', canTeleconsult(role, 'payments')],
  ] as const).filter(([, , ok]) => ok), [role]);

  // The count on the Payments tab: receipts waiting to be checked.
  const canPay = canTeleconsult(role, 'payments');
  const [pending, setPending] = useState<number | null>(null);
  const countPending = useCallback(async () => {
    if (!canPay || !hospitalId || !online) return;
    try { setPending((await listPendingProofs(hospitalId)).length); } catch { setPending(null); }
  }, [canPay, hospitalId, online]);
  useEffect(() => { void countPending(); const t = setInterval(() => void countPending(), 30_000); return () => clearInterval(t); }, [countPending]);

  if (!user || !canTeleconsult(role, 'view')) {
    return <div className="p-4"><p className="text-sm text-gray-700">Your role does not include teleconsultations.</p></div>;
  }

  const multiHospital = role === 'super_admin' || !user.hospitalId;
  return (
    <div className="p-3 sm:p-4 max-w-5xl mx-auto w-full min-w-0 space-y-3" data-testid="teleconsult-page">
      <header className="flex flex-wrap items-center gap-2">
        <Video className="text-teal-700" size={24} aria-hidden="true" />
        <h1 className="text-xl font-bold flex-1">Video consultations</h1>
        {multiHospital && (
          <select className="min-h-[44px] rounded-lg border border-gray-300 px-2 text-sm" value={hospitalId} onChange={e => setHospitalId(e.target.value)} aria-label="Hospital" data-testid="tc-staff-hospital">
            <option value="">Choose the hospital…</option>
            {hospitals.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        )}
      </header>
      <p className="text-sm text-gray-600">
        Patients book at <span className="font-mono break-all">{teleconsultBookLink(window.location.origin)}</span>. Booking stays closed until the fee, the bank account, a clinician and their available times are set.
      </p>
      {!online && (
        <p className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="status" data-testid="tc-offline">
          <WifiOff size={18} aria-hidden="true" /> Video consultations work online only, so nothing is confirmed from an out-of-date copy. Connect to see and change them.
        </p>
      )}
      <nav className="flex gap-1 overflow-x-auto border-b border-gray-200" aria-label="Sections">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)} aria-current={tab === k ? 'page' : undefined} data-testid={`tc-tab-${k}`}
            className={`min-h-[44px] shrink-0 whitespace-nowrap px-3 text-sm font-medium border-b-2 ${tab === k ? 'border-teal-700 text-teal-800' : 'border-transparent text-gray-600'}`}>
            {label}
            {k === 'payments' && !!pending && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-xs font-bold text-white" data-testid="tc-pay-count" aria-label={`${pending} waiting`}>{pending}</span>}
          </button>
        ))}
      </nav>
      {!hospitalId ? (
        <p className="text-sm text-gray-700">Choose the hospital.</p>
      ) : online && (
        <>
          {tab === 'today' && <ClinicBoard hospitalId={hospitalId} />}
          {tab === 'bookings' && <BookingsPanel hospitalId={hospitalId} role={role ?? ''} focusId={params.get('booking')} practice={params.get('practice') === '1'} />}
          {tab === 'payments' && canPay && <PaymentsPanel hospitalId={hospitalId} onCount={setPending} />}
          {tab === 'invitations' && canTeleconsult(role, 'book') && <InvitesPanel hospitalId={hospitalId} />}
          {tab === 'availability' && <AvailabilityPanel hospitalId={hospitalId} role={role ?? ''} userId={user.id} />}
          {tab === 'settings' && canTeleconsult(role, 'manage') && <SettingsPanel hospitalId={hospitalId} />}
          {tab === 'report' && canPay && <ReportPanel hospitalId={hospitalId} practiceName={hospitals.find(h => h.id === hospitalId)?.name ?? 'AstroHEALTH'} />}
        </>
      )}
    </div>
  );
}
