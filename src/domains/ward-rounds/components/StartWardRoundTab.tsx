/**
 * Start Ward Round Tab
 * Reviews admitted patients with wound care needs, wound assessments, and progress tracking
 * Includes optional inline wound reassessment during ward rounds
 */

import { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SCAN_DRAFT_PARAM } from '../../results/slipTrayDraft';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  User,
  Activity,
  AlertTriangle,
  CheckCircle,
  ScanLine,
  Sparkles,
  TrendingUp,
  TrendingDown,
  Minus,
  Clipboard,
  Calendar,
  Bed,
  Search,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Ruler,
  Clock,
  Stethoscope,
  Edit3,
  Save,
  X,
} from 'lucide-react';
import { format, differenceInDays } from 'date-fns';
import { db } from '../../../database';
import { LAB_TREND_RULES, trendAlertsFromInvestigations, type TrendAlert } from '../../results/labTrends';
import { TrendAlertChip } from '../../results/components/TrendAlerts';
import { PendingRepeatChips, usePendingRepeats } from '../../results/components/RepeatRequest';
import { AbxWardChips, useAbxWardRound } from '../../medications/safety/components/AbxStewardship';
import ResultsHandoverBlock from '../../results/components/ResultsHandoverBlock';
import { resultsHandoverText, RESULTS_HANDOVER_WORDING_CONFIRMED } from '../../results/resultsHandover';
import { loadResultsHandover } from '../../results/resultsHandoverStore';
import { useAuth } from '../../../contexts/AuthContext';
import toast from 'react-hot-toast';
import { syncRecord } from '../../../services/cloudSyncService';
import { v4 as uuidv4 } from 'uuid';
import type { TissueType } from '../../../types';
import DocumentScanner from '../../document-scanner/components/DocumentScanner';
import ScannedDocumentsPanel from '../../document-scanner/components/ScannedDocumentsPanel';
import AIClinicalAssistant from '../../ai-assistant/components/AIClinicalAssistant';
import { patientFullName } from '../../../utils/patientName';
import { FormularyDatalist, FORMULARY_DATALIST_ID } from '../../../components/clinical/FormularyDatalist';
import RequestedTestsPanel from '../../investigations/components/RequestedTestsPanel';
import TestPicker, { pickerAnswers } from '../../investigations/components/TestPicker';

// ── Inline wound reassessment form shape ──
interface WoundReassessmentForm {
  length: number;
  width: number;
  depth: number | undefined;
  painLevel: number;
  tissueTypes: TissueType[];
  exudateAmount: 'none' | 'light' | 'moderate' | 'heavy';
  exudateType: string;
  odor: boolean;
  healingProgress: 'improving' | 'stable' | 'deteriorating';
  periWoundCondition: string;
  dressingType: string;
  dressingFrequency: string;
  notes: string;
}

const TISSUE_OPTIONS: { value: TissueType; label: string; color: string }[] = [
  { value: 'epithelial', label: 'Epithelial', color: 'bg-pink-100 text-pink-700 border-pink-300' },
  { value: 'granulation', label: 'Granulation', color: 'bg-red-100 text-red-700 border-red-300' },
  { value: 'slough', label: 'Slough', color: 'bg-yellow-100 text-yellow-700 border-yellow-300' },
  { value: 'necrotic', label: 'Necrotic', color: 'bg-gray-800 text-white border-gray-600' },
  { value: 'eschar', label: 'Eschar', color: 'bg-stone-700 text-white border-stone-500' },
];

const EXUDATE_OPTIONS = ['none', 'light', 'moderate', 'heavy'] as const;
const HEALING_OPTIONS = ['improving', 'stable', 'deteriorating'] as const;

interface StartWardRoundTabProps {
  searchQuery: string;
  selectedHospital: string;
}

export default function StartWardRoundTab({ searchQuery, selectedHospital }: StartWardRoundTabProps) {
  const { user } = useAuth();
  const [expandedPatientId, setExpandedPatientId] = useState<string | null>(null);
  const [roundNotes, setRoundNotes] = useState<Record<string, string>>({});
  // Tests picked from the catalogue, per patient; requested (one request, PDF) from the panel below the notes.
  const [pickedTests, setPickedTests] = useState<Record<string, string[]>>({});
  /** One ward-round source per patient per day, so the panel lists (and reprints) today's requests. */
  const roundSourceKey = (patientId: string) => `wardround:${patientId}:${format(new Date(), 'yyyy-MM-dd')}`;
  const [reviewedPatients, setReviewedPatients] = useState<Set<string>>(new Set());
  const [scannerTarget, setScannerTarget] = useState<{
    patientId: string;
    patientName: string;
    hospitalId?: string;
    admissionId?: string;
  } | null>(null);
  const [aiTarget, setAiTarget] = useState<{ patientId: string; patientName: string } | null>(null);

  // ── Wound reassessment state ──
  // Key = woundId currently being reassessed (only one at a time)
  const [assessingWoundId, setAssessingWoundId] = useState<string | null>(null);
  const [woundAssessmentData, setWoundAssessmentData] = useState<Record<string, WoundReassessmentForm>>({});
  const [isSavingAssessment, setIsSavingAssessment] = useState(false);

  // Fetch admitted patients
  const admissions = useLiveQuery(
    () => db.admissions.where('status').equals('active').toArray(),
    []
  );

  const patients = useLiveQuery(() => db.patients.filter(p => p.isActive !== false).toArray(), []);
  const wounds = useLiveQuery(() => db.wounds.toArray(), []);
  const vitals = useLiveQuery(() => db.vitalSigns.toArray(), []);
  // Results trend warnings for each admitted patient (results in the last 7 days).
  const admittedIds = useMemo(() => [...new Set((admissions ?? []).map(a => a.patientId))], [admissions]);
  const roundInvestigations = useLiveQuery(() => (admittedIds.length ? db.investigations.where('patientId').anyOf(admittedIds).toArray() : []), [admittedIds.join('|')]);
  const roundSurgeries = useLiveQuery(() => (admittedIds.length ? db.surgeries.where('patientId').anyOf(admittedIds).toArray() : []), [admittedIds.join('|')]);
  // Repeat tests requested from the results review, still waiting (due / overdue).
  const roundRepeats = usePendingRepeats(admittedIds);
  // Antibiotics whose review date has passed, and surgical prophylaxis beyond 24 hours (stewardship, owner 30 Dec 2026).
  const roundAbx = useAbxWardRound(admittedIds);

  // Build patient map
  const patientMap = useMemo(() => {
    const map = new Map<string, any>();
    patients?.forEach(p => map.set(p.id!, p));
    return map;
  }, [patients]);

  // Pages taken but not yet sent, and the app reloaded (?scanDraft=<patient>): reopen that patient's scanner.
  const [params] = useSearchParams();
  const scanDraftParam = params.get(SCAN_DRAFT_PARAM);
  useEffect(() => {
    if (!scanDraftParam || scannerTarget || !admissions) return;
    const patient = patientMap.get(scanDraftParam);
    if (!patient) return;
    const admission = admissions.find(a => a.patientId === scanDraftParam);
    setScannerTarget({
      patientId: patient.id,
      patientName: patientFullName(patient).trim(),
      hospitalId: admission?.hospitalId || (selectedHospital !== 'all' ? selectedHospital : undefined) || undefined,
      admissionId: admission?.id,
    });
  }, [scanDraftParam, scannerTarget, admissions, patientMap, selectedHospital]);

  const trendByPatient = useMemo(() => {
    const out = new Map<string, TrendAlert[]>();
    for (const id of admittedIds) {
      const invs = (roundInvestigations ?? []).filter(i => i.patientId === id);
      if (!invs.length) continue;
      const p = patientMap.get(id);
      const alerts = trendAlertsFromInvestigations(invs, {
        sex: p?.gender === 'male' || p?.gender === 'female' ? p.gender : undefined,
        recordText: (p?.chronicConditions ?? []).join('; '),
        surgeries: (roundSurgeries ?? []).filter(s => s.patientId === id),
        maxAgeHours: LAB_TREND_RULES.bannerHours,
      });
      if (alerts.length) out.set(id, alerts);
    }
    return out;
  }, [admittedIds, roundInvestigations, roundSurgeries, patientMap]);

  // Get admitted patients with their wound data
  const admittedPatients = useMemo(() => {
    if (!admissions || !patients) return [];

    return admissions
      .map(admission => {
        const patient = patientMap.get(admission.patientId);
        if (!patient) return null;

        // Filter by hospital
        if (selectedHospital !== 'all' && admission.hospitalId !== selectedHospital) return null;

        // Filter by search
        const fullName = patientFullName(patient).toLowerCase();
        if (searchQuery && !fullName.includes(searchQuery.toLowerCase()) &&
            !(patient.hospitalNumber || '').toLowerCase().includes(searchQuery.toLowerCase())) {
          return null;
        }

        // Get patient's wounds
        const patientWounds = wounds?.filter(w => w.patientId === patient.id) || [];
        const activeWounds = patientWounds.filter(w => (w.healingProgress as string) !== 'healed');

        // Get latest vitals
        const patientVitals = vitals
          ?.filter(v => v.patientId === patient.id)
          .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
        const latestVitals = patientVitals?.[0];

        // Calculate days admitted
        const daysAdmitted = differenceInDays(new Date(), new Date(admission.admissionDate));

        return {
          patient,
          admission,
          wounds: patientWounds,
          activeWounds,
          latestVitals,
          daysAdmitted,
          hasWoundCareNeeds: activeWounds.length > 0,
          priority: activeWounds.length > 0 ? (activeWounds.some(w => w.healingProgress === 'deteriorating') ? 'high' : 'medium') : 'low',
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => {
        // Priority: high > medium > low, then by wound count
        const priorityOrder = { high: 0, medium: 1, low: 2 };
        const pDiff = (priorityOrder[a.priority as keyof typeof priorityOrder] || 2) - (priorityOrder[b.priority as keyof typeof priorityOrder] || 2);
        if (pDiff !== 0) return pDiff;
        return (b.activeWounds?.length || 0) - (a.activeWounds?.length || 0);
      });
  }, [admissions, patients, wounds, vitals, selectedHospital, searchQuery, patientMap]);

  const getProgressIcon = (progress?: string) => {
    switch (progress) {
      case 'improving': return <TrendingUp className="text-green-500" size={16} />;
      case 'deteriorating': return <TrendingDown className="text-red-500" size={16} />;
      case 'static': return <Minus className="text-amber-500" size={16} />;
      default: return <Activity className="text-gray-400" size={16} />;
    }
  };

  const handleMarkReviewed = (patientId: string) => {
    setReviewedPatients(prev => new Set(prev).add(patientId));
    toast.success('Patient marked as reviewed');
  };

  // ── Wound reassessment helpers ──
  const openWoundAssessment = (wound: any) => {
    if (!woundAssessmentData[wound.id]) {
      // Pre-populate with existing wound data
      setWoundAssessmentData(prev => ({
        ...prev,
        [wound.id]: {
          length: wound.length || 0,
          width: wound.width || 0,
          depth: wound.depth,
          painLevel: wound.painLevel ?? 5,
          tissueTypes: wound.tissueType || [],
          exudateAmount: wound.exudateAmount || 'light',
          exudateType: wound.exudateType || '',
          odor: wound.odor || false,
          healingProgress: wound.healingProgress || 'stable',
          periWoundCondition: wound.periWoundCondition || '',
          dressingType: wound.dressingType || '',
          dressingFrequency: wound.dressingFrequency || '',
          notes: '',
        },
      }));
    }
    setAssessingWoundId(wound.id);
  };

  const updateAssessmentField = (woundId: string, field: keyof WoundReassessmentForm, value: any) => {
    setWoundAssessmentData(prev => ({
      ...prev,
      [woundId]: { ...prev[woundId], [field]: value },
    }));
  };

  const toggleAssessmentTissue = (woundId: string, tissue: TissueType) => {
    setWoundAssessmentData(prev => {
      const current = prev[woundId]?.tissueTypes || [];
      const updated = current.includes(tissue)
        ? current.filter(t => t !== tissue)
        : [...current, tissue];
      return { ...prev, [woundId]: { ...prev[woundId], tissueTypes: updated } };
    });
  };

  const saveWoundAssessment = async (woundId: string) => {
    const data = woundAssessmentData[woundId];
    if (!data) return;

    setIsSavingAssessment(true);
    try {
      const area = data.length * data.width;
      await db.wounds.update(woundId, {
        length: data.length,
        width: data.width,
        depth: data.depth,
        area,
        painLevel: data.painLevel,
        tissueType: data.tissueTypes,
        exudateAmount: data.exudateAmount,
        exudateType: data.exudateType || undefined,
        odor: data.odor,
        healingProgress: data.healingProgress,
        periWoundCondition: data.periWoundCondition || undefined,
        dressingType: data.dressingType || undefined,
        dressingFrequency: data.dressingFrequency || undefined,
        updatedAt: new Date(),
      } as any);

      // Sync updated wound to Supabase
      syncRecord('wounds', { id: woundId } as any);

      toast.success('Wound reassessment saved');
      setAssessingWoundId(null);
    } catch (err) {
      console.error('Failed to save wound reassessment:', err);
      toast.error('Failed to save wound reassessment');
    } finally {
      setIsSavingAssessment(false);
    }
  };

  // The results handover for every admitted patient on the list, copied as text: staff paste it where they hand over.
  const [copyingHandover, setCopyingHandover] = useState(false);
  const copyResultsHandover = async () => {
    setCopyingHandover(true);
    try {
      const now = new Date();
      const entries: Array<{ heading: string; handover: NonNullable<Awaited<ReturnType<typeof loadResultsHandover>>> }> = [];
      for (const d of admittedPatients as any[]) {
        if (!d) continue;
        const h = await loadResultsHandover(d.patient.id, now);
        if (!h) continue;
        const where = [d.admission?.wardName, d.admission?.bedNumber ? `bed ${d.admission.bedNumber}` : ''].filter(Boolean).join(', ');
        entries.push({ heading: [patientFullName(d.patient).trim(), d.patient.hospitalNumber, where].filter(Boolean).join(' · '), handover: h });
      }
      if (!entries.length) { toast.error('No results to hand over could be read'); return; }
      await navigator.clipboard.writeText(resultsHandoverText(entries));
      toast.success(`Results handover copied for ${entries.length} patient${entries.length === 1 ? '' : 's'}: paste it where you hand over`);
    } catch (e) {
      console.error('Results handover not copied', e);
      toast.error('Could not copy the results handover');
    } finally {
      setCopyingHandover(false);
    }
  };

  const handleStartFullRound = async () => {
    if (reviewedPatients.size === 0) {
      toast.error('Review at least one patient before completing the round');
      return;
    }

    try {
      const roundId = uuidv4();
      const roundData = {
        id: roundId,
        hospitalId: selectedHospital !== 'all' ? selectedHospital : user?.hospitalId || '',
        wardName: 'All Wards',
        roundDate: format(new Date(), 'yyyy-MM-dd'),
        roundTime: format(new Date(), 'HH:mm'),
        roundType: 'morning' as const,
        status: 'completed' as const,
        leadDoctorId: user?.id || '',
        leadDoctorName: `${user?.firstName} ${user?.lastName}`,
        leadDoctorDesignation: 'consultant' as const,
        teamMemberIds: [],
        patients: Array.from(reviewedPatients).map(patientId => {
          const patientData = admittedPatients.find((p: any) => p?.patient?.id === patientId);
          return {
            patientId,
            notes: roundNotes[patientId] || '',
            woundStatus: patientData?.activeWounds?.length ? 'Active wounds reviewed' : 'No active wounds',
          };
        }),
        notes: `Ward round completed. ${reviewedPatients.size} patients reviewed with wound care assessment.`,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      await db.wardRounds.put(roundData as any);
      await syncRecord('wardRounds', roundData as any);

      toast.success(`Ward round completed: ${reviewedPatients.size} patients reviewed`);
      setReviewedPatients(new Set());
      setRoundNotes({});
      setPickedTests({});
    } catch (err) {
      console.error('Failed to save ward round:', err);
      toast.error('Failed to save ward round');
    }
  };

  const totalAdmitted = admittedPatients.length;
  const withWounds = admittedPatients.filter((p: any) => p?.hasWoundCareNeeds).length;
  const reviewed = reviewedPatients.size;

  return (
    <div className="space-y-4">
      <FormularyDatalist />
      {/* Stats Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-100 rounded-lg"><Bed size={20} className="text-blue-600" /></div>
            <div>
              <p className="text-2xl font-bold">{totalAdmitted}</p>
              <p className="text-xs text-gray-500">Admitted Patients</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-rose-100 rounded-lg"><CircleDot size={20} className="text-rose-600" /></div>
            <div>
              <p className="text-2xl font-bold">{withWounds}</p>
              <p className="text-xs text-gray-500">With Active Wounds</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-green-100 rounded-lg"><CheckCircle size={20} className="text-green-600" /></div>
            <div>
              <p className="text-2xl font-bold">{reviewed}</p>
              <p className="text-xs text-gray-500">Reviewed</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-100 rounded-lg"><Clock size={20} className="text-amber-600" /></div>
            <div>
              <p className="text-2xl font-bold">{totalAdmitted - reviewed}</p>
              <p className="text-xs text-gray-500">Pending Review</p>
            </div>
          </div>
        </div>
      </div>

      {/* Complete Round Button */}
      {reviewed > 0 && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="bg-gradient-to-r from-green-50 to-emerald-50 border border-green-200 rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="font-semibold text-green-800">Ward Round Progress</p>
            <p className="text-sm text-green-600">{reviewed} of {totalAdmitted} patients reviewed</p>
          </div>
          <button onClick={handleStartFullRound} className="btn btn-success">
            <CheckCircle size={18} />
            Complete Ward Round
          </button>
        </motion.div>
      )}

      {/* Results handover: every admitted patient's results, warnings and repeat tests, copied as text (nothing is sent). */}
      {admittedPatients.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3">
          <p className="text-sm text-sky-900">Results handover: latest results, warnings and repeat tests for every admitted patient.
            {!RESULTS_HANDOVER_WORDING_CONFIRMED && <span className="ml-1.5 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">Draft wording</span>}</p>
          <button type="button" onClick={copyResultsHandover} disabled={copyingHandover} data-testid="copy-results-handover"
            className="text-sm px-3 py-1.5 rounded-lg border border-sky-300 bg-white text-sky-800 disabled:opacity-50">
            {copyingHandover ? 'Preparing…' : 'Copy results handover'}
          </button>
        </div>
      )}

      {/* Patient List */}
      <div className="space-y-3">
        {admittedPatients.length === 0 ? (
          <div className="card p-12 text-center">
            <Bed className="w-12 h-12 text-gray-300 mx-auto mb-3" />
            <p className="text-gray-500 font-medium">No admitted patients found</p>
            <p className="text-sm text-gray-400 mt-1">Admit patients to start ward rounds</p>
          </div>
        ) : (
          admittedPatients.map((data: any) => {
            if (!data) return null;
            const { patient, admission, activeWounds, latestVitals, daysAdmitted, hasWoundCareNeeds, priority } = data;
            const isExpanded = expandedPatientId === patient.id;
            const isReviewed = reviewedPatients.has(patient.id);

            return (
              <motion.div key={patient.id}
                initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                className={`bg-white rounded-xl shadow-sm border ${
                  isReviewed ? 'border-green-300 bg-green-50/30' :
                  priority === 'high' ? 'border-red-200' :
                  priority === 'medium' ? 'border-amber-200' : 'border-gray-100'
                } overflow-hidden`}
              >
                {/* Patient Header */}
                <div
                  className="p-4 cursor-pointer hover:bg-gray-50/50 transition-colors"
                  onClick={() => setExpandedPatientId(isExpanded ? null : patient.id)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-full ${
                        priority === 'high' ? 'bg-red-100' :
                        priority === 'medium' ? 'bg-amber-100' : 'bg-gray-100'
                      }`}>
                        <User size={20} className={
                          priority === 'high' ? 'text-red-600' :
                          priority === 'medium' ? 'text-amber-600' : 'text-gray-600'
                        } />
                      </div>
                      <div>
                        <h3 className="font-semibold text-gray-900">
                          {patientFullName(patient)}
                          {isReviewed && <CheckCircle className="inline ml-2 text-green-500" size={16} />}
                        </h3>
                        <p className="text-sm text-gray-500">
                          {patient.hospitalNumber} • Ward: {admission.wardName} • Bed: {admission.bedNumber}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <TrendAlertChip alerts={trendByPatient.get(patient.id) ?? []} />
                      <PendingRepeatChips pending={roundRepeats.filter(p => p.patientId === patient.id)} />
                      <AbxWardChips items={roundAbx.filter(i => i.patientId === patient.id)} />
                      {hasWoundCareNeeds && (
                        <span className="badge badge-danger text-xs">
                          <CircleDot size={12} /> {activeWounds.length} wound{activeWounds.length > 1 ? 's' : ''}
                        </span>
                      )}
                      <span className="text-xs text-gray-500">{daysAdmitted}d admitted</span>
                      {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </div>
                  </div>

                  {/* Quick Info Row */}
                  <div className="flex flex-wrap gap-4 mt-2 text-xs text-gray-500">
                    <span><Calendar size={12} className="inline mr-1" />
                      Admitted: {format(new Date(admission.admissionDate), 'dd MMM yyyy')}</span>
                    <span><Stethoscope size={12} className="inline mr-1" />
                      {admission.admissionDiagnosis}</span>
                    {latestVitals && (
                      <span><Activity size={12} className="inline mr-1" />
                        BP: {latestVitals.bloodPressureSystolic}/{latestVitals.bloodPressureDiastolic},
                        Temp: {latestVitals.temperature}°C,
                        SpO2: {latestVitals.oxygenSaturation}%
                      </span>
                    )}
                  </div>
                </div>

                {/* Expanded Details */}
                <AnimatePresence>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="px-4 pb-4 border-t border-gray-100">
                        {/* Results to hand over: abnormal results, warnings, repeat tests. */}
                        <ResultsHandoverBlock patientId={patient.id} className="mt-4" />
                        {/* Wound Assessments */}
                        {activeWounds.length > 0 && (
                          <div className="mt-4">
                            <h4 className="font-semibold text-gray-900 mb-2 flex items-center gap-2">
                              <CircleDot size={16} className="text-rose-500" />
                              Active Wounds ({activeWounds.length})
                            </h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {activeWounds.map((wound: any) => {
                                const isAssessing = assessingWoundId === wound.id;
                                const formData = woundAssessmentData[wound.id];

                                return (
                                <div key={wound.id} className={`bg-gray-50 rounded-lg p-3 border ${isAssessing ? 'border-sky-400 ring-1 ring-sky-200' : 'border-gray-200'}`}>
                                  <div className="flex items-center justify-between mb-2">
                                    <span className="font-medium text-sm">{wound.location}</span>
                                    <div className="flex items-center gap-2">
                                      <span className="flex items-center gap-1 text-xs">
                                        {getProgressIcon(wound.healingProgress)}
                                        {wound.healingProgress || 'Unknown'}
                                      </span>
                                      {!isAssessing ? (
                                        <button
                                          onClick={() => openWoundAssessment(wound)}
                                          className="p-1 text-sky-600 hover:bg-sky-50 rounded"
                                          title="Reassess Wound"
                                        >
                                          <Edit3 size={14} />
                                        </button>
                                      ) : (
                                        <button
                                          onClick={() => setAssessingWoundId(null)}
                                          className="p-1 text-gray-500 hover:bg-gray-200 rounded"
                                          title="Cancel"
                                        >
                                          <X size={14} />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-3 gap-2 text-xs">
                                    <div className="text-center p-2 bg-white rounded">
                                      <p className="font-bold">{wound.length}×{wound.width}</p>
                                      <p className="text-gray-500">L×W (cm)</p>
                                    </div>
                                    <div className="text-center p-2 bg-white rounded">
                                      <p className="font-bold">{wound.area ? Number(wound.area).toFixed(1) : (wound.length * wound.width).toFixed(1)}</p>
                                      <p className="text-gray-500">Area (cm²)</p>
                                    </div>
                                    <div className="text-center p-2 bg-white rounded">
                                      <p className="font-bold">{wound.painLevel}/10</p>
                                      <p className="text-gray-500">Pain</p>
                                    </div>
                                  </div>
                                  <div className="mt-2 flex flex-wrap gap-1">
                                    {wound.tissueType?.map((t: string) => (
                                      <span key={t} className="text-xs px-2 py-0.5 bg-gray-200 rounded-full">{t}</span>
                                    ))}
                                  </div>
                                  <p className="text-xs text-gray-500 mt-1">
                                    <Ruler size={10} className="inline mr-1" />
                                    Exudate: {wound.exudateAmount} • Odor: {wound.odor ? 'Yes' : 'No'}
                                  </p>
                                  <p className="text-xs text-gray-400 mt-1">
                                    Assessed: {format(new Date(wound.createdAt), 'dd MMM yyyy')} 
                                    ({differenceInDays(new Date(), new Date(wound.createdAt))} days ago)
                                  </p>

                                  {/* Inline Reassessment Form */}
                                  <AnimatePresence>
                                    {isAssessing && formData && (
                                      <motion.div
                                        initial={{ height: 0, opacity: 0 }}
                                        animate={{ height: 'auto', opacity: 1 }}
                                        exit={{ height: 0, opacity: 0 }}
                                        transition={{ duration: 0.2 }}
                                        className="overflow-hidden"
                                      >
                                        <div className="mt-3 pt-3 border-t border-sky-200 space-y-3">
                                          <p className="text-xs font-semibold text-sky-700 flex items-center gap-1">
                                            <Edit3 size={12} /> Wound Reassessment
                                          </p>

                                          {/* Dimensions */}
                                          <div className="grid grid-cols-3 gap-2">
                                            <div>
                                              <label className="text-xs text-gray-600">Length (cm)</label>
                                              <input type="number" step="0.1" min="0"
                                                value={formData.length}
                                                onChange={e => updateAssessmentField(wound.id, 'length', parseFloat(e.target.value) || 0)}
                                                className="w-full px-2 py-1.5 text-xs border rounded-md focus:ring-1 focus:ring-sky-400"
                                              />
                                            </div>
                                            <div>
                                              <label className="text-xs text-gray-600">Width (cm)</label>
                                              <input type="number" step="0.1" min="0"
                                                value={formData.width}
                                                onChange={e => updateAssessmentField(wound.id, 'width', parseFloat(e.target.value) || 0)}
                                                className="w-full px-2 py-1.5 text-xs border rounded-md focus:ring-1 focus:ring-sky-400"
                                              />
                                            </div>
                                            <div>
                                              <label className="text-xs text-gray-600">Depth (cm)</label>
                                              <input type="number" step="0.1" min="0"
                                                value={formData.depth ?? ''}
                                                onChange={e => updateAssessmentField(wound.id, 'depth', e.target.value ? parseFloat(e.target.value) : undefined)}
                                                className="w-full px-2 py-1.5 text-xs border rounded-md focus:ring-1 focus:ring-sky-400"
                                              />
                                            </div>
                                          </div>

                                          {/* Pain Level */}
                                          <div>
                                            <label className="text-xs text-gray-600">Pain Level: <span className="font-bold">{formData.painLevel}/10</span></label>
                                            <input type="range" min="0" max="10"
                                              value={formData.painLevel}
                                              onChange={e => updateAssessmentField(wound.id, 'painLevel', parseInt(e.target.value))}
                                              className="w-full h-2 accent-sky-500"
                                            />
                                          </div>

                                          {/* Tissue Types */}
                                          <div>
                                            <label className="text-xs text-gray-600 mb-1 block">Tissue Types</label>
                                            <div className="flex flex-wrap gap-1">
                                              {TISSUE_OPTIONS.map(opt => {
                                                const selected = formData.tissueTypes.includes(opt.value);
                                                return (
                                                  <button key={opt.value} type="button"
                                                    onClick={() => toggleAssessmentTissue(wound.id, opt.value)}
                                                    className={`text-xs px-2 py-1 rounded-full border transition-colors ${selected ? opt.color + ' font-semibold' : 'bg-white text-gray-500 border-gray-300'}`}
                                                  >
                                                    {opt.label}
                                                  </button>
                                                );
                                              })}
                                            </div>
                                          </div>

                                          {/* Exudate & Odor */}
                                          <div className="grid grid-cols-2 gap-2">
                                            <div>
                                              <label className="text-xs text-gray-600">Exudate Amount</label>
                                              <select
                                                value={formData.exudateAmount}
                                                onChange={e => updateAssessmentField(wound.id, 'exudateAmount', e.target.value)}
                                                className="w-full px-2 py-1.5 text-xs border rounded-md focus:ring-1 focus:ring-sky-400"
                                              >
                                                {EXUDATE_OPTIONS.map(opt => (
                                                  <option key={opt} value={opt}>{opt.charAt(0).toUpperCase() + opt.slice(1)}</option>
                                                ))}
                                              </select>
                                            </div>
                                            <div className="flex items-end gap-2">
                                              <label className="text-xs text-gray-600 flex items-center gap-1">
                                                <input type="checkbox" checked={formData.odor}
                                                  onChange={e => updateAssessmentField(wound.id, 'odor', e.target.checked)}
                                                  className="rounded text-sky-600"
                                                />
                                                Odor Present
                                              </label>
                                            </div>
                                          </div>

                                          {/* Healing Progress */}
                                          <div>
                                            <label className="text-xs text-gray-600 mb-1 block">Healing Progress</label>
                                            <div className="flex gap-2">
                                              {HEALING_OPTIONS.map(opt => (
                                                <button key={opt} type="button"
                                                  onClick={() => updateAssessmentField(wound.id, 'healingProgress', opt)}
                                                  className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${
                                                    formData.healingProgress === opt
                                                      ? opt === 'improving' ? 'bg-green-100 border-green-400 text-green-700 font-semibold'
                                                        : opt === 'deteriorating' ? 'bg-red-100 border-red-400 text-red-700 font-semibold'
                                                        : 'bg-amber-100 border-amber-400 text-amber-700 font-semibold'
                                                      : 'bg-white border-gray-300 text-gray-500'
                                                  }`}
                                                >
                                                  {opt.charAt(0).toUpperCase() + opt.slice(1)}
                                                </button>
                                              ))}
                                            </div>
                                          </div>

                                          {/* Dressing */}
                                          <div className="grid grid-cols-2 gap-2">
                                            <div>
                                              <label className="text-xs text-gray-600">Dressing Type</label>
                                              <input type="text"
                                                value={formData.dressingType}
                                                onChange={e => updateAssessmentField(wound.id, 'dressingType', e.target.value)}
                                                list={FORMULARY_DATALIST_ID}
                                                placeholder="e.g. Hera wound gel + Coban"
                                                className="w-full px-2 py-1.5 text-xs border rounded-md focus:ring-1 focus:ring-sky-400"
                                              />
                                            </div>
                                            <div>
                                              <label className="text-xs text-gray-600">Dressing Frequency</label>
                                              <input type="text"
                                                value={formData.dressingFrequency}
                                                onChange={e => updateAssessmentField(wound.id, 'dressingFrequency', e.target.value)}
                                                placeholder="e.g. Daily, BD"
                                                className="w-full px-2 py-1.5 text-xs border rounded-md focus:ring-1 focus:ring-sky-400"
                                              />
                                            </div>
                                          </div>

                                          {/* Notes */}
                                          <div>
                                            <label className="text-xs text-gray-600">Reassessment Notes</label>
                                            <textarea rows={2}
                                              value={formData.notes}
                                              onChange={e => updateAssessmentField(wound.id, 'notes', e.target.value)}
                                              placeholder="Clinical observations, plan of care..."
                                              className="w-full px-2 py-1.5 text-xs border rounded-md focus:ring-1 focus:ring-sky-400"
                                            />
                                          </div>

                                          {/* Save / Cancel */}
                                          <div className="flex justify-end gap-2">
                                            <button
                                              onClick={() => setAssessingWoundId(null)}
                                              className="px-3 py-1.5 text-xs text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors"
                                            >
                                              <X size={12} className="inline mr-1" />Cancel
                                            </button>
                                            <button
                                              onClick={() => saveWoundAssessment(wound.id)}
                                              disabled={isSavingAssessment}
                                              className="px-3 py-1.5 text-xs text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-lg transition-colors"
                                            >
                                              <Save size={12} className="inline mr-1" />{isSavingAssessment ? 'Saving...' : 'Save Reassessment'}
                                            </button>
                                          </div>
                                        </div>
                                      </motion.div>
                                    )}
                                  </AnimatePresence>
                                </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Round Notes */}
                        <div className="mt-4">
                          <label className="block text-sm font-semibold text-gray-700 mb-1">
                            <Clipboard size={14} className="inline mr-1" />
                            Ward Round Notes
                          </label>
                          <textarea
                            value={roundNotes[patient.id] || ''}
                            onChange={(e) => setRoundNotes(prev => ({ ...prev, [patient.id]: e.target.value }))}
                            placeholder="Enter notes for this patient's review..."
                            rows={3}
                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-sm"
                          />
                        </div>

                        {/* Request tests (catalogue picker; one request and the request PDF) */}
                        <div className="mt-4 space-y-3" data-testid={`wr-tests-${patient.id}`}>
                          <TestPicker value={pickedTests[patient.id] ?? []}
                            onChange={codes => setPickedTests(prev => ({ ...prev, [patient.id]: codes }))} />
                          <RequestedTestsPanel patientId={patient.id} patient={patient} answers={pickerAnswers(pickedTests[patient.id] ?? [])}
                            sourceKey={roundSourceKey(patient.id)} sourceLabel="ward round"
                            context="Requested during: Ward round" hospitalId={admission?.hospitalId}
                            ensureSaved={async () => ({ sourceKey: roundSourceKey(patient.id) })} />
                        </div>

                        {/* Action Buttons */}
                        <div className="flex flex-wrap gap-2 mt-3">
                          {!isReviewed ? (
                            <button
                              onClick={() => handleMarkReviewed(patient.id)}
                              className="btn btn-sm btn-primary"
                            >
                              <CheckCircle size={14} />
                              Mark as Reviewed
                            </button>
                          ) : (
                            <span className="flex items-center gap-1 text-sm text-green-600 font-medium">
                              <CheckCircle size={14} /> Reviewed
                            </span>
                          )}
                          <button
                            onClick={() =>
                              setScannerTarget({
                                patientId: patient.id,
                                patientName: patientFullName(patient).trim(),
                                hospitalId: admission?.hospitalId || selectedHospital || undefined,
                                admissionId: admission?.id,
                              })
                            }
                            className="btn btn-sm btn-secondary"
                          >
                            <ScanLine size={14} />
                            Scan document
                          </button>
                          <button
                            onClick={() =>
                              setAiTarget({
                                patientId: patient.id,
                                patientName: patientFullName(patient).trim(),
                              })
                            }
                            className="btn btn-sm btn-secondary"
                          >
                            <Sparkles size={14} />
                            Clinical assistant
                          </button>
                        </div>

                        {/* Attached scanned documents */}
                        <ScannedDocumentsPanel patientId={patient.id} compact className="mt-3" />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })
        )}
      </div>

      {scannerTarget && (
        <DocumentScanner
          patientId={scannerTarget.patientId}
          patientName={scannerTarget.patientName}
          hospitalId={scannerTarget.hospitalId}
          admissionId={scannerTarget.admissionId}
          onClose={() => setScannerTarget(null)}
        />
      )}

      {aiTarget && (
        <AIClinicalAssistant
          patientId={aiTarget.patientId}
          patientName={aiTarget.patientName}
          onClose={() => setAiTarget(null)}
        />
      )}
    </div>
  );
}
