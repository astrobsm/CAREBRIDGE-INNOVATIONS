/**
 * The needs assessment: done (at home, in clinic or by phone) before the fees
 * are finalised and the plan is sent. Prefilled from the application when
 * the enrolment came from one; a direct enrolment can complete it in one tap
 * with a short note. An older enrolment with none recorded shows a warning.
 *
 * The optional assessment-visit fee is a note for the coordinator and the
 * WhatsApp invitation only: it is never added to the package or charged.
 */
import { useState } from 'react';
import { CARE_NEEDS } from '../intake';
import { assessmentProblem, assessmentState } from '../lifecycle';
import { completeAssessment, quickCompleteAssessment, reopenAssessment } from '../model';
import { ASSESSMENT_PLACES, CARE_LEVELS, type HomeCareEnrolment, type NeedsAssessment } from '../types';
import { Area, Num, Section, Select, Text, Toggle, btn, btnPrimary } from './ui';

type Actor = { id: string; name: string };

export const ASSESSMENT_STATE_TEXT = { complete: 'done', pending: 'to do — needed before the plan is sent', not_recorded: 'not recorded' } as const;

export default function AssessmentSection({ e, editable, actor, onEdit, onAct, blockReason }: {
  e: HomeCareEnrolment;
  /** Why it cannot be completed yet beyond the form (a booked visit whose fee is still owed). */
  blockReason?: string | null;
  editable: boolean;
  actor: Actor;
  /** Change the draft (unsaved). */
  onEdit: (assessment: NeedsAssessment) => void;
  /** Save a completed / re-opened enrolment. */
  onAct: (fn: () => HomeCareEnrolment, ok: string) => void;
}) {
  const state = assessmentState(e);
  const a: NeedsAssessment = e.assessment ?? { source: 'direct' };
  const done = state === 'complete';
  const [quick, setQuick] = useState(false);
  const [note, setNote] = useState('');
  const set = (patch: Partial<NeedsAssessment>) => onEdit({ ...a, ...patch });
  const problem = assessmentProblem(a) ?? blockReason ?? null;
  const toggleNeed = (id: string, on: boolean) => set({ needs: on ? [...new Set([...(a.needs ?? []), id])] : (a.needs ?? []).filter(x => x !== id) });

  return (
    <Section title="Needs assessment" summary={ASSESSMENT_STATE_TEXT[state]} open={state === 'pending'} tone={state === 'pending' ? 'amber' : undefined} id="hc-assessment">
      <div className="space-y-2" data-testid="hc-assessment">
        {state === 'not_recorded' && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm">No needs assessment is recorded for this enrolment (it was started before this step). Record one below if you can; nothing is blocked.</p>
        )}
        {a.source === 'application' && !done && <p className="text-xs text-gray-600">Filled in from the application: check it during the assessment and correct anything that is different.</p>}
        {done && (
          <p className="text-sm text-teal-900">
            Done{a.date ? ` on ${a.date}` : ''}{a.completedByName ? ` · recorded by ${a.completedByName}` : ''}{a.quick ? ' (one-tap, with a note)' : ''}.
          </p>
        )}
        <fieldset disabled={!editable || done} className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Text label="Date" type="date" value={a.date} onChange={v => set({ date: v })} />
            <Select label="Where" value={a.place} options={ASSESSMENT_PLACES.map(p => ({ id: p.id, label: p.label }))} onChange={v => set({ place: v })} />
            <Text label="Assessed by" value={a.assessedByName} onChange={v => set({ assessedByName: v })} placeholder={actor.name} />
            <Select label="Level of care needed" value={a.careLevel} options={CARE_LEVELS.map(c => ({ id: c.id, label: c.label }))} onChange={v => set({ careLevel: v })} />
          </div>
          <Area label="Findings and needs identified" value={a.findings} onChange={v => set({ findings: v })} rows={4} />
          <p className="text-sm font-medium">Care needed</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
            {CARE_NEEDS.map(n => <Toggle key={n.id} checked={!!a.needs?.includes(n.id)} onChange={v => toggleNeed(n.id, v)}>{n.label}</Toggle>)}
          </div>
          <Toggle checked={!!a.homeVisit} onChange={v => set({ homeVisit: v })}>A home visit is needed for the assessment</Toggle>
          {a.homeVisit && !a.visit && (
            <Num label="Assessment-visit fee (₦, optional)" value={a.visitFee} onChange={v => set({ visitFee: v })}
              help="Told to the family before the visit. It is never added to the package or charged automatically." />
          )}
        </fieldset>

        {editable && !done && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={!!problem} title={problem ?? undefined}
              onClick={() => onAct(() => completeAssessment(e, a, actor, new Date()), 'Needs assessment recorded')}>Mark assessment complete</button>
            {a.source !== 'application' && !quick && <button type="button" className={btn} onClick={() => setQuick(true)}>One-tap complete with a note</button>}
          </div>
        )}
        {editable && !done && problem && <p className="text-xs text-gray-600">{problem}</p>}
        {editable && !done && quick && (
          <div className="rounded-lg border border-gray-300 p-2 space-y-2">
            <Text label="Note" value={note} onChange={setNote} placeholder="e.g. Seen in clinic on discharge; needs daily dressings" />
            <div className="flex gap-2">
              <button type="button" className={btnPrimary} disabled={!!(assessmentProblem(a, note) ?? blockReason)}
                onClick={() => onAct(() => quickCompleteAssessment(e, note, actor, new Date()), 'Needs assessment recorded')}>Complete</button>
              <button type="button" className={btn} onClick={() => setQuick(false)}>Cancel</button>
            </div>
          </div>
        )}
        {done && !e.patientLink && !e.agreement && (
          <p className="rounded-lg border border-teal-300 bg-teal-50 p-2 text-sm text-teal-950" data-testid="hc-assessment-next">
            Next, while you are with the family: set the team and the fees, then send the plan with <strong>Links</strong>. Care starts by itself once they sign and the up-front fees are confirmed.
          </p>
        )}
        {editable && done && !e.agreement && (
          <button type="button" className={btn} onClick={() => onAct(() => reopenAssessment(e, actor, new Date()), 'Assessment re-opened')}>Re-open the assessment</button>
        )}
      </div>
    </Section>
  );
}
