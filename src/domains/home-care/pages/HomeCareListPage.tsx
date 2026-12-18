/**
 * /home-care — the practice's home-care enrolments, newest first, and
 * "Enrol a patient" (?patientId= opens it with that patient chosen).
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { HeartHandshake, Plus, Share2 } from 'lucide-react';
import { db } from '../../../database/db';
import { useAuth } from '../../../contexts/AuthContext';
import { useDueLabRequests } from '../labs/useDueLabRequests';
import { AsyncButton } from '../../../components/motion';
import { PatientSelector } from '../../../components/patient';
import { ageProfile } from '../ageProfile';
import { naira } from '../fees';
import { saveEnrolment } from '../homeCareService';
import { newEnrolment } from '../model';
import { canHomeCare } from '../permissions';
import { useSharedSettings } from '../settingsService';
import { STATUS_LABEL, type EnrolmentStatus } from '../types';
import { renewalState } from '../renewal';
import { btn, btnPrimary } from '../components/ui';
import DutiesPanel from '../visits/components/DutiesPanel';
import ApplicationsPanel from '../components/ApplicationsPanel';
import TeamProfilesPanel from '../components/TeamProfilesPanel';
import ShareIntakeSheet, { type IntakeLinkKind } from '../components/ShareIntakeSheet';
import { pendingCounts } from '../intakeService';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
// ID cards draw with jsPDF and the QR library: loaded only when the tab is opened.
const IdCardsPanel = lazy(() => import('../../staff-id-cards/components/IdCardsPanel'));

type Tab = 'enrolments' | 'applications' | 'profiles' | 'cards';
const TAB_LABEL: Record<Tab, string> = { enrolments: 'Enrolments', applications: 'Applications', profiles: 'Team profiles', cards: 'ID cards' };
const TABS: readonly Tab[] = ['enrolments', 'applications', 'profiles', 'cards'];

const TONE: Partial<Record<EnrolmentStatus, string>> = {
  active: 'bg-teal-100 text-teal-900', completed: 'bg-gray-100 text-gray-700', withdrawn: 'bg-red-50 text-red-800',
};

export default function HomeCareListPage() {
  const { user } = useAuth();
  // The shared settings (and the device cache every loadSettings() caller reads), kept fresh.
  const { settings: hcSettings } = useSharedSettings(user?.hospitalId);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const filterPatient = params.get('patientId') || undefined;
  const [picking, setPicking] = useState(!!filterPatient);
  const [patientId, setPatientId] = useState<string | undefined>(filterPatient);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState<'open' | 'all'>('open');
  const enrolments = useLiveQuery(() => db.homeCareEnrolments.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  // Lab tests in the plans: make the requests that are due (the day before).
  useDueLabRequests(enrolments, user ? { id: user.id, hospitalId: user.hospitalId } : null);
  const patients = useLiveQuery(async () => {
    const ids = [...new Set(enrolments.map(e => e.patientId))];
    const rows = await db.patients.bulkGet(ids);
    return new Map(rows.filter(Boolean).map(p => [p!.id, p!]));
  }, [enrolments]) ?? new Map();
  const canManage = canHomeCare(user?.role, 'manage');
  const activeKey = enrolments.filter(e => e.status === 'active').map(e => `${e.id}@${e.updatedAt}`).join(',');
  const active = useMemo(() => enrolments.filter(e => e.status === 'active'), [activeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [showDuties, setShowDuties] = useState(() => typeof window !== 'undefined' && window.location.hash === '#duties');
  const online = useOnline();
  const [tab, setTab] = useState<Tab>(() => TABS.find(t => t === params.get('tab')) ?? 'enrolments');
  const [pending, setPending] = useState<{ applications: number; profiles: number }>({ applications: 0, profiles: 0 });
  const [sharing, setSharing] = useState<IntakeLinkKind | null>(null);
  const setApplications = useCallback((n: number) => setPending(c => ({ ...c, applications: n })), []);
  const setProfiles = useCallback((n: number) => setPending(c => ({ ...c, profiles: n })), []);

  useEffect(() => { if (filterPatient) { setPatientId(filterPatient); setPicking(true); } }, [filterPatient]);
  // The badges: a quiet best effort (the tables may not be installed yet).
  useEffect(() => {
    if (!online || !canManage) return;
    let live = true;
    pendingCounts().then(c => { if (live) setPending(c); }).catch(() => undefined);
    return () => { live = false; };
  }, [online, canManage]);

  const rows = useMemo(() => enrolments
    .filter(e => !filterPatient || e.patientId === filterPatient)
    .filter(e => show === 'all' || (e.status !== 'completed' && e.status !== 'withdrawn')), [enrolments, filterPatient, show]);

  const enrol = async () => {
    if (!patientId || !user) return;
    setBusy(true);
    try {
      const p = await db.patients.get(patientId);
      const actor = { id: user.id, name: [user.firstName, user.lastName].filter(Boolean).join(' ') };
      const e = newEnrolment({
        id: globalThis.crypto.randomUUID(), patientId, hospitalId: user.hospitalId ?? p?.registeredHospitalId ?? undefined, actor,
        settings: hcSettings, now: new Date(), ageGroup: ageProfile(p?.dateOfBirth).group,
      });
      await saveEnrolment({ ...e, coordinatorPhone: user.phone }, actor);
      navigate(`/home-care/${e.id}`);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not enrol'); } finally { setBusy(false); }
  };

  return (
    <div className="w-full min-w-0 max-w-3xl mx-auto p-3 sm:p-4 space-y-3" data-testid="hc-list">
      <div className="flex items-center gap-2">
        <HeartHandshake className="text-teal-700" />
        <h1 className="text-xl font-bold flex-1">Home care</h1>
        {canManage && !picking && tab === 'enrolments' && <button type="button" className={btnPrimary} onClick={() => setPicking(true)}><Plus size={16} className="inline" /> Enrol a patient</button>}
      </div>

      {canManage && (
        <>
          <div className="flex gap-1 border-b border-gray-200" role="tablist">
            {TABS.map(t => {
              const n = t === 'applications' ? pending.applications : t === 'profiles' ? pending.profiles : 0;
              return (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} data-testid={`hc-tab-${t}`}
                  className={`px-3 min-h-[44px] text-sm font-medium border-b-2 ${tab === t ? 'border-teal-700 text-teal-800' : 'border-transparent text-gray-600'}`}>
                  {TAB_LABEL[t]}
                  {n > 0 && <span className="ml-1 inline-block min-w-[20px] rounded-full bg-red-600 px-1.5 text-xs text-white" aria-label={`${n} to review`}>{n}</span>}
                </button>
              );
            })}
          </div>
          {(tab === 'applications' || tab === 'profiles') && (
            <button type="button" className={`${btn} inline-flex items-center gap-1`} onClick={() => setSharing(tab === 'applications' ? 'apply' : 'join')}>
              <Share2 size={16} /> {tab === 'applications' ? 'Share the "apply for home care" link' : 'Share the "join our team" link'}
            </button>
          )}
        </>
      )}
      {sharing && <ShareIntakeSheet kind={sharing} onClose={() => setSharing(null)} />}
      {canManage && user && tab === 'applications' && <ApplicationsPanel user={{ ...user, hospitalId: user.hospitalId ?? undefined }} canManage={canManage} onPendingChange={setApplications} />}
      {canManage && user && tab === 'profiles' && <TeamProfilesPanel user={{ ...user, hospitalId: user.hospitalId ?? undefined }} canManage={canManage} onPendingChange={setProfiles} />}
      {canManage && user && tab === 'cards' && (
        <Suspense fallback={<p className="text-sm text-gray-600">Loading…</p>}>
          <IdCardsPanel canManage={canManage} hospitalId={user.hospitalId} actorName={[user.firstName, user.lastName].filter(Boolean).join(' ')} />
        </Suspense>
      )}

      {tab === 'enrolments' && <>
      {picking && canManage && (
        <div className="rounded-xl border border-teal-200 bg-white p-3 space-y-2">
          <PatientSelector value={patientId} onChange={id => setPatientId(id)} label="Patient" />
          <p className="text-xs text-gray-600">Only the patient is needed now; everything else can be filled in later.</p>
          <div className="flex gap-2">
            <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={!patientId} onClick={() => void enrol()}>Start enrolment</AsyncButton>
            <button type="button" className={btn} onClick={() => setPicking(false)}>Cancel</button>
          </div>
        </div>
      )}

      {active.length > 0 && !filterPatient && (
        <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-2" id="duties">
          <button type="button" className="w-full flex justify-between font-semibold" onClick={() => setShowDuties(s => !s)} aria-expanded={showDuties}>
            <span>Duties and visits — all active patients</span><span className="text-sm text-teal-700">{showDuties ? 'Hide' : 'Show'}</span>
          </button>
          {showDuties && <DutiesPanel enrolments={active} canManage={canManage} showPatient settings={hcSettings}
            actor={{ id: user?.id ?? 'unknown', name: [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Coordinator' }} />}
        </div>
      )}

      <div className="flex gap-2 text-sm">
        {(['open', 'all'] as const).map(s => (
          <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)}
            className={`px-3 min-h-[36px] rounded-full border ${show === s ? 'bg-teal-700 text-white border-teal-700' : 'bg-white border-gray-300'}`}>{s === 'open' ? 'Current' : 'All'}</button>
        ))}
        {filterPatient && <Link className="ml-auto underline text-teal-700 self-center" to="/home-care">All patients</Link>}
      </div>

      {rows.length === 0 && <p className="text-sm text-gray-600">No home-care enrolments{filterPatient ? ' for this patient' : ''} yet.</p>}
      <ul className="space-y-2">
        {rows.map(e => {
          const p = patients.get(e.patientId);
          const ren = renewalState(e, new Date());
          return (
            <li key={e.id}>
              <Link to={`/home-care/${e.id}`} className="block rounded-xl border border-gray-200 bg-white p-3 hover:border-teal-400">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{p ? `${p.firstName} ${p.lastName}` : 'Patient'}</span>
                  <span className="flex gap-1">
                    {ren && ren.state !== 'ok' && (
                      <span className={`text-xs rounded-full px-2 py-0.5 ${ren.state === 'ended' ? 'bg-red-700 text-white' : 'bg-amber-500 text-white'}`} data-testid="hc-list-renewal">
                        {ren.state === 'ended' ? 'Plan ended' : 'Renewal due'}</span>
                    )}
                    <span className={`text-xs rounded-full px-2 py-0.5 ${TONE[e.status] ?? 'bg-amber-50 text-amber-900'}`}>{STATUS_LABEL[e.status]}</span>
                  </span>
                </div>
                <p className="text-xs text-gray-600">
                  {e.team.length} in team{e.schedule.startDate ? ` · from ${e.schedule.startDate}` : ''} · up front {naira(e.requiredUpfront ?? 0)} · paid {naira(e.paidTotal ?? 0)}
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
      </>}
    </div>
  );
}
