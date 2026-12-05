/**
 * The dashboard's home-care tracker: for active home care, today's and this
 * week's duties (done / outstanding / overdue), red-flag visits first,
 * anomalies, per patient, and weekly reports due. Taps through to the
 * enrolment (Duties section). Shows nothing to roles without home-care access.
 */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, HeartHandshake } from 'lucide-react';
import { db } from '../../../../database';
import { useAuth } from '../../../../contexts/AuthContext';
import { canHomeCare } from '../../permissions';
import { reportDue } from '../../reports/reportDue';
import { countDuties } from '../schedule';
import { useDuties } from './useDuties';

export default function HomeCareDutyCard() {
  const { user } = useAuth();
  const allowed = canHomeCare(user?.role, 'view');
  const active = useLiveQuery(() => db.homeCareEnrolments.where('status').equals('active').toArray(), []);
  const reports = useLiveQuery(() => db.homeCareReports.toArray(), []) ?? [];
  const patients = useLiveQuery(async () => {
    const rows = await db.patients.bulkGet([...new Set((active ?? []).map(e => e.patientId))]);
    return new Map(rows.filter(Boolean).map(p => [p!.id, p!]));
  }, [active]) ?? new Map();
  const { board, week } = useDuties(allowed ? active : [], 0);
  const now = new Date();
  const rows = board?.rows ?? [];
  const today = rows.filter(r => r.date === week.today || (r.flexible && r.weekStart <= week.today));
  const t = countDuties(today.filter(r => !r.flexible));
  const w = countDuties(rows);
  const urgent = rows.filter(r => r.urgent && r.visit && r.visit.status !== 'reviewed');
  const perPatient = useMemo(() => {
    const m = new Map<string, typeof rows>();
    for (const r of rows) (m.get(r.enrolmentId) ?? m.set(r.enrolmentId, []).get(r.enrolmentId)!).push(r);
    return [...m.entries()].map(([id, list]) => ({ id, patientId: list[0].patientId, c: countDuties(list) }))
      .sort((a, b) => b.c.urgent - a.c.urgent || b.c.overdue - a.c.overdue || b.c.flagged - a.c.flagged);
  }, [rows]);
  const due = (active ?? []).filter(e => reportDue(e, reports, now).due);
  const name = (pid: string) => { const p = patients.get(pid); return p ? `${p.firstName} ${p.lastName}` : 'Patient'; };

  if (!allowed || !active || active.length === 0) return null;
  return (
    <section className="card card-compact" aria-label="Home care" data-testid="hc-dashboard-card">
      <div className="card-header flex items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900 flex items-center gap-2"><HeartHandshake size={18} className="text-teal-700" />Home care duties</h2>
        <Link to="/home-care" className="text-sm text-sky-600 whitespace-nowrap">All duties</Link>
      </div>
      <div className="px-4 sm:px-6 py-3 space-y-3">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg border p-2"><p className="font-semibold">Today</p><p>{t.done + t.partly} done · {t.outstanding + t.inProgress} outstanding · <span className="text-red-700">{t.overdue} overdue</span></p></div>
          <div className="rounded-lg border p-2"><p className="font-semibold">This week</p><p>{w.done + w.partly}/{w.total} done · <span className="text-red-700">{w.overdue} overdue</span>{w.flagged ? ` · ${w.flagged} flagged` : ''}</p></div>
        </div>
        {urgent.map(r => (
          <Link key={r.key} to={`/home-care/${r.enrolmentId}#duties`} className="flex gap-2 rounded-lg bg-red-50 border border-red-200 p-2 text-sm text-red-900">
            <AlertTriangle size={16} className="flex-none" />{name(r.patientId)}: red flag at {r.memberName}'s visit
          </Link>
        ))}
        <ul className="divide-y text-sm">
          {perPatient.map(p => (
            <li key={p.id}><Link to={`/home-care/${p.id}#duties`} className="flex justify-between py-1.5 hover:bg-gray-50">
              <span className="truncate">{name(p.patientId)}</span>
              <span className="text-xs text-gray-600">{p.c.done + p.c.partly}/{p.c.total} done{p.c.overdue ? <span className="text-red-700"> · {p.c.overdue} overdue</span> : ''}{p.c.flagged ? ` · ${p.c.flagged} flagged` : ''}</span>
            </Link></li>
          ))}
        </ul>
        {due.length > 0 && (
          <div className="rounded-lg bg-sky-50 border border-sky-200 p-2 text-sm">
            <p className="font-semibold">Weekly update due</p>
            {due.map(e => <Link key={e.id} to={`/home-care/${e.id}?report=1`} className="block underline text-sky-800">{name(e.patientId)}</Link>)}
          </div>
        )}
      </div>
    </section>
  );
}
