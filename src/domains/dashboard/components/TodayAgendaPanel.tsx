/**
 * The top of the Today screen: the day's counts, one chronological agenda
 * (clinics, ward rounds, theatre, diary appointments and online bookings) and
 * the task list (overdue and due today), with a Tomorrow preview. Everything
 * is read from Dexie, so it works offline; the logic lives in ../todayAgenda.
 */

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import {
  CalendarDays, Stethoscope, Scissors, Globe, ClipboardList, BedDouble, Check, ChevronRight, MessageCircle,
} from 'lucide-react';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { SkeletonRows } from '../../../components/motion';
import type { Appointment, Patient } from '../../../types';
import {
  dateFromDayKey, dayKeyOf, findNeedsRescheduling, formatTimeRange, isAwaitingConfirmation, mergeDiaryEntries,
  rescheduleInputFor, shortHospitalName,
} from '../../appointments/timetable';
import { ONLINE_STATUS_COLORS, ONLINE_STATUS_LABELS } from '../../appointments/onlineBookingActions';
import { selectRecallList } from '../../surgery/journey/recall';
import { canSign } from '../../clinical/clerking/lifecycle';
import { actorOf, updateTracked } from '../../clinical/services/clerkingService';
import {
  generateWhatsAppMessage, generateWhatsAppUrl, markReminderSent, appointmentStart,
} from '../../../services/appointmentService';
import {
  agendaCounts, buildAgenda, daysOverdue, gatherTasks, groupTasks, tomorrowOf,
  type AgendaItem, type TodayTask,
} from '../todayAgenda';
import { sharedReviewTasks, wardRoundDueTasks } from '../../ward-share/wardRoundDue';
import { medicationOverdueTasks, medicationReviewTasks } from '../../medications/tasks';
import { useWardSubmissions } from '../../ward-share/useWardSubmissions';
import { useStagedCareTasks } from '../../clinical/components/stagedCare/useStagedCare';
import WardShareSheet from '../../ward-share/components/WardShareSheet';
import { useFluidAlertTasks } from '../../fluids/useFluidPicture';
import { patientFullName } from '../../../utils/patientName';
import { admissionReviewTasks } from '../../admissions/plan/admissionPlan';

const label = (s?: string) => (s || '').replace(/[_-]+/g, ' ').replace(/^\w/, c => c.toUpperCase());
const fullName = (p?: Pick<Patient, 'firstName' | 'lastName'>) =>
  (p ? patientFullName(p) || 'Unnamed patient' : 'Unknown patient');

const ROW = 'flex items-center gap-3 px-4 sm:px-6 py-3 hover:bg-gray-50 focus:bg-gray-50 focus:outline-none';

function AgendaRow({ to, time, icon, primary, secondary, badge, tone }: {
  to: string; time: string; icon: ReactNode; primary: ReactNode; secondary?: ReactNode; badge?: ReactNode;
  tone?: 'session' | 'plain';
}) {
  return (
    <li>
      <Link to={to} className={`${ROW} ${tone === 'session' ? 'bg-sky-50/50' : ''}`}>
        <span className="w-12 flex-shrink-0 tabular-nums text-sm text-gray-600">{time || '--:--'}</span>
        <span className="flex-shrink-0" aria-hidden="true">{icon}</span>
        <div className="flex-1 min-w-0">
          <p className="font-medium text-gray-900 truncate">{primary}</p>
          {secondary && <p className="text-sm text-gray-500 truncate">{secondary}</p>}
        </div>
        {badge && <div className="text-xs text-right whitespace-nowrap">{badge}</div>}
        <ChevronRight size={16} className="text-gray-300 flex-shrink-0" aria-hidden="true" />
      </Link>
    </li>
  );
}

export default function TodayAgendaPanel({ now }: { now: Date }) {
  const { user } = useAuth();
  const [view, setView] = useState<'today' | 'tomorrow'>('today');
  const [busy, setBusy] = useState<string | null>(null);
  const [shareFor, setShareFor] = useState<TodayTask | null>(null);

  const today = dayKeyOf(now)!;
  const tomorrow = tomorrowOf(today);
  const day = view === 'today' ? today : tomorrow;

  const patients = useLiveQuery(() => db.patients.toArray(), []);
  const appointments = useLiveQuery(() => db.appointments.toArray(), []);
  const bookings = useLiveQuery(() => db.publicClinicBookings.toArray(), []);
  const surgeries = useLiveQuery(() => db.surgeries.toArray(), []);
  const hospitals = useLiveQuery(() => db.hospitals.toArray(), []);
  const admissions = useLiveQuery(() => db.admissions.toArray(), []);
  const wardRounds = useLiveQuery(() => db.wardRounds.toArray(), []);
  const planItems = useLiveQuery(() => db.clinicalPlanItems.where('status').anyOf('pending', 'in_progress').toArray(), []);
  const problems = useLiveQuery(() => db.clinicalProblems.toArray(), []);
  const reviewable = useLiveQuery(
    () => db.clinicalEncounters.filter(e => e.clerking?.status === 'pending_review' || (e.clerking?.status === 'draft' && !!e.clerking.review?.returnOpen)).toArray(), [],
  );
  const reminders = useLiveQuery(
    () => db.appointmentReminders.where('status').equals('pending').and(r => r.channel === 'whatsapp').toArray(), [],
  );
  const treatmentSessions = useLiveQuery(() => db.treatmentSessions.where('status').anyOf('scheduled', 'in_progress').toArray(), []);
  const npwtSessions = useLiveQuery(() => db.npwtSessions.toArray(), []);
  // The daily ward round: today's own saves (progress entries with a roundId) and shared reviews.
  const roundEntries = useLiveQuery(
    () => db.problemProgress.where('at').aboveOrEqual(new Date(Date.now() - 36 * 3_600_000).toISOString()).filter(e => !!e.roundId).toArray(), [],
  );
  // Red-flag complications from follow-ups (the last two days), and signed follow-ups with a next review date.
  const complications = useLiveQuery(() => db.problemProgress.where('kind').equals('complication').toArray(), []);
  // MDT entries with recommendations to action or medicines awaiting approval (decided by doctors).
  const mdtEntries = useLiveQuery(() => db.mdtEntries.toArray(), []);
  // Risk assessments (Braden / Caprini reassessments due) and reactions awaiting a doctor.
  const riskRows = useLiveQuery(() => db.calculatorResults.where('calculatorType').anyOf('caprini', 'braden').toArray(), []);
  const adverseEvents = useLiveQuery(() => db.adverseEvents.where('status').equals('reported').toArray(), []);
  // Medicines of admitted patients (doses overdue) and medicines held for senior review after a reaction.
  const admittedIds = useMemo(() => [...new Set((admissions ?? []).filter(a => a.status === 'active').map(a => a.patientId))], [admissions]);
  const admittedRx = useLiveQuery(() => (admittedIds.length ? db.prescriptions.where('patientId').anyOf(admittedIds).toArray() : []), [admittedIds.join('|')]);
  const admittedCharts = useLiveQuery(() => (admittedIds.length ? db.medicationCharts.where('patientId').anyOf(admittedIds).toArray() : []), [admittedIds.join('|')]);
  const heldRx = useLiveQuery(() => db.prescriptions.filter(p => (p.medications ?? []).some(m => !!m.heldAt && !m.withdrawnAt && !m.completedAt)).toArray(), []);
  const followUps = useLiveQuery(
    () => db.clinicalEncounters.filter(e => e.clerking?.kind === 'follow_up' && e.clerking.status === 'signed' && !!(e.clerking.data as { nextReview?: unknown })?.nextReview).toArray(), [],
  );

  const byId = useMemo(() => new Map((patients ?? []).map(p => [p.id, p])), [patients]);
  const hospitalNames = useMemo(
    () => Object.fromEntries((hospitals ?? []).map(h => [h.id, h.name])) as Record<string, string>,
    [hospitals],
  );

  const agenda = useMemo(() => buildAgenda({
    day, today,
    appointments: appointments ?? [], bookings: bookings ?? [], surgeries: surgeries ?? [],
    hospitals: hospitals ?? [], admissions: admissions ?? [], wardRounds: wardRounds ?? [],
  }), [day, today, appointments, bookings, surgeries, hospitals, admissions, wardRounds]);
  const counts = agendaCounts(agenda);

  const mayReview = canSign(user ? actorOf(user) : null);
  // Shared ward-round reviews live in the cloud; offline this is simply empty.
  const shared = useWardSubmissions({ enabled: mayReview });
  const wardRoundTasks = useMemo(() => (mayReview ? [
    ...wardRoundDueTasks({ now, today, admissions: admissions ?? [], entries: roundEntries ?? [], submissions: shared.rows }),
    ...sharedReviewTasks(shared.rows),
  ] : []), [mayReview, now, today, admissions, roundEntries, shared.rows]);
  // Fluid chart alerts for admitted patients (low / no urine, intake well behind, big positive balance).
  const fluidTasks = useFluidAlertTasks(admissions, patients, today);
  const medicationTasks = useMemo(() => [
    ...medicationOverdueTasks({ admissions: admissions ?? [], prescriptions: admittedRx ?? [], charts: admittedCharts ?? [], now, today }),
    ...(mayReview ? medicationReviewTasks(heldRx ?? []) : []),
  ], [admissions, admittedRx, admittedCharts, heldRx, now, today, mayReview]);
  // Staged care (doctors): pathways whose gates appear met, and stage reviews due.
  const stagedCareTasks = useStagedCareTasks({ enabled: mayReview, problems, today, now });
  // Admission plans drafted on admission and awaiting the admitting doctor (doctors only).
  const pendingAdmissionPlans = useLiveQuery(() => db.treatmentPlans.where('status').equals('pending_review').toArray(), []);
  const admissionPlanTasks = useMemo(
    () => (mayReview ? admissionReviewTasks(pendingAdmissionPlans ?? [], admissions ?? []) : []),
    [mayReview, pendingAdmissionPlans, admissions],
  );
  const tasks = useMemo(() => {
    const appts = appointments ?? [];
    const diary = mergeDiaryEntries(appts, bookings ?? []);
    return gatherTasks({
      today,
      horizon: day,
      planItems: planItems ?? [],
      problems: problems ?? [],
      // Doctors: clerkings awaiting approval. Others (a nurse): their own clerkings returned with comments.
      encounters: (reviewable ?? []).filter(e => (mayReview
        ? e.clerking?.status === 'pending_review'
        : e.clerking?.status === 'draft' && String(e.clerking.createdBy) === String(user?.id))),
      reminders: reminders ?? [],
      appointments: appts,
      needsRescheduling: findNeedsRescheduling({
        bookings: bookings ?? [],
        appointments: appts.map(a => rescheduleInputFor(a, hospitalNames, fullName(byId.get(a.patientId)))),
        today,
      }).length,
      onlineAwaiting: diary.filter(e => e.kind === 'online' && isAwaitingConfirmation(e.booking, today)).length,
      recall: appointments && surgeries && patients ? selectRecallList({ appointments, surgeries, patients, now }) : [],
      treatmentSessions: treatmentSessions ?? [],
      npwtSessions: npwtSessions ?? [],
      wardRoundTasks,
      complications: complications ?? [],
      followUps: followUps ?? [],
      mdtEntries: mayReview ? mdtEntries ?? [] : [],
      riskAssessments: riskRows ?? [],
      riskAdmissions: riskRows ? admissions ?? [] : [],
      riskSurgeries: surgeries ?? [],
      ageOf: id => { const dob = byId.get(id)?.dateOfBirth; if (!dob) return null; const d = new Date(dob); return Number.isNaN(d.getTime()) ? null : Math.floor((now.getTime() - d.getTime()) / (365.25 * 86_400_000)); },
      adverseEvents: mayReview ? adverseEvents ?? [] : [],
      medicationTasks,
      fluidTasks,
      stagedCareTasks,
      admissionPlanTasks,
    });
  }, [today, day, now, appointments, bookings, surgeries, patients, planItems, problems, reviewable, mayReview,
    reminders, treatmentSessions, npwtSessions, complications, followUps, mdtEntries, hospitalNames, byId, wardRoundTasks,
    riskRows, admissions, adverseEvents, medicationTasks, fluidTasks, stagedCareTasks, admissionPlanTasks]);
  const groups = groupTasks(tasks, today);
  const taskCount = view === 'today' ? groups.overdue.length + groups.today.length : groups.later.length;

  const loading = appointments === undefined || bookings === undefined || hospitals === undefined || surgeries === undefined;
  const tasksLoading = loading || planItems === undefined || reminders === undefined || treatmentSessions === undefined;

  const markDone = async (t: TodayTask) => {
    const done = t.done;
    if (!user || !done) return;
    setBusy(t.key);
    try {
      if (done.kind === 'plan_item') {
        await updateTracked('plan', done.id, 'done', undefined, user);
        toast.success('Marked done');
      } else {
        const a = (appointments ?? []).find(x => x.id === done.appointmentId) as Appointment | undefined;
        const r = (reminders ?? []).find(x => x.id === done.id);
        if (!a || !r) return;
        const phone = a.patientWhatsApp || a.patientPhone || byId.get(a.patientId)?.phone;
        if (!phone) { toast.error('No phone number recorded for this patient'); return; }
        const offset = Math.max(1, Math.round((appointmentStart(a).getTime() - new Date(r.scheduledFor).getTime()) / 3_600_000));
        const message = generateWhatsAppMessage({
          patientName: fullName(byId.get(a.patientId)),
          appointmentDate: format(new Date(a.appointmentDate), 'EEEE, MMMM d, yyyy'),
          appointmentTime: a.appointmentTime,
          hospitalName: hospitalNames[a.hospitalId] || a.location?.hospitalName || 'Hospital',
          clinicianName: a.clinicianName || 'Doctor',
          reasonForVisit: a.reasonForVisit,
          location: a.location,
          appointmentNumber: a.appointmentNumber,
        }, offset);
        window.open(generateWhatsAppUrl(phone, message), '_blank');
        await markReminderSent(r.id, message, true);
        toast.success('Reminder marked sent');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update');
    } finally {
      setBusy(null);
    }
  };

  const renderItem = (i: AgendaItem) => {
    switch (i.kind) {
      case 'clinic':
        return (
          <AgendaRow key={i.key} to="/appointments" time={i.time} tone="session"
            icon={<Stethoscope size={18} className="text-emerald-600" />}
            primary={`Clinic · ${shortHospitalName(i.session.hospitalName)}`}
            secondary={formatTimeRange(i.session.startTime, i.session.endTime)}
            badge={<span className="text-gray-600">{i.booked} booked</span>} />
        );
      case 'ward_round':
        return (
          <AgendaRow key={i.key} to="/ward-rounds" time={i.time} tone="session"
            icon={<BedDouble size={18} className="text-sky-600" />}
            primary={`Ward round · ${shortHospitalName(i.session.hospitalName)}`}
            secondary={i.hospitalId
              ? `${i.admitted} admitted${i.round ? ` · ${label(i.round.status)}` : ' · ready to open'}`
              : `${i.session.hospitalName} is not in the hospital list yet`}
            badge={<span className="text-sky-700">{formatTimeRange(i.session.startTime, i.session.endTime)}</span>} />
        );
      case 'theatre':
        return (
          <li key={i.key}>
            <Link to="/surgery" className={`${ROW} bg-sky-50/50`}>
              <span className="w-12 flex-shrink-0 tabular-nums text-sm text-gray-600">{i.time}</span>
              <Scissors size={18} className="text-purple-600 flex-shrink-0" aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <p className="font-medium text-gray-900 truncate">Theatre · {shortHospitalName(i.session.hospitalName)}</p>
                <p className="text-sm text-gray-500 truncate">
                  {i.surgeries.length ? `${i.surgeries.length} operation${i.surgeries.length === 1 ? '' : 's'} listed` : 'No operations listed'}
                </p>
              </div>
              <ChevronRight size={16} className="text-gray-300 flex-shrink-0" aria-hidden="true" />
            </Link>
            {i.surgeries.length > 0 && (
              <ul className="pl-12 sm:pl-14 divide-y divide-gray-50">
                {i.surgeries.map(s => (
                  <li key={s.id}>
                    <Link to={`/surgery/workflow/${encodeURIComponent(s.patientId)}/${encodeURIComponent(s.id)}`} className="flex items-center gap-2 px-4 py-2 text-sm hover:bg-gray-50">
                      <span className="flex-1 min-w-0 truncate"><span className="font-medium text-gray-900">{s.procedureName || 'Procedure'}</span> · {fullName(byId.get(s.patientId))}</span>
                      <span className="text-xs text-gray-500">{label(s.status)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      case 'surgery':
        return (
          <AgendaRow key={i.key} to={`/surgery/workflow/${encodeURIComponent(i.surgery.patientId)}/${encodeURIComponent(i.surgery.id)}`} time={i.time}
            icon={<Scissors size={18} className="text-purple-600" />}
            primary={i.surgery.procedureName || 'Procedure'}
            secondary={`${fullName(byId.get(i.surgery.patientId))} · ${hospitalNames[i.surgery.hospitalId] || 'Theatre'}`}
            badge={<span className="text-gray-500">{label(i.surgery.status)}</span>} />
        );
      case 'appointment': {
        const a = i.appointment as Appointment;
        const where = a.location?.type && a.location.type !== 'hospital'
          ? label(a.location.type)
          : shortHospitalName(hospitalNames[a.hospitalId] || a.location?.hospitalName || '');
        return (
          <AgendaRow key={i.key} to={`/patients/${encodeURIComponent(a.patientId)}`} time={i.time}
            icon={<CalendarDays size={18} className="text-emerald-600" />}
            primary={fullName(byId.get(a.patientId))}
            secondary={[label(a.type), where, a.reasonForVisit].filter(Boolean).join(' · ')}
            badge={<span className={a.status === 'checked_in' || a.status === 'in_progress' ? 'text-emerald-600 font-medium' : 'text-gray-500'}>{label(a.status)}</span>} />
        );
      }
      case 'online':
        return (
          <AgendaRow key={i.key} to="/appointments?filter=online" time={i.time}
            icon={<Globe size={18} className="text-blue-600" />}
            primary={i.booking.fullName || 'Online booking'}
            secondary={`Online booking · ${shortHospitalName(i.booking.hospitalName)} · ${i.booking.bookingNumber}`}
            badge={i.awaiting
              ? <span className="rounded-full px-2 py-0.5 bg-amber-100 text-amber-800 font-medium">Awaiting confirmation</span>
              : <span className={`rounded-full px-2 py-0.5 ${ONLINE_STATUS_COLORS[i.booking.status]}`}>{ONLINE_STATUS_LABELS[i.booking.status]}</span>} />
        );
    }
  };

  const renderTask = (t: TodayTask) => {
    const overdue = daysOverdue(t.dueDay, today);
    const who = t.patientId ? fullName(byId.get(t.patientId)) : t.patientName;
    return (
      <li key={t.key} className="flex items-center gap-2 pr-3">
        <Link to={t.href} className={`${ROW} flex-1 min-w-0 ${overdue || t.overdue ? 'border-l-4 border-red-300' : ''}`}>
          <div className="flex-1 min-w-0">
            <p className="font-medium text-gray-900 truncate">{t.title}</p>
            <p className="text-sm text-gray-500 truncate">{[who, t.why].filter(Boolean).join(' · ')}</p>
          </div>
          {overdue > 0 && (
            <span className="text-xs rounded-full px-2 py-0.5 bg-red-100 text-red-700 whitespace-nowrap">
              {overdue === 1 ? '1 day overdue' : `${overdue} days overdue`}
            </span>
          )}
          {!overdue && t.overdue && <span className="text-xs rounded-full px-2 py-0.5 bg-red-100 text-red-700 whitespace-nowrap">{t.source === 'medication_overdue' ? 'Doses late' : t.source === 'medication_review' ? 'Urgent' : 'After 2 pm'}</span>}
        </Link>
        {t.source === 'ward_round_due' && (
          <span className="flex flex-col sm:flex-row gap-1">
            <Link to={t.href} className="pressable text-xs px-2.5 py-1.5 rounded-lg bg-sky-700 text-white text-center whitespace-nowrap">Start review</Link>
            <button type="button" onClick={() => setShareFor(t)}
              className="pressable text-xs px-2.5 py-1.5 rounded-lg border border-teal-700 text-teal-800 whitespace-nowrap">Share link</button>
          </span>
        )}
        {(t.source === 'ward_round_shared' || t.source === 'admission_plan_review') && (
          <Link to={t.href} className="pressable text-xs px-2.5 py-1.5 rounded-lg border border-amber-500 text-amber-800 whitespace-nowrap">Review</Link>
        )}
        {t.done && (
          <button type="button" onClick={() => markDone(t)} disabled={busy === t.key}
            className="pressable flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50 whitespace-nowrap"
            title={t.done.kind === 'whatsapp_reminder' ? 'Open WhatsApp with the reminder and mark it sent' : 'Mark done'}>
            {t.done.kind === 'whatsapp_reminder' ? <MessageCircle size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
            {t.done.kind === 'whatsapp_reminder' ? 'Send' : 'Done'}
          </button>
        )}
      </li>
    );
  };

  const taskGroups: { title: string; list: TodayTask[] }[] = view === 'today'
    ? [{ title: 'Overdue', list: groups.overdue }, { title: 'Today', list: groups.today }]
    : [{ title: 'Due tomorrow', list: groups.later }];

  const tiles = [
    { name: 'Appointments', value: counts.appointments, icon: <CalendarDays size={16} />, color: 'text-emerald-600 bg-emerald-50' },
    { name: 'Online to confirm', value: counts.onlineAwaiting, icon: <Globe size={16} />, color: 'text-amber-600 bg-amber-50' },
    { name: 'Ward rounds', value: counts.wardRounds, icon: <BedDouble size={16} />, color: 'text-sky-600 bg-sky-50' },
    { name: 'Operations', value: counts.operations, icon: <Scissors size={16} />, color: 'text-purple-600 bg-purple-50' },
    { name: 'Tasks', value: taskCount, icon: <ClipboardList size={16} />, color: 'text-rose-600 bg-rose-50' },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-gray-700">{format(dateFromDayKey(day), 'EEEE d MMMM yyyy')}</p>
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5" role="group" aria-label="Day">
          {(['today', 'tomorrow'] as const).map(v => (
            <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v}
              className={`px-3 py-1.5 text-sm rounded-md ${view === v ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-50'}`}>
              {v === 'today' ? 'Today' : 'Tomorrow'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
        {tiles.map(s => (
          <div key={s.name} className="flex items-center gap-2 p-2.5 bg-white border border-gray-200 rounded-xl min-w-0">
            <span className={`p-1.5 rounded-lg ${s.color}`} aria-hidden="true">{s.icon}</span>
            <span className="min-w-0">
              <span className="block text-lg font-bold text-gray-900 leading-none">{loading ? '…' : s.value}</span>
              <span className="block text-[11px] text-gray-500 mt-0.5 leading-tight truncate">{s.name}</span>
            </span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <section className="card card-compact" aria-label="Agenda">
          <div className="card-header flex items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-900 flex items-center gap-2">
              <CalendarDays size={18} className="text-emerald-600" />
              {view === 'today' ? 'Agenda' : 'Tomorrow'}
            </h2>
            <Link to="/appointments" className="text-sm text-sky-600 hover:text-sky-700 whitespace-nowrap">Diary</Link>
          </div>
          {loading
            ? <SkeletonRows count={4} />
            : agenda.length
              ? <ul className="divide-y divide-gray-100">{agenda.map(renderItem)}</ul>
              : <p className="px-4 sm:px-6 py-4 text-sm text-gray-500">Nothing in the timetable or the diary.</p>}
        </section>

        <section className="card card-compact" aria-label="Tasks">
          <div className="card-header flex items-center justify-between gap-2">
            <h2 className="font-semibold text-gray-900 flex items-center gap-2">
              <ClipboardList size={18} className="text-rose-600" />
              Tasks
              <span className="text-xs font-medium text-gray-500 bg-gray-100 rounded-full px-2 py-0.5">{taskCount}</span>
            </h2>
          </div>
          {tasksLoading
            ? <SkeletonRows count={4} />
            : taskCount === 0
              ? <p className="px-4 sm:px-6 py-4 text-sm text-gray-500">{view === 'today' ? 'Nothing due or overdue.' : 'Nothing due tomorrow.'}</p>
              : taskGroups.filter(g => g.list.length).map(g => (
                <div key={g.title}>
                  <p className={`px-4 sm:px-6 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide ${g.title === 'Overdue' ? 'text-red-600' : 'text-gray-500'}`}>
                    {g.title} · {g.list.length}
                  </p>
                  <ul className="divide-y divide-gray-100">{g.list.map(renderTask)}</ul>
                </div>
              ))}
        </section>
      </div>

      {shareFor?.patientId && (
        <WardShareSheet open patientId={shareFor.patientId} patientName={fullName(byId.get(shareFor.patientId))}
          admissionId={shareFor.wardRound?.admissionId}
          where={(a => [a?.wardName, a?.bedNumber && `Bed ${a.bedNumber}`].filter(Boolean).join(' · '))((admissions ?? []).find(a => a.id === shareFor.wardRound?.admissionId))}
          onClose={() => setShareFor(null)} />
      )}
    </div>
  );
}
