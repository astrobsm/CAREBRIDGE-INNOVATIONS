/**
 * Follow-up encounter: reviews the progress of every problem and plan item
 * from earlier encounters, captures new complaints (with the same dynamic
 * questions as the initial clerking), interval vitals and examination, and
 * suggestions for anything new — all clinician-approved.
 */
import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import type { ClerkingData, Suggestion } from '../../clerking/types';
import { COMPLAINT_BY_ID } from '../../clerking/complaints';
import {
  aiPayload, emptyFollowUp, generateFollowUpNarrative, labsUsedByRules, mergeSuggestions, redFlags, ruleSuggestions, type FollowUpData, type PatientContext,
} from '../../clerking/engine';
import { useAuth } from '../../../../contexts/AuthContext';
import { AsyncButton, Sheet, useActionStatus } from '../../../../components/motion';
import { requestAiSuggestions } from '../../clerking/aiSuggestions';
import { messageOf } from '../../clerking/lifecycle';
import type { ClinicalPlanItem, ClinicalProblem } from '../../clerking/records';
import { localDraft, planLinesForSummary, saveClerking, submitClerking, type ClerkedEncounter } from '../../services/clerkingService';
import type { ProseSummary } from '../../clerking/records';
import { followUpFacts, noteWithSummary, summariseFollowUp } from '../../clerking/summary';
import { requestClaudeSummary } from '../../clerking/summaryAi';
import { ProseSummaryBlock } from './ProseSummaryBlock';
import { ReadableClerking } from './ReadableClerking';
import { db } from '../../../../database';
import { ComplaintsEditor, ExamEditor, VitalsEditor } from './sections';
import { SuggestionReview } from './SuggestionReview';
import { Section } from './fields';
import { ClerkingPlanPanel } from '../../clerkingPlan/components/ClerkingPlanPanel';
import { savePlanDraft, updatePlan } from '../../clerkingPlan/service';
import { formTitle, ReturnedNotice, ReviewBanner, useClerkingReview } from './NurseReview';
import type { ComplaintEntry } from '../../clerking/types';
import {
  activeConditions, complicationFlags, conditionPanels, firstValues, lastValues, suggestNextReview, valueHistory,
  type ConditionReview, type DatedFollowUp,
} from '../../clerking/conditionFollowUp';
import { ConditionFollowUpSection } from './ConditionFollowUpSection';
import { RiskAssessmentsBlock } from '../../../riskScores/components/RiskAssessmentsBlock';
import { useRiskContext } from '../../../riskScores/components/useRiskContext';
import { clerkingVteFacts, prefillFromLast, riskNarrative, riskSummary } from '../../../riskScores/clerkingRisk';
import { changeFromLast, type RiskPoint } from '../../../riskScores/riskAssessments';
import { bandOf, bradenPrefill, capriniPrefill, scoreBradenScores, scoreCapriniTicks } from '../../../riskScores/scoring';
import { usePatientLabs, withLabs } from './usePatientLabs';
import { StagedCareFollowUpSection, seedPathwayReviews } from '../stagedCare/StagedCareFollowUpSection';
import { usePatientGateInput, usePatientImplants } from '../stagedCare/useStagedCare';
import { followUpPlanInputs, reviewEvaluation } from '../../stagedCare/pathwayEngine';
import RequestedTestsPanel from '../../../investigations/components/RequestedTestsPanel';

/** The parts a reviewing doctor accepts or rejects. */
const REVIEW_STEPS = ['Problem and plan review', 'Interval history and new complaints', 'Vitals and examination', 'Suggestions, plan and impression'];

const PROBLEM_OPTIONS: Array<[string, string, string]> = [
  ['improved', 'Improved', 'bg-green-600'], ['unchanged', 'Unchanged', 'bg-gray-600'], ['worse', 'Worse', 'bg-red-600'],
  ['resolved', 'Resolved', 'bg-emerald-700'], ['ruled_out', 'Ruled out', 'bg-slate-600'],
];
const PLAN_OPTIONS: Array<[string, string, string]> = [
  ['done', 'Done', 'bg-green-600'], ['in_progress', 'In progress', 'bg-blue-600'], ['not_done', 'Not done', 'bg-amber-600'], ['stopped', 'Stopped', 'bg-gray-600'],
];

const StatusPicker: React.FC<{ options: Array<[string, string, string]>; value: string; onChange: (v: string) => void }> = ({ options, value, onChange }) => (
  <span className="inline-flex flex-wrap gap-1">
    {options.map(([v, l, tone]) => (
      <button key={v} type="button" onClick={() => onChange(value === v ? 'not_reviewed' : v)}
        className={`px-2 py-1 text-xs rounded border ${value === v ? `${tone} text-white border-transparent` : 'bg-white text-gray-700 border-gray-300'}`}>{l}</button>
    ))}
  </span>
);

interface Props {
  patientId: string;
  patientLabel: string;
  ctx: PatientContext;
  userName: string;
  canSign: boolean;
  problems: ClinicalProblem[];
  planItems: ClinicalPlanItem[];
  /** The patient's own identifiers, removed from anything sent to the AI. */
  identifiers?: string[];
  hospitalId?: string;
  initial?: ClerkedEncounter | null;
  existing?: ClerkedEncounter | null;
  onClose: () => void;
  onSaved: () => void;
}

export const FollowUpEncounterForm: React.FC<Props> = ({ patientId, patientLabel, ctx, userName, canSign, problems, planItems, identifiers = [], hospitalId, initial, existing, onClose, onSaved }) => {
  const { user } = useAuth();
  const initialData = initial?.clerking.data as ClerkingData | undefined;
  const draftType = existing ? `followup-${existing.id}` : 'followup';
  const open = (s: string) => !['resolved', 'ruled_out', 'withdrawn'].includes(s);
  const openPlan = (s: string) => !['done', 'stopped', 'withdrawn'].includes(s);

  const seed = (): FollowUpData => {
    const fu = emptyFollowUp();
    fu.problems = problems.filter(p => open(p.status)).map(p => ({ problemId: String(p.id), label: p.label, status: 'not_reviewed' }));
    fu.plan = planItems.filter(i => openPlan(i.status)).map(i => ({ itemId: String(i.id), text: i.text, kind: i.kind, status: 'not_reviewed' }));
    return fu;
  };
  const restored = useMemo(() => localDraft.load<{ data: FollowUpData; suggestions: Suggestion[]; savedAt: string; proseSummary?: ProseSummary | null }>(patientId, draftType), [patientId, draftType]);
  const [data, setData] = useState<FollowUpData>(() => restored?.data || (existing?.clerking.data as FollowUpData | undefined) || seed());
  const [suggestions, setSuggestions] = useState<Suggestion[]>(() => restored?.suggestions || existing?.clerking.suggestions || []);
  const [encounter, setEncounter] = useState<ClerkedEncounter | null>(existing || null);
  const [proseSummary, setProseSummary] = useState<ProseSummary | null>(() => (restored && restored.proseSummary !== undefined ? restored.proseSummary : existing?.clerking.proseSummary ?? null));
  const [hasNew, setHasNew] = useState<boolean | null>(data.newComplaints.length ? true : null);
  const [saving, setSaving] = useState(false);
  // Visual feedback only: the draft and sign buttons show their own outcome.
  const draftFx = useActionStatus();
  const signFx = useActionStatus();
  const [aiState, setAiState] = useState<string>('');

  useEffect(() => {
    const key = encounter ? `followup-${encounter.id}` : 'followup';
    const t = setTimeout(() => localDraft.save(patientId, key, { data, suggestions, proseSummary }), 600);
    return () => clearTimeout(t);
  }, [data, suggestions, patientId, encounter?.id, proseSummary]);

  // A clerking-shaped view of the follow-up, so the same rules / AI apply to new complaints.
  const pseudo: ClerkingData = useMemo(() => {
    const base: ClerkingData = initialData?.version ? initialData : { version: 1, source: { informant: '', reliability: '' }, complaints: [], history: {}, medications: [], allergies: [], exam: {}, vitals: {} };
    return { ...base, complaints: data.newComplaints, vitals: data.vitals, exam: data.exam };
  }, [initialData, data.newComplaints, data.vitals, data.exam]);

  // The patient's entered results (Results tab) for the rules and Claude: at the signing time for a signed note, else now.
  const labs = usePatientLabs(patientId, ctx.sex, existing?.clerking.status === 'signed' ? existing.clerking.signedAt : undefined);
  const ruleCtx = useMemo(() => withLabs(ctx, labs), [ctx, labs]);

  useEffect(() => {
    if (!data.newComplaints.length) return;
    setSuggestions(prev => {
      const isRule = (s: Suggestion) => s.source === 'rules' && !s.id.startsWith('manual:');
      return [...mergeSuggestions(prev.filter(isRule), ruleSuggestions(pseudo, ruleCtx)), ...prev.filter(s => !isRule(s))];
    });
  }, [pseudo, ruleCtx]); // eslint-disable-line react-hooks/exhaustive-deps

  // Staged care: the gates read the patient's investigations; the implant register is the patient's.
  const gateInput = usePatientGateInput(patientId);
  const implants = usePatientImplants(patientId);

  // The plan reads the whole picture: the initial clerking's complaints and
  // history, today's vitals and examination over it, and any new complaints.
  const riskCtx = useRiskContext(patientId);
  const planData: ClerkingData = useMemo(() => ({
    ...pseudo,
    complaints: [...(initialData?.complaints || []), ...data.newComplaints],
    vitals: { ...(initialData?.vitals || {}), ...data.vitals },
    exam: { ...(initialData?.exam || {}), ...data.exam },
    // The re-scored risk block and confirmed reactions: the plan's VTE / pressure-injury lines and warnings.
    riskScores: data.riskScores,
    adverseReactions: riskCtx.reactions.length ? riskCtx.reactions : undefined,
    // Staged pathways: next-stage actions when the gates are met, gate investigations when not.
    stagedCare: data.pathways?.length ? followUpPlanInputs(problems, data.pathways, gateInput ?? {}, data.visitAt || new Date().toISOString()) : undefined,
  }), [pseudo, initialData, data.newComplaints, data.vitals, data.exam, data.riskScores, riskCtx.reactions, data.pathways, gateInput, problems, data.visitAt]);
  const riskChange = (type: 'caprini' | 'braden') => {
    const prev = data.riskScores?.previous?.[type];
    const rs = data.riskScores;
    const now = type === 'caprini' ? (rs?.caprini && !rs.caprini.notAssessed ? scoreCapriniTicks(ctx.ageYears, rs.caprini.ticks)?.score : null) : (rs?.braden && !rs.braden.notAssessed ? scoreBradenScores(rs.braden.scores)?.score : null);
    if (!prev || now == null) return null;
    const point: RiskPoint = { id: 'prev', type, at: prev.at, day: prev.at.slice(0, 10), score: prev.score, band: bandOf(type, prev.score) };
    return changeFromLast(point, type, now, data.visitAt || new Date().toISOString());
  };
  const riskSum = useMemo(() => riskSummary({
    rs: data.riskScores, ageYears: ctx.ageYears, facts: clerkingVteFacts(planData, ctx),
    allergies: planData.allergies.map(a => a.substance), reactions: planData.adverseReactions, inpatient: !!riskCtx.activeAdmission,
  }, { caprini: riskChange('caprini'), braden: riskChange('braden') }), [data.riskScores, data.visitAt, planData, ctx, riskCtx.activeAdmission]); // eslint-disable-line react-hooks/exhaustive-deps
  const [planId, setPlanId] = useState<string | null>(null);
  // Reopening a saved follow-up (a doctor reviewing it): its plan.
  useEffect(() => {
    if (planId || !existing) return;
    db.clerkingPlans.where('encounterId').equals(existing.id).first().then(r => { if (r) setPlanId(r.id); }).catch(() => undefined);
  }, [existing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const examIds = useMemo(() => {
    const fromInitial = (initialData?.complaints || []).flatMap(c => COMPLAINT_BY_ID[c.complaintId]?.exams || []);
    const fromNew = data.newComplaints.flatMap(c => COMPLAINT_BY_ID[c.complaintId]?.exams || []);
    return [...new Set(['general', ...fromInitial, ...fromNew])];
  }, [initialData, data.newComplaints]);

  // ── Condition review: the patient's active conditions, their items, complications and next review ──
  // Earlier signed follow-ups (values over time, complaints added then) and the plans' chosen templates.
  const [history, setHistory] = useState<{ followUps: DatedFollowUp[]; planIds: string[]; later: ComplaintEntry[] } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([
      db.clinicalEncounters.where('patientId').equals(patientId).toArray(),
      db.clerkingPlans.where('patientId').equals(patientId).toArray(),
    ]).then(([encs, plans]) => {
      if (!live) return;
      const followUps = encs
        .filter(e => e.clerking?.kind === 'follow_up' && e.clerking.status === 'signed' && e.id !== existing?.id)
        .map(e => ({ at: e.clerking!.signedAt || new Date(e.createdAt).toISOString(), data: e.clerking!.data as FollowUpData, encounterId: e.id }));
      setHistory({ followUps, planIds: [...new Set(plans.flatMap(p => p.conditionIds || []))], later: followUps.flatMap(f => f.data.newComplaints || []) });
    }).catch(() => { if (live) setHistory({ followUps: [], planIds: [], later: [] }); });
    return () => { live = false; };
  }, [patientId, existing?.id]);
  const active = useMemo(() => (history ? activeConditions({
    initial: initialData, laterComplaints: [...history.later, ...data.newComplaints], planConditionIds: history.planIds, problems, ctx,
  }) : null), [history, initialData, data.newComplaints, problems, ctx]);
  const valueHist = useMemo(() => (history ? valueHistory(history.followUps, initialData?.version && initial ? { at: new Date(initial.createdAt).toISOString(), data: initialData } : null) : null), [history, initialData, initial]);
  const last = useMemo(() => (valueHist ? lastValues(valueHist) : {}), [valueHist]);
  const baselines = useMemo(() => (valueHist ? firstValues(valueHist) : {}), [valueHist]);
  const statusNow = encounter?.clerking.status;
  // Add a review for every active condition not yet in the follow-up (never remove one), with the last values.
  useEffect(() => {
    if (!active || statusNow === 'signed' || statusNow === 'entered_in_error') return;
    // A doctor reviewing someone else's submission sees it as sent (an added review would read as the doctor's edit).
    if (existing?.clerking.status === 'pending_review' && String(existing.clerking.createdBy) !== String(user?.id)) return;
    setData(d => {
      const have = new Set((d.conditions || []).map(c => c.conditionId));
      const add = active.filter(a => !have.has(a.id));
      if (!add.length && d.conditions && d.visitAt) return d;
      const ids = [...(d.conditions || []).map(c => c.conditionId), ...add.map(a => a.id)];
      const panels = conditionPanels(ids);
      const fresh: ConditionReview[] = add.map(a => {
        const items = panels.find(p => p.conditionId === a.id)?.items ?? [];
        return { conditionId: a.id, label: a.label, problemId: a.problemId, values: {}, previous: Object.fromEntries(items.filter(i => last[i.id]).map(i => [i.id, last[i.id]])), screen: {}, discharge: {} };
      });
      const visitAt = d.visitAt || new Date().toISOString();
      const conditions = [...(d.conditions || []), ...fresh];
      return { ...d, visitAt, conditions, nextReview: d.nextReview ?? suggestNextReview(ids, new Date(visitAt)) ?? undefined };
    });
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const conditionIds = useMemo(() => (data.conditions || []).map(c => c.conditionId), [data.conditions]);
  const panels = useMemo(() => conditionPanels(conditionIds), [conditionIds]);
  const suggestedReview = useMemo(() => suggestNextReview(conditionIds, new Date(data.visitAt || Date.now())), [conditionIds, data.visitAt]);
  const conditionFlags = useMemo(() => complicationFlags(data), [data]);
  const addReviewToPlan = planId && data.nextReview ? async () => {
    const r = await db.clerkingPlans.get(planId);
    const n = data.nextReview;
    if (!r || !n) return;
    const id = `manual:follow_up:review_${n.date}`;
    if (r.manualLines.some(l => l.id === id)) { toast('Already in the plan'); return; }
    const purpose = `Review: ${(data.conditions || []).map(c => c.label).join(', ') || 'follow-up'}`;
    await updatePlan(planId, { manualLines: [...r.manualLines, {
      id, section: 'follow_up', text: `In ${n.days} days (${n.date}): ${purpose}`, source: { kind: 'clinician', label: 'Follow-up encounter (review interval)' },
      followUp: { when: `In ${n.days} days`, purpose, days: n.days },
    }] });
    toast.success('Added to the plan: booked when the plan is approved');
  } : undefined;

  const flags = useMemo(() => redFlags(pseudo, ctx), [pseudo, ctx]);
  const narrative = useMemo(() => {
    const accepted = suggestions.filter(s => s.decision === 'accepted');
    const used = labsUsedByRules(ruleCtx);
    const extra = (accepted.length ? `\n\nNEW ITEMS ACCEPTED\n${accepted.map(s => `• [${s.kind}] ${s.edited || s.text}`).join('\n')}` : '')
      + (used.length ? `\n\nRECENT RESULTS READ BY THE RULES (RESULTS TAB)\n${used.join('; ')}` : '');
    // "Reviewed by" stays the author when a doctor reviews someone else's follow-up.
    return `${patientLabel}\n${generateFollowUpNarrative(data, existing?.clerking.createdByName || userName, data.visitAt)}${riskNarrative(riskSum)}${extra}`;
  }, [data, suggestions, patientLabel, userName, existing?.clerking.createdByName, riskSum, ruleCtx]);

  const unreviewed = data.problems.filter(p => p.status === 'not_reviewed').length + data.plan.filter(p => p.status === 'not_reviewed').length;
  const status = encounter?.clerking.status;
  const readOnly = status === 'signed' || status === 'entered_in_error';

  // Staged care: a review for every open problem on an active pathway (never removes one) …
  useEffect(() => {
    if (readOnly) return;
    if (existing?.clerking.status === 'pending_review' && String(existing.clerking.createdBy) !== String(user?.id)) return;
    const openProblems = problems.filter(p => open(p.status));
    if (seedPathwayReviews(openProblems, data.pathways)) setData(d => ({ ...d, pathways: seedPathwayReviews(openProblems, d.pathways) ?? d.pathways }));
  }, [problems, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  // … and the gate snapshot the note keeps (what the record showed at this visit).
  useEffect(() => {
    if (readOnly || !gateInput || !data.pathways?.length) return;
    const at = data.visitAt || new Date().toISOString();
    const next = data.pathways.map(r => { const pw = problems.find(x => String(x.id) === r.problemId)?.pathway; return pw ? { ...r, snapshot: reviewEvaluation(pw, r, gateInput, at).snapshot } : r; });
    if (JSON.stringify(next) !== JSON.stringify(data.pathways)) setData(d => ({ ...d, pathways: next }));
  }, [gateInput, data.pathways, problems, readOnly, data.visitAt]);

  // Re-score from the last stored assessment (prefilled, with the change shown); none yet: from the clerking.
  useEffect(() => {
    if (readOnly || data.riskScores || !riskCtx.loaded) return;
    const c = riskCtx.lastCaprini, br = riskCtx.lastBraden;
    let rs = prefillFromLast({ caprini: c, braden: br });
    if (!c && !br) {
      const pc = capriniPrefill(planData, ctx, riskCtx.planned), pb = bradenPrefill(planData);
      rs = { caprini: { ticks: pc.ticks, prefilled: Object.keys(pc.ticks) as never }, braden: { scores: pb.scores, prefilled: Object.keys(pb.scores) as never } };
    }
    setData(d => (d.riskScores ? d : { ...d, riskScores: { ...rs, ageYears: ctx.ageYears ?? null } }));
  }, [riskCtx.loaded, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!user) { toast.error('Sign in to save the follow-up'); return null; }
    setSaving(true);
    try {
      const saved = await saveClerking({
        id: encounter?.id, version: encounter?.clerking.version, patientId, hospitalId, kind: 'follow_up', parentEncounterId: initial?.id,
        data, suggestions, narrative, proseSummary,
        summary: {
          problems: data.problems.map(p => ({ label: p.label, status: p.status })),
          plan: data.plan.map(p => ({ text: p.text, status: p.status })),
          new_complaints: data.newComplaints.map(c => c.label),
          red_flags: [...flags.map(f => f.text), ...conditionFlags.map(f => f.text)],
          conditions: (data.conditions || []).map(c => c.label),
          next_review: data.nextReview?.date || null,
          impression: data.impression || null,
        },
      }, user);
      setEncounter(saved);
      localDraft.clear(patientId, 'followup');
      return saved;
    } catch (e) {
      toast.error(messageOf(e, 'Could not save'));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const savePlan = async (saved: ClerkedEncounter) => {
    if (!planId || !user) return planId;
    await savePlanDraft({ id: planId, patientId, hospitalId, encounterId: saved.id, source: 'follow_up', clerking: planData, ctx }, user);
    return planId;
  };
  const clearLocal = (saved: ClerkedEncounter) => { localDraft.clear(patientId, `followup-${saved.id}`); localDraft.clear(patientId, 'followup'); };
  const review = useClerkingReview({ encounter, save, savePlan, clearLocal, onDone: () => { onSaved(); onClose(); } });

  const submit = async () => {
    if (unreviewed && !window.confirm(`${unreviewed} problem(s) / plan item(s) are not reviewed and will stay as they are. Submit anyway?`)) return;
    if (hasNew === null && !window.confirm('You have not recorded whether there are new complaints. Submit anyway?')) return;
    signFx.start();
    const saved = await save();
    if (!saved) { signFx.error(); return; }
    setSaving(true);
    try {
      // A doctor signs; anyone else (a nurse) sends it, with the draft plan, for a doctor's approval.
      const r = canSign ? await submitClerking(saved.id, saved.clerking.version, user!, true) : await review.sendForApproval(saved);
      clearLocal(saved);
      toast.success(r.clerking.status === 'signed' ? 'Follow-up signed — progress recorded' : 'Sent to a doctor for approval — nothing is actioned until they approve');
      signFx.done();
      onSaved();
      onClose();
    } catch (e) {
      toast.error(messageOf(e, 'Could not submit'));
      signFx.error();
    } finally {
      setSaving(false);
    }
  };

  const runAi = async () => {
    setAiState('Drafting…');
    try {
      const r = await requestAiSuggestions({ ...aiPayload(pseudo, ruleCtx), context: 'Follow-up encounter: suggest only for the new complaints', known_problems: problems.filter(p => open(p.status)).map(p => p.label) }, identifiers);
      setSuggestions(prev => [...prev.filter(s => s.source !== 'ai' || s.decision !== 'pending'), ...r.suggestions.filter(s => !prev.some(p => p.id === s.id))]);
      setAiState('');
    } catch (e) {
      setAiState(messageOf(e, 'Assisted suggestions unavailable'));
    }
  };

  const riskFactorsFromInitial: string[] = initial?.clerking.summary?.risk_factors || [];

  const summaryInput = async () => {
    const plan = planId ? await db.clerkingPlans.get(planId).catch(() => undefined) : undefined;
    const planLines = plan ? plan.approvals[plan.approvals.length - 1]?.lines.filter(l => !l.withheld) : await planLinesForSummary(encounter?.id);
    return { ctx, data, suggestions, planLines };
  };

  return (
    <Sheet onClose={onClose} label="Follow-up encounter" size="4xl" scroll="content" closeOnBackdrop={false} className="h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[95vh] !bg-gray-50 !rounded-none sm:!rounded-2xl">
      {close => (
      <div className="flex flex-col min-h-0 flex-1">
        <div className="bg-white border-b px-4 py-3 sm:rounded-t-2xl flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-gray-900">{formTitle('Follow-up Encounter', encounter?.clerking, user?.role)}</h2>
            <p className="text-xs text-gray-500 truncate">{patientLabel}{status && <> · <span className="font-medium">{status.replace('_', ' ')}</span></>}
</p>
          </div>
          <button type="button" onClick={close} className="px-3 py-1.5 text-sm rounded-lg border">Close</button>
        </div>

        <fieldset disabled={readOnly} className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4 min-w-0">
          <ReturnedNotice clerking={encounter?.clerking} />
          {review.reviewing && encounter && (
            <ReviewBanner clerking={encounter.clerking} steps={REVIEW_STEPS} sections={review.sections} onSection={review.onSection}
              current={{ data, suggestions, proseSummary: proseSummary ?? undefined }} />
          )}
          {!canSign && status === 'pending_review' && (
            <p className="text-sm bg-amber-50 border border-amber-200 rounded-lg p-2 text-amber-900">Sent to a doctor for approval. Nothing in it is actioned until they approve; you can still correct it until then.</p>
          )}
          {riskFactorsFromInitial.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <strong>Known risk factors:</strong> {riskFactorsFromInitial.join(' · ')}
            </div>
          )}

          <Section title="Progress of identified problems" badge={<span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100">{data.problems.length}</span>}>
            {data.problems.length === 0 && <p className="text-xs text-gray-500">No open problems from earlier encounters.</p>}
            {data.problems.map((p, i) => (
              <div key={p.problemId} className="rounded-lg border border-gray-200 bg-white p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-gray-900">{p.label}</span>
                  <StatusPicker options={PROBLEM_OPTIONS} value={p.status} onChange={status => setData(d => ({ ...d, problems: d.problems.map((x, j) => (j === i ? { ...x, status } : x)) }))} />
                </div>
                <input placeholder="Progress note (e.g. wound 4×3 cm, granulating, less slough)" className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm"
                  value={p.note || ''} onChange={e => setData(d => ({ ...d, problems: d.problems.map((x, j) => (j === i ? { ...x, note: e.target.value || undefined } : x)) }))} />
              </div>
            ))}
          </Section>

          <Section title="Planned investigations and treatment" badge={<span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100">{data.plan.length}</span>}>
            {data.plan.length === 0 && <p className="text-xs text-gray-500">No outstanding plan items.</p>}
            {data.plan.map((p, i) => (
              <div key={p.itemId} className="rounded-lg border border-gray-200 bg-white p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-gray-900"><span className="text-[10px] uppercase text-gray-400 mr-1">{p.kind === 'investigation' ? 'Inv' : 'Tx'}</span>{p.text}</span>
                  <StatusPicker options={PLAN_OPTIONS} value={p.status} onChange={status => setData(d => ({ ...d, plan: d.plan.map((x, j) => (j === i ? { ...x, status } : x)) }))} />
                </div>
                <input placeholder={p.kind === 'investigation' ? 'Result / reason not done' : 'Response / reason stopped'} className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm"
                  value={p.note || ''} onChange={e => setData(d => ({ ...d, plan: d.plan.map((x, j) => (j === i ? { ...x, note: e.target.value || undefined } : x)) }))} />
              </div>
            ))}
          </Section>

          <ConditionFollowUpSection reviews={data.conditions || []} panels={panels} problems={problems.filter(p => open(p.status))} at={data.visitAt || new Date().toISOString()} baselines={baselines}
            onChange={conditions => setData(d => ({ ...d, conditions }))} nextReview={data.nextReview} suggested={suggestedReview}
            onNextReview={nextReview => setData(d => ({ ...d, nextReview }))} onAddToPlan={readOnly ? undefined : addReviewToPlan} readOnly={readOnly} />

          <StagedCareFollowUpSection reviews={data.pathways || []} onChange={pathways => setData(d => ({ ...d, pathways }))}
            problems={problems.filter(p => open(p.status))} complaints={[...(initialData?.complaints || []), ...(history?.later || []), ...data.newComplaints]}
            implants={implants} gateInput={gateInput} canSign={canSign} readOnly={readOnly} at={data.visitAt || new Date().toISOString()} />

          <Section title="Interval history and new complaints">
            <textarea rows={2} className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm" placeholder="How the patient feels since the last review, pain, sleep, appetite, mobility…"
              value={data.symptoms || ''} onChange={e => setData(d => ({ ...d, symptoms: e.target.value || undefined }))} />
            <div className="flex items-center gap-2 text-sm">
              <span>New complaints since the last encounter?</span>
              <button type="button" onClick={() => setHasNew(true)} className={`px-3 py-1 text-xs rounded border ${hasNew === true ? 'bg-amber-600 text-white' : ''}`}>Yes</button>
              <button type="button" onClick={() => { setHasNew(false); setData(d => ({ ...d, newComplaints: [] })); }} className={`px-3 py-1 text-xs rounded border ${hasNew === false ? 'bg-green-600 text-white' : ''}`}>No</button>
            </div>
            {hasNew && <ComplaintsEditor complaints={data.newComplaints} onChange={newComplaints => setData(d => ({ ...d, newComplaints }))} pickerPlaceholder="Type the new complaint…" patient={{ id: patientId, hospitalId }} vitals={data.vitals} />}
          </Section>

          <Section title="Vital signs"><VitalsEditor vitals={data.vitals} onChange={vitals => setData(d => ({ ...d, vitals }))} /></Section>
          <ExamEditor sectionIds={examIds} focusedIds={examIds.filter(x => x !== 'general')} exam={data.exam} onChange={exam => setData(d => ({ ...d, exam }))}
            deriveCtx={{ ageYears: ctx.ageYears, sex: ctx.sex, heightCm: Number(data.vitals?.height) > 0 ? Number(data.vitals.height) : null }} />

          {(flags.length > 0 || conditionFlags.length > 0) && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-3">
              <h4 className="text-sm font-semibold text-red-800 mb-1">⚠ Red flags</h4>
              <ul className="text-sm text-red-800 list-disc pl-5">
                {flags.map((f, i) => <li key={i}>{f.text}</li>)}
                {conditionFlags.map((f, i) => <li key={`c${i}`}>{f.text} <span className="text-xs">({f.where})</span>{f.action && <span className="block text-xs font-medium">Action: {f.action}</span>}</li>)}
              </ul>
            </div>
          )}

          {(data.newComplaints.length > 0 || suggestions.length > 0) && (
            <Section title="Suggestions for new problems" subtitle="Accept, edit or reject — accepted items join the tracked problem list and plan">
              <div className="flex items-center gap-2 text-xs">
                <button type="button" onClick={runAi} disabled={!data.newComplaints.length} className="px-3 py-1.5 rounded-lg bg-purple-600 text-white disabled:opacity-50">✨ Get assisted suggestions</button>
                {aiState && <span className="text-amber-700">{aiState}</span>}
              </div>
              <SuggestionReview suggestions={suggestions} onChange={setSuggestions} readOnly={readOnly} />
            </Section>
          )}

          <RiskAssessmentsBlock value={data.riskScores} ageYears={ctx.ageYears} summary={riskSum} readOnly={readOnly}
            change={{ caprini: riskChange('caprini'), braden: riskChange('braden') }}
            onChange={riskScores => setData(d => ({ ...d, riskScores }))} />

          <Section title="Treatment plan (live)" subtitle="Updates as you document; assisted review only when you ask; nothing is shared until approved" defaultOpen={false}>
            <ClerkingPlanPanel patientId={patientId} hospitalId={hospitalId} encounterId={encounter?.id} source="follow_up"
              data={planData} ctx={ctx} identifiers={identifiers} planId={planId} onPlanId={setPlanId} />
          </Section>
          <Section title="Impression and plan">
            <textarea rows={3} className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm" value={data.impression || ''}
              onChange={e => setData(d => ({ ...d, impression: e.target.value || undefined }))} />
          </Section>

          <ProseSummaryBlock value={proseSummary} onChange={setProseSummary} userName={userName} readOnly={readOnly}
            writeWithApp={async () => summariseFollowUp(await summaryInput())}
            writeWithClaude={async () => requestClaudeSummary(followUpFacts(await summaryInput()), identifiers)} />

          <Section title="Follow-up note (generated)" defaultOpen={false}>
            <div className="flex justify-end">
              <button type="button" className="text-xs underline" onClick={() => { navigator.clipboard?.writeText(noteWithSummary(narrative, proseSummary)); toast.success('Copied'); }}>Copy</button>
            </div>
            <div className="bg-white border rounded-lg px-3.5 py-3 max-h-[28rem] overflow-auto"><ReadableClerking text={narrative} /></div>
          </Section>
        </fieldset>
        <div className="px-4 pb-3">
          <RequestedTestsPanel patientId={patientId} answers={data} sourceKey={encounter ? `clerking:${encounter.id}` : null}
            ensureSaved={async () => {
              const s = readOnly && encounter ? encounter : await save();
              return s ? { encounterId: s.id, sourceKey: `clerking:${s.id}` } : null;
            }}
            context="Requested during the follow-up review"
            diagnosis={[...data.problems.map(p => p.label), ...data.newComplaints.map(c => c.label)].filter(Boolean).join('; ') || undefined}
            hospitalId={hospitalId} signed={readOnly} />
        </div>

        {!readOnly && (
          <div className="bg-white border-t px-4 py-3 flex flex-wrap items-center justify-between gap-2 sm:rounded-b-2xl">
            <span className="text-xs text-gray-500">{unreviewed ? `${unreviewed} item(s) not reviewed` : 'All items reviewed ✓'}</span>
            <div className="flex gap-2">
              <AsyncButton type="button" busy={saving && signFx.status !== 'working'} status={draftFx.status} workingLabel="Saving…" doneLabel="Draft saved"
                disabled={saving} onClick={async () => { if (await save()) { toast.success('Draft saved'); draftFx.done(); } else draftFx.error(); }} className="px-3 py-2 text-sm rounded-lg border">Save draft</AsyncButton>
              {review.reviewing ? (
                <>
                  <AsyncButton type="button" status={review.returnFx.status} workingLabel="Returning…" doneLabel="Returned" disabled={saving} onClick={review.giveBack}
                    className="px-3 py-2 text-sm rounded-lg border border-orange-500 text-orange-700" data-testid="return-clerking">Return with comments</AsyncButton>
                  <AsyncButton type="button" status={review.approveFx.status} workingLabel="Approving…" doneLabel="Approved" disabled={saving} onClick={review.approve}
                    className="px-4 py-2 text-sm rounded-lg bg-green-600 text-white disabled:opacity-50" data-testid="approve-clerking">Approve follow-up and plan</AsyncButton>
                </>
              ) : (
                <AsyncButton type="button" status={signFx.status} workingLabel={canSign ? 'Signing…' : 'Sending…'} doneLabel={canSign ? 'Signed' : 'Sent'}
                  disabled={saving} onClick={submit} className="px-4 py-2 text-sm rounded-lg bg-green-600 text-white disabled:opacity-50">{canSign ? 'Sign follow-up' : 'Send to a doctor for approval'}</AsyncButton>
              )}
            </div>
          </div>
        )}
      </div>
      )}
    </Sheet>
  );
};

export default FollowUpEncounterForm;
