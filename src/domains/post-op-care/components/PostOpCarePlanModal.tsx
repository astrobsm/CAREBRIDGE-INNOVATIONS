/**
 * Post-Op Care Plan Modal
 * AstroHEALTH Innovations in Healthcare
 * 
 * Modal for viewing and creating post-operative care plans
 */

import { useState, useEffect, useMemo, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { Sheet } from '../../../components/motion';
import {
  X,
  Save,
  ClipboardList,
  Activity,
  Heart,
  AlertTriangle,
  Target,
  Plus,
  Pill,
  Trash2,
  ShieldAlert,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { useAuth } from '../../../contexts/AuthContext';
import { VoiceDictation } from '../../../components/common';
import type { Surgery, Patient, Admission } from '../../../types';
import type { PostOpCarePlan, PostOpMedication } from '../types';
import { patientFullName } from '../../../utils/patientName';
import { usePatientFacts, useMedContext, useLatestRisks } from '../../patient-record';
import { usePrescribingSafety } from '../../medications/safety/usePrescribingSafety';
import PrescribingSafetyGate from '../../medications/safety/components/PrescribingSafetyGate';
import { DrugSafetyChip } from '../../medications/safety/components/DrugSafetyBadges';
import { patientFacts as dosingFactsOf } from '../../medications/autofill';
import { bandLabel } from '../../riskScores/scoring';
import {
  capriniNeedsVte,
  carePlanSuggestions,
  onSchedule,
  painProtocolFrom,
  scheduleFromCurrentMeds,
  scheduleFromSurgeryPrescriptions,
} from '../services/carePlanMeds';

type ScheduleRow = PostOpMedication & { key: string };
let rowSeq = 0;
const toRow = (l: PostOpMedication): ScheduleRow => ({ ...l, key: `row-${++rowSeq}` });
const fromRow = ({ key: _key, ...l }: ScheduleRow): PostOpMedication => l;
const BLANK_LINE: PostOpMedication = { name: '', dosage: '', route: 'oral', frequency: '', duration: '', purpose: '', startDay: 0 };

const carePlanSchema = z.object({
  vitalSignsFrequency: z.enum(['hourly', '2_hourly', '4_hourly', '6_hourly', '8_hourly', '12_hourly', 'daily']),
  woundCareInstructions: z.string().min(1, 'Wound care instructions are required'),
  nursingInstructions: z.string().optional(),
  doctorInstructions: z.string().optional(),
  patientInstructions: z.string().optional(),
  warningSignsToWatch: z.array(z.string()).optional(),
  specialMonitoring: z.array(z.string()).optional(),
});

type CarePlanFormData = z.infer<typeof carePlanSchema>;

interface PostOpCarePlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  patient: Patient;
  surgery: Surgery;
  admission?: Admission;
  existingPlan?: PostOpCarePlan;
  onSave?: (plan: PostOpCarePlan) => void;
}

const vitalFrequencyOptions = [
  { value: 'hourly', label: 'Hourly' },
  { value: '2_hourly', label: 'Every 2 Hours' },
  { value: '4_hourly', label: 'Every 4 Hours' },
  { value: '6_hourly', label: 'Every 6 Hours' },
  { value: '8_hourly', label: 'Every 8 Hours' },
  { value: '12_hourly', label: 'Every 12 Hours' },
  { value: 'daily', label: 'Daily' },
];

const commonWarnings = [
  'Fever > 38.5°C',
  'Increasing wound pain or redness',
  'Wound discharge or bleeding',
  'Shortness of breath',
  'Chest pain',
  'Leg swelling or pain',
  'Nausea and vomiting',
  'Unable to pass urine',
  'Abdominal distension',
  'Change in consciousness',
];

const commonMonitoring = [
  'Blood glucose monitoring',
  'Urine output monitoring',
  'Drain output monitoring',
  'Neurological observations',
  'Blood pressure monitoring (hypertensive)',
  'Oxygen saturation monitoring',
  'DVT prophylaxis assessment',
  'Pain score assessment',
];

export default function PostOpCarePlanModal({
  isOpen,
  onClose,
  patient,
  surgery,
  admission,
  existingPlan,
  onSave,
}: PostOpCarePlanModalProps) {
  const { user } = useAuth();
  const [selectedWarnings, setSelectedWarnings] = useState<string[]>(existingPlan?.warningSignsToWatch || []);
  const [selectedMonitoring, setSelectedMonitoring] = useState<string[]>(existingPlan?.specialMonitoring || []);
  const [customWarning, setCustomWarning] = useState('');
  const [customMonitoring, setCustomMonitoring] = useState('');

  // The medication schedule: an existing plan's lines, else this surgery's
  // post-op prescriptions (surgical workflow step 12: encounterId = surgery id).
  const [schedule, setSchedule] = useState<ScheduleRow[]>(() => (existingPlan?.medicationSchedule ?? []).map(toRow));
  const seeded = useRef((existingPlan?.medicationSchedule?.length ?? 0) > 0);
  const prescriptions = useLiveQuery(() => db.prescriptions.where('patientId').equals(patient.id).toArray(), [patient.id]);
  useEffect(() => {
    if (seeded.current || prescriptions === undefined) return;
    seeded.current = true;
    const lines = scheduleFromSurgeryPrescriptions(prescriptions, surgery.id);
    if (lines.length) setSchedule(lines.map(toRow));
  }, [prescriptions, surgery.id]);

  const facts = usePatientFacts(patient.id);
  const medCtx = useMedContext(patient.id);
  const risks = useLatestRisks(patient.id, surgery.id);
  const caprini = risks?.caprini ?? null;
  const rxSafety = usePrescribingSafety(patient.id, schedule.map(r => ({ key: r.key, name: r.name, route: r.route })));
  const rxScreenByKey = new Map(rxSafety.result.meds.map(m => [m.key, m]));
  const scheduleNames = schedule.map(r => r.name).join('|');
  // Suggestions only (the clinician accepts each), through the prescribing
  // safety check and every allergy / reaction on the record.
  const suggestions = useMemo(() => {
    if (!facts || medCtx === undefined) return [];
    return carePlanSuggestions({
      patient: rxSafety.patient ?? patient,
      allergies: facts.allergies,
      reactions: medCtx?.basis.adverseReactions ?? [],
      schedule,
      dosing: dosingFactsOf(medCtx?.basis),
      caprini,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facts, medCtx, rxSafety.patient, patient, scheduleNames, caprini]);
  const otherCurrent = useMemo(
    () => scheduleFromCurrentMeds((medCtx?.current ?? []).filter(c => !c.sources.every(s => s.kind === 'comorbidity')), schedule),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [medCtx, scheduleNames],
  );
  const updateRow = (key: string, patch: Partial<PostOpMedication>) => setSchedule(rows => rows.map(r => (r.key === key ? { ...r, ...patch } : r)));

  const form = useForm<CarePlanFormData>({
    resolver: zodResolver(carePlanSchema),
    defaultValues: {
      vitalSignsFrequency: existingPlan?.vitalSignsFrequency || '4_hourly',
      woundCareInstructions: existingPlan?.woundCareInstructions || '',
      nursingInstructions: existingPlan?.nursingInstructions || '',
      doctorInstructions: existingPlan?.doctorInstructions || '',
      patientInstructions: existingPlan?.patientInstructions || '',
    },
  });

  const woundCare = form.watch('woundCareInstructions');
  const nursingInstructions = form.watch('nursingInstructions');
  const doctorInstructions = form.watch('doctorInstructions');
  const patientInstructions = form.watch('patientInstructions');

  useEffect(() => {
    if (existingPlan) {
      setSelectedWarnings(existingPlan.warningSignsToWatch || []);
      setSelectedMonitoring(existingPlan.specialMonitoring || []);
    }
  }, [existingPlan]);

  const handleAddCustomWarning = () => {
    if (customWarning.trim() && !selectedWarnings.includes(customWarning.trim())) {
      setSelectedWarnings([...selectedWarnings, customWarning.trim()]);
      setCustomWarning('');
    }
  };

  const handleAddCustomMonitoring = () => {
    if (customMonitoring.trim() && !selectedMonitoring.includes(customMonitoring.trim())) {
      setSelectedMonitoring([...selectedMonitoring, customMonitoring.trim()]);
      setCustomMonitoring('');
    }
  };

  const handleSubmit = async (data: CarePlanFormData) => {
    if (!user) return;
    // A contraindication kept through the safety check: the reason goes with the line.
    const lines = schedule.filter(r => r.name.trim()).map(r => {
      const despite = rxSafety.overridesFor(r.key).map(o => `Prescribed despite: ${o.message} Reason: "${o.reason}" (${o.byName || 'prescriber'})`);
      const l = fromRow(r);
      return despite.length ? { ...l, purpose: [l.purpose, ...despite].filter(Boolean).join(' ') } : l;
    });
    if (lines.length && !rxSafety.ready) {
      toast.error(rxSafety.problems[0] || 'Complete the prescribing safety check for the medication schedule first');
      return;
    }

    try {
      // Get surgeon info - surgeonId may be undefined
      const surgeonId = surgery.surgeonId || '';
      const surgeon = surgeonId ? await db.users.get(surgeonId) : undefined;
      
      const carePlan: PostOpCarePlan = {
        id: existingPlan?.id || uuidv4(),
        patientId: patient.id,
        surgeryId: surgery.id,
        surgeryDate: new Date(surgery.scheduledDate),
        surgeryName: surgery.procedureName,
        surgeonId: surgeonId,
        surgeonName: surgeon ? `${surgeon.firstName} ${surgeon.lastName}` : surgery.surgeon || 'Unknown',
        hospitalId: surgery.hospitalId,
        
        vitalSignsFrequency: data.vitalSignsFrequency,
        // From the analgesics the clinician kept on the schedule (no hard-coded drug).
        painManagementProtocol: painProtocolFrom(lines),
        woundCareInstructions: data.woundCareInstructions,
        mobilizationPlan: [
          { day: 0, activity: 'Bed rest with position changes every 2 hours', instructions: 'Prevent pressure sores' },
          { day: 1, activity: 'Sit at edge of bed, assisted to chair', instructions: 'Early mobilization' },
          { day: 2, activity: 'Walk with assistance', instructions: 'Increase mobility progressively' },
          { day: 3, activity: 'Walk independently if stable', instructions: 'Aim for independence' },
        ],
        dietProgression: [
          { day: 0, dietType: 'Nil by mouth', instructions: '6-12 hours post-op' },
          { day: 0, dietType: 'Sips of water', instructions: 'If no nausea after initial period' },
          { day: 1, dietType: 'Clear fluids', instructions: 'As tolerated' },
          { day: 1, dietType: 'Light diet', instructions: 'Progress if tolerating fluids' },
          { day: 2, dietType: 'Regular diet', instructions: 'When tolerating light diet' },
        ],
        medicationSchedule: lines,
        
        specialMonitoring: selectedMonitoring,
        warningSignsToWatch: selectedWarnings,
        expectedRecoveryMilestones: [
          { day: 1, milestone: 'Mobilize to chair', expectedBy: 'Day 1 post-op', achieved: false },
          { day: 2, milestone: 'Walk with assistance', expectedBy: 'Day 2 post-op', achieved: false },
          { day: 3, milestone: 'Tolerate regular diet', expectedBy: 'Day 3 post-op', achieved: false },
          { day: 5, milestone: 'Independent mobility', expectedBy: 'Day 5 post-op', achieved: false },
        ],
        
        nursingInstructions: data.nursingInstructions || '',
        doctorInstructions: data.doctorInstructions || '',
        patientInstructions: data.patientInstructions || '',
        
        status: 'active',
        createdBy: user.id,
        createdAt: existingPlan?.createdAt || new Date(),
        updatedAt: new Date(),
      };

      // Save to database
      // Synced to post_op_care_plans (migration 20261126140000).
      await db.postOpCarePlans.put(carePlan);
      syncRecord('postOpCarePlans', carePlan as unknown as Record<string, unknown>).catch(console.error);

      toast.success(existingPlan ? 'Care plan updated' : 'Care plan created');
      onSave?.(carePlan);
      onClose();
    } catch (error) {
      console.error('Error saving care plan:', error);
      toast.error('Failed to save care plan');
    }
  };

  return (
    <Sheet open={isOpen} onClose={onClose} label="Post-op care plan" size="4xl">
      {close => (
        <div>
          {/* Header */}
          <div className="p-6 border-b sticky top-0 bg-white z-10">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-sky-100 rounded-xl">
                  <ClipboardList className="w-6 h-6 text-sky-600" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-gray-900">
                    {existingPlan ? 'Edit Care Plan' : 'Create Post-Op Care Plan'}
                  </h2>
                  <p className="text-sm text-gray-500">
                    {patientFullName(patient)} • {surgery.procedureName}
                  </p>
                </div>
              </div>
              <button onClick={close} className="p-2 hover:bg-gray-100 rounded-lg" aria-label="Close modal" title="Close">
                <X size={20} />
              </button>
            </div>
          </div>

          <form onSubmit={form.handleSubmit(handleSubmit)} className="p-6 space-y-6">
            {/* Surgery Info Card */}
            <div className="bg-gray-50 rounded-xl p-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div>
                  <span className="text-gray-500">Surgery Date</span>
                  <p className="font-medium">{format(new Date(surgery.scheduledDate), 'PPP')}</p>
                </div>
                <div>
                  <span className="text-gray-500">Procedure</span>
                  <p className="font-medium">{surgery.procedureName}</p>
                </div>
                <div>
                  <span className="text-gray-500">Ward</span>
                  <p className="font-medium">{admission?.wardName || 'Not assigned'}</p>
                </div>
                <div>
                  <span className="text-gray-500">Bed</span>
                  <p className="font-medium">{admission?.bedNumber || 'Not assigned'}</p>
                </div>
              </div>
            </div>

            {/* Vital Signs Monitoring */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-red-500" />
                <h3 className="font-semibold text-gray-900">Vital Signs Monitoring</h3>
              </div>
              <select {...form.register('vitalSignsFrequency')} className="input">
                {vitalFrequencyOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            {/* Medication schedule */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Pill className="w-5 h-5 text-indigo-500" />
                  <h3 className="font-semibold text-gray-900">Medication Schedule</h3>
                </div>
                <div className="flex flex-wrap gap-2">
                  {otherCurrent.length > 0 && (
                    <button type="button" className="btn btn-secondary text-sm" onClick={() => setSchedule(rows => [...rows, ...otherCurrent.map(toRow)])}>
                      <Plus size={14} /> Add other current medicines ({otherCurrent.length})
                    </button>
                  )}
                  <button type="button" className="btn btn-secondary text-sm" onClick={() => setSchedule(rows => [...rows, toRow(BLANK_LINE)])}>
                    <Plus size={14} /> Add line
                  </button>
                </div>
              </div>
              <p className="text-xs text-gray-500">
                {prescriptions === undefined
                  ? 'Reading the post-op prescriptions…'
                  : scheduleFromSurgeryPrescriptions(prescriptions, surgery.id).length
                    ? 'Started from the post-op prescriptions written for this operation. Every line can be changed or removed.'
                    : 'No post-op prescription is recorded for this operation. Add lines, or accept a suggestion below.'}
              </p>
              {schedule.length > 0 && (
                <div className="space-y-2">
                  {schedule.map(r => (
                    <div key={r.key} className="border rounded-lg p-2 grid grid-cols-2 md:grid-cols-7 gap-2 items-center text-sm">
                      <input aria-label="Medicine" className="input md:col-span-2" placeholder="Medicine" value={r.name} onChange={e => updateRow(r.key, { name: e.target.value })} />
                      <input aria-label="Dose" className="input" placeholder="Dose" value={r.dosage} onChange={e => updateRow(r.key, { dosage: e.target.value })} />
                      <input aria-label="Route" className="input" placeholder="Route" value={r.route} onChange={e => updateRow(r.key, { route: e.target.value })} />
                      <input aria-label="How often" className="input" placeholder="How often" value={r.frequency} onChange={e => updateRow(r.key, { frequency: e.target.value })} />
                      <input aria-label="Duration" className="input" placeholder="Duration" value={r.duration} onChange={e => updateRow(r.key, { duration: e.target.value })} />
                      <div className="flex items-center gap-1 justify-end">
                        <DrugSafetyChip screen={rxScreenByKey.get(r.key)} />
                        <button type="button" className="p-1 text-red-600 hover:bg-red-50 rounded" aria-label={`Remove ${r.name || 'line'}`} title="Remove" onClick={() => setSchedule(rows => rows.filter(x => x.key !== r.key))}>
                          <Trash2 size={16} />
                        </button>
                      </div>
                      <input aria-label="Purpose" className="input col-span-2 md:col-span-7" placeholder="Purpose (Analgesia, Rescue analgesia, VTE prophylaxis…)" value={r.purpose} onChange={e => updateRow(r.key, { purpose: e.target.value })} />
                    </div>
                  ))}
                </div>
              )}

              {/* Caprini and VTE prophylaxis */}
              <div className={`rounded-lg p-3 text-sm ${capriniNeedsVte(caprini) ? 'bg-amber-50 border border-amber-200' : 'bg-gray-50'}`}>
                {risks === undefined ? 'Reading the Caprini assessment…'
                  : caprini
                    ? <>Latest Caprini: <strong>{caprini.score}</strong> ({bandLabel('caprini', caprini.band)} VTE risk), {format(new Date(caprini.at), 'd MMM yyyy')}.
                      {capriniNeedsVte(caprini) && (onSchedule(schedule, 'Enoxaparin')
                        ? ' VTE prophylaxis is on the schedule.'
                        : ' Consider VTE prophylaxis (suggestion below).')}</>
                    : 'No Caprini assessment recorded: assess VTE risk before deciding on prophylaxis.'}
              </div>

              {suggestions.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-gray-600">Suggestions (nothing is added until you accept it)</p>
                  {suggestions.map(s => (
                    <div key={s.id} className={`border rounded-lg p-2 text-sm ${s.withheld.length ? 'bg-red-50 border-red-200' : 'bg-sky-50 border-sky-200'}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">
                            {s.line.name}{s.line.dosage ? ` ${s.line.dosage}` : ''} {s.line.route}{s.line.frequency ? `, ${s.line.frequency}` : ''} <span className="text-gray-500 font-normal">({s.line.purpose})</span>
                          </p>
                          <p className="text-xs text-gray-600">{s.why} {s.basis}</p>
                          {s.cautions.map(c => <p key={c} className="text-xs text-amber-700">Caution: {c}</p>)}
                          {s.withheld.length > 0 && (
                            <p className="text-xs text-red-700 flex items-start gap-1">
                              <ShieldAlert size={14} className="shrink-0 mt-0.5" />
                              <span>Not suggested: {s.withheld.join(' ')}</span>
                            </p>
                          )}
                        </div>
                        {s.withheld.length === 0 && (
                          <button type="button" className="btn btn-secondary text-xs shrink-0" onClick={() => setSchedule(rows => [...rows, toRow(s.line)])}>
                            <Plus size={14} /> Accept
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {schedule.some(r => r.name.trim()) && <PrescribingSafetyGate safety={rxSafety} />}
            </div>

            {/* Wound Care Instructions */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Target className="w-5 h-5 text-amber-500" />
                <h3 className="font-semibold text-gray-900">Wound Care Instructions *</h3>
              </div>
              <VoiceDictation scanField="woundCare" scanScope={`post-op-care-plan.${surgery.id}`} scanPatient={patient}
                value={woundCare}
                onChange={(val) => form.setValue('woundCareInstructions', val)}
                placeholder="Enter wound care instructions..."
                rows={3}
                medicalContext="wound_assessment"
              />
              {form.formState.errors.woundCareInstructions && (
                <p className="text-sm text-red-500">{form.formState.errors.woundCareInstructions.message}</p>
              )}
            </div>

            {/* Warning Signs to Watch */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-red-500" />
                <h3 className="font-semibold text-gray-900">Warning Signs to Watch</h3>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {commonWarnings.map((warning) => (
                  <label key={warning} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedWarnings.includes(warning)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedWarnings([...selectedWarnings, warning]);
                        } else {
                          setSelectedWarnings(selectedWarnings.filter(w => w !== warning));
                        }
                      }}
                      className="w-4 h-4 text-sky-600 rounded"
                    />
                    {warning}
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customWarning}
                  onChange={(e) => setCustomWarning(e.target.value)}
                  placeholder="Add custom warning sign..."
                  className="input flex-1"
                />
                <button 
                  type="button" 
                  onClick={handleAddCustomWarning}
                  className="btn btn-secondary"
                  aria-label="Add custom warning sign"
                  title="Add warning"
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>

            {/* Special Monitoring */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Heart className="w-5 h-5 text-pink-500" />
                <h3 className="font-semibold text-gray-900">Special Monitoring Requirements</h3>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                {commonMonitoring.map((item) => (
                  <label key={item} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedMonitoring.includes(item)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedMonitoring([...selectedMonitoring, item]);
                        } else {
                          setSelectedMonitoring(selectedMonitoring.filter(m => m !== item));
                        }
                      }}
                      className="w-4 h-4 text-sky-600 rounded"
                    />
                    {item}
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customMonitoring}
                  onChange={(e) => setCustomMonitoring(e.target.value)}
                  placeholder="Add custom monitoring requirement..."
                  className="input flex-1"
                />
                <button 
                  type="button" 
                  onClick={handleAddCustomMonitoring}
                  className="btn btn-secondary"
                  aria-label="Add custom monitoring requirement"
                  title="Add monitoring"
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>

            {/* Instructions */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <label className="label">Nursing Instructions</label>
                <VoiceDictation scanField="nursingInstructions" scanScope={`post-op-care-plan.${surgery.id}`} scanPatient={patient}
                  value={nursingInstructions || ''}
                  onChange={(val) => form.setValue('nursingInstructions', val)}
                  placeholder="Special nursing care..."
                  rows={3}
                  medicalContext="clinical_notes"
                />
              </div>
              <div className="space-y-2">
                <label className="label">Doctor Instructions</label>
                <VoiceDictation scanField="doctorInstructions" scanScope={`post-op-care-plan.${surgery.id}`} scanPatient={patient}
                  value={doctorInstructions || ''}
                  onChange={(val) => form.setValue('doctorInstructions', val)}
                  placeholder="Medical orders..."
                  rows={3}
                  medicalContext="clinical_notes"
                />
              </div>
              <div className="space-y-2">
                <label className="label">Patient Instructions</label>
                <VoiceDictation scanField="patientInstructions" scanScope={`post-op-care-plan.${surgery.id}`} scanPatient={patient}
                  value={patientInstructions || ''}
                  onChange={(val) => form.setValue('patientInstructions', val)}
                  placeholder="Patient education..."
                  rows={3}
                  medicalContext="clinical_notes"
                />
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-3 pt-4 border-t">
              <button type="button" onClick={close} className="btn btn-secondary flex-1">
                Cancel
              </button>
              <button type="submit" className="btn btn-primary flex-1">
                <Save size={18} />
                {existingPlan ? 'Update Care Plan' : 'Create Care Plan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </Sheet>
  );
}
