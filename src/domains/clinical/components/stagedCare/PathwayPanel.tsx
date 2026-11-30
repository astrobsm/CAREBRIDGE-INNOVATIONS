/**
 * A problem's staged pathway on the patient page (inside the problem list):
 * the stages, the current stage and its day count, the gate checklist with
 * the auto-checked items (CRP / ESR / WBC trends from the investigations, the
 * wound, cultures, days), and — for a doctor — advance (with a note), setback,
 * a procedure within the stage, gate confirmation and "start a pathway". The
 * wound state may be recorded by anyone; it only feeds the wound gate.
 */
import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../../../contexts/AuthContext';
import { AsyncButton, Sheet, useActionStatus } from '../../../../components/motion';
import type { ClinicalProblem } from '../../clerking/records';
import { messageOf } from '../../clerking/lifecycle';
import { actorOf } from '../../services/clerkingService';
import { changeProblemPathway, type PathwayChange } from '../../services/stagedCareService';
import { canChangeStage, eventText, evaluateGates, nextStageOf, readiness, templateOf, type ProblemPathway } from '../../stagedCare/pathwayEngine';
import { GateChecklist, PathwayStartFields, StageHeader, StageStrip, type StartFields } from './PathwayParts';
import { usePatientGateInput } from './useStagedCare';

const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm';
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

type SheetKind = 'start' | 'advance' | 'setback' | 'session';

export const PathwayPanel: React.FC<{ problem: ClinicalProblem }> = ({ problem }) => {
  const { user } = useAuth();
  const doctor = canChangeStage(user ? actorOf(user) : null);
  const pw = problem.pathway as ProblemPathway | undefined;
  const input = usePatientGateInput(problem.patientId);
  const results = useMemo(() => (pw && input ? evaluateGates(pw, input, new Date().toISOString()) : []), [pw, input]);
  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const closed = ['resolved', 'ruled_out', 'withdrawn'].includes(problem.status);

  const run = async (change: PathwayChange, done?: string) => {
    if (!user) { toast.error('Sign in first'); return false; }
    try { await changeProblemPathway(problem.id, change, user); if (done) toast.success(done); return true; }
    catch (e) { toast.error(messageOf(e, 'Could not update the pathway')); return false; }
  };

  if (!pw) {
    if (!doctor || closed) return null;
    return (
      <div>
        <button type="button" onClick={() => setSheet('start')} className="px-2 py-0.5 text-[11px] rounded border border-indigo-600 text-indigo-700" data-testid="start-pathway">＋ Staged pathway</button>
        {sheet === 'start' && <ChangeSheet kind="start" pw={undefined} onClose={() => setSheet(null)} onSave={c => run(c, 'Staged pathway started')} />}
      </div>
    );
  }

  const t = templateOf(pw);
  const r = readiness(results);
  const next = nextStageOf(pw);
  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-2.5 space-y-2" data-testid="pathway-panel">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-800">Staged care · {t?.label ?? pw.label}</p>
        {r.ready && next && pw.status === 'active' && <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-600 text-white">Ready for {next.label}?</span>}
      </div>
      <StageStrip pw={pw} />
      <StageHeader pw={pw} />
      {pw.status === 'active' && (
        <GateChecklist results={results} onTick={doctor && !closed ? (gateId, on) => run({ kind: 'tick', gateId, on }) : undefined} />
      )}
      {pw.status === 'active' && !closed && (
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="inline-flex items-center gap-1 text-[11px] text-gray-700">Wound
            <select className="rounded border border-gray-300 px-1 py-0.5" value={pw.wound?.healed == null ? '' : pw.wound.healed ? 'healed' : 'open'}
              onChange={e => run({ kind: 'wound', healed: e.target.value === '' ? null : e.target.value === 'healed', sinus: pw.wound?.sinus ?? null })}>
              <option value="">not recorded</option><option value="healed">healed</option><option value="open">not healed</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1 text-[11px] text-gray-700">Sinus / drainage
            <select className="rounded border border-gray-300 px-1 py-0.5" value={pw.wound?.sinus == null ? '' : pw.wound.sinus ? 'yes' : 'no'}
              onChange={e => run({ kind: 'wound', healed: pw.wound?.healed ?? null, sinus: e.target.value === '' ? null : e.target.value === 'yes' })}>
              <option value="">not recorded</option><option value="no">none</option><option value="yes">present</option>
            </select>
          </label>
          {doctor && (
            <>
              <button type="button" onClick={() => setSheet('advance')} className={`px-2 py-0.5 text-[11px] rounded border ${r.ready ? 'bg-emerald-600 text-white border-emerald-600' : 'border-emerald-600 text-emerald-700'}`}>
                {next ? `Advance to ${next.label.replace(/^Stage \d+: /, '')}` : 'Complete the pathway'}
              </button>
              <button type="button" onClick={() => setSheet('setback')} className="px-2 py-0.5 text-[11px] rounded border border-red-500 text-red-700">Setback…</button>
              <button type="button" onClick={() => setSheet('session')} className="px-2 py-0.5 text-[11px] rounded border border-gray-400 text-gray-700">Procedure in this stage</button>
            </>
          )}
          {!doctor && <span className="text-[11px] text-gray-500">Stage changes are recorded by a doctor (or proposed in a follow-up).</span>}
        </div>
      )}
      {pw.history.length > 0 && (
        <details className="text-[11px] text-gray-600">
          <summary className="cursor-pointer">Pathway history ({pw.history.filter(e => e.kind !== 'tick' && e.kind !== 'untick').length})</summary>
          <ol className="mt-1 space-y-0.5 border-l-2 border-indigo-200 pl-2">
            {pw.history.filter(e => e.kind !== 'tick' && e.kind !== 'untick').map((e, i) => (
              <li key={i}>{fmtDay(e.at)} · {eventText(pw, e)}{e.note && e.kind !== 'session' ? ` — ${e.note}` : ''}{e.byName ? ` · ${e.byName}` : ''}</li>
            ))}
          </ol>
        </details>
      )}
      {sheet && sheet !== 'start' && <ChangeSheet kind={sheet} pw={pw} ready={r.ready} unmet={r.unmet.map(u => u.gate.label)} onClose={() => setSheet(null)}
        onSave={c => run(c, c.kind === 'advance' ? (next ? `Moved to ${next.label}` : 'Pathway completed') : c.kind === 'setback' ? 'Setback recorded' : 'Recorded')} />}
    </div>
  );
};

const ChangeSheet: React.FC<{
  kind: SheetKind; pw?: ProblemPathway; ready?: boolean; unmet?: string[];
  onClose: () => void; onSave: (c: PathwayChange) => Promise<boolean>;
}> = ({ kind, pw, ready, unmet = [], onClose, onSave }) => {
  const fx = useActionStatus();
  const [note, setNote] = useState('');
  const [setbackId, setSetbackId] = useState('');
  const [start, setStart] = useState<StartFields>({ templateId: '', stageId: '' });
  const t = pw ? templateOf(pw) : undefined;
  const next = pw ? nextStageOf(pw) : undefined;
  const title = kind === 'start' ? 'Start a staged pathway' : kind === 'advance' ? (next ? `Advance to ${next.label}` : 'Complete the pathway') : kind === 'setback' ? 'Record a setback' : 'Procedure within this stage';
  const save = async (close: () => void) => {
    let change: PathwayChange;
    if (kind === 'start') {
      if (!start.templateId) { toast.error('Choose a pathway'); return; }
      if (start.templateId === 'custom' && !start.customStages?.length) { toast.error('Name at least one stage'); return; }
      change = { kind: 'start', input: { templateId: start.templateId, stageId: start.stageId, startedAt: start.startedAt, stageStartedAt: start.stageStartedAt ?? start.startedAt, label: start.customLabel, customStages: start.customStages, note: note || undefined } };
    } else if (kind === 'advance') change = { kind: 'advance', note: note || undefined };
    else if (kind === 'setback') { if (!setbackId) { toast.error('Choose the setback'); return; } change = { kind: 'setback', setbackId, note: note || undefined }; }
    else { if (!note.trim()) { toast.error('Describe what was done'); return; } change = { kind: 'session', note }; }
    fx.start();
    if (await onSave(change)) { fx.done(); close(); } else fx.error();
  };
  return (
    <Sheet onClose={onClose} label={title} size="lg" closeOnBackdrop={false}>
      {close => (
        <div className="p-4 space-y-3">
          <h3 className="text-base font-semibold text-gray-900">{title}</h3>
          {kind === 'start' && <PathwayStartFields value={start} onChange={setStart} />}
          {kind === 'advance' && !ready && unmet.length > 0 && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-xs text-amber-900">
              <strong>Gates not yet met:</strong>
              <ul className="list-disc pl-4">{unmet.map(u => <li key={u}>{u}</li>)}</ul>
              Advancing records your decision to proceed anyway; say why in the note.
            </div>
          )}
          {kind === 'advance' && next && <p className="text-xs text-gray-600"><strong>Next:</strong> {next.goal}</p>}
          {kind === 'setback' && t && (
            <label className="block text-xs font-medium text-gray-600">Setback
              <select className={field} value={setbackId} onChange={e => setSetbackId(e.target.value)}>
                <option value="">— choose —</option>
                {t.setbacks.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
          )}
          <label className="block text-xs font-medium text-gray-600">{kind === 'session' ? 'What was done' : 'Note'}
            <textarea rows={3} className={field} value={note} onChange={e => setNote(e.target.value)}
              placeholder={kind === 'advance' ? 'e.g. 6 weeks of targeted antibiotics completed; CRP 6 and 4 mg/L a week apart; wound healed' : kind === 'session' ? 'e.g. Second excision and grafting session, 8% TBSA' : ''} />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} className="px-3 py-2 text-sm rounded-lg border">Cancel</button>
            <AsyncButton type="button" status={fx.status} workingLabel="Saving…" doneLabel="Saved" onClick={() => save(close)} className="px-4 py-2 text-sm rounded-lg bg-indigo-700 text-white">Save</AsyncButton>
          </div>
        </div>
      )}
    </Sheet>
  );
};

export default PathwayPanel;
