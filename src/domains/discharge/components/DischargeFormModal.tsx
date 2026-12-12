// Discharge Form Modal Component
// Comprehensive form for creating discharge summaries

import { useState, useMemo, useEffect, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { motion } from 'framer-motion';
import {
  X,
  Save,
  FileText,
  Pill,
  Calendar,
  AlertTriangle,
  Plus,
  Trash2,
  ChevronRight,
  ChevronLeft,
  CheckCircle,
  Activity,
  Stethoscope,
  ClipboardList,
  Download,
  Receipt,
} from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { generateDischargeBillSummary } from '../../../services/staffEarningsService';
import { useAuth } from '../../../contexts/AuthContext';
import { VoiceDictation } from '../../../components/common';
import ScanToText from '../../../components/common/ScanToText';
import { appendScanText } from '../../scan-queue/records';
import MultiCheckSelect from '../../../components/common/MultiCheckSelect';
import { parseLegacy } from '../../../components/common/multiCheckSelectLogic';
import { COMORBIDITY_GROUPS, COMORBIDITY_OPTIONS } from '../../../data/conditionLists';
import type { Admission, Patient, DischargeSummary, DischargeMedication, FollowUpAppointment } from '../../../types';
import { generateDischargeSummaryPDF } from '../../../utils/dischargePdfGenerator';
import { bookOnDischarge } from '../../surgery/journey/followUpBooking';
import {
  surgeriesForAdmission,
  buildDischargeProcedures,
  procedureLinesFor,
  procedureFromSurgery,
} from '../services/dischargeProcedures';
import { Sheet } from '../../../components/motion';
import { patientFullName } from '../../../utils/patientName';
import { usePrescribingSafety } from '../../medications/safety/usePrescribingSafety';
import PrescribingSafetyGate from '../../medications/safety/components/PrescribingSafetyGate';
import { DrugSafetyChip } from '../../medications/safety/components/DrugSafetyBadges';
import { loadMedContext } from '../../mdt/service';
import { takeHomeFromCurrent } from '../utils/takeHome';
import { clearDischargeDraft, loadDischargeDraft, saveDischargeDraft } from '../utils/dischargeDraft';
import { admissionInvestigations, defaultPickedIds, investigationsBlock, toStoredInvestigations, withInvestigations } from '../utils/dischargeInvestigations';
import DischargeInvestigationsPicker from './DischargeInvestigationsPicker';

const medicationSchema = z.object({
  name: z.string().min(1, 'Medication name required'),
  dose: z.string().min(1, 'Dose required'),
  route: z.string().min(1, 'Route required'),
  frequency: z.string().min(1, 'Frequency required'),
  duration: z.string().min(1, 'Duration required'),
  purpose: z.string().min(1, 'Purpose required'),
  isNew: z.boolean(),
  specialInstructions: z.string().optional(),
});

const followUpSchema = z.object({
  type: z.string().min(1, 'Type required'),
  department: z.string().min(1, 'Department required'),
  scheduledDate: z.string().min(1, 'Date required'),
  doctor: z.string().optional(),
  instructions: z.string().optional(),
});

const dischargeFormSchema = z.object({
  // Diagnosis
  admittingDiagnosis: z.string().min(1, 'Admitting diagnosis required'),
  finalDiagnosis: z.string().min(1, 'Final diagnosis required'),
  comorbidities: z.string().optional(),
  
  // Hospital Course
  hospitalCourse: z.string().min(10, 'Please provide detailed hospital course'),
  proceduresPerformed: z.string().optional(),
  consultations: z.string().optional(),
  // Investigations picked for the summary (ids of this admission's results) and free text.
  investigationIds: z.array(z.string()).optional(),
  investigationsNote: z.string().optional(),
  
  // Condition at Discharge
  conditionAtDischarge: z.enum(['improved', 'stable', 'unchanged', 'deteriorated']),
  dischargeDisposition: z.enum(['home', 'facility', 'hospice', 'transfer', 'against-advice', 'deceased']),
  
  // Medications
  dischargeMedications: z.array(medicationSchema),
  medicationsDiscontinued: z.string().optional(),
  
  // Instructions
  dietaryInstructions: z.string().min(1, 'Dietary instructions required'),
  activityRestrictions: z.string().min(1, 'Activity instructions required'),
  woundCareInstructions: z.string().optional(),
  warningSignsToWatch: z.string().min(1, 'Warning signs required'),
  
  // Follow-up
  followUpAppointments: z.array(followUpSchema),
  pendingTests: z.string().optional(),
  pendingReferrals: z.string().optional(),
  
  // Contact
  emergencyContact: z.string().min(1, 'Emergency contact required'),
  clinicContact: z.string().min(1, 'Clinic contact required'),
});

type DischargeFormData = z.infer<typeof dischargeFormSchema>;

interface Props {
  admission: Admission;
  patient?: Patient;
  onClose: () => void;
  onComplete: () => void;
  /** Open at this step (3 medications, 4 instructions, 5 follow-up). */
  initialStep?: number;
}

const steps = [
  { id: 1, title: 'Diagnosis', icon: Stethoscope },
  { id: 2, title: 'Hospital Course', icon: Activity },
  { id: 3, title: 'Medications', icon: Pill },
  { id: 4, title: 'Instructions', icon: ClipboardList },
  { id: 5, title: 'Follow-up', icon: Calendar },
  { id: 6, title: 'Review', icon: CheckCircle },
];

const routes = ['Oral', 'IV', 'IM', 'SC', 'Topical', 'Inhaled', 'Rectal', 'Sublingual'];
/** The list plus the line's own value when it came from the record in other words. */
const withCurrent = (list: string[], value?: string) => (value && !list.includes(value) ? [value, ...list] : list);
const frequencies = ['Once daily', 'Twice daily', 'Three times daily', 'Four times daily', 'Every 6 hours', 'Every 8 hours', 'Every 12 hours', 'As needed', 'At bedtime'];

export default function DischargeFormModal({ admission, patient, onClose, onComplete, initialStep }: Props) {
  const { user } = useAuth();
  const [currentStep, setCurrentStep] = useState(() => Math.min(Math.max(initialStep ?? 1, 1), 6));
  const [loadingCurrentMeds, setLoadingCurrentMeds] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showBillSummary, setShowBillSummary] = useState(false);
  const [billSummary, setBillSummary] = useState<{
    totalBilled: number;
    totalPaid: number;
    outstanding: number;
    summary: {
      encounters: number;
      surgeries: number;
      nursingCare: number;
      laboratory: number;
      medications: number;
      other: number;
    };
  } | null>(null);

  const users = useLiveQuery(() => db.users.toArray(), []);
  
  const doctors = useMemo(() => {
    return users?.filter(u => ['surgeon', 'anaesthetist'].includes(u.role)) || [];
  }, [users]);

  // The operations actually recorded for this admission: the source of each
  // procedure's date, surgeon and outcome on the summary.
  const patientSurgeries = useLiveQuery(
    () => db.surgeries.where('patientId').equals(admission.patientId).toArray(),
    [admission.patientId],
  );
  const admissionSurgeries = useMemo(
    () => surgeriesForAdmission(patientSurgeries || [], admission),
    [patientSurgeries, admission],
  );

  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<DischargeFormData>({
    resolver: zodResolver(dischargeFormSchema),
    // A draft kept on this device (per admission) comes back when the form is reopened.
    defaultValues: loadDischargeDraft<DischargeFormData>(admission.id, {
      admittingDiagnosis: admission.admissionDiagnosis,
      finalDiagnosis: admission.admissionDiagnosis,
      comorbidities: admission.comorbidities?.join(', ') || '',
      conditionAtDischarge: 'improved',
      dischargeDisposition: 'home',
      dischargeMedications: [],
      followUpAppointments: [],
      // investigationIds left undefined: the abnormal results are ticked once the list loads.
      investigationsNote: '',
      dietaryInstructions: 'Regular diet as tolerated',
      activityRestrictions: 'Light activities for 2 weeks. Avoid strenuous activities.',
      warningSignsToWatch: 'Fever, severe pain, bleeding, wound discharge, difficulty breathing',
      emergencyContact: '112 (Emergency)',
      clinicContact: '',
    }),
  });

  const {
    fields: medicationFields,
    append: appendMedication,
    remove: removeMedication,
  } = useFieldArray({
    control,
    name: 'dischargeMedications',
  });

  const {
    fields: followUpFields,
    append: appendFollowUp,
    remove: removeFollowUp,
  } = useFieldArray({
    control,
    name: 'followUpAppointments',
  });

  const formValues = watch();
  const draftJson = JSON.stringify(formValues);
  useEffect(() => {
    const t = setTimeout(() => saveDischargeDraft(admission.id, JSON.parse(draftJson)), 400);
    return () => clearTimeout(t);
  }, [admission.id, draftJson]);

  // Take-home medicines from what the patient is on now; the doctor sets each duration.
  const addCurrentMedicines = async () => {
    setLoadingCurrentMeds(true);
    try {
      const ctx = await loadMedContext(admission.patientId);
      const onForm = (formValues.dischargeMedications ?? []).map(m => m?.name || '');
      const lines = takeHomeFromCurrent(ctx.current, onForm);
      if (lines.length === 0) {
        toast(ctx.current.length ? 'All current medicines are already on the list' : 'No current medicines found in the record');
        return;
      }
      lines.forEach(l => appendMedication(l));
      toast.success(`${lines.length} current medicine${lines.length === 1 ? '' : 's'} added — set the take-home duration for each`);
    } catch {
      toast.error('Could not read the current medicines');
    } finally {
      setLoadingCurrentMeds(false);
    }
  };
  // Discharge medicines through the prescribing safety check (G6PD, sulphonamide allergy, peptic ulcer…).
  const dischargeMeds = (formValues.dischargeMedications ?? []).map((m, i) => ({ key: medicationFields[i]?.id ?? String(i), name: m?.name || '', route: m?.route }));
  const rxSafety = usePrescribingSafety(admission.patientId, dischargeMeds);
  const rxScreenByKey = new Map(rxSafety.result.meds.map(m => [m.key, m]));

  // Watch values for VoiceDictation
  const hospitalCourse = watch('hospitalCourse') || '';
  const proceduresPerformed = watch('proceduresPerformed') || '';
  const dietaryInstructions = watch('dietaryInstructions') || '';
  const activityRestrictions = watch('activityRestrictions') || '';
  const woundCareInstructions = watch('woundCareInstructions') || '';
  const warningSignsToWatch = watch('warningSignsToWatch') || '';

  // Pre-fill the procedures box once from the surgery records, unless the
  // clinician has already typed something.
  const proceduresPrefilled = useRef(false);
  useEffect(() => {
    if (proceduresPrefilled.current || patientSurgeries === undefined) return;
    proceduresPrefilled.current = true;
    if (!proceduresPerformed.trim() && admissionSurgeries.length > 0) {
      setValue('proceduresPerformed', procedureLinesFor(admissionSurgeries));
    }
  }, [patientSurgeries, admissionSurgeries, proceduresPerformed, setValue]);

  // This admission's results (admission date → now), Results tab and Laboratory page.
  const admissionResults = useLiveQuery(async () => {
    const [investigations, labRequests] = await Promise.all([
      db.investigations.where('patientId').equals(admission.patientId).toArray(),
      db.labRequests.where('patientId').equals(admission.patientId).toArray(),
    ]);
    return admissionInvestigations(investigations, labRequests, { from: admission.admissionDate, sex: patient?.gender });
  }, [admission.patientId, admission.admissionDate, patient?.gender]);
  const watchedInvestigationIds = watch('investigationIds');
  const pickedInvestigationIds = watchedInvestigationIds ?? [];
  // Owner, 7 Dec 2026: the abnormal results are ticked when the list first loads
  // (the clinician can untick them); normal ones stay unticked. Undefined means
  // "not chosen yet": a draft that already holds a choice is left as it is.
  const investigationsPreTicked = useRef(false);
  useEffect(() => {
    if (investigationsPreTicked.current || admissionResults === undefined) return;
    investigationsPreTicked.current = true;
    if (watchedInvestigationIds === undefined) setValue('investigationIds', defaultPickedIds(admissionResults));
  }, [admissionResults, watchedInvestigationIds, setValue]);
  type InvestigationFields = Pick<DischargeFormData, 'hospitalCourse' | 'investigationIds' | 'investigationsNote'>;
  const pickedInvestigations = (d: InvestigationFields) => {
    const ids = new Set(d.investigationIds ?? []);
    return (admissionResults ?? []).filter(i => ids.has(i.id));
  };
  /** The hospital course as saved: the typed course plus the picked investigations block (older readers show it). */
  const courseWithInvestigations = (d: InvestigationFields) =>
    withInvestigations(d.hospitalCourse || '', investigationsBlock(pickedInvestigations(d), d.investigationsNote));
  /** The same investigations, structured, for their own columns. */
  const structuredInvestigations = (d: InvestigationFields) => ({
    investigations: toStoredInvestigations(pickedInvestigations(d)),
    investigationsNote: (d.investigationsNote || '').trim(),
  });

  const nextStep = () => setCurrentStep(prev => Math.min(prev + 1, 6));
  const prevStep = () => setCurrentStep(prev => Math.max(prev - 1, 1));

  const onSubmit = async (data: DischargeFormData) => {
    if (!user) return;
    if (data.dischargeMedications.some(m => m.name.trim()) && !rxSafety.ready) {
      toast.error(rxSafety.problems[0] || 'Complete the prescribing safety check for the discharge medicines first');
      setCurrentStep(3);
      return;
    }
    setIsSubmitting(true);

    try {
      const summaryId = uuidv4();
      
      // Create follow-up appointments with IDs
      const followUpAppointments: FollowUpAppointment[] = data.followUpAppointments.map(f => ({
        id: uuidv4(),
        type: f.type,
        department: f.department,
        scheduledDate: new Date(f.scheduledDate),
        doctor: f.doctor,
        instructions: f.instructions,
        status: 'scheduled' as const,
        reminderSent: false,
      }));

      // Create discharge medications
      // A contraindication prescribed through: the reason goes with the line (shown on the summary).
      const dischargeMedications: DischargeMedication[] = data.dischargeMedications.map((m, i) => {
        const despite = rxSafety.overridesFor(medicationFields[i]?.id ?? String(i)).map(o => `Prescribed despite: ${o.message} Reason: "${o.reason}" (${o.byName || 'prescriber'})`);
        return {
          ...m,
          specialInstructions: [m.specialInstructions, ...despite].filter(Boolean).join(' ') || undefined,
        };
      });

      // Create discharge summary
      const summary: DischargeSummary = {
        id: summaryId,
        patientId: admission.patientId,
        encounterId: admission.encounterId || '',
        admissionDate: new Date(admission.admissionDate),
        dischargeDate: new Date(),
        
        admittingDiagnosis: data.admittingDiagnosis,
        finalDiagnosis: data.finalDiagnosis.split(',').map(d => d.trim()),
        // parseLegacy keeps list labels that contain a comma whole.
        comorbidities: parseLegacy(data.comorbidities, COMORBIDITY_OPTIONS),

        // The picked investigations are saved structured (their own columns) and
        // also in the hospital course under their own heading, for older readers.
        hospitalCourse: courseWithInvestigations(data),
        ...structuredInvestigations(data),
        // Date, surgeon and outcome come from the matching surgery record;
        // a line with no record keeps only its name (nothing is invented).
        proceduresPerformed: buildDischargeProcedures(data.proceduresPerformed, admissionSurgeries, users || []),
        consultations: data.consultations ? data.consultations.split(',').map(c => c.trim()) : [],
        
        conditionAtDischarge: data.conditionAtDischarge,
        dischargeDisposition: data.dischargeDisposition,
        
        dischargeMedications,
        medicationsDiscontinued: data.medicationsDiscontinued 
          ? data.medicationsDiscontinued.split(',').map(m => m.trim()) 
          : [],
        
        dietaryInstructions: data.dietaryInstructions,
        activityRestrictions: data.activityRestrictions,
        woundCareInstructions: data.woundCareInstructions,
        warningSignsToWatch: data.warningSignsToWatch.split(',').map(w => w.trim()),
        
        followUpAppointments,
        pendingTests: data.pendingTests ? data.pendingTests.split(',').map(t => t.trim()) : [],
        pendingReferrals: data.pendingReferrals ? data.pendingReferrals.split(',').map(r => r.trim()) : [],
        
        emergencyContact: data.emergencyContact,
        clinicContact: data.clinicContact,
        
        preparedBy: user.id,
        preparedByName: `${user.firstName} ${user.lastName}`,
        attendingPhysician: admission.primaryDoctor,
        attendingPhysicianName: (() => { const doc = doctors.find(d => d.id === admission.primaryDoctor); return doc ? `${doc.firstName} ${doc.lastName}` : ''; })(),
        
        followUpTracking: [],
        
        status: 'completed',
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      // Save discharge summary
      await db.dischargeSummaries.add(summary);
      clearDischargeDraft(admission.id);
      syncRecord('dischargeSummaries', summary as unknown as Record<string, unknown>);

      // Update admission status
      await db.admissions.update(admission.id, {
        status: 'discharged',
        dischargeDate: new Date(),
        dischargeTime: format(new Date(), 'HH:mm'),
        dischargedBy: user.id,
        dischargeType: data.dischargeDisposition === 'against-advice' ? 'against_advice' : 'routine',
        dischargeSummaryId: summaryId,
        updatedAt: new Date(),
      });
      const updatedAdmission = await db.admissions.get(admission.id);
      if (updatedAdmission) syncRecord('admissions', updatedAdmission as unknown as Record<string, unknown>);

      // The operations of this admission are discharged too: their "after
      // discharge" follow-up visits are booked now that the date is known.
      try {
        const n = await bookOnDischarge(admission.patientId, new Date(), user, {
          surgeryIds: admissionSurgeries.filter(s => s.status === 'completed').map(s => s.id),
        });
        if (n) toast.success(`${n} after-discharge follow-up visit(s) booked`);
      } catch (e) {
        console.error('Follow-up booking on discharge failed:', e);
      }

      // Generate automatic discharge bill summary
      try {
        const billData = await generateDischargeBillSummary(admission.patientId, admission.id);
        setBillSummary({
          totalBilled: billData.totalBilled,
          totalPaid: billData.totalPaid,
          outstanding: billData.outstanding,
          summary: billData.summary,
        });
        setShowBillSummary(true);
        toast.success('Discharge completed! Review bill summary.');
      } catch (billError) {
        console.error('Error generating bill summary:', billError);
        toast.success('Discharge completed successfully');
        onComplete();
      }
    } catch (error) {
      console.error('Error creating discharge summary:', error);
      toast.error('Failed to process discharge');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGeneratePDF = async () => {
    if (!patient) return;
    
    try {
      const data = formValues;
      const summary: Partial<DischargeSummary> = {
        id: 'preview',
        patientId: admission.patientId,
        encounterId: admission.encounterId || '',
        admissionDate: new Date(admission.admissionDate),
        dischargeDate: new Date(),
        admittingDiagnosis: data.admittingDiagnosis,
        finalDiagnosis: data.finalDiagnosis.split(',').map(d => d.trim()),
        comorbidities: parseLegacy(data.comorbidities, COMORBIDITY_OPTIONS),
        hospitalCourse: courseWithInvestigations(data),
        ...structuredInvestigations(data),
        conditionAtDischarge: data.conditionAtDischarge,
        dischargeDisposition: data.dischargeDisposition,
        dischargeMedications: data.dischargeMedications as DischargeMedication[],
        dietaryInstructions: data.dietaryInstructions,
        activityRestrictions: data.activityRestrictions,
        woundCareInstructions: data.woundCareInstructions,
        warningSignsToWatch: data.warningSignsToWatch.split(',').map(w => w.trim()),
        emergencyContact: data.emergencyContact,
        clinicContact: data.clinicContact,
        preparedByName: user ? `${user.firstName} ${user.lastName}` : '',
        status: 'draft',
      };
      
      await generateDischargeSummaryPDF(summary as DischargeSummary, patient);
      toast.success('PDF generated successfully');
    } catch (error) {
      console.error('Error generating PDF:', error);
      toast.error('Failed to generate PDF');
    }
  };

  return (
    <Sheet onClose={onClose} label="Discharge summary" size="4xl">
      {close => (<>
      <div onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b bg-gradient-to-r from-indigo-500 to-purple-500 text-white">
          <div className="flex items-center gap-3">
            <FileText className="w-6 h-6" />
            <div>
              <h2 className="text-lg font-semibold">Discharge Summary</h2>
              <p className="text-sm text-white/80">
                {patient ? patientFullName(patient) : 'Patient'} • {admission.admissionNumber}
              </p>
            </div>
          </div>
          <button onClick={close} className="p-1 hover:bg-white/20 rounded" title="Close">
            <X size={20} />
          </button>
        </div>

        {/* Progress Steps */}
        <div className="p-4 border-b bg-gray-50">
          <div className="flex items-center justify-between max-w-2xl mx-auto">
            {steps.map((step, idx) => (
              <div key={step.id} className="flex items-center">
                <button
                  onClick={() => setCurrentStep(step.id)}
                  className={`flex flex-col items-center gap-1 ${
                    currentStep === step.id
                      ? 'text-indigo-600'
                      : currentStep > step.id
                      ? 'text-green-600'
                      : 'text-gray-400'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center ${
                      currentStep === step.id
                        ? 'bg-indigo-100 text-indigo-600'
                        : currentStep > step.id
                        ? 'bg-green-100 text-green-600'
                        : 'bg-gray-200 text-gray-400'
                    }`}
                  >
                    <step.icon size={16} />
                  </div>
                  <span className="text-xs font-medium hidden sm:block">{step.title}</span>
                </button>
                {idx < steps.length - 1 && (
                  <div
                    className={`w-8 sm:w-12 h-0.5 mx-1 ${
                      currentStep > step.id ? 'bg-green-400' : 'bg-gray-200'
                    }`}
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Form Content */}
        <form onSubmit={handleSubmit(onSubmit)} className="overflow-y-auto max-h-[calc(90vh-220px)]">
          <div className="p-6">
            {/* Step 1: Diagnosis */}
            {currentStep === 1 && (
              <div className="space-y-4">
                <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                  <Stethoscope className="w-5 h-5 text-indigo-500" />
                  Diagnosis Information
                </h3>
                
                <div>
                  <label className="label">Admitting Diagnosis *</label>
                  <div className="flex items-center gap-1">
                    <input
                      {...register('admittingDiagnosis')}
                      className="input flex-1"
                      placeholder="Primary diagnosis at admission"
                    />
                    <ScanToText scanField="admittingDiagnosis" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId} onTextRecognized={(t) => setValue('admittingDiagnosis', appendScanText(getValues('admittingDiagnosis'), t, ' '))} iconOnly size="sm" />
                  </div>
                  {errors.admittingDiagnosis && (
                    <p className="text-red-500 text-sm mt-1">{errors.admittingDiagnosis.message}</p>
                  )}
                </div>

                <div>
                  <label className="label">Final Diagnosis * (comma-separated for multiple)</label>
                  <div className="flex items-start gap-1">
                    <textarea
                      {...register('finalDiagnosis')}
                      className="input flex-1"
                      rows={2}
                      placeholder="Final diagnosis at discharge (separate multiple with commas)"
                    />
                    <ScanToText scanField="finalDiagnosis" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId} onTextRecognized={(t) => setValue('finalDiagnosis', appendScanText(getValues('finalDiagnosis'), t))} iconOnly size="sm" />
                  </div>
                  {errors.finalDiagnosis && (
                    <p className="text-red-500 text-sm mt-1">{errors.finalDiagnosis.message}</p>
                  )}
                </div>

                <div>
                  {/* The form keeps a comma-joined string (as before); parseLegacy reads it back. */}
                  <div className="flex items-start gap-1">
                    <div className="flex-1">
                      <MultiCheckSelect
                        label="Comorbidities"
                        options={COMORBIDITY_OPTIONS}
                        groups={COMORBIDITY_GROUPS}
                        value={parseLegacy(watch('comorbidities'), COMORBIDITY_OPTIONS)}
                        onChange={(v) => setValue('comorbidities', v.join(', '), { shouldDirty: true })}
                        placeholder="Select comorbidities…"
                      />
                    </div>
                    <div className="pt-7">
                      <ScanToText scanField="comorbidities" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId} onTextRecognized={(t) => setValue('comorbidities', appendScanText(getValues('comorbidities'), t, ', '))} iconOnly size="sm" />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="label">Condition at Discharge *</label>
                    <select {...register('conditionAtDischarge')} className="input w-full">
                      <option value="improved">Improved</option>
                      <option value="stable">Stable</option>
                      <option value="unchanged">Unchanged</option>
                      <option value="deteriorated">Deteriorated</option>
                    </select>
                  </div>
                  <div>
                    <label className="label">Discharge Disposition *</label>
                    <select {...register('dischargeDisposition')} className="input w-full">
                      <option value="home">Discharged Home</option>
                      <option value="facility">To Skilled Facility</option>
                      <option value="hospice">To Hospice</option>
                      <option value="transfer">Transfer to Another Hospital</option>
                      <option value="against-advice">Against Medical Advice</option>
                      <option value="deceased">Deceased</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Step 2: Hospital Course */}
            {currentStep === 2 && (
              <div className="space-y-4">
                <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                  <Activity className="w-5 h-5 text-indigo-500" />
                  Hospital Course
                </h3>

                <div>
                  <label className="label">Hospital Course Summary *</label>
                  <VoiceDictation scanField="hospitalCourse" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId}
                    value={hospitalCourse}
                    onChange={(value) => setValue('hospitalCourse', value)}
                    placeholder="Detailed summary of patient's hospital stay, treatments given, response to treatment, complications if any..."
                    rows={6}
                    medicalContext="discharge"
                    showAIEnhance={true}
                    error={errors.hospitalCourse?.message}
                  />
                </div>

                <div>
                  <label className="label">Procedures Performed (one per line)</label>
                  <VoiceDictation scanField="proceduresPerformed" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId}
                    value={proceduresPerformed}
                    onChange={(value) => setValue('proceduresPerformed', value)}
                    placeholder="List any surgeries or procedures performed..."
                    rows={3}
                    medicalContext="surgical_notes"
                    showAIEnhance={true}
                  />
                  {admissionSurgeries.length > 0 ? (
                    <div className="mt-2 text-xs text-gray-600 space-y-0.5">
                      <p className="font-medium">Recorded for this admission (details used on the summary):</p>
                      {admissionSurgeries.map(s => {
                        const p = procedureFromSurgery(s, users || []);
                        return (
                          <p key={s.id}>
                            {p.name}
                            {p.date ? ` - ${format(p.date, 'dd MMM yyyy')}` : ''}
                            {` - surgeon: ${p.surgeon || 'not recorded'}`}
                            {` - ${p.outcome || 'outcome not recorded'}`}
                          </p>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-gray-500">
                      No surgery is recorded for this admission. Procedures typed here are saved by name only.
                    </p>
                  )}
                </div>

                <DischargeInvestigationsPicker
                  candidates={admissionResults}
                  selected={pickedInvestigationIds}
                  onSelectedChange={ids => setValue('investigationIds', ids, { shouldDirty: true })}
                  note={watch('investigationsNote') || ''}
                  onNoteChange={v => setValue('investigationsNote', v, { shouldDirty: true })}
                  admissionDate={admission.admissionDate}
                />

                <div>
                  <label className="label">Consultations (comma-separated)</label>
                  <div className="flex items-center gap-1">
                    <input
                      {...register('consultations')}
                      className="input flex-1"
                      placeholder="Cardiology, Infectious Disease, etc."
                    />
                    <ScanToText scanField="consultations" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId} onTextRecognized={(t) => setValue('consultations', appendScanText(getValues('consultations'), t, ' '))} iconOnly size="sm" />
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Medications */}
            {currentStep === 3 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                    <Pill className="w-5 h-5 text-indigo-500" />
                    Discharge Medications
                  </h3>
                  <div className="flex flex-wrap gap-2 justify-end">
                  <button
                    type="button"
                    onClick={addCurrentMedicines}
                    disabled={loadingCurrentMeds}
                    className="btn btn-secondary btn-sm flex items-center gap-1 disabled:opacity-50"
                    title="Add the medicines the patient is on now (prescriptions, medication chart, treatment plan)"
                  >
                    <Pill size={14} />
                    {loadingCurrentMeds ? 'Reading…' : 'Add current medicines'}
                  </button>
                  <button
                    type="button"
                    onClick={() => appendMedication({
                      name: '',
                      dose: '',
                      route: 'Oral',
                      frequency: 'Once daily',
                      duration: '',
                      purpose: '',
                      isNew: true,
                    })}
                    className="btn btn-secondary btn-sm flex items-center gap-1"
                  >
                    <Plus size={14} />
                    Add Medication
                  </button>
                  </div>
                </div>

                {medicationFields.length === 0 ? (
                  <div className="text-center py-8 bg-gray-50 rounded-lg">
                    <Pill className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                    <p className="text-gray-500">No medications added yet</p>
                    <p className="text-sm text-gray-400">Tap "Add current medicines" to bring in what the patient is on now, or "Add Medication"</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {medicationFields.map((field, index) => (
                      <div key={field.id} className="p-4 bg-gray-50 rounded-lg">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-sm font-medium text-gray-700 flex flex-wrap items-center gap-2">Medication {index + 1} <DrugSafetyChip screen={rxScreenByKey.get(field.id)} /></span>
                          <button
                            type="button"
                            onClick={() => removeMedication(index)}
                            className="text-red-500 hover:text-red-700"
                            title="Remove medication"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                          <div className="col-span-2 md:col-span-1">
                            <input
                              {...register(`dischargeMedications.${index}.name`)}
                              className="input w-full"
                              placeholder="Medication name"
                            />
                          </div>
                          <div>
                            <input
                              {...register(`dischargeMedications.${index}.dose`)}
                              className="input w-full"
                              placeholder="Dose (e.g., 500mg)"
                            />
                          </div>
                          <div>
                            <select
                              {...register(`dischargeMedications.${index}.route`)}
                              className="input w-full"
                            >
                              {withCurrent(routes, formValues.dischargeMedications?.[index]?.route).map(r => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <select
                              {...register(`dischargeMedications.${index}.frequency`)}
                              className="input w-full"
                            >
                              <option value="">Choose frequency…</option>
                              {withCurrent(frequencies, formValues.dischargeMedications?.[index]?.frequency).map(f => (
                                <option key={f} value={f}>{f}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <input
                              {...register(`dischargeMedications.${index}.duration`)}
                              className="input w-full"
                              placeholder="Duration (e.g., 7 days)"
                            />
                          </div>
                          <div>
                            <input
                              {...register(`dischargeMedications.${index}.purpose`)}
                              className="input w-full"
                              placeholder="Purpose"
                            />
                          </div>
                          <div className="col-span-2 md:col-span-3">
                            <input
                              {...register(`dischargeMedications.${index}.specialInstructions`)}
                              className="input w-full"
                              placeholder="Special instructions (optional)"
                            />
                          </div>
                          <div className="col-span-2 md:col-span-3">
                            <label className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                {...register(`dischargeMedications.${index}.isNew`)}
                                className="rounded"
                              />
                              <span className="text-sm text-gray-600">New medication (not taken before admission)</span>
                            </label>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* The prescribing safety check and each discharge medicine's findings. */}
                {dischargeMeds.some(m => m.name.trim()) && <PrescribingSafetyGate safety={rxSafety} autoOpen />}

                <div>
                  <label className="label">Medications Discontinued (comma-separated)</label>
                  <div className="flex items-center gap-1">
                    <input
                      {...register('medicationsDiscontinued')}
                      className="input flex-1"
                      placeholder="List medications that were stopped during admission"
                    />
                    <ScanToText scanField="medicationsDiscontinued" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId} onTextRecognized={(t) => setValue('medicationsDiscontinued', appendScanText(getValues('medicationsDiscontinued'), t, ' '))} iconOnly size="sm" />
                  </div>
                </div>
              </div>
            )}

            {/* Step 4: Instructions */}
            {currentStep === 4 && (
              <div className="space-y-4">
                <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                  <ClipboardList className="w-5 h-5 text-indigo-500" />
                  Discharge Instructions
                </h3>

                <div>
                  <label className="label">Dietary Instructions *</label>
                  <VoiceDictation scanField="dietaryInstructions" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId}
                    value={dietaryInstructions}
                    onChange={(value) => setValue('dietaryInstructions', value)}
                    placeholder="Specific dietary recommendations or restrictions"
                    rows={2}
                    medicalContext="discharge"
                    showAIEnhance={true}
                    error={errors.dietaryInstructions?.message}
                  />
                </div>

                <div>
                  <label className="label">Activity Restrictions *</label>
                  <VoiceDictation scanField="activityRestrictions" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId}
                    value={activityRestrictions}
                    onChange={(value) => setValue('activityRestrictions', value)}
                    placeholder="Physical activity guidelines and restrictions"
                    rows={2}
                    medicalContext="discharge"
                    showAIEnhance={true}
                    error={errors.activityRestrictions?.message}
                  />
                </div>

                <div>
                  <label className="label">Wound Care Instructions</label>
                  <VoiceDictation scanField="woundCareInstructions" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId}
                    value={woundCareInstructions}
                    onChange={(value) => setValue('woundCareInstructions', value)}
                    placeholder="Instructions for wound care if applicable"
                    rows={2}
                    medicalContext="wound_assessment"
                    showAIEnhance={true}
                  />
                </div>

                <div>
                  <label className="label">Warning Signs to Watch For * (comma-separated)</label>
                  <VoiceDictation scanField="warningSignsToWatch" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId}
                    value={warningSignsToWatch}
                    onChange={(value) => setValue('warningSignsToWatch', value)}
                    placeholder="Symptoms that require immediate medical attention"
                    rows={2}
                    medicalContext="discharge"
                    showAIEnhance={true}
                    error={errors.warningSignsToWatch?.message}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="label">Emergency Contact *</label>
                    <div className="flex items-center gap-1">
                      <input
                        {...register('emergencyContact')}
                        className="input flex-1"
                        placeholder="Emergency phone number"
                      />
                      <ScanToText scanField="emergencyContact" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId} onTextRecognized={(t) => setValue('emergencyContact', appendScanText(getValues('emergencyContact'), t, ' '))} iconOnly size="sm" medicalContext={false} />
                    </div>
                    {errors.emergencyContact && (
                      <p className="text-red-500 text-sm mt-1">{errors.emergencyContact.message}</p>
                    )}
                  </div>
                  <div>
                    <label className="label">Clinic Contact *</label>
                    <div className="flex items-center gap-1">
                      <input
                        {...register('clinicContact')}
                        className="input flex-1"
                        placeholder="Clinic or hospital phone"
                      />
                      <ScanToText scanField="clinicContact" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId} onTextRecognized={(t) => setValue('clinicContact', appendScanText(getValues('clinicContact'), t, ' '))} iconOnly size="sm" medicalContext={false} />
                    </div>
                    {errors.clinicContact && (
                      <p className="text-red-500 text-sm mt-1">{errors.clinicContact.message}</p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Step 5: Follow-up */}
            {currentStep === 5 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                    <Calendar className="w-5 h-5 text-indigo-500" />
                    Follow-up Appointments
                  </h3>
                  <button
                    type="button"
                    onClick={() => appendFollowUp({
                      type: 'Clinic Review',
                      department: 'Surgery',
                      scheduledDate: '',
                      doctor: '',
                      instructions: '',
                    })}
                    className="btn btn-secondary btn-sm flex items-center gap-1"
                  >
                    <Plus size={14} />
                    Add Appointment
                  </button>
                </div>

                {followUpFields.length === 0 ? (
                  <div className="text-center py-8 bg-gray-50 rounded-lg">
                    <Calendar className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                    <p className="text-gray-500">No follow-up appointments scheduled</p>
                    <p className="text-sm text-gray-400">Click "Add Appointment" to schedule follow-ups</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {followUpFields.map((field, index) => (
                      <div key={field.id} className="p-4 bg-gray-50 rounded-lg">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-sm font-medium text-gray-700">Appointment {index + 1}</span>
                          <button
                            type="button"
                            onClick={() => removeFollowUp(index)}
                            className="text-red-500 hover:text-red-700"
                            title="Remove appointment"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <input
                              {...register(`followUpAppointments.${index}.type`)}
                              className="input w-full"
                              placeholder="Appointment type"
                            />
                          </div>
                          <div>
                            <input
                              {...register(`followUpAppointments.${index}.department`)}
                              className="input w-full"
                              placeholder="Department"
                            />
                          </div>
                          <div>
                            <input
                              type="date"
                              {...register(`followUpAppointments.${index}.scheduledDate`)}
                              className="input w-full"
                            />
                          </div>
                          <div>
                            <select
                              {...register(`followUpAppointments.${index}.doctor`)}
                              className="input w-full"
                            >
                              <option value="">Select Doctor (optional)</option>
                              {doctors.map(d => (
                                <option key={d.id} value={d.id}>{d.firstName} {d.lastName}</option>
                              ))}
                            </select>
                          </div>
                          <div className="col-span-2">
                            <input
                              {...register(`followUpAppointments.${index}.instructions`)}
                              className="input w-full"
                              placeholder="Special instructions for appointment"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <label className="label">Pending Tests (comma-separated)</label>
                  <div className="flex items-center gap-1">
                    <input
                      {...register('pendingTests')}
                      className="input flex-1"
                      placeholder="Any tests with pending results"
                    />
                    <ScanToText scanField="pendingTests" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId} onTextRecognized={(t) => setValue('pendingTests', appendScanText(getValues('pendingTests'), t, ' '))} iconOnly size="sm" />
                  </div>
                </div>

                <div>
                  <label className="label">Pending Referrals (comma-separated)</label>
                  <div className="flex items-center gap-1">
                    <input
                      {...register('pendingReferrals')}
                      className="input flex-1"
                      placeholder="Any referrals that need to be followed up"
                    />
                    <ScanToText scanField="pendingReferrals" scanScope={`discharge.${admission.id}`} scanPatient={patient ?? admission.patientId} onTextRecognized={(t) => setValue('pendingReferrals', appendScanText(getValues('pendingReferrals'), t, ' '))} iconOnly size="sm" />
                  </div>
                </div>
              </div>
            )}

            {/* Step 6: Review */}
            {currentStep === 6 && (
              <div className="space-y-4">
                <h3 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                  <CheckCircle className="w-5 h-5 text-indigo-500" />
                  Review & Complete
                </h3>

                <div className="bg-gray-50 rounded-lg p-4 space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <h4 className="text-sm font-medium text-gray-500">Patient</h4>
                      <p className="font-medium">{patient ? patientFullName(patient) : 'N/A'}</p>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-500">Admission #</h4>
                      <p className="font-medium">{admission.admissionNumber}</p>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-500">Final Diagnosis</h4>
                      <p className="font-medium">{formValues.finalDiagnosis || '-'}</p>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-500">Condition</h4>
                      <p className="font-medium capitalize">{formValues.conditionAtDischarge}</p>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-500">Disposition</h4>
                      <p className="font-medium capitalize">{formValues.dischargeDisposition?.replace('-', ' ')}</p>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-500">Investigations</h4>
                      <p className="font-medium">{pickedInvestigationIds.length} result set(s){formValues.investigationsNote?.trim() ? ' + notes' : ''}</p>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-500">Discharge Medications</h4>
                      <p className="font-medium">{formValues.dischargeMedications?.length || 0} medication(s)</p>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-500">Follow-up Appointments</h4>
                      <p className="font-medium">{formValues.followUpAppointments?.length || 0} appointment(s)</p>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-gray-500">Discharge Date</h4>
                      <p className="font-medium">{format(new Date(), 'dd MMM yyyy, HH:mm')}</p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 p-4 bg-yellow-50 rounded-lg">
                  <AlertTriangle className="w-5 h-5 text-yellow-600 flex-shrink-0" />
                  <p className="text-sm text-yellow-700">
                    Please review all information carefully before completing the discharge. 
                    This action will update the patient's admission status and generate the discharge summary.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between p-4 border-t bg-gray-50">
            <div className="flex gap-2">
              {currentStep > 1 && (
                <button
                  type="button"
                  onClick={prevStep}
                  className="btn btn-secondary flex items-center gap-1"
                >
                  <ChevronLeft size={16} />
                  Previous
                </button>
              )}
            </div>

            <div className="flex gap-2">
              {currentStep === 6 && (
                <button
                  type="button"
                  onClick={handleGeneratePDF}
                  className="btn btn-secondary flex items-center gap-1"
                >
                  <Download size={16} />
                  Preview PDF
                </button>
              )}

              {currentStep < 6 ? (
                <button
                  type="button"
                  onClick={nextStep}
                  className="btn btn-primary flex items-center gap-1"
                >
                  Next
                  <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="btn btn-primary flex items-center gap-1"
                >
                  {isSubmitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Processing...
                    </>
                  ) : (
                    <>
                      <Save size={16} />
                      Complete Discharge
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>

      {/* Discharge Bill Summary Modal: its only way out is Confirm & Close (which completes the discharge) */}
      <Sheet open={!!(showBillSummary && billSummary)} onClose={() => setShowBillSummary(false)} label="Discharge bill summary" size="md" closeOnBackdrop={false} dismissible={false} zClassName="z-[70]">
        {() => showBillSummary && billSummary && (
          <div className="p-6">
            <div className="flex items-center gap-3 mb-6">
              <div className="p-3 bg-primary/10 rounded-full">
                <Receipt className="w-6 h-6 text-primary" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Discharge Bill Summary</h3>
                <p className="text-sm text-gray-500">Inpatient care charges</p>
              </div>
            </div>

            <div className="space-y-3 mb-6">
              {billSummary.summary.encounters > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Doctor Consultations</span>
                  <span className="font-medium">₦{billSummary.summary.encounters.toLocaleString()}</span>
                </div>
              )}
              {billSummary.summary.surgeries > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Surgical Procedures</span>
                  <span className="font-medium">₦{billSummary.summary.surgeries.toLocaleString()}</span>
                </div>
              )}
              {billSummary.summary.nursingCare > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Nursing Care</span>
                  <span className="font-medium">₦{billSummary.summary.nursingCare.toLocaleString()}</span>
                </div>
              )}
              {billSummary.summary.laboratory > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Laboratory</span>
                  <span className="font-medium">₦{billSummary.summary.laboratory.toLocaleString()}</span>
                </div>
              )}
              {billSummary.summary.medications > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Medications</span>
                  <span className="font-medium">₦{billSummary.summary.medications.toLocaleString()}</span>
                </div>
              )}
              {billSummary.summary.other > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Other Charges</span>
                  <span className="font-medium">₦{billSummary.summary.other.toLocaleString()}</span>
                </div>
              )}
              
              <div className="border-t pt-3 mt-3">
                <div className="flex justify-between text-sm font-semibold">
                  <span>Total Billed</span>
                  <span>₦{billSummary.totalBilled.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-sm text-green-600">
                  <span>Paid</span>
                  <span>₦{billSummary.totalPaid.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-lg font-bold text-primary mt-2">
                  <span>Outstanding Balance</span>
                  <span>₦{billSummary.outstanding.toLocaleString()}</span>
                </div>
              </div>
            </div>

            {billSummary.outstanding > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-4">
                <div className="flex gap-2">
                  <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0" />
                  <p className="text-sm text-amber-800">
                    Patient has outstanding balance of ₦{billSummary.outstanding.toLocaleString()}. 
                    Please ensure payment is settled before final discharge.
                  </p>
                </div>
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => {
                  setShowBillSummary(false);
                  onComplete();
                }}
                className="flex-1 btn btn-primary"
              >
                <CheckCircle size={16} className="mr-2" />
                Confirm & Close
              </button>
            </div>
          </div>
        )}
      </Sheet>
      </>
      )}
    </Sheet>
  );
}
