/**
 * The procedure review form: choose the phase and the procedure, then
 *
 *   Assessment → Scores & risks → Plan → Counselling & consent → Review & sign
 *
 * Everything below the picker is live: the engine re-reads the answers on
 * every tap, so flags, scores, the drafted plan and the consent form are
 * always what the answers produce. Nothing is mandatory; an interrupted
 * clinician saves what they have. Phone-first: one column, large tap targets,
 * a sticky step bar.
 *
 * Reuses, rather than re-implements: the field renderer and flag banner of
 * the guided history, the scribe's PlanView and approval queue, the clerking
 * lifecycle (via procedureReviewService), the WoundProgress Monitor's
 * measurements and the shared PDF / WhatsApp utilities.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, ChevronRight, ClipboardCheck, Download, ExternalLink, FileSignature, FileText, Loader2,
  Database, Ruler, Save, Send, Share2, ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../../../../contexts/AuthContext';
import type { Patient } from '../../../../types';
import type { EncounterAnswers } from '../../data/encounterModel';
import { applyDerived, isVisible } from '../../services/templateEngine';
import { EncounterFieldInput } from '../EncounterFieldInput';
import { FlagBanner } from '../FlagBanner';
import { PlanView } from '../scribe/ScribeTreatmentPlanPanel';
import { actorOf } from '../../services/clerkingService';
import { canSign, messageOf } from '../../clerking/lifecycle';
import { canLog } from '../../scribe/approval';
import { getModule, modulesByGroup } from '../../procedureReview/registry';
import { REVIEW_PHASES, phaseDefinition } from '../../procedureReview/phases';
import { computeReview } from '../../procedureReview/compute';
import { reviewPatientFrom } from '../../procedureReview/engine';
import { carriedForward, priorReviewsFrom } from '../../procedureReview/records';
import {
  applyRecordPrefill, hintFor, isPrefilled, prefillLabel, recordDisagreement, type PrefillMarks, type RecordPrefill,
} from '../../procedureReview/recordPrefill';
import { useRecordPrefill } from '../../procedureReview/useRecordPrefill';
import { counsellingGaps, emptyCounselling } from '../../procedureReview/consent';
import { getPatientCopyPDF, generateProcedureReviewPDF } from '../../procedureReview/pdf';
import { answersFromMonitoredWound, answersFromWoundAssessment, describeAssessment, seriesFromAssessments } from '../../procedureReview/woundLink';
import { ProtocolReportView } from './ProtocolReportView';
import ConditionLivePlan from './ConditionLivePlan';
import LatestResultsPanel from './LatestResultsPanel';
import { latestResultsBullets } from '../../procedureReview/latestResults';
import { followUpOf } from '../../procedureReview/condition/followUp';
import ConditionMealPlan, { conditionMealPlan } from './ConditionMealPlan';
import { exportCarePlanSummaryPDF } from '../../procedureReview/summaryPdf';
import ConditionHandoutPanel from './ConditionHandoutPanel';
import { conditionMeals } from '../../procedureReview/condition/nutrition';
import { withMealSwap, withoutMealSwaps } from '../../procedureReview/condition/mealPlan';
import { readConditionInputs } from '../../procedureReview/condition/inputs';
import { SICKLE_ULCER_MODULE_ID, scuInputFrom, scuResultFor } from '../../procedureReview/procedures/wound/sickleCellUlcerReview';
import SickleUlcerMealPlan from '../../../wounds/sickleUlcer/SickleUlcerMealPlan';
import SickleUlcerDraftPanel from '../../../wounds/sickleUlcer/SickleUlcerDraftPanel';
import SickleUlcerHandoutPanel from '../../../wounds/sickleUlcer/SickleUlcerHandoutPanel';
import { scuPdfProtocol } from '../../../wounds/sickleUlcer/scuPdf';
import type { ProtocolDraft } from '../../procedureReview/types';
import type { ReviewMeasurementPhoto } from '../../procedureReview/photoMeasure';
import { ReviewPhotoMeasure } from './ReviewPhotoMeasure';
import {
  markReviewInError, saveReview, setDressingProtocol, setProtocolDraft, submitReview, submitReviewPlan, type ReviewedEncounter,
} from '../../procedureReview/procedureReviewService';
import type { CounsellingRecord, ReviewPhase, WoundSeriesPoint } from '../../procedureReview/types';
import { getWoundTimeline, listWounds } from '../../../wounds/services/woundMonitorService';
import type { MonitoredWound, WoundAssessment } from '../../../wounds/monitorTypes';
import { sharePDFOnWhatsApp } from '../../../../utils/whatsappShareUtils';
import PatientPackPanel from '../../../patient-pack/components/PatientPackPanel';
import { surgeryForPatientPack } from '../../../patient-pack/patientPackService';
import { patientFullName } from '../../../../utils/patientName';
import { readStatus, withStatus, withValue } from '../../../investigations/fieldStatus';
import RequestedTestsPanel from '../../../investigations/components/RequestedTestsPanel';
import DressingProtocolPanel from './DressingProtocolPanel';
import SigningGatePanel from './SigningGatePanel';
import {
  SKIP_LABEL, mustReviewIds, readSkip, signingGate, withGapDecline, withSkip, type GateItem,
} from '../../procedureReview/governance';
import ReviewPrescriptions from './ReviewPrescriptions';
import { planWithMedicineEdits, reviewBuilderContext } from '../../procedureReview/prescriptions';
import type { AddedRx, RxEdit } from '../../procedureReview/types';
import type { DressingProtocolRecord } from '../../procedureReview/dressingProtocol';

type Step = 'assessment' | 'scores' | 'plan' | 'consent' | 'review';
const STEPS: { id: Step; label: string }[] = [
  { id: 'assessment', label: 'Assessment' },
  { id: 'scores', label: 'Scores & risks' },
  { id: 'plan', label: 'Plan' },
  { id: 'consent', label: 'Counselling & consent' },
  { id: 'review', label: 'Review & sign' },
];

export interface ProcedureReviewFormProps {
  patient: Patient;
  /** All of the patient's encounters that carry a review (newest first). */
  reviews: ReviewedEncounter[];
  /** Open an existing review. */
  existing?: ReviewedEncounter;
  initialPhase?: ReviewPhase;
  initialModuleId?: string;
  hospitalId?: string;
  hospitalName?: string;
  onSaved?: (enc: ReviewedEncounter) => void;
}

const ageOf = (p: Patient) => reviewPatientFrom(p, new Date()).ageYears ?? undefined;

export const ProcedureReviewForm: React.FC<ProcedureReviewFormProps> = ({
  patient, reviews, existing, initialPhase, initialModuleId, hospitalId, hospitalName, onSaved,
}) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const actor = user ? actorOf(user) : null;
  const stored = existing?.procedureReview;

  // From the URL (?module=…&phase=…): a module without a phase opens at its first phase;
  // an unknown module, or a phase it does not have, falls back to the picker.
  const linked = !stored && initialModuleId ? getModule(initialModuleId) : undefined;
  const linkedPhase = linked && (!initialPhase || linked.phases.includes(initialPhase)) ? initialPhase ?? linked.phases[0] : undefined;
  const [phase, setPhase] = useState<ReviewPhase | null>(stored?.phase ?? linkedPhase ?? initialPhase ?? null);
  const [moduleId, setModuleId] = useState<string | null>(stored?.moduleId ?? (linkedPhase ? linked!.id : null));
  const [answers, setAnswers] = useState<EncounterAnswers>(stored?.answers ?? {});
  const [otherText, setOtherText] = useState<Record<string, string>>(stored?.otherText ?? {});
  const [excluded, setExcluded] = useState<Set<string>>(new Set(stored?.planEdits?.excluded ?? []));
  const [additions, setAdditions] = useState((stored?.planEdits?.additions ?? []).join('\n'));
  // Why each unticked URGENT line was declined (required; kept struck through in the plan).
  const [reasons, setReasons] = useState<Record<string, string>>(stored?.planEdits?.reasons ?? {});
  // The reviewer's changes to suggested prescriptions, and medicines added from the formulary.
  const [rxEdits, setRxEdits] = useState<Record<string, RxEdit>>(stored?.planEdits?.rxEdits ?? {});
  const [addedRx, setAddedRx] = useState<AddedRx[]>(stored?.planEdits?.addedRx ?? []);
  const [counselling, setCounselling] = useState<CounsellingRecord>(stored?.counselling ?? emptyCounselling());
  const [step, setStep] = useState<Step>('assessment');
  // "More detail" sections the clinician has opened (closed until opened; owner 28 Dec 2026).
  const [openDetail, setOpenDetail] = useState<Set<string>>(new Set());
  const [enc, setEnc] = useState<ReviewedEncounter | undefined>(existing);
  const [busy, setBusy] = useState<string | null>(null);
  const [linkedWoundId, setLinkedWoundId] = useState<string | undefined>(stored?.linkedWoundId);
  const [latestWound, setLatestWound] = useState<{ woundId: string; label: string; wound: MonitoredWound; assessment: WoundAssessment } | null>(null);
  // The photo measured on in this review; null once removed, so the save drops it.
  const [measurementPhoto, setMeasurementPhoto] = useState<ReviewMeasurementPhoto | null>(stored?.measurementPhoto ?? null);
  const photoTouched = useRef(false);
  // A module with a protocol report reads the linked wound's measurement series.
  const [woundSeries, setWoundSeries] = useState<WoundSeriesPoint[]>([]);

  const module = moduleId ? getModule(moduleId) : undefined;
  const prior = useMemo(() => priorReviewsFrom(reviews, enc?.id), [reviews, enc?.id]);
  const reviewPatient = useMemo(() => reviewPatientFrom(patient, new Date()), [patient]);
  const pdfPatient = useMemo(() => ({
    name: patientFullName(patient).trim(), hospitalNumber: patient.hospitalNumber,
    age: ageOf(patient), gender: patient.gender, phone: patient.phone,
  }), [patient]);
  const review = enc?.procedureReview;
  const locked = !!review && !['draft', 'pending_review'].includes(review.status);

  // Start a new review with what an earlier review of this procedure already recorded.
  useEffect(() => {
    if (!module || stored) return;
    const carried = carriedForward(module, prior);
    if (Object.keys(carried).length) setAnswers(a => ({ ...carried, ...a }));
  }, [module?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A condition review's follow-up reads the healing trend: the wound this review
  // is linked to, else the one the last review of the condition read.
  const conditionFollowUp = !!module?.condition && phase === 'follow_up';
  const trendWoundId = linkedWoundId ?? (conditionFollowUp ? prior.find(p => p.moduleId === module?.id && p.linkedWoundId)?.linkedWoundId : undefined);
  const wantsSeries = !!module?.protocolReport || conditionFollowUp;
  useEffect(() => {
    let live = true;
    if (!wantsSeries || !trendWoundId) { setWoundSeries([]); return; }
    void getWoundTimeline(trendWoundId).then(rows => { if (live) setWoundSeries(seriesFromAssessments(rows)); });
    return () => { live = false; };
  }, [module?.id, trendWoundId, wantsSeries]); // eslint-disable-line react-hooks/exhaustive-deps

  const computed = useMemo(() => {
    if (!module || !phase || !module.phases.includes(phase)) return null;
    return computeReview({
      ...(wantsSeries ? { protocolExtra: { linkedWoundId: trendWoundId, woundSeries } } : {}),
      module, phase, answers, otherText, patient: reviewPatient, prior,
      planEdits: { excluded: [...excluded], additions: additions.split('\n').map(s => s.trim()).filter(Boolean), reasons, rxEdits, addedRx },
      counselling, pdfPatient, clinician: { id: actor?.id ?? '', name: actor?.name, role: actor?.role as string | undefined },
      hospitalName, now: new Date().toISOString(),
    });
  }, [module, phase, answers, otherText, reviewPatient, prior, excluded, additions, reasons, rxEdits, addedRx, counselling, pdfPatient, actor?.id, actor?.name, actor?.role, hospitalName, linkedWoundId, woundSeries, wantsSeries, trendWoundId]);

  // Offer the latest WoundProgress Monitor measurement when the review asks about a wound.
  const asksWound = !!computed?.reading.template.sections.some(s => s.coreId === 'wound_assessment');
  useEffect(() => {
    let cancelled = false;
    if (!asksWound) { setLatestWound(null); return; }
    (async () => {
      const wounds = await listWounds(patient.id);
      for (const w of wounds) {
        const [latest] = await getWoundTimeline(w.id);
        if (latest && !cancelled) {
          setLatestWound({ woundId: w.id, label: [w.label, w.anatomicalLocation].filter(Boolean).join(' — ') || 'Wound', wound: w, assessment: latest });
          return;
        }
      }
    })();
    return () => { cancelled = true; };
  }, [asksWound, patient.id]);

  // A change also brings derived answers up to date (the wound aetiology from the wound type).
  const fields = useMemo(() => computed?.reading.template.sections.flatMap(s => s.fields) ?? [], [computed]);
  const setAnswer = (id: string, v: EncounterAnswers[string]) =>
    setAnswers(a => applyDerived(fields, a, withValue(a, id, v), deriveCtx));

  // Fill the empty fields from the patient's record (results, measurements,
  // conditions, medicines, the clerking, stored risk assessments): never a
  // field with a value (typed or carried forward), never a locked review, and
  // each field only once, so a value the clinician clears stays cleared.
  const recordPrefill = useRecordPrefill(patient.id);
  // Patient facts for derived answers (eGFR from creatinine).
  const recordHeight = Number(recordPrefill?.values['core.height_cm']?.value);
  const deriveCtx = { ageYears: reviewPatient.ageYears, sex: reviewPatient.sex, heightCm: recordHeight > 0 ? recordHeight : null };
  const [prefillMarks, setPrefillMarks] = useState<PrefillMarks>({});
  const offered = useRef<Set<string>>(new Set());
  useEffect(() => { offered.current = new Set(); setPrefillMarks({}); }, [module?.id]);
  useEffect(() => {
    if (!recordPrefill || !module || locked || !fields.length) return;
    const { marks } = applyRecordPrefill(answers, recordPrefill, fields, offered.current);
    const ids = Object.keys(marks);
    if (!ids.length) return;
    const skip = new Set(offered.current);
    ids.forEach(id => offered.current.add(id));
    // Functional update: a carried-forward value set in the same pass is kept
    // (the field is no longer empty), and its mark then does not match it.
    setAnswers(a => applyDerived(fields, a, applyRecordPrefill(a, recordPrefill, fields, skip).next, deriveCtx));
    setPrefillMarks(m => ({ ...m, ...marks }));
  }, [recordPrefill, fields, answers, locked, module?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const prefilledCount = Object.keys(prefillMarks).filter(id => isPrefilled(id, answers, prefillMarks)).length;
  const toggle = (k: string) => setExcluded(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  // ── Saving ────────────────────────────────────────────────────────────────

  const save = async (): Promise<ReviewedEncounter | null> => {
    if (!user || !module || !phase) return null;
    setBusy('save');
    try {
      const saved = await saveReview({
        id: enc?.id, version: enc?.procedureReview.version, patientId: patient.id, hospitalId,
        moduleId: module.id, phase, answers, otherText,
        planEdits: { excluded: [...excluded], additions: additions.split('\n').map(s => s.trim()).filter(Boolean), reasons, rxEdits, addedRx },
        counselling, pdfPatient, hospitalName, linkedWoundId,
        ...(photoTouched.current || measurementPhoto ? { measurementPhoto } : {}),
      }, user);
      setEnc(saved);
      onSaved?.(saved);
      toast.success('Review saved');
      return saved;
    } catch (e) { toast.error(messageOf(e, 'Could not save the review')); return null; }
    finally { setBusy(null); }
  };

  // Review governance: what still stops signing (must-review items, treatment gaps).
  const gateItems = (): GateItem[] => (module && phase && computed
    ? signingGate({ module, phase, answers, plan: computed.plan, sections: computed.reading.template.sections }) : []);

  const submit = async () => {
    if (!user) return;
    const open = gateItems();
    // Owner 29 Dec 2026: only signing waits for the list; a junior may submit with items open (the consultant sees them).
    if (open.length && canSign(actor)) {
      toast.error(`Before signing: ${open.length} item${open.length === 1 ? '' : 's'} still open (see the list). You can save a draft.`);
      return;
    }
    const saved = await save();
    if (!saved) return;
    setBusy('submit');
    try {
      const done = await submitReview(saved.id, saved.procedureReview.version, user, canSign(actor));
      setEnc(done);
      onSaved?.(done);
      const left = done.procedureReview.openAtSubmission?.length ?? 0;
      toast.success(done.procedureReview.status === 'signed' ? 'Review signed'
        : left ? `Submitted for review with ${left} item${left === 1 ? '' : 's'} still open: the approving consultant will see the list` : 'Submitted for review');
    } catch (e) { toast.error(messageOf(e, 'Could not submit the review')); }
    finally { setBusy(null); }
  };

  const sendPlan = async () => {
    if (!user) return;
    const saved = locked ? enc! : await save();
    if (!saved) return;
    setBusy('plan');
    try {
      const done = await submitReviewPlan(saved.id, user);
      setEnc(done);
      onSaved?.(done);
      toast.success('Plan sent for consultant approval');
    } catch (e) { toast.error(messageOf(e, 'Could not submit the plan')); }
    finally { setBusy(null); }
  };

  // The sickle cell ulcer review's rules input and result, for the drafted plan and the handout.
  const scu = useMemo(() => {
    if (!computed || module?.id !== SICKLE_ULCER_MODULE_ID) return null;
    const extra = computed.context.protocolExtra ?? {};
    return { input: scuInputFrom(computed.context, extra, new Date().toISOString()), result: scuResultFor(computed.context, extra) };
  }, [computed, module?.id]);

  // Keep a drafted plan on the saved review.
  const storeDraft = async (encounterId: string, d: ProtocolDraft, mode: 'edit' | 'approve') => {
    if (!user) throw new Error('Sign in first');
    const done = await setProtocolDraft(encounterId, d, user, mode);
    setEnc(done);
    onSaved?.(done);
  };

  // Keep the approved dressing protocol (saving an open review first, as the plan is sent).
  const approveDressing = async (r: DressingProtocolRecord): Promise<boolean> => {
    if (!user) return false;
    const saved = locked ? enc : await save();
    if (!saved) return false;
    try {
      const done = await setDressingProtocol(saved.id, r, user);
      setEnc(done);
      onSaved?.(done);
      return true;
    } catch (e) { toast.error(messageOf(e, 'Could not keep the dressing protocol')); return false; }
  };

  const markError = async () => {
    if (!user || !enc) return;
    const reason = window.prompt('Why is this review being marked entered in error?');
    if (!reason) return;
    try {
      const done = await markReviewInError(enc.id, user, reason);
      setEnc(done);
      onSaved?.(done);
      toast.success('Marked entered in error');
    } catch (e) { toast.error(messageOf(e, 'Could not mark the review')); }
  };

  const pdfInput = () => computed && module && phase ? {
    module, phase, reading: computed.reading, patient: pdfPatient, hospitalName, date: new Date(),
    review: {
      plan: computed.plan, counselling: computed.counselling, counsellingPoints: computed.generated.counselling,
      consent: computed.consent, followUp: computed.generated.followUp, templateVersion: review?.templateVersion ?? 'draft',
      status: review?.status ?? 'draft', signedByName: review?.signedByName, signedAt: review?.signedAt,
      createdByName: review?.createdByName ?? actor?.name,
    },
    // The sickle cell ulcer review adds its approved drafted plan and the 7-day meal plan.
    protocol: computed.protocol && scu ? scuPdfProtocol(computed.protocol, scu.result, review?.protocolDraft) : computed.protocol,
  } : null;

  // Export downloads the care plan summary (owner 27 Dec: short, structured,
  // no references); "Full record" downloads the long clinician PDF. WhatsApp
  // goes to the patient's phone, so it sends the patient copy: no flags,
  // scores or safeguarding.
  const exportPdf = () => {
    const i = pdfInput();
    if (!i || !computed || !module) return;
    const meals = module.condition ? conditionMeals(computed.context, readConditionInputs(computed.context, module.id), module.condition) : null;
    let mealPlan: ReturnType<typeof conditionMealPlan> = null;
    try { mealPlan = meals ? conditionMealPlan(meals) : null; } catch { mealPlan = null; }
    exportCarePlanSummaryPDF({
      ...i, otherText, meals, mealPlan,
      latestResults: module.condition ? latestResultsBullets(recordPrefill?.latestResults) : null,
      resultTrends: module.condition ? recordPrefill?.resultTrends ?? null : null,
      review: { ...i.review, dressingProtocol: review?.dressingProtocol ?? null },
    });
  };
  const exportFullRecord = () => { const i = pdfInput(); if (i) generateProcedureReviewPDF(i); };
  // The patient's booked (or latest) operation: the full patient pack can be
  // sent from the review as well as from the surgery.
  const [packSurgeryId, setPackSurgeryId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    surgeryForPatientPack(patient.id).then(s => { if (live) setPackSurgeryId(s?.id ?? null); }).catch(() => undefined);
    return () => { live = false; };
  }, [patient.id]);

  // Save, then measure this ulcer on the WoundProgress Monitor and come back to this review.
  const measureNow = async () => {
    const saved = locked ? enc : await save();
    if (!saved) return;
    const woundId = linkedWoundId ?? latestWound?.woundId;
    const back = `/patients/${encodeURIComponent(patient.id)}/procedure-review?encounter=${encodeURIComponent(saved.id)}`;
    navigate(`/wound-monitor?patientId=${encodeURIComponent(patient.id)}${woundId ? `&woundId=${encodeURIComponent(woundId)}` : ''}&returnTo=${encodeURIComponent(back)}`);
  };

  const sharePdf = async () => {
    const i = pdfInput();
    if (!i) return;
    const { doc, fileName } = getPatientCopyPDF(i);
    await sharePDFOnWhatsApp(doc.output('blob'), fileName, patient.phone);
  };

  // ── Picker ────────────────────────────────────────────────────────────────

  if (!phase || !module || !computed) {
    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border p-4">
          <h3 className="text-sm font-semibold text-gray-800 mb-2">What kind of review?</h3>
          <div className="grid grid-cols-2 gap-2">
            {REVIEW_PHASES.map(p => (
              <button key={p.id} type="button" onClick={() => { setPhase(p.id); if (module && !module.phases.includes(p.id)) setModuleId(null); }}
                className={`text-left p-3 rounded-lg border text-sm ${phase === p.id ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white hover:bg-indigo-50 border-gray-200'}`}>
                <span className="font-medium block">{p.label}</span>
                <span className={`text-xs ${phase === p.id ? 'text-indigo-100' : 'text-gray-500'}`}>{p.description}</span>
              </button>
            ))}
          </div>
        </div>
        {phase && (
          <div className="bg-white rounded-xl border p-4 space-y-3">
            <h3 className="text-sm font-semibold text-gray-800">Which procedure?</h3>
            {modulesByGroup(phase).map(g => (
              <div key={g.group}>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">{g.label}</p>
                <div className="space-y-1.5">
                  {g.modules.map(m => (
                    <button key={m.id} type="button" onClick={() => { setModuleId(m.id); setStep('assessment'); }}
                      className="w-full text-left p-3 rounded-lg border border-gray-200 hover:border-indigo-400 hover:bg-indigo-50">
                      <span className="text-sm font-medium text-gray-900 block">{m.name}</span>
                      <span className="text-xs text-gray-500">{m.summary}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {!modulesByGroup(phase).length && <p className="text-sm text-gray-500">No procedure templates for this phase yet.</p>}
          </div>
        )}
      </div>
    );
  }

  const { reading, plan, consent } = computed;
  const stepIndex = STEPS.findIndex(s => s.id === step);
  const gate = gateItems();
  const governed = !!module.governance?.phases.includes(phase);
  const mustIds = new Set(mustReviewIds(module, phase));
  const labelOfField = (id: string) => fields.find(x => x.id === id)?.label ?? id;
  const jumpTo = (it: GateItem) => {
    if (it.kind === 'treatment_gap') { setStep('plan'); return; }
    setStep('assessment');
    if (it.sectionId) setOpenDetail(s => new Set(s).add(it.sectionId!));
    window.setTimeout(() => document.getElementById(`rf-${it.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
  };
  const gaps = counsellingGaps(computed.counselling, consent);
  const setC = (patch: Partial<CounsellingRecord>) => setCounselling(c => ({ ...c, ...patch }));
  // A condition review (diabetic foot ulcer…): the live plan panel and the 7-day meal plan.
  const condition = module.condition;
  // The plan with the reviewer's medicine changes, before unticked lines go (the handout and live plan filter it themselves).
  const medicinePlan = planWithMedicineEdits(computed.generated.plan, { rxEdits, addedRx }, actor?.name);
  const prescribingCtx = reviewBuilderContext(reviewPatient, answers);
  const condMeals = condition ? conditionMeals(computed.context, readConditionInputs(computed.context, module.id), condition) : null;

  const body = (
    <div className={`space-y-3 min-w-0 ${condition ? 'pb-36 sm:pb-24' : 'pb-24'}`}>
      {/* Header */}
      <div className="bg-white rounded-xl border p-4">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div>
            <p className="text-xs text-gray-500">{phaseDefinition(phase).label}</p>
            <p className="text-base font-semibold text-gray-900">{module.name}</p>
            {!enc && (
              <button type="button" onClick={() => { setModuleId(null); setAnswers({}); }} className="text-xs text-indigo-600 hover:underline">Change</button>
            )}
          </div>
          <div className="text-right text-xs text-gray-500">
            {review ? <span className="font-medium text-gray-700">{review.status.replace(/_/g, ' ')} · v{review.version}</span> : 'Not saved yet'}
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
            <div className="h-full bg-indigo-500" style={{ width: `${reading.completeness.percent}%` }} />
          </div>
          <span className="text-xs text-gray-500 tabular-nums">{reading.completeness.answered}/{reading.completeness.total} key fields</span>
        </div>
        <p className="text-[11px] text-gray-400 mt-1">Follows: {module.basis.join('; ')}</p>
      </div>

      {/* Step bar */}
      <div className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur py-1 -mx-1 px-1 overflow-x-auto">
        <div className="flex gap-1.5 min-w-max">
          {STEPS.map((s, i) => (
            <button key={s.id} type="button" onClick={() => setStep(s.id)}
              className={`px-3 py-2 rounded-lg text-xs font-medium border ${step === s.id ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-200'}`}>
              {i + 1}. {s.label}
            </button>
          ))}
        </div>
      </div>

      <FlagBanner flags={reading.flags} />

      {/* 1. Assessment */}
      {step === 'assessment' && (
        <>
          {condition && <LatestResultsPanel results={recordPrefill?.latestResults} patientId={patient.id} />}
          {module.protocolReport && (
            <div className="bg-white border rounded-xl p-3 text-sm flex flex-wrap items-center justify-between gap-2" data-testid="protocol-measure">
              <span className="flex items-center gap-1.5 text-gray-800">
                <Ruler className="w-4 h-4 text-sky-700" />
                {linkedWoundId
                  ? `Measurements read from the wound monitor (${woundSeries.length} measurement${woundSeries.length === 1 ? '' : 's'} of this ulcer).`
                  : 'Not linked to the wound monitor: the size is length × width as entered below.'}
              </span>
              <button type="button" onClick={() => { void measureNow(); }} disabled={!!busy}
                className="px-3 py-1.5 rounded-lg bg-sky-700 text-white text-xs disabled:opacity-50" data-testid="protocol-measure-now">
                {linkedWoundId || latestWound ? 'Measure now on the wound monitor' : 'Open the wound monitor'}
              </button>
            </div>
          )}
          {latestWound && (
            <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 text-sm text-sky-900 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5"><Ruler className="w-4 h-4" /> WoundProgress Monitor: {latestWound.label} — {describeAssessment(latestWound.assessment)}</span>
              <button type="button" disabled={locked}
                onClick={() => { setAnswers(a => ({ ...a, ...answersFromMonitoredWound(latestWound.wound, a), ...answersFromWoundAssessment(latestWound.assessment) })); setLinkedWoundId(latestWound.woundId); toast.success('Measurements pulled in — check them'); }}
                className="px-3 py-1.5 rounded-lg bg-sky-700 text-white text-xs disabled:opacity-50">Use these measurements</button>
            </div>
          )}
          {prefilledCount > 0 && !locked && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-sm text-indigo-900 flex items-start gap-1.5">
              <Database className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{prefilledCount} field{prefilledCount === 1 ? '' : 's'} filled from the patient's record, each marked with where it came from and when. Check them; everything stays editable.</span>
            </div>
          )}
          {reading.template.sections.map(section => {
            const visible = section.fields.filter(f => isVisible(f, answers));
            // A section whose every question is hidden by an earlier answer is not shown (e.g. the Fournier's stage).
            if (!visible.length && section.fields.length) return null;
            if (section.detail && !openDetail.has(section.id)) {
              const done = visible.filter(f => answers[f.id] != null && answers[f.id] !== '' && !(Array.isArray(answers[f.id]) && (answers[f.id] as unknown[]).length === 0)).length;
              const open = gate.filter(g => g.sectionId === section.id).length;
              return (
                <button key={section.id} type="button" onClick={() => setOpenDetail(s => new Set(s).add(section.id))}
                  className="w-full bg-white rounded-xl border p-3 text-left flex items-center justify-between gap-2" data-testid={`more-detail-${section.id}`}>
                  <span className="text-sm text-gray-800 flex items-center gap-1.5"><ChevronRight className="w-4 h-4 text-gray-400" /> More detail: {section.title}</span>
                  <span className="text-xs text-gray-500 tabular-nums">{done}/{visible.length} answered{open ? <span className="ml-1.5 text-amber-700">· {open} must review</span> : null}</span>
                </button>
              );
            }
            return (
            <div key={section.id} className="bg-white rounded-xl border p-4">
              <h4 className="text-sm font-semibold text-gray-800 flex items-center gap-1">
                {section.detail && (
                  <button type="button" onClick={() => setOpenDetail(s => { const n = new Set(s); n.delete(section.id); return n; })} title="Close" className="text-gray-400">
                    <ChevronDown className="w-4 h-4" />
                  </button>
                )}
                {section.title}
                <span className="ml-2 text-[10px] font-normal uppercase text-gray-400">{section.origin === 'core' ? 'core' : 'procedure'}</span>
              </h4>
              {section.intent && <p className="text-xs text-gray-500 mt-0.5 mb-3">{section.intent}</p>}
              <fieldset disabled={locked} className="space-y-4">
                {section.coreId === 'wound_assessment' && (
                  <ReviewPhotoMeasure photo={measurementPhoto} disabled={locked} patientId={patient.id}
                    onMeasured={(filled, photo) => {
                      photoTouched.current = true;
                      setMeasurementPhoto(photo);
                      setAnswers(a => applyDerived(fields, a, { ...a, ...filled }, deriveCtx));
                    }}
                    onRemovePhoto={() => { photoTouched.current = true; setMeasurementPhoto(null); }} />
                )}
                {visible.map(field => (
                  <div key={field.id} id={`rf-${field.id}`}>
                    {governed && mustIds.has(field.id) && <span className="text-[10px] uppercase text-amber-700">Must review</span>}
                    <EncounterFieldInput field={field} value={answers[field.id]} otherText={otherText[field.id]}
                      suggested={field.suggestPicks?.(answers)}
                      onChange={v => setAnswer(field.id, v)} onOther={t => setOtherText(o => ({ ...o, [field.id]: t }))}
                      status={readStatus(answers, field.id)} statusDisabled={locked}
                      onStatus={s => setAnswers(a => withStatus(a, field.id, s))} />
                    <RecordNote field={field} answers={answers} prefill={recordPrefill} marks={prefillMarks} />
                    {readSkip(answers, field.id) && (
                      <p className="text-xs text-gray-600 mt-0.5">
                        {SKIP_LABEL[readSkip(answers, field.id)!.kind]}: {readSkip(answers, field.id)!.reason}
                        {!locked && <button type="button" onClick={() => setAnswers(a => withSkip(a, field.id, null))} className="ml-1.5 text-indigo-700 hover:underline">clear</button>}
                      </p>
                    )}
                  </div>
                ))}
              </fieldset>
            </div>
            );
          })}
          {reading.handoffs.length > 0 && (
            <div className="bg-sky-50 border border-sky-200 rounded-xl p-3">
              <p className="text-xs font-medium text-sky-900 mb-1.5">Measure or decide it in the module that owns it</p>
              {reading.handoffs.map((h, i) => (
                <Link key={i} to={h.route} className="flex items-center gap-1.5 text-sm text-sky-800 hover:underline py-0.5">
                  <ExternalLink className="w-3.5 h-3.5" /> {h.label}{h.when && <span className="text-xs text-sky-600">— {h.when}</span>}
                </Link>
              ))}
            </div>
          )}
        </>
      )}

      {/* 2. Scores & risks */}
      {step === 'scores' && (
        <div className="bg-white rounded-xl border divide-y">
          {reading.scores.map(s => (
            <div key={s.id} className="p-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-gray-900">{s.name}</p>
                <p className="text-sm tabular-nums">
                  {s.total != null ? <span className="font-semibold">{s.total}{s.max != null ? `/${s.max}` : ''}</span> : <span className="text-gray-400">—</span>}
                  {s.band && <span className={`ml-2 text-xs px-1.5 py-0.5 rounded ${s.band.level === 'very_high' || s.band.level === 'high' ? 'bg-red-100 text-red-800' : s.band.level === 'moderate' ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'}`}>{s.band.label}</span>}
                </p>
              </div>
              {s.band && <p className="text-xs text-gray-600 mt-0.5">{s.band.interpretation}</p>}
              {s.incomplete.length > 0 && <p className="text-xs text-amber-700 mt-0.5">Still needed: {s.incomplete.join(', ')}</p>}
              {s.detail?.map((d, i) => <p key={i} className="text-xs text-gray-500">{d}</p>)}
              <p className="text-[10px] text-gray-400 mt-0.5">{s.source}</p>
            </div>
          ))}
          {reading.barriers.length > 0 && (
            <div className="p-3">
              <p className="text-sm font-semibold text-gray-900 mb-1">Barriers to healing ({reading.barriers.length})</p>
              <ul className="text-sm space-y-0.5">{reading.barriers.map((b, i) => <li key={i} className={b.level === 'red' ? 'text-red-800' : 'text-gray-700'}>• {b.barrier} <span className="text-xs text-gray-500">({b.why})</span></li>)}</ul>
            </div>
          )}
          {reading.comparison.length > 0 && (
            <div className="p-3">
              <p className="text-sm font-semibold text-gray-900 mb-1">Since the last review</p>
              <ul className="text-sm space-y-0.5">{reading.comparison.map((c, i) => <li key={i} className={c.trend === 'worse' ? 'text-red-800' : c.trend === 'better' ? 'text-green-800' : 'text-gray-700'}>• {c.label}: {c.before} → {c.now} ({c.delta > 0 ? '+' : ''}{c.delta}) since {c.since}</li>)}</ul>
            </div>
          )}
        </div>
      )}

      {/* 3. Plan */}
      {step === 'plan' && computed.protocol && (
        <ProtocolReportView report={computed.protocol}>
          {module.id === SICKLE_ULCER_MODULE_ID && (
            <SickleUlcerMealPlan result={scuResultFor(computed.context, computed.context.protocolExtra)} />
          )}
          {scu && (
            <SickleUlcerDraftPanel patient={patient} user={user ?? null} input={scu.input} result={scu.result}
              draft={review?.protocolDraft} editable={!locked} encounterId={enc?.id}
              ensureSaved={async () => (locked ? enc ?? null : await save())} store={storeDraft} />
          )}
          {scu && <SickleUlcerHandoutPanel result={scu.result} />}
        </ProtocolReportView>
      )}
      {step === 'plan' && (
        <div className="bg-white rounded-xl border p-4 space-y-3">
          <p className="text-sm border rounded-lg p-2.5 bg-amber-50 border-amber-200 text-amber-900">
            Draft — untick anything that does not apply and add your own lines. Nothing is an order until a consultant approves it.
          </p>
          {/* The 7-day meal plan is part of every condition review's care plan (owner 30 Dec 2026). */}
          {condMeals && (
            <ConditionMealPlan meals={condMeals} signed={review?.status === 'signed'}
              onSwap={locked ? undefined : id => setAnswers(a => withMealSwap(a, id))}
              onResetSwaps={locked ? undefined : () => setAnswers(a => withoutMealSwaps(a))} />
          )}
          {condition && (
            <ConditionHandoutPanel moduleId={module.id} context={computed.context} plan={medicinePlan}
              excluded={excluded} reasons={reasons} meals={condMeals} />
          )}
          <ReviewPrescriptions plan={computed.generated.plan} excluded={excluded} rxEdits={rxEdits} onRxEdits={setRxEdits}
            addedRx={addedRx} onAddedRx={setAddedRx} ctx={prescribingCtx} patientId={patient.id} editable={!locked} />
          <PlanView plan={computed.generated.plan} excluded={excluded} toggle={toggle} editable={!locked}
            reasons={reasons} setReason={(k, v) => setReasons(prev => ({ ...prev, [k]: v }))} />
          {!locked && (
            <label className="block">
              <span className="block text-xs font-semibold text-gray-600 mb-1">Additional items (one per line)</span>
              <textarea value={additions} onChange={e => setAdditions(e.target.value)} rows={3} className="w-full border rounded-lg p-2 text-sm" />
            </label>
          )}
          {review?.scribePlanId ? (
            <p className="text-sm text-green-800 flex items-center gap-1.5"><ClipboardCheck className="w-4 h-4" /> Submitted for consultant approval (scribe plan v{review.scribePlanVersion}). Track it on the clinical summary.</p>
          ) : null}
          {canLog(actor) && (
            <button type="button" onClick={sendPlan} disabled={busy !== null}
              className="px-4 py-2 bg-green-700 text-white rounded-lg text-sm flex items-center gap-2 disabled:opacity-50">
              {busy === 'plan' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {review?.scribePlanId ? 'Re-submit the edited plan' : 'Submit plan for consultant approval'}
            </button>
          )}
        </div>
      )}

      {/* 4. Counselling & consent */}
      {step === 'consent' && (
        <fieldset disabled={locked} className="space-y-3">
          {consent ? (
            <div className="bg-white rounded-xl border p-4 space-y-2">
              <p className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><FileSignature className="w-4 h-4" /> Consent: {consent.procedureName}</p>
              {consent.patientRisks.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-2">
                  <p className="text-xs font-semibold text-amber-900">Risks that apply to this patient</p>
                  <ul className="text-xs text-amber-900 list-disc pl-4">{consent.patientRisks.map((r, i) => <li key={i}>{r.text} <span className="text-amber-700">({r.why})</span></li>)}</ul>
                </div>
              )}
              {consent.sections.map((s, i) => (
                <details key={i} className="text-sm">
                  <summary className="cursor-pointer font-medium text-gray-800">{s.title}</summary>
                  {s.body && <p className="text-gray-700 mt-1">{s.body}</p>}
                  {s.bullets && <ul className="list-disc pl-5 text-gray-700">{s.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>}
                </details>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-600 bg-white border rounded-xl p-3">No consent is taken at this phase; record the counselling given.</p>
          )}

          <div className="bg-white rounded-xl border p-4 space-y-3">
            <p className="text-sm font-semibold text-gray-900">Topics discussed</p>
            {(consent?.topics ?? computed.generated.counselling.map(c => `${c.topic}: ${c.text}`)).map(t => (
              <label key={t} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1 rounded" checked={counselling.topicsDiscussed.includes(t)}
                  onChange={e => setC({ topicsDiscussed: e.target.checked ? [...counselling.topicsDiscussed, t] : counselling.topicsDiscussed.filter(x => x !== t) })} />
                <span>{t}</span>
              </label>
            ))}
            <label className="block text-sm">Questions asked and how they were answered
              <textarea value={counselling.questionsAsked} onChange={e => setC({ questionsAsked: e.target.value })} rows={2} className="w-full border rounded-lg p-2 text-sm mt-1" />
            </label>
            <Choice label="Understanding (teach-back)" value={counselling.understanding} onChange={v => setC({ understanding: v as CounsellingRecord['understanding'] })}
              options={[['good', 'Explained it back well'], ['partial', 'Partly'], ['poor', 'Could not']]} />
            <p className="text-xs text-gray-600">
              Capacity (from the assessment): <b>{String(answers['core.capacity'] ?? 'not recorded').replace(/_/g, ' ')}</b> ·
              Language: <b>{String(answers['core.language'] ?? 'not recorded')}</b>
            </p>
            <label className="block text-sm">Capacity note
              <input value={counselling.capacityNote} onChange={e => setC({ capacityNote: e.target.value })} className="w-full border rounded-lg p-2 text-sm mt-1" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="rounded" checked={counselling.interpreterUsed} onChange={e => setC({ interpreterUsed: e.target.checked })} /> Interpreter used
            </label>
            {counselling.interpreterUsed && (
              <input placeholder="Interpreter's name" value={counselling.interpreterName} onChange={e => setC({ interpreterName: e.target.value })} className="w-full border rounded-lg p-2 text-sm" />
            )}
            {consent && (
              <>
                <Choice label="Anaesthesia agreed" value={counselling.anaesthesiaAgreed} onChange={v => setC({ anaesthesiaAgreed: v })}
                  options={consent.anaesthesiaOptions.map(o => [o, o])} />
                <Choice label="Clinical photography" value={counselling.photographyConsent} onChange={v => setC({ photographyConsent: v as CounsellingRecord['photographyConsent'] })}
                  options={[['yes', 'Agrees'], ['no', 'Declines']]} />
                {consent.bloodProducts !== 'unlikely' && (
                  <Choice label="Blood products" value={counselling.bloodConsent} onChange={v => setC({ bloodConsent: v as CounsellingRecord['bloodConsent'] })}
                    options={[['yes', 'Accepts'], ['no', 'Declines'], ['not_applicable', 'Not applicable']]} />
                )}
              </>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="rounded" checked={counselling.leafletGiven} onChange={e => setC({ leafletGiven: e.target.checked })} /> Written information given
            </label>
            <Choice label="Decision" value={counselling.decision} onChange={v => setC({ decision: v as CounsellingRecord['decision'] })}
              options={[['consents', 'Consents'], ['wants_time', 'Wants time to decide'], ['declines', 'Declines']]} />
            <input placeholder="Decision note (optional)" value={counselling.decisionNote} onChange={e => setC({ decisionNote: e.target.value })} className="w-full border rounded-lg p-2 text-sm" />
            <input placeholder="Witness name" value={counselling.witnessName} onChange={e => setC({ witnessName: e.target.value })} className="w-full border rounded-lg p-2 text-sm" />
            <p className="text-xs text-gray-500">Consenting clinician: {actor?.name ?? '—'} (recorded from your session when saved)</p>
            {gaps.length > 0 && <p className="text-xs text-amber-700">Not yet complete: {gaps.join('; ')}</p>}
          </div>
        </fieldset>
      )}

      {/* 5. Review & sign */}
      {step === 'review' && (
        <div className="bg-white rounded-xl border p-4 space-y-3">
          <p className="text-sm font-semibold text-gray-900">The note this produces</p>
          <pre className="text-xs whitespace-pre-wrap bg-gray-50 rounded-lg p-3 max-h-96 overflow-y-auto">{reading.narrative.text}</pre>
          {reading.completeness.missing.length > 0 && (
            <p className="text-xs text-gray-500">Still worth recording: {reading.completeness.missing.join(' · ')}</p>
          )}
          {governed && review?.status === 'pending_review' && !!review.openAtSubmission?.length && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm" data-testid="open-at-submission">
              <p className="font-semibold text-amber-900">Open when submitted{review.createdByName ? ` by ${review.createdByName}` : ''}: {review.openAtSubmission.length} item{review.openAtSubmission.length === 1 ? '' : 's'}</p>
              <ul className="list-disc pl-5 text-xs text-amber-900 mt-1">
                {review.openAtSubmission.map(o => <li key={`${o.kind}:${o.id}`}>{o.label}{o.sectionTitle ? ` (${o.sectionTitle})` : ''}</li>)}
              </ul>
              <p className="text-xs text-amber-800 mt-1">The list below shows what is still open now; the review can be signed once it is empty.</p>
            </div>
          )}
          {governed && (
            <SigningGatePanel items={gate} answers={answers} locked={locked} labelOf={labelOfField}
              onMark={(id, m) => setAnswers(a => withSkip(a, id, m))}
              onDecline={(id, r) => setAnswers(a => withGapDecline(a, id, r))}
              onJump={jumpTo} />
          )}
          <p className="text-xs text-gray-400">Written into the encounter's own fields, so the summary, the encounter PDF and the discharge summary read it as usual. {plan.problems.length} problem(s), {plan.general.length} plan headings.</p>
          <div className="flex flex-wrap gap-2">
            {!locked && (
              <button type="button" onClick={save} disabled={busy !== null} className="px-4 py-2 border rounded-lg text-sm flex items-center gap-2 disabled:opacity-50">
                {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save draft
              </button>
            )}
            {!locked && (
              <button type="button" onClick={submit} disabled={busy !== null || (governed && gate.length > 0 && canSign(actor))}
                title={governed && gate.length > 0 ? (canSign(actor) ? 'Close the items listed above first; a draft can be saved' : 'The open items go with the submission for the consultant to see') : undefined}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm flex items-center gap-2 disabled:opacity-50">
                {busy === 'submit' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {canSign(actor) ? 'Sign the review' : 'Submit for review'}
              </button>
            )}
            <button type="button" onClick={exportPdf} className="px-4 py-2 border rounded-lg text-sm flex items-center gap-2"><Download className="w-4 h-4" /> Export PDF</button>
            <button type="button" onClick={exportFullRecord} title="Every answer, score and reason in full" className="px-4 py-2 border rounded-lg text-sm flex items-center gap-2"><FileText className="w-4 h-4" /> Full record</button>
            <button type="button" onClick={sharePdf} title="Sends the patient copy (no risk flags or scores)" className="px-4 py-2 border rounded-lg text-sm flex items-center gap-2"><Share2 className="w-4 h-4" /> WhatsApp patient copy</button>
            {enc && review?.status !== 'entered_in_error' && (
              <button type="button" onClick={markError} className="px-4 py-2 border border-red-200 text-red-700 rounded-lg text-sm flex items-center gap-2"><ShieldAlert className="w-4 h-4" /> Entered in error</button>
            )}
          </div>
          {locked && <p className="text-xs text-gray-500">This review is {review?.status.replace(/_/g, ' ')}. Record changes in a new follow-up review.</p>}
          {packSurgeryId && <PatientPackPanel surgeryId={packSurgeryId} compact />}
        </div>
      )}
      {step === 'review' && (
        <RequestedTestsPanel patientId={patient.id} patient={patient} answers={answers} sourceKey={enc ? `review:${enc.id}` : null}
          ensureSaved={async () => {
            const s = locked ? enc : await save();
            return s ? { encounterId: s.id, sourceKey: `review:${s.id}` } : null;
          }}
          context={`Requested during: ${reading.template.name}`} diagnosis={reading.template.name}
          hospitalId={hospitalId} hospitalName={hospitalName} signed={locked} />
      )}
      {/* Every wound review: the dressing protocol for the wound's phase, approved before export. */}
      {step === 'review' && module.phases.includes('wound_review') && (phase === 'wound_review' || phase === 'follow_up') && (
        <DressingProtocolPanel answers={answers} followUp={computed.generated.followUp} reviewName={module.name}
          patient={pdfPatient} hospitalName={hospitalName} stored={review?.dressingProtocol}
          canApprove={review?.status !== 'entered_in_error'} approver={actor ? { id: actor.id, name: actor.name } : null}
          onApprove={approveDressing} />
      )}

      {/* Bottom navigation */}
      <div className="fixed bottom-0 inset-x-0 bg-white border-t p-2 flex justify-between gap-2 sm:static sm:border-0 sm:bg-transparent sm:p-0">
        <button type="button" disabled={stepIndex === 0} onClick={() => setStep(STEPS[stepIndex - 1].id)} className="px-4 py-2 border rounded-lg text-sm flex items-center gap-1 disabled:opacity-40 bg-white">
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        {!locked && (
          <button type="button" onClick={save} disabled={busy !== null} className="px-4 py-2 border rounded-lg text-sm flex items-center gap-1 bg-white disabled:opacity-50">
            <Save className="w-4 h-4" /> Save
          </button>
        )}
        <button type="button" disabled={stepIndex === STEPS.length - 1} onClick={() => setStep(STEPS[stepIndex + 1].id)} className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm flex items-center gap-1 disabled:opacity-40">
          Next <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
  if (!condition) return body;
  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-4 lg:items-start" data-testid="condition-review">
      {body}
      {(step === 'assessment' || step === 'scores') ? <ConditionLivePlan output={{ ...computed.generated, plan: medicinePlan }} followUpOf={followUpOf(computed.context)} /> : <div className="hidden lg:block" />}
    </div>
  );
};

/** Beside a field: where a prefilled value came from, the record's value when the clinician's differs, or a hint. */
const RecordNote: React.FC<{ field: Parameters<typeof recordDisagreement>[0]; answers: EncounterAnswers; prefill?: RecordPrefill; marks: PrefillMarks }> = ({ field, answers, prefill, marks }) => {
  if (!prefill) return null;
  if (isPrefilled(field.id, answers, marks)) {
    return <p className="text-[11px] text-indigo-700 mt-1">{prefillLabel(marks[field.id])}</p>;
  }
  const differs = recordDisagreement(field, answers, prefill, marks);
  if (differs) return <p className="text-[11px] text-amber-800 mt-1">Differs from the record. {differs}</p>;
  const v = answers[field.id];
  const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
  const hint = hintFor(field, prefill);
  return hint && empty ? <p className="text-[11px] text-gray-500 mt-1">{hint}</p> : null;
};

const Choice: React.FC<{ label: string; value: string; options: (readonly [string, string])[] | string[][]; onChange: (v: string) => void }> = ({ label, value, options, onChange }) => (
  <div>
    <p className="text-sm text-gray-800 mb-1">{label}</p>
    <div className="flex flex-wrap gap-1.5">
      {options.map(([v, l]) => (
        <button key={v} type="button" onClick={() => onChange(v)}
          className={`px-3 py-1.5 rounded-lg border text-xs ${value === v ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-200'}`}>{l}</button>
      ))}
    </div>
  </div>
);

export default ProcedureReviewForm;
