/**
 * The follow-up's staged care section: for each problem, its treatment
 * history (from the clerking), the implants in situ, the current stage and
 * the days in it, the gate checklist with the auto-checked items, the wound
 * state, and the proposed change — advance (with a note), setback, a
 * procedure within the stage, or starting a pathway. Everything here is a
 * PROPOSAL inside the follow-up: it is applied only when the follow-up is
 * signed by a doctor (a nurse's follow-up waits for approval).
 */
import React, { useMemo, useState } from 'react';
import type { ClinicalProblem } from '../../clerking/records';
import type { ComplaintEntry } from '../../clerking/types';
import { Section } from '../clerking/fields';
import {
  nextStageOf, reviewEvaluation, templateOf,
  type GateInput, type PathwayReview, type ProblemPathway,
} from '../../stagedCare/pathwayEngine';
import { priorSuggestionId, priorTreatmentLines } from '../../stagedCare/priorTreatment';
import { implantText, inSitu, type ImplantEntry } from '../../stagedCare/implants';
import { GateChecklist, PathwayStartFields, StageHeader, StageStrip, type StartFields } from './PathwayParts';

const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm';

export const StagedCareFollowUpSection: React.FC<{
  reviews: PathwayReview[];
  onChange: (next: PathwayReview[]) => void;
  /** Open problems (with their pathways). */
  problems: ClinicalProblem[];
  /** Complaints from the clerkings, for each problem's treatment history. */
  complaints: ComplaintEntry[];
  implants?: ImplantEntry[];
  gateInput?: GateInput;
  canSign: boolean;
  readOnly?: boolean;
  at: string;
}> = ({ reviews, onChange, problems, complaints, implants, gateInput, canSign, readOnly, at }) => {
  const [adding, setAdding] = useState<string>('');
  const live = inSitu(implants ?? []);
  const set = (problemId: string, patch: Partial<PathwayReview>) => onChange(reviews.map(r => (r.problemId === problemId ? { ...r, ...patch } : r)));
  const withPathway = new Set(reviews.map(r => r.problemId));
  const startable = problems.filter(p => !p.pathway && !withPathway.has(String(p.id)));
  const historyOf = (p?: ClinicalProblem) => {
    const c = p && complaints.find(x => priorSuggestionId(x.uid) === p.suggestionId);
    return c?.priorTreatment ? priorTreatmentLines(c.priorTreatment) : [];
  };

  if (!reviews.length && !startable.length) return null;
  return (
    <Section title="Staged care" subtitle="Treatment so far, the current stage and its gates. Stage changes are applied when a doctor signs this follow-up."
      badge={<span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">{reviews.length}</span>}>
      {live.length > 0 && (
        <p className="text-xs text-gray-800 rounded-lg bg-amber-50 border border-amber-200 p-2"><strong>Implants in situ:</strong> {live.map(implantText).join('; ')}</p>
      )}
      {!canSign && <p className="text-xs text-amber-800">You can record the wound and propose a stage change; a doctor approves it when signing.</p>}
      {reviews.map(r => {
        const p = problems.find(x => String(x.id) === r.problemId);
        const pw = p?.pathway as ProblemPathway | undefined;
        const ev = pw && gateInput ? reviewEvaluation(pw, r, gateInput, at) : null;
        const t = pw ? templateOf(pw) : undefined;
        const next = pw ? nextStageOf(pw) : undefined;
        const hist = historyOf(p);
        const a = r.action;
        return (
          <div key={r.problemId} className="rounded-lg border border-indigo-200 bg-white p-2.5 space-y-2" data-testid="staged-review">
            <p className="text-sm font-medium text-gray-900">{r.label}</p>
            {hist.length > 0 && (
              <details className="text-[11px] text-gray-700"><summary className="cursor-pointer font-medium">Treatment so far</summary>
                <ul className="list-disc pl-4">{hist.map((l, i) => <li key={i}>{l}</li>)}</ul></details>
            )}
            {pw ? (
              <>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-800">{t?.label}</p>
                <StageStrip pw={pw} />
                <StageHeader pw={pw} now={new Date(at)} />
                {ev && <GateChecklist results={ev.results} proposed={r.ticks} tickLabel={canSign ? 'Confirm' : 'Propose'}
                  onTick={readOnly ? undefined : (gateId, on) => set(r.problemId, { ticks: { ...(r.ticks ?? {}), [gateId]: on } })} />}
              </>
            ) : a?.kind === 'start' ? (
              <PathwayStartFields value={{ templateId: a.templateId ?? '', stageId: a.stageId ?? '', startedAt: a.startedAt, customLabel: a.customLabel, customStages: a.customStages }}
                onChange={(v: StartFields) => set(r.problemId, { action: { kind: 'start', templateId: v.templateId, stageId: v.stageId, startedAt: v.startedAt, customLabel: v.customLabel, customStages: v.customStages, note: a.note } })} />
            ) : null}
            {!readOnly && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-medium text-gray-600">Wound
                  <select className={field} value={r.wound?.healed ?? ''} onChange={e => set(r.problemId, { wound: { ...r.wound, healed: (e.target.value || undefined) as 'Healed' | 'Not healed' | undefined } })}>
                    <option value="">— not recorded —</option><option>Healed</option><option>Not healed</option>
                  </select>
                </label>
                <label className="block text-xs font-medium text-gray-600">Sinus / drainage
                  <select className={field} value={r.wound?.sinus ?? ''} onChange={e => set(r.problemId, { wound: { ...r.wound, sinus: (e.target.value || undefined) as 'Yes' | 'No' | undefined } })}>
                    <option value="">— not recorded —</option><option value="No">None</option><option value="Yes">Present</option>
                  </select>
                </label>
              </div>
            )}
            {pw && pw.status === 'active' && !readOnly && (
              <div className="space-y-2">
                <label className="block text-xs font-medium text-gray-600">Decision at this visit
                  <select className={field} value={a?.kind === 'setback' ? `setback:${a.setbackId}` : a?.kind ?? ''}
                    onChange={e => {
                      const v = e.target.value;
                      if (!v) set(r.problemId, { action: undefined });
                      else if (v.startsWith('setback:')) set(r.problemId, { action: { kind: 'setback', setbackId: v.slice(8), note: a?.note } });
                      else set(r.problemId, { action: { kind: v as 'advance' | 'session', note: a?.note } });
                    }}>
                    <option value="">Continue in this stage</option>
                    <option value="advance">{next ? `Advance to ${next.label}` : 'Complete the pathway'}{ev && !ev.readiness.ready ? ' (gates not all met)' : ''}</option>
                    <option value="session">Record a procedure within this stage</option>
                    {(t?.setbacks ?? []).map(s => <option key={s.id} value={`setback:${s.id}`}>Setback: {s.label}</option>)}
                  </select>
                </label>
                {a && (
                  <textarea rows={2} className={field} value={a.note ?? ''} placeholder={a.kind === 'advance' ? 'Why now (e.g. 6 weeks of antibiotics done, CRP normal twice, wound healed)' : a.kind === 'session' ? 'What was done' : 'What happened'}
                    onChange={e => set(r.problemId, { action: { ...a, note: e.target.value || undefined } })} />
                )}
              </div>
            )}
            {!readOnly && !pw && (
              <button type="button" onClick={() => onChange(reviews.filter(x => x.problemId !== r.problemId))} className="text-[11px] underline text-gray-500">Do not start a pathway</button>
            )}
          </div>
        );
      })}
      {!readOnly && startable.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Problem for a new staged pathway" className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs max-w-full" value={adding} onChange={e => setAdding(e.target.value)}>
            <option value="">Start a staged pathway for…</option>
            {startable.map(p => <option key={p.id} value={String(p.id)}>{p.label}</option>)}
          </select>
          <button type="button" disabled={!adding} onClick={() => {
            const p = startable.find(x => String(x.id) === adding);
            if (!p) return;
            onChange([...reviews, { problemId: String(p.id), label: p.label, action: { kind: 'start', templateId: '', stageId: '' } }]);
            setAdding('');
          }} className="px-3 py-1.5 text-xs rounded-lg border border-indigo-600 text-indigo-700 disabled:opacity-40">Add</button>
        </div>
      )}
    </Section>
  );
};

/** One review per open problem that has an active pathway (the visit's starting point). */
export function seedPathwayReviews(problems: ClinicalProblem[], existing: PathwayReview[] | undefined): PathwayReview[] | null {
  const have = new Set((existing ?? []).map(r => r.problemId));
  const add = problems.filter(p => p.pathway?.status === 'active' && !have.has(String(p.id)) && !['resolved', 'ruled_out', 'withdrawn'].includes(p.status))
    .map(p => ({ problemId: String(p.id), label: p.label, templateId: p.pathway!.templateId, stageId: p.pathway!.stageId }));
  return add.length ? [...(existing ?? []), ...add] : null;
}

export const useSeededReviews = (problems: ClinicalProblem[], existing: PathwayReview[] | undefined) =>
  useMemo(() => seedPathwayReviews(problems, existing), [problems, existing]);

export default StagedCareFollowUpSection;
