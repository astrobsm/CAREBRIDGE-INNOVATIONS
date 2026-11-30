/**
 * The tracked problem list with its key investigations and course.
 *
 *   ProblemTracker   every problem (active first) with its status, the plan
 *                    items linked to it (status, results already recorded,
 *                    re-assignable to another problem) and its chronological
 *                    progress log; plan items not linked to any problem; and
 *                    general progress notes. Replaces the two flat lists the
 *                    Visits tab used to show.
 *   ProgressSheet    "Add progress": an intervention, response, complication,
 *                    review or note, dated, optionally on a problem, optionally
 *                    setting its status. Also opened from the Timeline tab.
 */
import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { db } from '../../../../database';
import { useAuth } from '../../../../contexts/AuthContext';
import { AsyncButton, Sheet, useActionStatus } from '../../../../components/motion';
import {
  COMPLICATION_SEVERITIES, PROGRESS_KINDS, PROGRESS_RESPONSES,
  type ClinicalPlanItem, type ClinicalProblem, type ComplicationSeverity, type ProblemProgressEntry, type ProblemStatus,
  type ProgressKind, type ProgressResponse,
} from '../../clerking/records';
import { fieldsForKind, entriesFor, planItemResults, progressEntryProblem, PROGRESS_STATUSES, sortProblems, STATUS_FOR_RESPONSE } from '../../clerking/problemTracking';
import { messageOf } from '../../clerking/lifecycle';
import { addProgressEntry, assignPlanItem, listProgressForPatient } from '../../services/problemProgressService';
import { finalLinesOf, latestApproval } from '../../clerkingPlan/service';
import { ConsentCheckbox, PhotoPickerField } from '../../../photos/components/PhotoCapture';
import { photoRows, savePhotos, type CapturedPhoto } from '../../../photos/photoService';
import { ComplicationHistory, ProblemTrends, useConditionHistory } from './ConditionTrends';
import { PathwayPanel } from '../stagedCare/PathwayPanel';

const STATUS_STYLE: Record<string, string> = {
  active: 'bg-blue-100 text-blue-800', improving: 'bg-green-100 text-green-800', worsening: 'bg-red-100 text-red-800', resolved: 'bg-emerald-100 text-emerald-800', ruled_out: 'bg-slate-100 text-slate-700',
  pending: 'bg-gray-100 text-gray-700', in_progress: 'bg-blue-100 text-blue-800', done: 'bg-green-100 text-green-800', not_done: 'bg-amber-100 text-amber-800', stopped: 'bg-slate-100 text-slate-700',
};
const words = (s: string) => s.replace(/_/g, ' ');
const fmtDay = (d?: string) => (d ? new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const KIND_LABEL: Record<ProgressKind, string> = { intervention: 'Intervention', response: 'Response', complication: 'Complication', review: 'Review', note: 'Note' };
const PLAN_STATUSES = ['pending', 'in_progress', 'done', 'not_done', 'stopped'];

/** One line of a progress log. */
export function progressLine(e: ProblemProgressEntry): string {
  const parts = [
    e.intervention,
    e.response && `response: ${words(e.response)}`,
    e.complication?.name && `${e.complication.redFlag ? '⚠ RED FLAG: ' : ''}${e.complication.anticipated ? 'anticipated' : 'unexpected'} ${e.complication.severity} complication — ${e.complication.name}`,
    e.status && `status → ${words(e.status)}`,
    e.note,
  ].filter(Boolean);
  return parts.join(' · ');
}

interface TrackerProps {
  patientId: string;
  hospitalId?: string;
  problems: ClinicalProblem[];
  planItems: ClinicalPlanItem[];
  onProblemStatus: (id: string, status: string) => void;
  onPlanStatus: (id: string, status: string) => void;
}

export const ProblemTracker: React.FC<TrackerProps> = ({ patientId, hospitalId, problems, planItems, onProblemStatus, onPlanStatus }) => {
  const { user } = useAuth();
  const progress = useLiveQuery(() => listProgressForPatient(patientId), [patientId]) || [];
  const plans = useLiveQuery(() => db.clerkingPlans.where('patientId').equals(patientId).toArray(), [patientId]) || [];
  // Thumbnails of the photos progress entries carry (the full image stays in the gallery).
  const thumbs = useLiveQuery(async () => {
    const rows = await db.patientPhotos.where('patientId').equals(patientId).toArray();
    return new Map(rows.map(r => [r.id, r.thumbDataUrl]));
  }, [patientId]);
  const [sheet, setSheet] = useState<{ problemId?: string } | null>(null);
  // Follow-up measurements over time, per problem (signed follow-ups + the initial clerking's baseline).
  const conditionHistory = useConditionHistory(patientId);

  const planResults = useMemo(() => plans.map(p => ({
    encounterId: p.encounterId, lines: latestApproval(p)?.lines ?? finalLinesOf(p), results: p.results || [],
  })), [plans]);
  const sorted = useMemo(() => sortProblems(problems), [problems]);
  const unlinked = planItems.filter(i => !i.problemId || !problems.some(p => p.id === i.problemId));
  const general = entriesFor(progress, undefined);

  const reassign = async (itemId: string, problemId: string) => {
    if (!user) return;
    try { await assignPlanItem(itemId, problemId || null, user); }
    catch (e) { toast.error(messageOf(e, 'Could not re-assign')); }
  };

  const itemRow = (i: ClinicalPlanItem) => {
    const results = planItemResults(i, planResults);
    return (
      <li key={i.id} className="py-1.5 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-gray-900">
            <span className="text-[10px] uppercase text-gray-400 mr-1">{i.kind === 'investigation' ? 'Inv' : 'Tx'}</span>{i.text}
            {i.priority === 'urgent' && <span className="ml-1 text-[11px] text-orange-600">(urgent)</span>}
          </p>
          {results.length > 0 && <p className="text-[11px] text-gray-600">Result: {results.join(' · ')}</p>}
        </div>
        <div className="flex items-center gap-1">
          <select aria-label="Problem" value={i.problemId && problems.some(p => p.id === i.problemId) ? i.problemId : ''} onChange={e => reassign(i.id, e.target.value)}
            className="text-[11px] rounded border border-gray-300 px-1 py-0.5 max-w-[10rem]">
            <option value="">Not linked to a problem</option>
            {problems.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <select aria-label="Plan item status" value={i.status} onChange={e => onPlanStatus(i.id, e.target.value)}
            className={`text-[11px] rounded-full px-2 py-0.5 border-0 capitalize ${STATUS_STYLE[i.status] || 'bg-gray-100'}`}>
            {PLAN_STATUSES.map(s => <option key={s} value={s}>{words(s)}</option>)}
          </select>
        </div>
      </li>
    );
  };

  const log = (entries: ProblemProgressEntry[]) => entries.length > 0 && (
    <ol className="mt-1 space-y-1 border-l-2 border-sky-200 pl-2">
      {entries.map(e => (
        <li key={e.id} className="text-xs text-gray-700">
          <span className="text-gray-500">{fmtDay(e.at)} · {KIND_LABEL[e.kind]}{e.authorName ? ` · ${e.authorName}` : ''}</span>
          <span className="block">{progressLine(e) || (e.photoIds?.length ? '' : '—')}</span>
          {!!e.photoIds?.length && (
            <span className="mt-1 flex flex-wrap gap-1" aria-label="Photos">
              {e.photoIds.map(id => thumbs?.get(id)
                ? <img key={id} src={thumbs.get(id)} alt="Progress photo" className="h-12 w-12 rounded object-cover border" />
                : <span key={id} className="h-12 w-12 rounded border border-dashed text-[9px] text-gray-400 flex items-center justify-center">photo</span>)}
            </span>
          )}
        </li>
      ))}
    </ol>
  );

  return (
    <div className="rounded-lg border border-gray-200" data-testid="problem-tracker">
      <div className="px-3 py-2 border-b bg-gray-50 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-gray-700">Problems and progress <span className="font-normal text-gray-500">· {problems.length}</span></h4>
        <button type="button" onClick={() => setSheet({})} className="px-2.5 py-1 text-xs rounded border border-sky-600 text-sky-700">Add progress note</button>
      </div>
      <ul className="divide-y divide-gray-100">
        {sorted.length === 0 && <li className="px-3 py-2 text-xs text-gray-500">No tracked problems.</li>}
        {sorted.map(p => {
          const items = planItems.filter(i => i.problemId === p.id).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'investigation' ? -1 : 1));
          return (
            <li key={p.id} className="px-3 py-2.5 space-y-1.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900">{p.dangerous && <span title="Can't-miss diagnosis" className="text-red-600">⚠ </span>}{p.label}</p>
                  <p className="text-[11px] text-gray-500">Since {fmtDay(p.createdAt)}{p.lastReview?.at ? ` · last reviewed ${fmtDay(p.lastReview.at)}` : ''}</p>
                </div>
                <div className="flex items-center gap-1">
                  <select aria-label="Problem status" value={p.status} onChange={e => onProblemStatus(p.id, e.target.value)}
                    className={`text-[11px] rounded-full px-2 py-0.5 border-0 capitalize ${STATUS_STYLE[p.status] || 'bg-gray-100'}`}>
                    {PROGRESS_STATUSES.map(s => <option key={s} value={s}>{words(s)}</option>)}
                  </select>
                  <button type="button" onClick={() => setSheet({ problemId: p.id })} className="px-2 py-0.5 text-[11px] rounded border border-sky-600 text-sky-700">Add progress</button>
                </div>
              </div>
              {items.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-gray-600">Key investigations and treatment</p>
                  <ul className="divide-y divide-gray-50">{items.map(itemRow)}</ul>
                </div>
              )}
              <PathwayPanel problem={p} />
              <ProblemTrends problem={p} history={conditionHistory} />
              <ComplicationHistory entries={entriesFor(progress, p.id)} />
              {log(entriesFor(progress, p.id))}
            </li>
          );
        })}
      </ul>
      {unlinked.length > 0 && (
        <div className="px-3 py-2 border-t">
          <p className="text-[11px] font-semibold text-gray-600">Plan items not linked to a problem</p>
          <ul className="divide-y divide-gray-50">{unlinked.map(itemRow)}</ul>
        </div>
      )}
      {general.length > 0 && (
        <div className="px-3 py-2 border-t">
          <p className="text-[11px] font-semibold text-gray-600">General progress notes</p>
          {log(general)}
        </div>
      )}
      {sheet && (
        <ProgressSheet patientId={patientId} hospitalId={hospitalId} problems={problems} planItems={planItems}
          problemId={sheet.problemId} onClose={() => setSheet(null)} />
      )}
    </div>
  );
};

const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

interface SheetProps {
  patientId: string;
  hospitalId?: string;
  /** The patient's tracked problems (withdrawn ones are not offered). */
  problems: ClinicalProblem[];
  planItems?: ClinicalPlanItem[];
  /** Start on this problem; leave out for a general progress note. */
  problemId?: string;
  onClose: () => void;
}

export const ProgressSheet: React.FC<SheetProps> = ({ patientId, hospitalId, problems, planItems = [], problemId: initialProblem, onClose }) => {
  const { user } = useAuth();
  const fx = useActionStatus();
  const offered = problems.filter(p => p.status !== 'withdrawn');
  const [problemId, setProblemId] = useState<string>(initialProblem || '');
  const [at, setAt] = useState(nowLocal);
  const [kind, setKind] = useState<ProgressKind>(initialProblem ? 'intervention' : 'note');
  const [intervention, setIntervention] = useState('');
  const [planItemId, setPlanItemId] = useState('');
  const [response, setResponse] = useState<ProgressResponse | ''>('');
  const [compName, setCompName] = useState('');
  const [anticipated, setAnticipated] = useState(false);
  const [severity, setSeverity] = useState<ComplicationSeverity>('mild');
  const [status, setStatus] = useState<ProblemStatus | ''>('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = planItems.filter(i => i.status !== 'withdrawn' && (!problemId || i.problemId === problemId || !i.problemId));
  const problem = offered.find(p => p.id === problemId);

  const chooseResponse = (r: ProgressResponse | '') => {
    setResponse(r);
    // Suggest the matching status; the clinician may change it.
    if (r && problemId && STATUS_FOR_RESPONSE[r]) setStatus(STATUS_FOR_RESPONSE[r]!);
  };

  // Only the fields that fit the kind of entry are shown, and only those are saved.
  const shows = fieldsForKind(kind);
  const entry = () => ({
    patientId, hospitalId: hospitalId || problem?.hospitalId, problemId: problemId || undefined,
    at: new Date(at).toISOString(), kind,
    intervention: (shows.intervention && intervention.trim()) || undefined, interventionPlanItemId: (shows.intervention && planItemId) || undefined,
    response: (shows.response && response) || undefined,
    complication: shows.complication && compName.trim() ? { name: compName.trim(), anticipated, severity } : undefined,
    status: (problemId && status) || undefined, note: note.trim() || undefined,
    photoIds: photos.length ? photos.map(p => p.id) : undefined,
  });

  const save = async (close: () => void) => {
    if (!user) { toast.error('Sign in to record progress'); return; }
    const e = entry();
    const problemText = progressEntryProblem({ ...e, at: Number.isNaN(new Date(at).getTime()) ? '' : e.at });
    if (problemText) { setError(problemText); fx.error(); return; }
    if (photos.length && !consent) { setError("Record the patient's consent for clinical photography, or remove the photos"); fx.error(); return; }
    fx.start();
    try {
      const { entry: saved } = await addProgressEntry(e, user);
      if (photos.length) {
        await savePhotos(photoRows(photos, {
          patientId, hospitalId: saved.hospitalId, kind: 'clinical', takenAt: saved.at, consentForPhotography: consent,
          problemId: saved.problemId, progressEntryId: saved.id, caption: saved.note?.slice(0, 120),
        }, user), user);
      }
      fx.done();
      toast.success(e.status ? `Recorded — problem now ${words(e.status)}` : 'Progress recorded');
      close();
    } catch (err) {
      setError(messageOf(err, 'Could not save'));
      fx.error();
    }
  };

  const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm';
  return (
    <Sheet onClose={onClose} label="Add progress" size="lg" closeOnBackdrop={false}>
      {close => (
        <div className="p-4 space-y-3">
          <h3 className="text-base font-semibold text-gray-900">{problem ? `Progress: ${problem.label}` : 'Add progress'}</h3>
          <label className="block text-xs font-medium text-gray-600">Problem
            <select className={field} value={problemId} onChange={e => { setProblemId(e.target.value); if (!e.target.value) setStatus(''); }}>
              <option value="">General progress note (no problem)</option>
              {offered.map(p => <option key={p.id} value={p.id}>{p.label} ({words(p.status)})</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-medium text-gray-600">Date of the event
              <input type="datetime-local" className={field} value={at} max={nowLocal()} onChange={e => setAt(e.target.value)} />
            </label>
            <label className="block text-xs font-medium text-gray-600">Kind
              <select className={field} value={kind} onChange={e => setKind(e.target.value as ProgressKind)}>
                {PROGRESS_KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </label>
          </div>
          {shows.intervention && (<>
          <label className="block text-xs font-medium text-gray-600">Intervention
            <input className={field} value={intervention} onChange={e => setIntervention(e.target.value)} placeholder="e.g. Serial debridement; split-thickness skin graft" />
          </label>
          {items.length > 0 && (
            <label className="block text-xs font-medium text-gray-600">Carries out plan item (optional)
              <select className={field} value={planItemId} onChange={e => { setPlanItemId(e.target.value); const it = items.find(i => i.id === e.target.value); if (it && !intervention.trim()) setIntervention(it.text); }}>
                <option value="">—</option>
                {items.map(i => <option key={i.id} value={i.id}>{i.kind === 'investigation' ? 'Inv' : 'Tx'}: {i.text}</option>)}
              </select>
            </label>
          )}
          </>)}
          {shows.response && (
          <label className="block text-xs font-medium text-gray-600">Response
            <select className={field} value={response} onChange={e => chooseResponse(e.target.value as ProgressResponse | '')}>
              <option value="">—</option>
              {PROGRESS_RESPONSES.map(r => <option key={r} value={r}>{words(r)}</option>)}
            </select>
          </label>
          )}
          {shows.complication && (
          <fieldset className="rounded-lg border border-gray-200 p-2 space-y-2">
            <legend className="px-1 text-xs font-medium text-gray-600">Complication</legend>
            <input className={field} value={compName} onChange={e => setCompName(e.target.value)} placeholder="e.g. Graft loss, wound infection" aria-label="Complication name" />
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1"><input type="checkbox" checked={anticipated} onChange={e => setAnticipated(e.target.checked)} /> Anticipated</label>
              <label className="inline-flex items-center gap-1">Severity
                <select className="rounded border border-gray-300 px-1 py-0.5" value={severity} onChange={e => setSeverity(e.target.value as ComplicationSeverity)}>
                  {COMPLICATION_SEVERITIES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
            </div>
          </fieldset>
          )}
          <label className="block text-xs font-medium text-gray-600">New status of the problem
            <select className={field} value={status} disabled={!problemId} onChange={e => setStatus(e.target.value as ProblemStatus | '')}>
              <option value="">No change</option>
              {PROGRESS_STATUSES.map(s => <option key={s} value={s}>{words(s)}</option>)}
            </select>
          </label>
          <label className="block text-xs font-medium text-gray-600">Note
            <textarea rows={3} className={field} value={note} onChange={e => setNote(e.target.value)} />
          </label>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-gray-600">Photos (optional)</p>
            <PhotoPickerField value={photos} onChange={setPhotos} />
            {photos.length > 0 && <ConsentCheckbox checked={consent} onChange={setConsent} />}
          </div>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={close} className="px-3 py-2 text-sm rounded-lg border">Cancel</button>
            <AsyncButton type="button" status={fx.status} workingLabel="Saving…" doneLabel="Saved" onClick={() => save(close)}
              className="px-4 py-2 text-sm rounded-lg bg-sky-700 text-white">Save progress</AsyncButton>
          </div>
        </div>
      )}
    </Sheet>
  );
};

export default ProblemTracker;
