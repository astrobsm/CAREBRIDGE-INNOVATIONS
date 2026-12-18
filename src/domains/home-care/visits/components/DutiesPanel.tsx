/**
 * Duties and visits for a week: per patient and per member, each expected
 * duty with its status (done / partly done / in progress / outstanding /
 * overdue / upcoming), flags, chases and commendations; urgent red-flag
 * visits first; "Chase on WhatsApp", "Commend", "Chase all overdue" (one
 * message per member); tap a visit for the full record and the review.
 *
 * Used on the enrolment page (one enrolment) and the home-care list (all
 * active enrolments).
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertTriangle, Camera, ChevronLeft, ChevronRight, MessageCircle, RefreshCw, ThumbsUp } from 'lucide-react';
import { db } from '../../../../database';
import { whatsappNumber } from '../../../patients/patientTimeline';
import type { HomeCareEnrolment } from '../../types';
import { TEAM_ROLE_LABEL } from '../../types';
import { whatsAppUrl } from '../../whatsapp';
import { coordinatorOf } from '../../documents';
import { btn } from '../../components/ui';
import { bulkChaseText, chaseText, commendText, dueText } from '../dutyMessages';
import {
  DUTY_STATUS_LABEL, byMemberKey, chaseable, commendable, countDuties, dayLabel, visitDay, type DutyRow,
} from '../schedule';
import { logDutyEvent } from '../visitService';
import { ANOMALY_FLAGS, VISIT_FLAG_LABEL, type HomeCareVisit } from '../visitTypes';
import { useDuties } from './useDuties';
import { doneByName, taskTitle, taskCompliance } from '../../careTasks';
import { collectorName, labsDueBetween } from '../../labs/labSchedule';
import { labTestOf } from '../../labs/labProtocol';
import VisitDetailSheet from './VisitDetailSheet';

const TONE: Record<DutyRow['status'], string> = {
  done: 'bg-teal-100 text-teal-900', partly_done: 'bg-lime-100 text-lime-900', in_progress: 'bg-sky-100 text-sky-900',
  outstanding: 'bg-amber-100 text-amber-900', overdue: 'bg-red-100 text-red-800', upcoming: 'bg-gray-100 text-gray-600',
};

export interface PanelSettings { practiceName: string; practicePhone?: string }

export default function DutiesPanel({ enrolments, canManage, actor, settings, showPatient }: {
  enrolments: HomeCareEnrolment[]; canManage: boolean; actor: { id: string; name: string }; settings: PanelSettings; showPatient?: boolean;
}) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<HomeCareVisit | null>(null);
  const [bulk, setBulk] = useState(false);
  const { board, visits, week, refresh, refreshing, refreshedAt, refreshError } = useDuties(enrolments, offset);
  // Care tasks: how often each staff task was ticked at this week's visits.
  const taskRows = useMemo(() => enrolments.flatMap(e => taskCompliance(e, visits.filter(v => v.enrolmentId === e.id)).map(c => ({ e, ...c }))), [enrolments, visits]);
  // Lab samples due this week (the plan's lab schedule), with the request's status on the Laboratory page.
  const labRows = useMemo(() => enrolments.flatMap(e => labsDueBetween(e, week.from, week.to).map(d => ({ e, ...d }))), [enrolments, week.from, week.to]);
  const labKey = labRows.map(r => r.id).join(',');
  const labStatus = useLiveQuery(async () => {
    const rows = labKey ? await db.labRequests.bulkGet(labKey.split(',')) : [];
    return new Map(rows.filter(Boolean).map(r => [r!.id, r!.status]));
  }, [labKey]) ?? new Map<string, string>();
  const patientKey = [...new Set(enrolments.map(e => e.patientId))].join(',');
  const patients = useLiveQuery(async () => {
    const rows = await db.patients.bulkGet(patientKey ? patientKey.split(',') : []);
    return new Map(rows.filter(Boolean).map(p => [p!.id, p!]));
  }, [patientKey]) ?? new Map();
  const nameOf = (pid: string) => { const p = patients.get(pid); return p ? `${p.firstName} ${p.lastName}` : 'Patient'; };
  const byEnrolment = useMemo(() => new Map(enrolments.map(e => [e.id, e])), [enrolments]);
  // Photos per visit, from the cached list (no network; images are kept only once a sheet has opened them).
  const enrolmentKey = enrolments.map(e => e.id).join(',');
  const photoCounts = useLiveQuery(async () => {
    const m = new Map<string, number>();
    if (!enrolmentKey) return m;
    await db.homeCareVisitPhotos.where('enrolmentId').anyOf(enrolmentKey.split(',')).each(p => { m.set(p.visitId, (m.get(p.visitId) ?? 0) + 1); });
    return m;
  }, [enrolmentKey]) ?? new Map<string, number>();

  const rows = board?.rows ?? [];
  const counts = countDuties(rows);
  const extras = (board?.extras ?? []).filter(v => { const d = visitDay(v); return d >= week.from && d <= week.to; });
  const urgent = [...rows.filter(r => r.urgent && r.visit).map(r => r.visit!), ...extras.filter(v => v.urgent)]
    .filter(v => v.status !== 'reviewed').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const overdue = rows.filter(r => r.status === 'overdue');
  const ctx = (r: DutyRow) => {
    const e = byEnrolment.get(r.enrolmentId);
    const c = e ? coordinatorOf(e) : ({} as { name?: string; phone?: string });
    return { practiceName: settings.practiceName, coordinatorName: c.name, coordinatorPhone: c.phone || settings.practicePhone, patientName: nameOf(r.patientId) };
  };

  const send = (r: DutyRow, kind: 'chase' | 'commend') => {
    const message = kind === 'chase' ? chaseText(r, ctx(r)) : commendText(r, ctx(r));
    window.open(whatsAppUrl(message, whatsappNumber(r.memberPhone)), '_blank', 'noopener');
    void logDutyEvent({
      enrolmentId: r.enrolmentId, patientId: r.patientId, hospitalId: byEnrolment.get(r.enrolmentId)?.hospitalId, memberKey: r.memberKey,
      memberName: r.memberName, kind, dutyKey: r.key, visitId: r.visit?.id, dueAt: r.dueAt, message, createdBy: actor.id, createdByName: actor.name,
    });
  };

  // One bulk message per person (grouped by phone, else by name), across patients.
  const bulkGroups = useMemo(() => {
    const g = new Map<string, DutyRow[]>();
    for (const r of overdue) { const k = whatsappNumber(r.memberPhone) ?? r.memberName.toLowerCase(); (g.get(k) ?? g.set(k, []).get(k)!).push(r); }
    return [...g.values()];
  }, [overdue]);
  const sendBulk = (group: DutyRow[]) => {
    const e = byEnrolment.get(group[0].enrolmentId);
    const c = e ? coordinatorOf(e) : ({} as { name?: string; phone?: string });
    const names = new Map(group.map(r => [r.patientId, nameOf(r.patientId)]));
    const message = bulkChaseText(group, { practiceName: settings.practiceName, coordinatorName: c.name, coordinatorPhone: c.phone || settings.practicePhone }, names);
    window.open(whatsAppUrl(message, whatsappNumber(group[0].memberPhone)), '_blank', 'noopener');
    for (const r of group) {
      void logDutyEvent({ enrolmentId: r.enrolmentId, patientId: r.patientId, hospitalId: byEnrolment.get(r.enrolmentId)?.hospitalId, memberKey: r.memberKey,
        memberName: r.memberName, kind: 'chase', dutyKey: r.key, dueAt: r.dueAt, message, createdBy: actor.id, createdByName: actor.name });
    }
  };

  const groups = byMemberKey(rows);
  return (
    <div className="space-y-3" data-testid="hc-duties">
      <div className="flex items-center gap-2">
        <button type="button" className={btn} onClick={() => setOffset(o => o - 1)} aria-label="Previous week"><ChevronLeft size={16} /></button>
        <p className="flex-1 text-center text-sm font-semibold">{offset === 0 ? 'This week' : offset === -1 ? 'Last week' : offset === 1 ? 'Next week' : 'Week'} · {dayLabel(week.from)} – {dayLabel(week.to)}</p>
        <button type="button" className={btn} onClick={() => setOffset(o => o + 1)} aria-label="Next week"><ChevronRight size={16} /></button>
        <button type="button" className={btn} onClick={() => void refresh(enrolments.length === 1 ? enrolments[0].id : undefined)} aria-label="Refresh visits" disabled={refreshing}><RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} /></button>
      </div>
      <p className="text-xs text-gray-500">{refreshError ? `Offline: showing visits as last fetched${refreshedAt ? ` (${new Date(refreshedAt).toLocaleString('en-GB')})` : ''}.` : refreshedAt ? `Visits updated ${new Date(refreshedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
      <div className="grid grid-cols-4 gap-2 text-center text-xs">
        <div className="rounded-lg bg-teal-50 p-2"><p className="text-lg font-bold">{counts.done + counts.partly}</p>done{counts.partly ? ` (${counts.partly} partly)` : ''}</div>
        <div className="rounded-lg bg-amber-50 p-2"><p className="text-lg font-bold">{counts.outstanding + counts.inProgress}</p>outstanding</div>
        <div className="rounded-lg bg-red-50 p-2"><p className="text-lg font-bold">{counts.overdue}</p>overdue</div>
        <div className="rounded-lg bg-gray-50 p-2"><p className="text-lg font-bold">{counts.flagged + extras.filter(v => v.flags.some(f => ANOMALY_FLAGS.includes(f))).length}</p>flagged</div>
      </div>

      {urgent.length > 0 && (
        <div className="rounded-xl border-2 border-red-300 bg-red-50 p-2 space-y-1" data-testid="hc-urgent">
          <p className="font-semibold text-red-800 flex items-center gap-1"><AlertTriangle size={16} />Red flags raised ({urgent.length})</p>
          {urgent.map(v => (
            <button key={v.id} type="button" className="block w-full text-left text-sm underline text-red-900" onClick={() => setOpen(v)}>
              {showPatient ? `${nameOf(v.patientId)} · ` : ''}{v.memberName} · {dayLabel(visitDay(v))}: {(v.redFlags ?? []).filter(r => r.present).map(r => r.sign).join('; ')}
            </button>
          ))}
        </div>
      )}

      {canManage && overdue.length > 0 && (
        <div className="rounded-lg border border-red-200 p-2 space-y-1">
          <button type="button" className={btn} onClick={() => setBulk(b => !b)}><MessageCircle size={16} className="inline" /> Chase all overdue ({overdue.length})</button>
          {bulk && bulkGroups.map(g => (
            <div key={g[0].key} className="flex items-center justify-between text-sm">
              <span>{g[0].memberName}: {g.length} duty(ies)</span>
              <button type="button" className={btn} onClick={() => sendBulk(g)}>Send</button>
            </div>
          ))}
        </div>
      )}

      {rows.length === 0 && <p className="text-sm text-gray-600">No duties expected this week. Duties come from each member's visits a week and visit pattern, from the start date of active care.</p>}

      {[...groups.entries()].map(([k, list]) => {
        const r0 = list[0];
        const c = countDuties(list);
        return (
          <div key={k} className="rounded-xl border border-gray-200 bg-white p-2 space-y-1">
            <p className="text-sm font-semibold">
              {showPatient && <Link className="text-teal-800 underline" to={`/home-care/${r0.enrolmentId}`}>{nameOf(r0.patientId)}</Link>}{showPatient ? ' · ' : ''}
              {r0.memberName} <span className="font-normal text-gray-600">({r0.roleDetail || TEAM_ROLE_LABEL[r0.role]})</span>
              <span className="float-right text-xs font-normal text-gray-600">{c.done + c.partly}/{c.total} done{c.overdue ? ` · ${c.overdue} overdue` : ''}</span>
            </p>
            <ul className="divide-y">
              {list.map(r => (
                <li key={r.key} className="py-1.5 flex flex-wrap items-center gap-2 text-sm" data-testid="hc-duty-row">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${TONE[r.status]}`}>{DUTY_STATUS_LABEL[r.status]}{r.late ? ' · late' : ''}</span>
                  <span className="flex-1 min-w-[8rem]">{dueText(r)}{r.rescheduled ? ' · made up' : ''}</span>
                  {r.flags.filter(f => f !== 'red_flag').map(f => <span key={f} className="text-xs text-amber-800" title={VISIT_FLAG_LABEL[f]}>⚠ {VISIT_FLAG_LABEL[f]}</span>)}
                  {r.urgent && <span className="text-xs font-semibold text-red-700">RED FLAG</span>}
                  {r.chases > 0 && <span className="text-xs text-gray-500">chased {r.chases}×</span>}
                  {r.commended && <span className="text-xs text-teal-700">commended</span>}
                  {r.visit && (photoCounts.get(r.visit.id) ?? 0) > 0 && <span className="text-xs text-gray-600 inline-flex items-center gap-0.5" title="Photos on this visit" data-testid="hc-duty-photos"><Camera size={12} />{photoCounts.get(r.visit.id)}</span>}
                  {r.visit && <button type="button" className="text-xs underline text-teal-800" onClick={() => setOpen(r.visit!)}>View visit</button>}
                  {canManage && chaseable(r) && <button type="button" className={btn} onClick={() => send(r, 'chase')}><MessageCircle size={14} className="inline" /> Chase</button>}
                  {canManage && commendable(r) && !r.commended && <button type="button" className={btn} onClick={() => send(r, 'commend')}><ThumbsUp size={14} className="inline" /> Commend</button>}
                </li>
              ))}
            </ul>
          </div>
        );
      })}

      {extras.length > 0 && (
        <div className="rounded-xl border border-gray-200 p-2">
          <p className="text-sm font-semibold">Extra visits (not in the schedule)</p>
          {extras.map(v => (
            <button key={v.id} type="button" className="block text-sm underline text-teal-800" onClick={() => setOpen(v)}>
              {showPatient ? `${nameOf(v.patientId)} · ` : ''}{v.memberName} · {dayLabel(visitDay(v))}{v.status === 'in_progress' ? ' · not completed' : ''}
            </button>
          ))}
        </div>
      )}

      {taskRows.length > 0 && (
        <div className="rounded-xl border border-gray-200 p-2" data-testid="hc-task-tracking">
          <p className="font-semibold text-sm">Care tasks this week</p>
          <ul className="text-sm divide-y">
            {taskRows.map(r => (
              <li key={`${r.e.id}:${r.task.id}`} className="py-1 flex flex-wrap justify-between gap-2">
                <span>{showPatient ? `${nameOf(r.e.patientId)} · ` : ''}{taskTitle(r.task)} <span className="text-gray-500">· {doneByName(r.e, r.task.doneBy)}</span></span>
                <span className={r.visits === 0 ? 'text-gray-500' : r.done < r.visits ? 'text-amber-800 font-medium' : 'text-teal-800 font-medium'}>
                  {r.visits === 0 ? 'no visit with this task yet' : `done at ${r.done} of ${r.visits} visit${r.visits === 1 ? '' : 's'}`}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-500 mt-1">Counts visits whose link carries the task; a link sent before the task was added needs a new link.</p>
        </div>
      )}

      {labRows.length > 0 && (
        <div className="rounded-xl border border-gray-200 p-2" data-testid="hc-lab-duties">
          <p className="font-semibold text-sm">Lab samples due this week</p>
          <ul className="text-sm divide-y">
            {labRows.map(r => {
              const st = labStatus.get(r.id);
              return (
                <li key={r.id} className="py-1 flex flex-wrap justify-between gap-2">
                  <span>{showPatient ? `${nameOf(r.e.patientId)} · ` : ''}{labTestOf(r.item.test)?.label ?? r.item.test}{r.item.site ? ` (${r.item.site})` : ''} <span className="text-gray-500">· {dayLabel(r.due)} · sample taken by {collectorName(r.e, r.item)}</span></span>
                  <span className={st === 'completed' ? 'text-teal-800 font-medium' : st === 'cancelled' ? 'text-gray-500' : st ? 'text-sky-800 font-medium' : 'text-gray-600'}>
                    {st === 'completed' ? 'results in' : st === 'cancelled' ? 'cancelled' : st === 'pending' ? 'requested' : st === 'processing' ? 'at the lab' : st ? 'sample taken' : 'not yet requested'}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {open && <VisitDetailSheet visit={open} onClose={() => setOpen(null)} canReview={canManage} actor={actor} />}
    </div>
  );
}
