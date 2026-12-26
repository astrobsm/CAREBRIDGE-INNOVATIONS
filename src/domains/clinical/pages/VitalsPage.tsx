import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Save,
  Activity,
  Thermometer,
  Heart,
  Wind,
  Droplets,
  Scale,
  Ruler,
  AlertCircle,
  TrendingUp,
  BarChart3,
  RefreshCw,
  Clock,
  Calendar,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from 'recharts';
import toast from 'react-hot-toast';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { syncRecord, fullSync } from '../../../services/cloudSyncService';
import { recordVitalSignsEarning } from '../../../services/staffEarningsService';
import { EntryTrackingBadge } from '../../../components/common';
import type { EntryTrackingInfo } from '../../../components/common';
import type { VitalSigns, VitalReadingKey, User } from '../../../types';
import { format } from 'date-fns';
import type { GlucoseUnit } from '../../../services/bloodGlucoseService';
import {
  parseGlucoseEntry,
  glucoseLimits,
  fastingHint,
  placeholderFor,
  displayGlucose,
  loadGlucoseUnitPreference,
  saveGlucoseUnitPreference,
} from '../../../services/glucoseEntry';
import { patientFullName } from '../../../utils/patientName';
import UnitNumberField from '../../../components/common/UnitNumberField';
import { ageInYears } from '../../../utils/safeDate';
import { linkEntryTracking } from '../../../utils/linkEntryTracking';
import { bmiBandFromMuac } from '../../nutrition/engine';
import {
  estimateHeight, estimateWeight, isEstimatedHeight, isEstimatedWeight,
  HEIGHT_METHOD_LABEL, WEIGHT_METHOD_LABEL, type HeightMethod, type WeightMethod,
} from '../vitalsEstimate';
import { buildVitalFieldStatus, vitalText, bpText } from '../vitalsFieldStatus';
import VitalNotAvailable from '../components/VitalNotAvailable';

/**
 * Registration options for an optional numeric field.
 *
 * valueAsNumber turns a cleared input into NaN, and z.number() rejects NaN even
 * behind .optional() — so leaving weight, height, pain score or glucose blank
 * failed the whole form, with no message against any visible field. A blank
 * field has to arrive as undefined.
 */
const optionalNumberField = {
  setValueAs: (v: unknown) =>
    v === '' || v === null || v === undefined ? undefined : Number(v),
};

const CORE_VITALS = [
  ['temperature', 'temperature'],
  ['pulse', 'pulse'],
  ['respiratoryRate', 'respiratory rate'],
  ['bloodPressureSystolic', 'systolic pressure'],
  ['bloodPressureDiastolic', 'diastolic pressure'],
  ['oxygenSaturation', 'oxygen saturation'],
] as const;

const vitalsSchema = z
  .object({
    // Required unless marked "Not available" (checked below), and blank until
    // measured: the form used to start at 36.5 / 72 / 16 / 120/80 / 98, so an
    // untouched box saved a normal reading nobody took.
    temperature: z.number().min(30).max(45).optional(),
    pulse: z.number().min(20).max(250).optional(),
    respiratoryRate: z.number().min(5).max(60).optional(),
    bloodPressureSystolic: z.number().min(50).max(300).optional(),
    bloodPressureDiastolic: z.number().min(30).max(200).optional(),
    oxygenSaturation: z.number().min(50).max(100).optional(),
    weight: z.number().min(0.5).max(500).optional(),
    height: z.number().min(20).max(300).optional(),
    // When the patient cannot be weighed or stood: heel to knee, and mid-upper arm circumference.
    kneeHeightCm: z.number().min(25).max(80).optional(),
    muacCm: z.number().min(5).max(70).optional(),
    painScore: z.number().min(0).max(10).optional(),
    // Range-checked against the selected unit in the refinement below, because
    // the limits for mmol/L and mg/dL are eighteen-fold apart.
    bloodGlucose: z.number().optional(),
    bloodGlucoseUnit: z.enum(['mmol/L', 'mg/dL']),
    notes: z.string().optional(),
    vitalsTakenDate: z.string().min(1, 'Date is required'),
    vitalsTakenTime: z.string().min(1, 'Time is required'),
    // Readings marked "Not available" (saved as fieldStatus, never as a number).
    notAvailable: z.array(z.string()).optional(),
  })
  .superRefine((data, ctx) => {
    for (const [key, label] of CORE_VITALS) {
      const v = data[key];
      if ((v === undefined || Number.isNaN(v)) && !(data.notAvailable ?? []).includes(key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `Enter the ${label} or mark it Not available` });
      }
    }
    const entry = parseGlucoseEntry(data.bloodGlucose ?? null, data.bloodGlucoseUnit);
    if (entry.status === 'error') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bloodGlucose'],
        message: entry.error ?? 'Check this blood glucose reading.',
      });
    }
  });

type VitalsFormData = z.infer<typeof vitalsSchema>;

export default function VitalsPage() {
  const { patientId } = useParams<{ patientId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [showCharts, setShowCharts] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  // Which unit the reader of the Previous Readings list wants to see. Follows
  // whatever is selected for entry.

  const patient = useLiveQuery(
    () => patientId ? db.patients.get(patientId) : undefined,
    [patientId]
  );

  // Get more vitals for charting (last 20 readings), sorted by recordedAt descending (newest first)
  const previousVitals = useLiveQuery(
    async () => {
      if (!patientId) return [];
      const allVitals = await db.vitalSigns.where('patientId').equals(patientId).toArray();
      // Sort by recordedAt descending (newest first) and limit to 20
      return allVitals
        .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())
        .slice(0, 20);
    },
    [patientId]
  );

  // Fetch users for entry tracking display
  const users = useLiveQuery(() => db.users.toArray(), []);
  
  // Create a map for quick user lookup
  const usersMap = useMemo(() => {
    const map = new Map<string, User>();
    if (users) {
      users.forEach(u => map.set(u.id!, u));
    }
    return map;
  }, [users]);

  // Helper to get entry tracking info for a vital sign
  const getEntryTracking = (vital: VitalSigns): EntryTrackingInfo | undefined => {
    const recordedByUser = usersMap.get(vital.recordedBy);
    if (recordedByUser) {
      return {
        userId: recordedByUser.id!,
        userName: `${recordedByUser.firstName} ${recordedByUser.lastName}`,
        userRole: recordedByUser.role,
        timestamp: vital.recordedAt,
      };
    }
    return linkEntryTracking(vital.recordedBy, vital.notes, vital.recordedAt);
  };

  // Trigger sync on mount and periodically to ensure cross-device consistency
  useEffect(() => {
    const triggerSync = async () => {
      try {
        await fullSync();
      } catch (err) {
        console.warn('Background sync failed:', err);
      }
    };
    
    // Sync on mount
    triggerSync();
    
    // Set up polling every 2 minutes for this page (reduced from 15 seconds)
    const interval = setInterval(triggerSync, 120000);
    
    return () => clearInterval(interval);
  }, []);

  // Manual sync function
  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      await fullSync();
      toast.success('Data synced successfully!');
    } catch (err) {
      toast.error('Sync failed. Please try again.');
    } finally {
      setIsSyncing(false);
    }
  };

  // Prepare chart data (reverse to show chronological order)
  const chartData = previousVitals
    ? [...previousVitals].reverse().map((v, index) => ({
        index: index + 1,
        time: format(new Date(v.recordedAt), 'MMM d HH:mm'),
        temperature: v.temperature,
        pulse: v.pulse,
        systolic: v.bloodPressureSystolic,
        diastolic: v.bloodPressureDiastolic,
        spo2: v.oxygenSaturation,
        rr: v.respiratoryRate,
      }))
    : [];

  // Default to current date and time
  const now = new Date();
  const defaultDate = format(now, 'yyyy-MM-dd');
  const defaultTime = format(now, 'HH:mm');

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<VitalsFormData>({
    resolver: zodResolver(vitalsSchema),
    defaultValues: {
      // No vital is pre-filled: each is typed from the reading actually taken.
      // Start in whichever unit this user last worked in.
      bloodGlucoseUnit: loadGlucoseUnitPreference(),
      vitalsTakenDate: defaultDate,
      vitalsTakenTime: defaultTime,
    },
  });

  const weight = watch('weight');
  const height = watch('height');

  // "Not available" marks: a reading that could not be taken. Saved in
  // fieldStatus; the reading itself stays empty.
  const notAvailable = (watch('notAvailable') ?? []) as VitalReadingKey[];
  const naChip = (key: VitalReadingKey) => {
    const v = watch(key as 'pulse');
    return (
      <VitalNotAvailable reading={key} marked={notAvailable.includes(key)}
        hasValue={typeof v === 'number' && Number.isFinite(v)}
        onChange={on => setValue('notAvailable', on ? [...notAvailable.filter(x => x !== key), key] : notAvailable.filter(x => x !== key), { shouldValidate: false })} />
    );
  };

  // Weight and height when the patient cannot be weighed or stood (16 Dec
  // 2026): estimated from knee height and MUAC by the nutrition engine's
  // equations. A measured value stays the first choice; an estimate is saved
  // with its method so every other screen can say "est.".
  const [weightMethod, setWeightMethod] = useState<WeightMethod>('measured');
  const [heightMethod, setHeightMethod] = useState<HeightMethod>('measured');
  const [showEstimate, setShowEstimate] = useState(false);
  const kneeHeightCm = watch('kneeHeightCm');
  const muacCm = watch('muacCm');
  const ageYears = patient?.dateOfBirth ? ageInYears(patient.dateOfBirth) : null;
  const sex = patient?.gender === 'male' || patient?.gender === 'female' ? patient.gender : null;
  const heightEst = estimateHeight({ kneeHeightCm, muacCm, ageYears, sex });
  const weightEst = estimateWeight({ kneeHeightCm, muacCm, ageYears, sex });
  // A used estimate follows the tape measurements; cleared, it is dropped.
  useEffect(() => {
    if (weightMethod !== 'knee_height_muac') return;
    if (weightEst.value === null) { setValue('weight', undefined); setWeightMethod('measured'); }
    else if (weight !== weightEst.value) setValue('weight', weightEst.value, { shouldValidate: true });
  }, [weightMethod, weightEst.value, weight, setValue]);
  useEffect(() => {
    if (heightMethod !== 'knee_height') return;
    if (heightEst.value === null) { setValue('height', undefined); setHeightMethod('measured'); }
    else if (height !== heightEst.value) setValue('height', heightEst.value, { shouldValidate: true });
  }, [heightMethod, heightEst.value, height, setValue]);
  const useWeightEstimate = () => {
    if (weightEst.value === null) return;
    setValue('weight', weightEst.value, { shouldValidate: true });
    setWeightMethod('knee_height_muac');
  };
  const useHeightEstimate = () => {
    if (heightEst.value === null) return;
    setValue('height', heightEst.value, { shouldValidate: true });
    setHeightMethod('knee_height');
  };
  const muacBand = bmiBandFromMuac(muacCm ?? null).value;

  const bloodGlucoseUnit = watch('bloodGlucoseUnit') as GlucoseUnit;
  const bloodGlucoseValue = watch('bloodGlucose');

  useEffect(() => {
    saveGlucoseUnitPreference(bloodGlucoseUnit);
  }, [bloodGlucoseUnit]);

  /**
   * Live read of what has been typed, in the unit selected. Drives the
   * conversion line, the range error and the unit-confusion prompt — and is the
   * same function the resolver and the save path use, so the three cannot
   * disagree about what is acceptable.
   */
  const glucoseEntry = useMemo(
    () => parseGlucoseEntry(bloodGlucoseValue ?? null, bloodGlucoseUnit),
    [bloodGlucoseValue, bloodGlucoseUnit],
  );

  const glucoseRange = glucoseLimits(bloodGlucoseUnit);

  const calculateBMI = (): number | undefined => {
    // No BMI from an estimated weight (the nutrition engine's rule): MUAC's band is shown instead.
    if (weightMethod === 'knee_height_muac') return undefined;
    if (weight && height) {
      const heightInMeters = height / 100;
      return parseFloat((weight / (heightInMeters * heightInMeters)).toFixed(1));
    }
    return undefined;
  };

  const getBMICategory = (bmi: number): { label: string; color: string } => {
    if (bmi < 18.5) return { label: 'Underweight', color: 'text-amber-600' };
    if (bmi < 25) return { label: 'Normal', color: 'text-emerald-600' };
    if (bmi < 30) return { label: 'Overweight', color: 'text-amber-600' };
    return { label: 'Obese', color: 'text-red-600' };
  };

  const getVitalStatus = (type: string, value: number | undefined): 'normal' | 'warning' | 'critical' => {
    // Not recorded or "Not available": neutral, never scored.
    if (value === undefined || value === null || !Number.isFinite(value)) return 'normal';
    switch (type) {
      case 'temperature':
        if (value < 35 || value > 39) return 'critical';
        if (value < 36 || value > 38) return 'warning';
        return 'normal';
      case 'pulse':
        if (value < 40 || value > 150) return 'critical';
        if (value < 60 || value > 100) return 'warning';
        return 'normal';
      case 'systolic':
        if (value < 80 || value > 180) return 'critical';
        if (value < 90 || value > 140) return 'warning';
        return 'normal';
      case 'diastolic':
        if (value < 50 || value > 120) return 'critical';
        if (value < 60 || value > 90) return 'warning';
        return 'normal';
      case 'spo2':
        if (value < 90) return 'critical';
        if (value < 95) return 'warning';
        return 'normal';
      case 'rr':
        if (value < 8 || value > 30) return 'critical';
        if (value < 12 || value > 20) return 'warning';
        return 'normal';
      default:
        return 'normal';
    }
  };

  const onSubmit = async (data: VitalsFormData) => {
    if (!patientId || !user) return;
    setIsLoading(true);

    try {
      const bmi = calculateBMI();
      const vitalsId = uuidv4();

      // Build the recordedAt from user-specified date and time
      const recordedAtDate = new Date(`${data.vitalsTakenDate}T${data.vitalsTakenTime}:00`);
      // Fallback to now if the constructed date is invalid
      const validRecordedAt = isNaN(recordedAtDate.getTime()) ? new Date() : recordedAtDate;

      const fieldStatus = buildVitalFieldStatus((data.notAvailable ?? []) as VitalReadingKey[], {
        temperature: data.temperature, pulse: data.pulse, respiratoryRate: data.respiratoryRate,
        bloodPressureSystolic: data.bloodPressureSystolic, bloodPressureDiastolic: data.bloodPressureDiastolic,
        oxygenSaturation: data.oxygenSaturation, painScore: data.painScore,
        bloodGlucose: glucoseEntry.status === 'ok' ? glucoseEntry.mmolL ?? undefined : undefined,
      });

      const vitals: VitalSigns = {
        id: vitalsId,
        patientId,
        temperature: data.temperature,
        pulse: data.pulse,
        respiratoryRate: data.respiratoryRate,
        bloodPressureSystolic: data.bloodPressureSystolic,
        bloodPressureDiastolic: data.bloodPressureDiastolic,
        oxygenSaturation: data.oxygenSaturation,
        weight: data.weight,
        height: data.height,
        bmi,
        ...(data.weight != null ? { weightMethod } : {}),
        ...(data.height != null ? { heightMethod } : {}),
        ...(data.kneeHeightCm != null ? { kneeHeightCm: data.kneeHeightCm } : {}),
        ...(data.muacCm != null ? { muacCm: data.muacCm } : {}),
        painScore: data.painScore,
        ...(fieldStatus ? { fieldStatus } : {}),
        // Stored canonically in mmol/L, whichever unit it was entered in.
        // parseGlucoseEntry did the conversion and the range check already; a
        // reading it did not accept is not written.
        bloodGlucose: glucoseEntry.status === 'ok' ? glucoseEntry.mmolL ?? undefined : undefined,
        notes: data.notes,
        recordedBy: user.id,
        recordedAt: validRecordedAt,
      };

      await db.vitalSigns.add(vitals);
      await syncRecord('vitalSigns', vitals as unknown as Record<string, unknown>);

      // Record staff earnings for vital signs entry (₦500)
      // Tracking info (user, time, location) is stored in the billing record
      try {
        await recordVitalSignsEarning(
          vitalsId,
          patientId,
          user.id!,
          `${user.firstName} ${user.lastName}`,
          user.role,
          patient?.registeredHospitalId || user.hospitalId || 'hospital-1'
        );
      } catch (earningsError) {
        console.warn('Failed to record vital signs earnings:', earningsError);
      }

      toast.success('Vital signs recorded successfully!');
      navigate(`/patients/${patientId}`);
    } catch (error) {
      console.error('Error recording vitals:', error);
      toast.error('Failed to record vital signs');
    } finally {
      setIsLoading(false);
    }
  };

  if (!patient) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500">Loading patient...</p>
      </div>
    );
  }

  const bmi = calculateBMI();

  return (
    <div className="max-w-4xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <button
          onClick={() => navigate(`/patients/${patientId}`)}
          className="flex items-center gap-2 text-gray-600 hover:text-gray-900 mb-4"
        >
          <ArrowLeft size={18} />
          Back to Patient
        </button>
        
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-3">
              <Activity className="w-7 h-7 text-emerald-500" />
              Record Vital Signs
            </h1>
            <p className="text-sm sm:text-base text-gray-600 mt-1">
              Patient: {patientFullName(patient)} ({patient.hospitalNumber})
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowCharts(!showCharts)}
              className={`btn ${showCharts ? 'btn-primary' : 'btn-secondary'} flex items-center gap-2`}
            >
              <BarChart3 size={18} />
              {showCharts ? 'Hide Charts' : 'Show Charts'}
            </button>
            <button
              onClick={handleManualSync}
              disabled={isSyncing}
              className="btn btn-secondary flex items-center gap-2"
              title="Sync with cloud"
            >
              <RefreshCw size={18} className={isSyncing ? 'animate-spin' : ''} />
              {isSyncing ? 'Syncing...' : 'Sync'}
            </button>
          </div>
        </div>
      </div>

      {/* Vital Signs Trend Charts */}
      <AnimatePresence>
        {showCharts && chartData.length > 1 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="mb-6"
          >
            <div className="card">
              <div className="card-header flex items-center gap-3">
                <TrendingUp className="w-5 h-5 text-blue-500" />
                <h2 className="font-semibold text-gray-900">Vital Signs Trends</h2>
                <span className="text-sm text-gray-500">({chartData.length} readings)</span>
              </div>
              <div className="card-body">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Heart Rate & Blood Pressure Chart */}
                  <div className="bg-gray-50 rounded-lg p-4">
                    <h3 className="text-sm font-medium text-gray-700 mb-3 flex items-center gap-2">
                      <Heart size={16} className="text-red-500" />
                      Heart Rate & Blood Pressure
                    </h3>
                    <div className="h-48">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                          <XAxis 
                            dataKey="time" 
                            fontSize={10} 
                            tick={{ fill: '#6b7280' }}
                            tickLine={false}
                          />
                          <YAxis 
                            fontSize={10} 
                            tick={{ fill: '#6b7280' }}
                            tickLine={false}
                            domain={[40, 180]}
                          />
                          <Tooltip 
                            contentStyle={{ 
                              backgroundColor: '#1f2937', 
                              border: 'none', 
                              borderRadius: '8px',
                              color: 'white'
                            }}
                          />
                          <Legend fontSize={10} />
                          <ReferenceLine y={100} stroke="#ef4444" strokeDasharray="5 5" opacity={0.5} />
                          <ReferenceLine y={60} stroke="#f59e0b" strokeDasharray="5 5" opacity={0.5} />
                          <Line 
                            type="monotone" 
                            dataKey="pulse" 
                            name="Pulse (bpm)"
                            stroke="#ef4444" 
                            strokeWidth={2}
                            dot={{ fill: '#ef4444', strokeWidth: 0, r: 3 }}
                            activeDot={{ r: 5 }}
                          />
                          <Line 
                            type="monotone" 
                            dataKey="systolic" 
                            name="Systolic BP"
                            stroke="#8b5cf6" 
                            strokeWidth={2}
                            dot={{ fill: '#8b5cf6', strokeWidth: 0, r: 3 }}
                            activeDot={{ r: 5 }}
                          />
                          <Line 
                            type="monotone" 
                            dataKey="diastolic" 
                            name="Diastolic BP"
                            stroke="#06b6d4" 
                            strokeWidth={2}
                            dot={{ fill: '#06b6d4', strokeWidth: 0, r: 3 }}
                            activeDot={{ r: 5 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Temperature & SpO2 Chart */}
                  <div className="bg-gray-50 rounded-lg p-4">
                    <h3 className="text-sm font-medium text-gray-700 mb-3 flex items-center gap-2">
                      <Thermometer size={16} className="text-orange-500" />
                      Temperature & Oxygen Saturation
                    </h3>
                    <div className="h-48">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                          <XAxis 
                            dataKey="time" 
                            fontSize={10} 
                            tick={{ fill: '#6b7280' }}
                            tickLine={false}
                          />
                          <YAxis 
                            yAxisId="temp"
                            fontSize={10} 
                            tick={{ fill: '#6b7280' }}
                            tickLine={false}
                            domain={[35, 40]}
                            orientation="left"
                          />
                          <YAxis 
                            yAxisId="spo2"
                            fontSize={10} 
                            tick={{ fill: '#6b7280' }}
                            tickLine={false}
                            domain={[85, 100]}
                            orientation="right"
                          />
                          <Tooltip 
                            contentStyle={{ 
                              backgroundColor: '#1f2937', 
                              border: 'none', 
                              borderRadius: '8px',
                              color: 'white'
                            }}
                          />
                          <Legend fontSize={10} />
                          <ReferenceLine yAxisId="temp" y={37.5} stroke="#f59e0b" strokeDasharray="5 5" opacity={0.5} />
                          <ReferenceLine yAxisId="spo2" y={95} stroke="#22c55e" strokeDasharray="5 5" opacity={0.5} />
                          <Line 
                            yAxisId="temp"
                            type="monotone" 
                            dataKey="temperature" 
                            name="Temp (°C)"
                            stroke="#f97316" 
                            strokeWidth={2}
                            dot={{ fill: '#f97316', strokeWidth: 0, r: 3 }}
                            activeDot={{ r: 5 }}
                          />
                          <Line 
                            yAxisId="spo2"
                            type="monotone" 
                            dataKey="spo2" 
                            name="SpO2 (%)"
                            stroke="#22c55e" 
                            strokeWidth={2}
                            dot={{ fill: '#22c55e', strokeWidth: 0, r: 3 }}
                            activeDot={{ r: 5 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Respiratory Rate Chart */}
                  <div className="bg-gray-50 rounded-lg p-4 lg:col-span-2">
                    <h3 className="text-sm font-medium text-gray-700 mb-3 flex items-center gap-2">
                      <Wind size={16} className="text-blue-500" />
                      Respiratory Rate Trend
                    </h3>
                    <div className="h-36">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                          <XAxis 
                            dataKey="time" 
                            fontSize={10} 
                            tick={{ fill: '#6b7280' }}
                            tickLine={false}
                          />
                          <YAxis 
                            fontSize={10} 
                            tick={{ fill: '#6b7280' }}
                            tickLine={false}
                            domain={[8, 30]}
                          />
                          <Tooltip 
                            contentStyle={{ 
                              backgroundColor: '#1f2937', 
                              border: 'none', 
                              borderRadius: '8px',
                              color: 'white'
                            }}
                          />
                          <Legend fontSize={10} />
                          <ReferenceLine y={20} stroke="#f59e0b" strokeDasharray="5 5" opacity={0.5} />
                          <ReferenceLine y={12} stroke="#22c55e" strokeDasharray="5 5" opacity={0.5} />
                          <Line 
                            type="monotone" 
                            dataKey="rr" 
                            name="Resp. Rate (breaths/min)"
                            stroke="#3b82f6" 
                            strokeWidth={2}
                            dot={{ fill: '#3b82f6', strokeWidth: 0, r: 3 }}
                            activeDot={{ r: 5 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>

                {/* Legend for reference lines */}
                <div className="mt-4 flex flex-wrap gap-4 text-xs text-gray-500">
                  <div className="flex items-center gap-1">
                    <div className="w-4 h-0.5 bg-amber-500 opacity-50" style={{ borderStyle: 'dashed' }}></div>
                    <span>Warning threshold</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="w-4 h-0.5 bg-green-500 opacity-50" style={{ borderStyle: 'dashed' }}></div>
                    <span>Normal threshold</span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {chartData.length <= 1 && showCharts && (
        <div className="mb-6 card">
          <div className="card-body text-center py-8">
            <BarChart3 className="w-12 h-12 text-gray-300 mx-auto mb-3" />
            <p className="text-gray-500">Charts will appear after recording at least 2 vital sign entries.</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* Vitals Form */}
        <div className="lg:col-span-2">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 sm:space-y-6">
            {/* Date & Time of Vitals */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="card"
            >
              <div className="card-header flex items-center gap-3">
                <Clock className="w-5 h-5 text-indigo-500" />
                <h2 className="font-semibold text-gray-900">Date & Time Vitals Were Taken</h2>
              </div>
              <div className="card-body grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label flex items-center gap-2">
                    <Calendar size={16} className="text-indigo-500" />
                    Date *
                  </label>
                  <input
                    type="date"
                    {...register('vitalsTakenDate')}
                    className={`input ${errors.vitalsTakenDate ? 'input-error' : ''}`}
                    max={format(new Date(), 'yyyy-MM-dd')}
                  />
                  {errors.vitalsTakenDate && (
                    <p className="text-sm text-red-500 mt-1">{errors.vitalsTakenDate.message}</p>
                  )}
                </div>
                <div>
                  <label className="label flex items-center gap-2">
                    <Clock size={16} className="text-indigo-500" />
                    Time *
                  </label>
                  <input
                    type="time"
                    {...register('vitalsTakenTime')}
                    className={`input ${errors.vitalsTakenTime ? 'input-error' : ''}`}
                  />
                  {errors.vitalsTakenTime && (
                    <p className="text-sm text-red-500 mt-1">{errors.vitalsTakenTime.message}</p>
                  )}
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-gray-500">
                    Specify the exact date and time when these vital signs were measured. Defaults to current date/time.
                  </p>
                </div>
              </div>
            </motion.div>

            {/* Core Vitals */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="card"
            >
              <div className="card-header flex items-center gap-3">
                <Heart className="w-5 h-5 text-red-500" />
                <h2 className="font-semibold text-gray-900">Core Vital Signs</h2>
              </div>
              <div className="card-body grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label flex items-center gap-2">
                    <Thermometer size={16} className="text-orange-500" />
                    Temperature *
                  </label>
                  {/* Stored in °C as always; typed in °C or °F. */}
                  <Controller
                    name="temperature"
                    control={control}
                    render={({ field }) => (
                      <UnitNumberField
                        analyte="temperature"
                        storedUnit="°C"
                        step="0.1"
                        value={field.value}
                        onChange={t => field.onChange(t === '' ? undefined : Number(t))}
                        className={`input ${errors.temperature ? 'input-error' : ''}`}
                      />
                    )}
                  />
                  {naChip('temperature')}
                  {errors.temperature && (
                    <p className="text-sm text-red-500 mt-1">{errors.temperature.message}</p>
                  )}
                </div>

                <div>
                  <label className="label flex items-center gap-2">
                    <Heart size={16} className="text-red-500" />
                    Pulse (bpm) *
                  </label>
                  <input
                    type="number"
                    {...register('pulse', optionalNumberField)}
                    className={`input ${errors.pulse ? 'input-error' : ''}`}
                  />
                  {naChip('pulse')}
                  {errors.pulse && (
                    <p className="text-sm text-red-500 mt-1">{errors.pulse.message}</p>
                  )}
                </div>

                <div>
                  <label className="label flex items-center gap-2">
                    <Wind size={16} className="text-blue-500" />
                    Respiratory Rate (breaths/min) *
                  </label>
                  <input
                    type="number"
                    {...register('respiratoryRate', optionalNumberField)}
                    className={`input ${errors.respiratoryRate ? 'input-error' : ''}`}
                  />
                  {naChip('respiratoryRate')}
                  {errors.respiratoryRate && (
                    <p className="text-sm text-red-500 mt-1">{errors.respiratoryRate.message}</p>
                  )}
                </div>

                <div>
                  <label className="label flex items-center gap-2">
                    <Droplets size={16} className="text-sky-500" />
                    Oxygen Saturation (%) *
                  </label>
                  <input
                    type="number"
                    {...register('oxygenSaturation', optionalNumberField)}
                    className={`input ${errors.oxygenSaturation ? 'input-error' : ''}`}
                  />
                  {naChip('oxygenSaturation')}
                  {errors.oxygenSaturation && (
                    <p className="text-sm text-red-500 mt-1">{errors.oxygenSaturation.message}</p>
                  )}
                </div>

                <div>
                  <label className="label">Systolic BP (mmHg) *</label>
                  <input
                    type="number"
                    {...register('bloodPressureSystolic', optionalNumberField)}
                    className={`input ${errors.bloodPressureSystolic ? 'input-error' : ''}`}
                  />
                  {naChip('bloodPressureSystolic')}
                  {errors.bloodPressureSystolic && (
                    <p className="text-sm text-red-500 mt-1">{errors.bloodPressureSystolic.message}</p>
                  )}
                </div>

                <div>
                  <label className="label">Diastolic BP (mmHg) *</label>
                  <input
                    type="number"
                    {...register('bloodPressureDiastolic', optionalNumberField)}
                    className={`input ${errors.bloodPressureDiastolic ? 'input-error' : ''}`}
                  />
                  {naChip('bloodPressureDiastolic')}
                  {errors.bloodPressureDiastolic && (
                    <p className="text-sm text-red-500 mt-1">{errors.bloodPressureDiastolic.message}</p>
                  )}
                </div>
              </div>
            </motion.div>

            {/* Additional Measurements */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="card"
            >
              <div className="card-header flex items-center gap-3">
                <Scale className="w-5 h-5 text-purple-500" />
                <h2 className="font-semibold text-gray-900">Additional Measurements</h2>
              </div>
              <div className="card-body grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label flex items-center gap-2">
                    <Scale size={16} className="text-purple-500" />
                    Weight
                    {weightMethod === 'knee_height_muac' && (
                      <span className="text-xs font-normal text-amber-700" data-testid="weight-estimated">({WEIGHT_METHOD_LABEL})</span>
                    )}
                  </label>
                  {/* Stored in kg as always; typed in kg or lb. */}
                  <Controller
                    name="weight"
                    control={control}
                    render={({ field }) => (
                      <UnitNumberField
                        analyte="weight"
                        storedUnit="kg"
                        step="0.1"
                        value={field.value}
                        onChange={t => { field.onChange(optionalNumberField.setValueAs(t)); setWeightMethod('measured'); }}
                        className="input"
                      />
                    )}
                  />
                </div>

                <div>
                  <label className="label flex items-center gap-2">
                    <Ruler size={16} className="text-indigo-500" />
                    Height
                    {heightMethod === 'knee_height' && (
                      <span className="text-xs font-normal text-amber-700" data-testid="height-estimated">({HEIGHT_METHOD_LABEL})</span>
                    )}
                  </label>
                  {/* Stored in cm as always; typed in cm or inches. */}
                  <Controller
                    name="height"
                    control={control}
                    render={({ field }) => (
                      <UnitNumberField
                        analyte="height"
                        storedUnit="cm"
                        step="0.1"
                        value={field.value}
                        onChange={t => { field.onChange(optionalNumberField.setValueAs(t)); setHeightMethod('measured'); }}
                        className="input"
                      />
                    )}
                  />
                </div>

                {/* Cannot weigh or stand the patient: estimate from knee height and MUAC. */}
                <div className="sm:col-span-2" data-testid="body-estimate">
                  {!showEstimate ? (
                    <button type="button" onClick={() => setShowEstimate(true)}
                      className="text-sm font-medium text-indigo-700 hover:underline" data-testid="open-body-estimate">
                      Can&rsquo;t weigh or stand the patient? Estimate from knee height and MUAC
                    </button>
                  ) : (
                    <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 space-y-3">
                      <p className="text-sm text-gray-700">
                        Measure the <strong>knee height</strong> (heel to the top of the knee, with the knee and ankle each bent at 90&deg;)
                        and the <strong>MUAC</strong> (mid-upper arm circumference, halfway between shoulder tip and elbow).
                        Weigh and measure instead whenever you can.
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="label" htmlFor="knee-height">Knee height (cm)</label>
                          <input id="knee-height" type="number" step="0.1" inputMode="decimal" className="input"
                            {...register('kneeHeightCm', optionalNumberField)} />
                          {errors.kneeHeightCm && <p className="text-xs text-red-600 mt-1">Knee height is usually 40&ndash;65 cm in an adult.</p>}
                        </div>
                        <div>
                          <label className="label" htmlFor="muac">MUAC (cm)</label>
                          <input id="muac" type="number" step="0.1" inputMode="decimal" className="input"
                            {...register('muacCm', optionalNumberField)} />
                          {errors.muacCm && <p className="text-xs text-red-600 mt-1">Check the MUAC (5&ndash;70 cm).</p>}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="rounded border bg-white p-2 text-sm" data-testid="estimated-weight">
                          <div className="text-gray-500">Estimated weight</div>
                          {weightEst.value !== null ? (
                            <>
                              <div className="text-lg font-semibold">{weightEst.value} kg</div>
                              <div className="text-xs text-gray-500">{weightEst.equation}</div>
                              <button type="button" onClick={useWeightEstimate} disabled={weightMethod === 'knee_height_muac'}
                                className="mt-1 text-xs font-medium text-indigo-700 hover:underline disabled:text-gray-400 disabled:no-underline">
                                {weightMethod === 'knee_height_muac' ? 'In use as the weight' : 'Use as the weight'}
                              </button>
                            </>
                          ) : <div className="text-xs text-gray-600">{weightEst.reason}</div>}
                        </div>
                        <div className="rounded border bg-white p-2 text-sm" data-testid="estimated-height">
                          <div className="text-gray-500">Estimated height</div>
                          {heightEst.value !== null ? (
                            <>
                              <div className="text-lg font-semibold">{heightEst.value} cm</div>
                              <div className="text-xs text-gray-500">{heightEst.equation}</div>
                              <button type="button" onClick={useHeightEstimate} disabled={heightMethod === 'knee_height'}
                                className="mt-1 text-xs font-medium text-indigo-700 hover:underline disabled:text-gray-400 disabled:no-underline">
                                {heightMethod === 'knee_height' ? 'In use as the height' : 'Use as the height'}
                              </button>
                            </>
                          ) : <div className="text-xs text-gray-600">{heightEst.reason}</div>}
                        </div>
                      </div>
                      <p className="text-xs text-gray-500">
                        Predicted, not measured: the equations were derived in US adults and carry an error of several kilograms
                        and centimetres. Weigh the patient as soon as it is possible.
                      </p>
                    </div>
                  )}
                </div>

                {weightMethod === 'knee_height_muac' && (
                  <div className="sm:col-span-2 p-3 bg-amber-50 rounded-lg text-sm text-amber-900" data-testid="bmi-from-muac">
                    No BMI from an estimated weight.{' '}
                    {muacBand === 'bmi_likely_below_20' ? 'MUAC under 23.5 cm: BMI is likely under 20.'
                      : muacBand === 'bmi_likely_above_30' ? 'MUAC over 32 cm: BMI is likely over 30.'
                        : 'MUAC 23.5–32 cm: the BMI band cannot be told from MUAC.'}
                  </div>
                )}

                {bmi && (
                  <div className="sm:col-span-2 p-4 bg-gray-50 rounded-lg">
                    <div className="flex items-center justify-between">
                      <span className="text-gray-600">Calculated BMI:</span>
                      <div className="flex items-center gap-2">
                        <span className="text-xl font-bold">{bmi}</span>
                        <span className={`font-medium ${getBMICategory(bmi).color}`}>
                          ({getBMICategory(bmi).label})
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label className="label flex items-center gap-2">
                    <AlertCircle size={16} className="text-amber-500" />
                    Pain Score (0-10)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="10"
                    {...register('painScore', optionalNumberField)}
                    className="input"
                  />
                  <div className="flex justify-between text-xs text-gray-500 mt-1">
                    <span>No pain</span>
                    <span>Worst pain</span>
                  </div>
                  {naChip('painScore')}
                </div>

                <div>
                  <label className="label">Blood Glucose</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      step={glucoseRange.step}
                      min={glucoseRange.min}
                      max={glucoseRange.max}
                      {...register('bloodGlucose', optionalNumberField)}
                      className={`input flex-1 ${
                        glucoseEntry.status === 'error' ? 'border-red-400' : ''
                      }`}
                      placeholder={placeholderFor(bloodGlucoseUnit)}
                      aria-label={`Blood glucose in ${bloodGlucoseUnit}`}
                    />
                    <select
                      {...register('bloodGlucoseUnit')}
                      className="input w-28"
                      title="Blood glucose unit"
                      aria-label="Blood glucose unit"
                    >
                      <option value="mmol/L">mmol/L</option>
                      <option value="mg/dL">mg/dL</option>
                    </select>
                  </div>
                  {naChip('bloodGlucose')}

                  {/* The same number in the other unit, so the entry can be
                      eyeballed against whichever scale the reader thinks in. */}
                  {glucoseEntry.status === 'ok' && (
                    <p className="text-xs text-gray-600 mt-1">
                      = {bloodGlucoseUnit === 'mmol/L'
                        ? displayGlucose(glucoseEntry.mmolL!, 'mg/dL')
                        : displayGlucose(glucoseEntry.mmolL!, 'mmol/L')}
                      <span className="text-gray-400"> · stored as {glucoseEntry.mmolL!.toFixed(1)} mmol/L</span>
                    </p>
                  )}

                  {glucoseEntry.error && (
                    <p className="text-xs text-red-600 mt-1 flex items-start gap-1">
                      <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" />
                      <span>{glucoseEntry.error}</span>
                    </p>
                  )}

                  {glucoseEntry.warning && (
                    <p className="text-xs text-amber-700 mt-1 flex items-start gap-1">
                      <AlertCircle className="w-3.5 h-3.5 mt-px shrink-0" />
                      <span>{glucoseEntry.warning}</span>
                    </p>
                  )}

                  {/* Offered, never applied automatically: both readings of an
                      ambiguous glucose are clinically meaningful. */}
                  {glucoseEntry.suggestUnit && (
                    <button
                      type="button"
                      onClick={() => setValue('bloodGlucoseUnit', glucoseEntry.suggestUnit!, {
                        shouldValidate: true,
                      })}
                      className="text-xs mt-1 px-2 py-1 rounded border border-primary text-primary hover:bg-primary/5"
                    >
                      Switch to {glucoseEntry.suggestUnit}
                    </button>
                  )}

                  <p className="text-xs text-gray-500 mt-1">
                    Normal fasting: {fastingHint(bloodGlucoseUnit)}
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="label">Notes</label>
                  <textarea
                    {...register('notes')}
                    rows={3}
                    className="input"
                    placeholder="Any additional observations..."
                  />
                </div>
              </div>
            </motion.div>

            {/* Submit Button */}
            <div className="flex justify-end gap-4">
              <button
                type="button"
                onClick={() => navigate(`/patients/${patientId}`)}
                className="btn btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isLoading}
                className="btn btn-primary"
              >
                {isLoading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Save size={18} />
                    Save Vitals
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Previous Vitals */}
        <div>
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="card sticky top-6"
          >
            <div className="card-header">
              <h2 className="font-semibold text-gray-900">Previous Readings</h2>
            </div>
            <div className="divide-y divide-gray-200 max-h-[600px] overflow-y-auto">
              {previousVitals && previousVitals.length > 0 ? (
                previousVitals.map((vital) => (
                  <div key={vital.id} className="p-4">
                    <p className="text-xs text-gray-500 mb-1">
                      {format(new Date(vital.recordedAt), 'MMM d, yyyy h:mm a')}
                    </p>
                    {/* Entry Tracking Badge */}
                    {getEntryTracking(vital) && (
                      <div className="mb-2">
                        <EntryTrackingBadge 
                          tracking={getEntryTracking(vital)!} 
                          mode="compact" 
                        />
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <div className="flex justify-between">
                        <span className="text-gray-500">Temp:</span>
                        <span className={`font-medium ${
                          getVitalStatus('temperature', vital.temperature) === 'critical' ? 'text-red-600' :
                          getVitalStatus('temperature', vital.temperature) === 'warning' ? 'text-amber-600' :
                          'text-gray-900'
                        }`}>
                          {vitalText(vital, 'temperature', '°C')}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">Pulse:</span>
                        <span className={`font-medium ${
                          getVitalStatus('pulse', vital.pulse) === 'critical' ? 'text-red-600' :
                          getVitalStatus('pulse', vital.pulse) === 'warning' ? 'text-amber-600' :
                          'text-gray-900'
                        }`}>
                          {vitalText(vital, 'pulse')}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">BP:</span>
                        <span className="font-medium text-gray-900">
                          {bpText(vital)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">SpO2:</span>
                        <span className={`font-medium ${
                          getVitalStatus('spo2', vital.oxygenSaturation) === 'critical' ? 'text-red-600' :
                          getVitalStatus('spo2', vital.oxygenSaturation) === 'warning' ? 'text-amber-600' :
                          'text-gray-900'
                        }`}>
                          {vitalText(vital, 'oxygenSaturation', '%')}
                        </span>
                      </div>
                      {typeof vital.weight === 'number' && (
                        <div className="flex justify-between col-span-2" data-testid="previous-weight">
                          <span className="text-gray-500">Weight / height:</span>
                          <span className="font-medium text-gray-900">
                            {vital.weight} kg{isEstimatedWeight(vital) ? ' (est.)' : ''}
                            {typeof vital.height === 'number' ? ` · ${vital.height} cm${isEstimatedHeight(vital) ? ' (est.)' : ''}` : ''}
                          </span>
                        </div>
                      )}
                      {typeof vital.bloodGlucose === 'number' && (
                        <div className="flex justify-between col-span-2">
                          <span className="text-gray-500">Glucose:</span>
                          <span className="font-medium text-gray-900">
                            {displayGlucose(vital.bloodGlucose, bloodGlucoseUnit)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-6 text-center">
                  <Activity className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                  <p className="text-gray-500 text-sm">No previous vitals recorded</p>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
