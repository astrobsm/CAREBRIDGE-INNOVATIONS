/**
 * Initial Patient Encounter — structured clerking by the house officer /
 * junior registrar.
 *
 *   1 Complaints   searchable presenting complaints, duration, and the
 *                  complaint-specific history questions
 *   2 History      PMH / comorbidities, PSH, drugs, allergies, gynae, family,
 *                  social, review of systems
 *   3 Examination  vitals, general, systemic and focused examination
 *   4 Assessment   red flags, risk factors, gaps, rule-based + AI suggestions
 *                  for the clinician to accept / edit / reject, narrative
 *
 * Autosaves on this device continuously; "Save draft" stores it as a draft
 * encounter (offline-first, synced). Submitting sends a house officer's
 * clerking for review; a registrar or consultant signs. Accepted items become
 * the tracked problem list / plan.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import type { ClerkingData, Suggestion } from '../../clerking/types';
import { COMPLAINT_BY_ID } from '../../clerking/complaints';
import {
  aiPayload, childHistoryQuestions, completeness, emptyClerking, examSectionsFor, generateNarrative, mergeSuggestions, redFlags, riskFactors, ruleSuggestions, showGynaecology,
  type PatientContext,
} from '../../clerking/engine';
import { useAuth } from '../../../../contexts/AuthContext';
import { AsyncButton, Sheet, useActionStatus } from '../../../../components/motion';
import { requestAiSuggestions } from '../../clerking/aiSuggestions';
import { messageOf } from '../../clerking/lifecycle';
import { localDraft, planLinesForSummary, saveClerking, submitClerking, type ClerkedEncounter } from '../../services/clerkingService';
import type { ProseSummary } from '../../clerking/records';
import { clerkingFacts, noteWithSummary, summariseClerking } from '../../clerking/summary';
import { requestClaudeSummary } from '../../clerking/summaryAi';
import { ProseSummaryBlock } from './ProseSummaryBlock';
import { ReadableClerking } from './ReadableClerking';
import { ComplaintsEditor, ExamEditor, VitalsEditor } from './sections';
import { HistoryEditor } from './HistoryEditor';
import { SuggestionReview } from './SuggestionReview';
import { Section } from './fields';
import { ClerkingPlanPanel } from '../../clerkingPlan/components/ClerkingPlanPanel';
import { savePlanDraft, updatePlan as updateClerkingPlan } from '../../clerkingPlan/service';
import { db } from '../../../../database';
import { COMPLAINT_BY_ID as COMPLAINTS_BY_ID } from '../../clerking/complaints';
import { formTitle, ReturnedNotice, ReviewBanner, useClerkingReview } from './NurseReview';
import { RiskAssessmentsBlock } from '../../../riskScores/components/RiskAssessmentsBlock';
import { useRiskContext } from '../../../riskScores/components/useRiskContext';
import { clerkingVteFacts, riskNarrative, riskSummary } from '../../../riskScores/clerkingRisk';
import { bradenPrefill, capriniPrefill } from '../../../riskScores/scoring';
import { usePatientLabs, withLabs } from './usePatientLabs';
import RequestedTestsPanel from '../../../investigations/components/RequestedTestsPanel';

const STEPS = ['Complaints & HPC', 'History', 'Examination', 'Assessment & plan'];

interface Props {
  patientId: string;
  patientLabel: string;
  ctx: PatientContext;
  userName: string;
  canSign: boolean;
  /** The patient's own identifiers, removed from anything sent to the AI. */
  identifiers?: string[];
  hospitalId?: string;
  existing?: ClerkedEncounter | null;
  /** Start with this complaint (e.g. "Wound clinic visit" from the consultation chooser). */
  initialComplaintId?: string;
  onClose: () => void;
  onSaved: () => void;
}

/** Combine regenerated rule suggestions with AI / manual ones and earlier decisions. */
function refreshRules(previous: Suggestion[], data: ClerkingData, ctx: PatientContext): Suggestion[] {
  const isRule = (s: Suggestion) => s.source === 'rules' && !s.id.startsWith('manual:');
  return [...mergeSuggestions(previous.filter(isRule), ruleSuggestions(data, ctx)), ...previous.filter(s => !isRule(s))];
}

export const InitialEncounterForm: React.FC<Props> = ({ patientId, patientLabel, ctx, userName, canSign, identifiers = [], hospitalId, existing, initialComplaintId, onClose, onSaved }) => {
  const { user } = useAuth();
  const draftType = existing ? `initial-${existing.id}` : 'initial';
  const restored = useMemo(() => localDraft.load<{ data: ClerkingData; suggestions: Suggestion[]; savedAt: string; version?: number; planId?: string | null; proseSummary?: ProseSummary | null }>(patientId, draftType), [patientId, draftType]);
  const useRestored = !!restored && (!existing || (restored.version ?? 0) >= existing.clerking.version);
  const existingData = existing?.clerking.data as ClerkingData | undefined;

  const [data, setData] = useState<ClerkingData>(() => {
    if (useRestored) return restored!.data;
    if (existingData?.version) return existingData;
    const d = emptyClerking();
    const c = initialComplaintId ? COMPLAINTS_BY_ID[initialComplaintId] : undefined;
    if (c) d.complaints = [{ uid: `${Date.now().toString(36)}c`, complaintId: c.id, label: c.label, duration: { value: null, unit: 'days' }, answers: {} }];
    return d;
  });
  // The live treatment plan for this clerking (clerkingPlan/): its record id, kept with the device draft.
  const [planId, setPlanId] = useState<string | null>(() => (useRestored ? restored!.planId ?? null : null));
  const [planOpen, setPlanOpen] = useState(false);
  useEffect(() => {
    if (planId || !existing) return;
    db.clerkingPlans.where('encounterId').equals(existing.id).first().then(r => { if (r) setPlanId(r.id); }).catch(() => undefined);
  }, [existing?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const addCondition = useCallback((complaintId: string, label: string) => {
    setData(d => (d.complaints.some(c => c.complaintId === complaintId) ? d : { ...d, complaints: [...d.complaints, { uid: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, complaintId, label, duration: { value: null, unit: 'days' }, answers: {} }] }));
    setStep(0);
    toast.success(`${label}: condition fields added to the history and examination`);
  }, []);
  const [suggestions, setSuggestions] = useState<Suggestion[]>(() => (useRestored ? restored!.suggestions : existing?.clerking.suggestions || []));
  const [encounter, setEncounter] = useState<ClerkedEncounter | null>(existing || null);
  const [proseSummary, setProseSummary] = useState<ProseSummary | null>(() => (useRestored && restored!.proseSummary !== undefined ? restored!.proseSummary : existing?.clerking.proseSummary ?? null));
  const [step, setStep] = useState(0);
  const [gynOverride, setGynOverride] = useState(false);
  const [saving, setSaving] = useState(false);
  // Visual feedback only: the draft and sign buttons show their own outcome.
  const draftFx = useActionStatus();
  const signFx = useActionStatus();
  const [ai, setAi] = useState<{ state: 'idle' | 'loading' | 'done' | 'error'; message?: string; missing?: string[] }>({ state: 'idle' });
  const [showNarrative, setShowNarrative] = useState(false);
  const aiTried = useRef(false);
  const topRef = useRef<HTMLDivElement>(null);

  const gyn = showGynaecology(ctx) || gynOverride;
  const effCtx: PatientContext = useMemo(() => (gynOverride ? { ...ctx, ageYears: ctx.ageYears != null ? Math.min(Math.max(ctx.ageYears, 10), 55) : null, sex: ctx.sex || 'Female' } : ctx), [gynOverride, ctx]);
  // The patient's entered results (Results tab) for the rules, the note and Claude — at the signing time
  // for a signed note, else now. Kept out of effCtx, which is stored with the plan.
  const labs = usePatientLabs(patientId, ctx.sex, existing?.clerking.status === 'signed' ? existing.clerking.signedAt : undefined);
  const ruleCtx = useMemo(() => withLabs(effCtx, labs), [effCtx, labs]);

  // Continuous autosave on this device.
  useEffect(() => {
    const key = encounter ? `initial-${encounter.id}` : 'initial';
    const t = setTimeout(() => localDraft.save(patientId, key, { data, suggestions, version: encounter?.clerking.version ?? 0, planId, proseSummary }), 600);
    return () => clearTimeout(t);
  }, [data, suggestions, patientId, encounter?.id, encounter?.clerking.version, planId, proseSummary]);

  useEffect(() => { topRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, [step]);

  // Rule suggestions follow the data as it is entered.
  useEffect(() => {
    if (step === 3) setSuggestions(prev => refreshRules(prev, data, ruleCtx));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, data, ruleCtx]);

  const runAi = useCallback(async () => {
    if (!data.complaints.length) { toast.error('Add a presenting complaint first'); return; }
    if (!navigator.onLine) { setAi({ state: 'error', message: 'Offline — rule-based suggestions are shown. Try assisted suggestions when back online.' }); return; }
    setAi({ state: 'loading' });
    try {
      const r = await requestAiSuggestions(aiPayload(data, ruleCtx), identifiers);
      setSuggestions(prev => {
        const prevAi = new Map(prev.filter(s => s.source === 'ai').map(s => [s.id, s]));
        const fresh = r.suggestions.map(s => { const p = prevAi.get(s.id); return p && p.decision !== 'pending' ? { ...s, decision: p.decision, edited: p.edited } : s; });
        const freshIds = new Set(fresh.map(s => s.id));
        const keptAi = prev.filter(s => s.source === 'ai' && !freshIds.has(s.id) && s.decision !== 'pending');
        return [...prev.filter(s => s.source !== 'ai'), ...keptAi, ...fresh];
      });
      setAi({ state: 'done', missing: r.missing });
    } catch (e) {
      setAi({ state: 'error', message: messageOf(e, 'Assisted suggestions unavailable') });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, patientId, ruleCtx]);

  useEffect(() => {
    if (step === 3 && !aiTried.current && data.complaints.length && navigator.onLine) { aiTried.current = true; runAi(); }
  }, [step, data.complaints.length, runAi]);

  const flags = useMemo(() => redFlags(data, effCtx), [data, gynOverride]); // eslint-disable-line react-hooks/exhaustive-deps
  const risks = useMemo(() => riskFactors(data), [data]);
  const gaps = useMemo(() => completeness(data, effCtx), [data, gynOverride]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Clerked by" stays the author when a doctor reviews someone else's clerking.
  const author = existing?.clerking.createdByName || userName;
  // Caprini / Braden in the clerking (riskScores/): scored live, in the note, the summary and the plan.
  const riskCtx = useRiskContext(patientId);
  const riskSum = useMemo(() => riskSummary({
    rs: data.riskScores, ageYears: effCtx.ageYears, facts: clerkingVteFacts(data, effCtx),
    allergies: data.allergies.map(a => a.substance), reactions: data.adverseReactions, inpatient: !!riskCtx.activeAdmission,
  }), [data, effCtx, riskCtx.activeAdmission]);
  const riskPrefill = useMemo(() => ({ caprini: capriniPrefill(data, effCtx, riskCtx.planned), braden: bradenPrefill(data) }), [data, effCtx, riskCtx.planned]);
  const narrative = useMemo(() => generateNarrative({ patientLabel, ctx: ruleCtx, data, suggestions, author }) + riskNarrative(riskSum), [data, suggestions, patientLabel, author, ruleCtx, riskSum]); // eslint-disable-line react-hooks/exhaustive-deps
  // A child under 16: the paediatric add-on's history and examination additions, automatically.
  const childQuestions = useMemo(() => childHistoryQuestions(ctx), [ctx]);
  const examIds = useMemo(() => examSectionsFor(data, ctx), [data, ctx]);
  const focusedExams = useMemo(() => [...new Set([...data.complaints.flatMap(c => COMPLAINT_BY_ID[c.complaintId]?.exams || []), ...examIds.filter(id => id === 'addon_paediatric_exam')])], [data.complaints, examIds]);
  const status = encounter?.clerking.status;
  const readOnly = status === 'signed' || status === 'entered_in_error';

  // The risk block starts from what the clerking already knows (once, at the assessment step).
  useEffect(() => {
    if (step !== 3 || readOnly || data.riskScores) return;
    setData(d => (d.riskScores ? d : {
      ...d,
      riskScores: {
        ageYears: effCtx.ageYears ?? null,
        caprini: { ticks: riskPrefill.caprini.ticks, prefilled: Object.keys(riskPrefill.caprini.ticks) as never },
        braden: { scores: riskPrefill.braden.scores, prefilled: Object.keys(riskPrefill.braden.scores) as never },
      },
    }));
  }, [step, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  // Confirmed adverse reactions ride on the clerking, so the plan (and its approval) reads them.
  useEffect(() => {
    if (readOnly || !riskCtx.loaded) return;
    const ids = (xs?: { eventId: string }[]) => (xs ?? []).map(x => x.eventId).sort().join(',');
    if (ids(riskCtx.reactions) !== ids(data.adverseReactions)) setData(d => ({ ...d, adverseReactions: riskCtx.reactions.length ? riskCtx.reactions : undefined }));
  }, [riskCtx.loaded, riskCtx.reactions, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const summary = () => ({
    complaints: data.complaints.map(c => ({ label: c.label, duration: c.duration })),
    red_flags: flags.map(f => f.text),
    risk_factors: risks,
    accepted: {
      differential: suggestions.filter(s => s.kind === 'differential' && s.decision === 'accepted').map(s => s.edited || s.text),
      investigation: suggestions.filter(s => s.kind === 'investigation' && s.decision === 'accepted').map(s => s.edited || s.text),
      treatment: suggestions.filter(s => s.kind === 'treatment' && s.decision === 'accepted').map(s => s.edited || s.text),
    },
    impression: data.impression || null,
    gaps: gaps.filter(g => g.essential).map(g => `${g.section}: ${g.missing}`),
    risk_assessments: riskSum.phrases,
  });

  const save = async (): Promise<ClerkedEncounter | null> => {
    if (!data.complaints.length) { toast.error('Add at least one presenting complaint before saving'); setStep(0); return null; }
    if (!user) { toast.error('Sign in to save the clerking'); return null; }
    setSaving(true);
    try {
      const saved = await saveClerking({
        id: encounter?.id, version: encounter?.clerking.version, patientId, hospitalId, kind: 'initial',
        data, suggestions, summary: summary(), narrative, proseSummary,
      }, user);
      setEncounter(saved);
      if (planId) await updateClerkingPlan(planId, { encounterId: saved.id }).catch(() => undefined);
      // From now on the device copy lives under this encounter's own key.
      localDraft.clear(patientId, 'initial');
      localDraft.save(patientId, `initial-${saved.id}`, { data, suggestions, version: saved.clerking.version, planId, proseSummary });
      return saved;
    } catch (e) {
      toast.error(messageOf(e, 'Could not save'));
      return null;
    } finally {
      setSaving(false);
    }
  };

  // The plan saved from the form as it stands (for sending for approval and for approving).
  const savePlan = async (saved: ClerkedEncounter) => {
    if (!planId || !user) return planId;
    await savePlanDraft({ id: planId, patientId, hospitalId, encounterId: saved.id, source: initialComplaintId === 'chronic_ulcer' ? 'wound_review' : 'initial', clerking: data, ctx: effCtx }, user);
    return planId;
  };
  const clearLocal = (saved: ClerkedEncounter) => { localDraft.clear(patientId, `initial-${saved.id}`); localDraft.clear(patientId, 'initial'); };
  const review = useClerkingReview({ encounter, save, savePlan, clearLocal, onDone: () => { onSaved(); onClose(); } });

  const submit = async () => {
    const essentials = gaps.filter(g => g.essential);
    if (essentials.length && !window.confirm(`These essentials are not documented:\n\n${essentials.map(g => `• ${g.section}: ${g.missing}`).join('\n')}\n\nThey will be recorded as “not documented”. Submit anyway?`)) return;
    const pending = suggestions.filter(s => s.decision === 'pending').length;
    const acceptedDx = suggestions.filter(s => s.kind === 'differential' && s.decision === 'accepted').length;
    if (!acceptedDx && !window.confirm('No diagnosis has been accepted, so nothing will be tracked as a problem. Submit anyway?')) return;
    if (pending && !window.confirm(`${pending} suggestion(s) are still undecided and will not be tracked. Continue?`)) return;
    signFx.start();
    const saved = await save();
    if (!saved) { signFx.error(); return; }
    setSaving(true);
    try {
      // A doctor signs; anyone else (a nurse) sends it, with the draft plan, for a doctor's approval.
      const r = canSign ? await submitClerking(saved.id, saved.clerking.version, user!, true) : await review.sendForApproval(saved);
      clearLocal(saved);
      toast.success(r.clerking.status === 'signed' ? 'Clerking signed — problems and plan are now tracked' : 'Sent to a doctor for approval — nothing is actioned until they approve');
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

  const essentialsMissing = gaps.filter(g => g.essential).length;

  // The approved treatment plan's lines, when there is one (the summary's "agreed plan").
  const summaryPlanLines = async () => {
    const plan = planId ? await db.clerkingPlans.get(planId).catch(() => undefined) : undefined;
    if (plan) return plan.approvals[plan.approvals.length - 1]?.lines.filter(l => !l.withheld);
    return planLinesForSummary(encounter?.id);
  };
  const summaryInput = async () => ({ ctx: effCtx, data, suggestions, planLines: await summaryPlanLines() });

  return (
    <Sheet onClose={onClose} label="Initial patient encounter" scroll="content" closeOnBackdrop={false} className="sm:max-w-5xl lg:max-w-7xl h-[100dvh] max-h-[100dvh] sm:h-auto sm:max-h-[95vh] !bg-gray-50 !rounded-none sm:!rounded-2xl">
      {close => (
      <div className="flex flex-col min-h-0 flex-1">
        <div className="bg-white border-b px-4 py-3 sm:rounded-t-2xl">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-gray-900">{formTitle('Initial Patient Encounter', encounter?.clerking, user?.role)}</h2>
              <p className="text-xs text-gray-500 truncate">{patientLabel} · {ctx.ageYears ?? '?'} y · {ctx.sex || 'sex not recorded'}
                {status && <> · <span className="font-medium">{status.replace('_', ' ')}</span></>}</p>
            </div>
            <button type="button" onClick={close} className="px-3 py-1.5 text-sm rounded-lg border">Close</button>
          </div>
          {useRestored && restored?.savedAt && (
            <p className="mt-2 text-[11px] text-blue-700 bg-blue-50 rounded px-2 py-1">
              Restored your unsaved work from {new Date(restored.savedAt).toLocaleString()}.{' '}
              <button type="button" className="underline" onClick={() => { if (window.confirm('Discard the unsaved work on this device?')) { localDraft.clear(patientId, draftType); setData(existingData?.version ? existingData : emptyClerking()); setSuggestions(existing?.clerking.suggestions || []); } }}>Discard</button>
            </p>
          )}
          <nav className="mt-3 flex gap-1 overflow-x-auto" aria-label="Clerking steps">
            {STEPS.map((s, i) => (
              <button key={s} type="button" onClick={() => setStep(i)}
                className={`px-3 py-1.5 rounded-full text-xs whitespace-nowrap border ${i === step ? 'bg-green-600 text-white border-green-600' : 'bg-white text-gray-700 border-gray-300'}`}>
                {i + 1}. {s}{i === 3 && flags.length ? ` ⚠${flags.length}` : ''}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 overflow-y-auto px-3 sm:px-5 py-4 space-y-4">
          <div ref={topRef} />
          {readOnly && <p className="text-sm bg-gray-100 rounded-lg p-2">This encounter is {status?.replace(/_/g, ' ')} and can no longer be edited. Record changes in a follow-up encounter.</p>}
          <ReturnedNotice clerking={encounter?.clerking} />
          {review.reviewing && encounter && (
            <ReviewBanner clerking={encounter.clerking} steps={STEPS} sections={review.sections} onSection={review.onSection} onOpen={setStep}
              current={{ data, suggestions, proseSummary: proseSummary ?? undefined }} />
          )}
          {!canSign && status === 'pending_review' && (
            <p className="text-sm bg-amber-50 border border-amber-200 rounded-lg p-2 text-amber-900">Sent to a doctor for approval. Nothing in it is actioned until they approve; you can still correct it until then.</p>
          )}
          <fieldset disabled={readOnly} className="space-y-4 min-w-0">
            {step === 0 && (
              <Section title="Presenting complaints" subtitle="A patient may have several — add each one, with its duration">
                <ComplaintsEditor complaints={data.complaints} onChange={complaints => setData(d => ({ ...d, complaints }))} aiDraft={{ ctx: effCtx, identifiers, userName, userId: user?.id }} patient={{ id: patientId, hospitalId }} vitals={data.vitals} />
              </Section>
            )}
            {step === 1 && <HistoryEditor data={data} onChange={setData} showGyn={gyn} childQuestions={childQuestions} onToggleGyn={(ctx.sex || '').toLowerCase().startsWith('f') || !ctx.sex ? () => setGynOverride(true) : undefined} />}
            {step === 2 && (
              <>
                <Section title="Vital signs">
                  <VitalsEditor vitals={data.vitals} onChange={vitals => setData(d => ({ ...d, vitals }))} />
                </Section>
                <ExamEditor sectionIds={examIds} focusedIds={focusedExams} exam={data.exam} onChange={exam => setData(d => ({ ...d, exam }))}
                  deriveCtx={{ ageYears: ctx.ageYears, sex: ctx.sex, heightCm: Number(data.vitals?.height) > 0 ? Number(data.vitals.height) : null }} />
              </>
            )}
            {step === 3 && (
              <>
                {flags.length > 0 && (
                  <div className="rounded-xl border border-red-300 bg-red-50 p-3">
                    <h4 className="text-sm font-semibold text-red-800 mb-1">⚠ Red flags — discuss with the senior on call</h4>
                    <ul className="text-sm text-red-800 list-disc pl-5">{flags.map((f, i) => <li key={i}>{f.text} <span className="text-red-500 text-xs">({f.where})</span></li>)}</ul>
                  </div>
                )}
                <div className="grid md:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <h4 className="text-sm font-semibold text-amber-900 mb-1">Risk factors and comorbidities</h4>
                    {risks.length ? <ul className="text-xs text-amber-900 list-disc pl-4 space-y-0.5">{risks.map((r, i) => <li key={i}>{r}</li>)}</ul> : <p className="text-xs text-amber-800">None identified from what is documented.</p>}
                  </div>
                  <div className="rounded-xl border border-gray-200 bg-white p-3">
                    <h4 className="text-sm font-semibold text-gray-800 mb-1">Still to document {essentialsMissing ? <span className="text-red-600">({essentialsMissing} essential)</span> : '✓'}</h4>
                    {gaps.length ? (
                      <ul className="text-xs space-y-0.5 max-h-40 overflow-auto">
                        {gaps.map((g, i) => <li key={i} className={g.essential ? 'text-red-700' : 'text-gray-500'}>{g.essential ? '•' : '◦'} {g.section}: {g.missing}</li>)}
                      </ul>
                    ) : <p className="text-xs text-green-700">Complete.</p>}
                  </div>
                </div>

                <RiskAssessmentsBlock value={data.riskScores} ageYears={effCtx.ageYears} summary={riskSum} prefill={riskPrefill} readOnly={readOnly}
                  onChange={riskScores => setData(d => ({ ...d, riskScores }))} />

                <Section title="Clinical impression" subtitle="Your own summary and working diagnosis">
                  <textarea rows={3} className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm" value={data.impression || ''}
                    placeholder="e.g. 52-year-old man with a 12-year non-healing ulcer on an old burn scar with everted edges — Marjolin's ulcer until proven otherwise."
                    onChange={e => setData(d => ({ ...d, impression: e.target.value || undefined }))} />
                </Section>

                <Section title="Suggested diagnoses, investigations and treatment" subtitle="Clinical-rule and assisted suggestions — accept, edit or reject each one. Nothing is ordered automatically.">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button type="button" onClick={runAi} disabled={ai.state === 'loading' || readOnly}
                      className="px-3 py-1.5 rounded-lg bg-purple-600 text-white disabled:opacity-50">
                      {ai.state === 'loading' ? 'Drafting…' : ai.state === 'done' ? '↻ Refresh assisted suggestions' : '✨ Get assisted suggestions'}
                    </button>
                    <span className="text-gray-500">The assisted service receives the clerking without name or hospital number.</span>
                    {ai.state === 'error' && <span className="text-amber-700">{ai.message}</span>}
                  </div>
                  {ai.missing && ai.missing.length > 0 && (
                    <div className="rounded-lg bg-purple-50 border border-purple-200 p-2 text-xs text-purple-900">
                      <strong>To narrow the diagnosis, consider documenting:</strong>
                      <ul className="list-disc pl-4 mt-1">{ai.missing.map((m, i) => <li key={i}>{m}</li>)}</ul>
                    </div>
                  )}
                  <SuggestionReview suggestions={suggestions} onChange={setSuggestions} readOnly={readOnly} />
                </Section>

                <ProseSummaryBlock value={proseSummary} onChange={setProseSummary} userName={userName} readOnly={readOnly}
                  writeWithApp={async () => summariseClerking(await summaryInput())}
                  writeWithClaude={async () => requestClaudeSummary(clerkingFacts(await summaryInput()), identifiers)} />

                <Section title="Clerking note (generated)" defaultOpen={showNarrative}>
                  <div className="flex justify-end gap-2">
                    <button type="button" className="text-xs underline" onClick={() => { navigator.clipboard?.writeText(noteWithSummary(narrative, proseSummary)); toast.success('Copied'); }}>Copy</button>
                    <button type="button" className="text-xs underline" onClick={() => setShowNarrative(s => !s)}>{showNarrative ? 'Hide' : 'Show'}</button>
                  </div>
                  <div className="bg-white border rounded-lg px-3.5 py-3 max-h-[32rem] overflow-auto"><ReadableClerking text={narrative} /></div>
                </Section>
              </>
            )}
          </fieldset>
          {step === 3 && (
            <div className="mt-3">
              <RequestedTestsPanel patientId={patientId} answers={data} sourceKey={encounter ? `clerking:${encounter.id}` : null}
                ensureSaved={async () => {
                  const s = readOnly && encounter ? encounter : await save();
                  return s ? { encounterId: s.id, sourceKey: `clerking:${s.id}` } : null;
                }}
                context="Requested during the consultation (clerking)"
                diagnosis={data.complaints.map(c => c.label).filter(Boolean).join('; ') || undefined}
                hospitalId={hospitalId} signed={readOnly} />
            </div>
          )}
        </div>
        {/* The live plan: beside the form on a wide screen, a bottom sheet on a phone. */}
        <aside className={`${planOpen ? 'fixed inset-x-0 bottom-0 top-16 z-[60] rounded-t-2xl shadow-2xl' : 'hidden'} lg:static lg:block lg:z-auto lg:rounded-none lg:shadow-none lg:w-[27rem] lg:shrink-0 bg-white border-l overflow-y-auto px-3 py-3`} aria-label="Treatment plan">
          <div className="lg:hidden flex justify-end mb-1"><button type="button" onClick={() => setPlanOpen(false)} className="px-3 py-1 text-xs rounded-lg border">Close plan</button></div>
          <ClerkingPlanPanel patientId={patientId} hospitalId={hospitalId} encounterId={encounter?.id} source={initialComplaintId === 'chronic_ulcer' ? 'wound_review' : 'initial'}
            data={data} ctx={effCtx} identifiers={identifiers} planId={planId} onPlanId={setPlanId} onAddCondition={readOnly ? undefined : addCondition} />
        </aside>
        </div>
        <button type="button" onClick={() => setPlanOpen(true)} className="lg:hidden fixed right-3 bottom-20 z-[55] px-4 py-2.5 rounded-full bg-indigo-700 text-white text-sm font-semibold shadow-lg" data-testid="open-plan">
          Plan ▲
        </button>

        <div className="bg-white border-t px-4 py-3 flex flex-wrap items-center justify-between gap-2 sm:rounded-b-2xl">
          <div className="flex gap-2">
            <button type="button" disabled={step === 0} onClick={() => setStep(s => s - 1)} className="px-3 py-2 text-sm rounded-lg border disabled:opacity-40">← Back</button>
            {step < 3 && <button type="button" onClick={() => setStep(s => s + 1)} className="px-3 py-2 text-sm rounded-lg border border-green-600 text-green-700">Next →</button>}
          </div>
          {!readOnly && (
            <div className="flex gap-2">
              <AsyncButton type="button" busy={saving && signFx.status !== 'working'} status={draftFx.status} workingLabel="Saving…" doneLabel="Draft saved"
                disabled={saving} onClick={async () => { if (await save()) { toast.success('Draft saved'); draftFx.done(); } else draftFx.error(); }} className="px-3 py-2 text-sm rounded-lg border">
                Save draft
              </AsyncButton>
              {review.reviewing ? (
                <>
                  <AsyncButton type="button" status={review.returnFx.status} workingLabel="Returning…" doneLabel="Returned" disabled={saving} onClick={review.giveBack}
                    className="px-3 py-2 text-sm rounded-lg border border-orange-500 text-orange-700" data-testid="return-clerking">
                    Return with comments
                  </AsyncButton>
                  <AsyncButton type="button" status={review.approveFx.status} workingLabel="Approving…" doneLabel="Approved"
                    disabled={saving || step < 3} onClick={review.approve} title={step < 3 ? 'Review the assessment step first' : undefined}
                    className="px-4 py-2 text-sm rounded-lg bg-green-600 text-white disabled:opacity-50" data-testid="approve-clerking">
                    Approve clerking and plan
                  </AsyncButton>
                </>
              ) : (
                <AsyncButton type="button" status={signFx.status} workingLabel={canSign ? 'Signing…' : 'Sending…'} doneLabel={canSign ? 'Signed' : 'Sent'}
                  disabled={saving || step < 3} onClick={submit} title={step < 3 ? 'Review the assessment step first' : undefined}
                  className="px-4 py-2 text-sm rounded-lg bg-green-600 text-white disabled:opacity-50">
                  {canSign ? (status === 'pending_review' ? 'Review & sign' : 'Sign clerking') : status === 'pending_review' ? 'Send the changes for approval' : 'Send to a doctor for approval'}
                </AsyncButton>
              )}
            </div>
          )}
        </div>
      </div>
      )}
    </Sheet>
  );
};

export default InitialEncounterForm;
