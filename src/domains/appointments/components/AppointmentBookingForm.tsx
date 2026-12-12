// Appointment Booking Form Component
// Comprehensive form for scheduling new appointments with all necessary details

import { useState, useEffect } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLiveQuery } from 'dexie-react-hooks';
import { format } from 'date-fns';
import {
  Calendar,
  Clock,
  User,
  Building2,
  MapPin,
  Phone,
  MessageCircle,
  FileText,
  Bell,
  Home,
  Video,
  Stethoscope,
  AlertCircle,
  X,
  Check,
  ChevronRight,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { db } from '../../../database';
import ScanToText from '../../../components/common/ScanToText';
import { appendScanText } from '../../scan-queue/records';
import { useAuth } from '../../../contexts/AuthContext';
import { AsyncButton, Sheet, useActionStatus } from '../../../components/motion';
import { PatientSelector } from '../../../components/patient';
import { HospitalSelector } from '../../../components/hospital';
import { createAppointment, getAvailableSlots } from '../../../services/appointmentService';
import {
  STEP_FIELDS,
  findBookingClashes,
  bookingSlotKey,
  cliniciansWithCurrentUser,
  reminderOffsetsSummary,
  reminderPlanLines,
  type BookingClash,
  type BookingSlot,
} from '../bookingRules';
import { overlappingBlocks } from '../timetable';
import type { AppointmentType, AppointmentPriority, AppointmentLocation, Patient } from '../../../types';
import { patientFullName } from '../../../utils/patientName';

// Form validation schema
const appointmentSchema = z.object({
  patientId: z.string().min(1, 'Please select a patient'),
  hospitalId: z.string().min(1, 'Please select a hospital'),
  appointmentDate: z.string().min(1, 'Please select a date'),
  appointmentTime: z.string().min(1, 'Please select a time'),
  duration: z.coerce.number().min(15).max(120).default(30),
  type: z.enum([
    'follow_up', 'fresh_consultation', 'review', 'procedure',
    'dressing_change', 'suture_removal', 'home_visit', 'telemedicine',
    'pre_operative', 'post_operative', 'emergency', 'other'
  ] as const),
  priority: z.enum(['routine', 'urgent', 'emergency'] as const).default('routine'),
  locationType: z.enum(['hospital', 'home', 'telemedicine'] as const),
  department: z.string().optional(),
  room: z.string().optional(),
  homeAddress: z.string().optional(),
  homeCity: z.string().optional(),
  homeState: z.string().optional(),
  homeLandmarks: z.string().optional(),
  assignedDriverId: z.string().optional(),
  assignedHomeCareGiverId: z.string().optional(),
  clinicianId: z.string().optional(), // Made optional - can be assigned later
  reasonForVisit: z.string().min(1, 'Please provide reason for visit'),
  notes: z.string().optional(),
  patientWhatsApp: z.string().min(10, 'Valid WhatsApp number required'),
  patientPhone: z.string().optional(),
  patientEmail: z.string().email().optional().or(z.literal('')),
  reminderEnabled: z.boolean().default(true),
  relatedEncounterId: z.string().optional(),
  relatedSurgeryId: z.string().optional(),
});

type AppointmentFormData = z.infer<typeof appointmentSchema>;

interface AppointmentBookingFormProps {
  onClose: () => void;
  onSuccess?: (appointmentId: string) => void;
  preselectedPatientId?: string;
  preselectedType?: AppointmentType;
}

const appointmentTypes: { value: AppointmentType; label: string; icon: string }[] = [
  { value: 'fresh_consultation', label: 'Fresh Consultation', icon: '🆕' },
  { value: 'follow_up', label: 'Follow-up Visit', icon: '🔄' },
  { value: 'review', label: 'Routine Review', icon: '📋' },
  { value: 'procedure', label: 'Minor Procedure', icon: '🩺' },
  { value: 'dressing_change', label: 'Dressing Change', icon: '🩹' },
  { value: 'suture_removal', label: 'Suture Removal', icon: '✂️' },
  { value: 'home_visit', label: 'Home Visit', icon: '🏠' },
  { value: 'telemedicine', label: 'Telemedicine', icon: '💻' },
  { value: 'pre_operative', label: 'Pre-operative Assessment', icon: '📝' },
  { value: 'post_operative', label: 'Post-operative Check', icon: '✅' },
  { value: 'emergency', label: 'Emergency', icon: '🚨' },
  { value: 'other', label: 'Other', icon: '📌' },
];

const priorityOptions: { value: AppointmentPriority; label: string; color: string }[] = [
  { value: 'routine', label: 'Routine', color: 'bg-blue-100 text-blue-700' },
  { value: 'urgent', label: 'Urgent', color: 'bg-orange-100 text-orange-700' },
  { value: 'emergency', label: 'Emergency', color: 'bg-red-100 text-red-700' },
];

/** Roles that never see patients themselves: not defaulted as the clinician. */
const NON_CLINICAL_ROLES = new Set(['accountant', 'driver', 'home_care_giver', 'pharmacist', 'lab_scientist']);

const durationOptions = [
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 45, label: '45 min' },
  { value: 60, label: '1 hour' },
  { value: 90, label: '1.5 hours' },
  { value: 120, label: '2 hours' },
];

export default function AppointmentBookingForm({
  onClose,
  onSuccess,
  preselectedPatientId,
  preselectedType,
}: AppointmentBookingFormProps) {
  const { user } = useAuth();
  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const bookFx = useActionStatus();
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [availableSlots, setAvailableSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  // Clash warning: shown on "Next" from step 2 (and re-checked at submit);
  // the user may continue deliberately for that exact slot.
  const [clashes, setClashes] = useState<BookingClash[]>([]);
  const [acceptedClashKey, setAcceptedClashKey] = useState<string | null>(null);

  // Get hospitals for selection
  const hospitals = useLiveQuery(() => db.hospitals.filter(h => h.isActive === true).toArray(), []);

  // Get clinicians (doctors/surgeons)
  // Always includes the signed-in user, so a solo clinician (whose role may
  // not be in the list) is never told "No clinicians registered".
  const clinicianRows = useLiveQuery(() =>
    db.users
      .where('role')
      .anyOf(['surgeon', 'plastic_surgeon', 'doctor', 'consultant', 'anaesthetist', 'nurse', 'dietician', 'physiotherapist'])
      .filter(u => u.isActive)
      .toArray(),
    []
  );
  const clinicians = clinicianRows ? cliniciansWithCurrentUser(clinicianRows, user) : undefined;
  const defaultClinicianId = user && !NON_CLINICAL_ROLES.has(user.role) ? user.id : '';

  // Get drivers and home care givers for home visits
  const drivers = useLiveQuery(() =>
    db.users.where('role').equals('driver').filter(u => u.isActive).toArray(),
    []
  );

  const homeCareGivers = useLiveQuery(() =>
    db.users.where('role').equals('home_care_giver').filter(u => u.isActive).toArray(),
    []
  );

  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    getValues,
    trigger,
    formState: { errors },
  } = useForm<AppointmentFormData>({
    resolver: zodResolver(appointmentSchema) as any,
    defaultValues: {
      patientId: preselectedPatientId || '',
      type: preselectedType || 'follow_up',
      priority: 'routine',
      locationType: 'hospital',
      duration: 30,
      reminderEnabled: true,
      hospitalId: user?.hospitalId || '',
      clinicianId: defaultClinicianId,
    },
  });

  const watchedType = watch('type');
  const watchedLocationType = watch('locationType');
  const watchedDate = watch('appointmentDate');
  const watchedClinicianId = watch('clinicianId');
  const watchedHospitalId = watch('hospitalId');
  const watchedTime = watch('appointmentTime');
  const watchedDuration = watch('duration');
  // Ward rounds and theatre lists in the weekly timetable that this time overlaps.
  const timetableOverlaps = overlappingBlocks(watchedDate, watchedTime, Number(watchedDuration) || 30);

  // Auto-switch location type based on appointment type
  useEffect(() => {
    if (watchedType === 'home_visit') {
      setValue('locationType', 'home');
    } else if (watchedType === 'telemedicine') {
      setValue('locationType', 'telemedicine');
    }
  }, [watchedType, setValue]);

  // Load available slots when date is selected (clinician is optional)
  useEffect(() => {
    const loadSlots = async () => {
      // Load slots when date is selected (clinician is optional now)
      if (watchedDate) {
        setLoadingSlots(true);
        try {
          // Generate default time slots from 8 AM to 6 PM
          const defaultSlots: string[] = [];
          for (let h = 8; h <= 18; h++) {
            defaultSlots.push(`${String(h).padStart(2, '0')}:00`);
            if (h < 18) {
              defaultSlots.push(`${String(h).padStart(2, '0')}:30`);
            }
          }
          
          // If clinician is selected, try to get their specific slots
          if (watchedClinicianId) {
            try {
              const slots = await getAvailableSlots(
                watchedClinicianId,
                new Date(watchedDate),
                watchedHospitalId
              );
              // Use clinician-specific slots if available, otherwise use defaults
              setAvailableSlots(slots.length > 0 ? slots : defaultSlots);
            } catch {
              setAvailableSlots(defaultSlots);
            }
          } else {
            // No clinician selected, use default slots
            setAvailableSlots(defaultSlots);
          }
        } catch (error) {
          console.error('Error loading slots:', error);
          // Fallback to default slots
          const defaultSlots: string[] = [];
          for (let h = 8; h <= 18; h++) {
            defaultSlots.push(`${String(h).padStart(2, '0')}:00`);
            if (h < 18) {
              defaultSlots.push(`${String(h).padStart(2, '0')}:30`);
            }
          }
          setAvailableSlots(defaultSlots);
        }
        setLoadingSlots(false);
      } else {
        // Clear slots if no date selected
        setAvailableSlots([]);
      }
    };
    loadSlots();
  }, [watchedDate, watchedClinicianId, watchedHospitalId]);

  // Load patient details when selected
  useEffect(() => {
    const loadPatient = async () => {
      const patientId = watch('patientId');
      if (patientId) {
        const patient = await db.patients.get(patientId);
        if (patient) {
          setSelectedPatient(patient);
          // Pre-fill contact details
          setValue('patientWhatsApp', patient.phone || '');
          setValue('patientPhone', patient.alternatePhone || patient.phone || '');
          setValue('patientEmail', patient.email || '');
          
          // Pre-fill home address for home visits
          if (watchedLocationType === 'home') {
            setValue('homeAddress', patient.address || '');
            setValue('homeCity', patient.city || '');
            setValue('homeState', patient.state || '');
          }
        }
      }
    };
    loadPatient();
  }, [watch('patientId'), watchedLocationType, setValue, watch]);

  const onSubmit = async (data: AppointmentFormData) => {
    if (!user) {
      toast.error('You must be logged in to book appointments');
      return;
    }

    // Same patient or same clinician at an overlapping time: warn first.
    if (!(await clashCheckPasses())) {
      setStep(2);
      return;
    }

    setIsSubmitting(true);

    try {
      // Build location object
      const location: AppointmentLocation = {
        type: data.locationType,
        hospitalId: data.hospitalId,
        hospitalName: hospitals?.find(h => h.id === data.hospitalId)?.name,
        department: data.department,
        room: data.room,
      };

      if (data.locationType === 'home') {
        location.homeAddress = data.homeAddress;
        location.homeCity = data.homeCity;
        location.homeState = data.homeState;
        location.homeLandmarks = data.homeLandmarks;
        location.assignedDriverId = data.assignedDriverId;
        location.assignedHomeCareGiverId = data.assignedHomeCareGiverId;
        location.homeContactPhone = data.patientPhone || data.patientWhatsApp;
      }

      if (data.locationType === 'telemedicine') {
        location.meetingPlatform = 'video_conference';
      }

      const clinician = data.clinicianId ? clinicians?.find(c => c.id === data.clinicianId) : null;

      const appointment = await createAppointment({
        patientId: data.patientId,
        hospitalId: data.hospitalId,
        appointmentDate: new Date(data.appointmentDate),
        appointmentTime: data.appointmentTime,
        duration: data.duration,
        type: data.type,
        priority: data.priority,
        location,
        reasonForVisit: data.reasonForVisit,
        notes: data.notes,
        clinicianId: data.clinicianId || undefined,
        clinicianName: clinician ? `${clinician.firstName} ${clinician.lastName}` : undefined,
        patientWhatsApp: data.patientWhatsApp,
        patientPhone: data.patientPhone,
        patientEmail: data.patientEmail || undefined,
        reminderEnabled: data.reminderEnabled,
        bookedBy: user.id,
        relatedEncounterId: data.relatedEncounterId,
        relatedSurgeryId: data.relatedSurgeryId,
      });

      toast.success(`Appointment booked successfully! Ref: ${appointment.appointmentNumber}`);
      bookFx.done();
      onSuccess?.(appointment.id);
      onClose();
    } catch (error) {
      console.error('Error booking appointment:', error);
      toast.error('Failed to book appointment. Please try again.');
      bookFx.error();
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle form validation errors
  const onFormError = (formErrors: any) => {
    console.log('Form validation errors:', formErrors);
    const errorMessages = Object.values(formErrors)
      .map((err: any) => err?.message)
      .filter(Boolean);
    if (errorMessages.length > 0) {
      toast.error(`Please fix: ${errorMessages[0]}`);
    }
    bookFx.error();
  };

  const currentSlot = (): BookingSlot => {
    const v = getValues();
    return {
      patientId: v.patientId,
      clinicianId: v.clinicianId || null,
      appointmentDate: v.appointmentDate,
      appointmentTime: v.appointmentTime,
      duration: Number(v.duration) || 30,
    };
  };

  /** True when there is no clash, or the user already accepted this one. */
  const clashCheckPasses = async (): Promise<boolean> => {
    const candidate = currentSlot();
    if (acceptedClashKey === bookingSlotKey(candidate)) return true;
    // Only this patient's and this clinician's bookings can clash.
    const pool = await db.appointments
      .where('patientId').equals(candidate.patientId)
      .or('clinicianId').equals(candidate.clinicianId || '\u0000')
      .toArray()
      .catch(() => []);
    const found = findBookingClashes(candidate, pool);
    setClashes(found);
    return found.length === 0;
  };

  const acceptClash = () => {
    setAcceptedClashKey(bookingSlotKey(currentSlot()));
    setClashes([]);
    setStep(3);
  };

  // Validate the current step's fields before moving on (step 2 used to let
  // the user continue without a time).
  const nextStep = async () => {
    if (step >= 3) return;
    const fields = [...STEP_FIELDS[step as 1 | 2]] as (keyof AppointmentFormData)[];
    const ok = await trigger(fields, { shouldFocus: true });
    if (!ok) {
      toast.error('Please complete the highlighted fields first');
      return;
    }
    if (step === 2 && !(await clashCheckPasses())) return;
    setStep(prev => Math.min(prev + 1, 3));
  };
  const prevStep = () => setStep(prev => Math.max(prev - 1, 1));

  return (
    // Don't close on backdrop click - user must use Cancel or X button
    <Sheet onClose={onClose} label="Book appointment" size="3xl" scroll="content" closeOnBackdrop={false} className="max-h-[95vh] sm:max-h-[90vh]">
      {close => (
      <div className="flex flex-col min-h-0 flex-1" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex-shrink-0 bg-gradient-to-r from-emerald-600 to-teal-600 px-4 sm:px-6 py-3 sm:py-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base sm:text-xl font-bold text-white flex items-center gap-2">
                <Calendar className="w-5 h-5 sm:w-6 sm:h-6" />
                Book Appointment
              </h2>
              <p className="text-emerald-100 text-xs sm:text-sm mt-0.5 sm:mt-1">
                Step {step}/3: {step === 1 ? 'Patient & Type' : step === 2 ? 'Schedule' : 'Contact'}
              </p>
            </div>
            <button
              onClick={close}
              className="text-white/80 hover:text-white p-1.5 sm:p-2 rounded-lg hover:bg-white/10 transition-colors"
              title="Close"
              aria-label="Close booking form"
            >
              <X className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          </div>

          {/* Progress Bar */}
          <div className="flex gap-1.5 sm:gap-2 mt-3 sm:mt-4">
            {[1, 2, 3].map(s => (
              <div
                key={s}
                className={`h-1 sm:h-1.5 flex-1 rounded-full transition-colors ${
                  s <= step ? 'bg-white' : 'bg-white/30'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Form Content */}
        <form onSubmit={handleSubmit(onSubmit as any, onFormError)} className="flex-1 overflow-y-auto">
          <div className="p-4 sm:p-6">
            <AnimatePresence mode="wait">
              {/* Step 1: Patient & Appointment Type */}
              {step === 1 && (
                <motion.div
                  key="step1"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-4 sm:space-y-6"
                >
                  {/* Patient Selection */}
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      <User className="w-4 h-4 inline mr-2" />
                      Select Patient *
                    </label>
                    <Controller
                      name="patientId"
                      control={control}
                      render={({ field }) => (
                        <PatientSelector
                          value={field.value}
                          onChange={field.onChange}
                          placeholder="Search for patient..."
                        />
                      )}
                    />
                    {errors.patientId && (
                      <p className="text-red-500 text-sm mt-1">{errors.patientId.message}</p>
                    )}
                    {selectedPatient && (
                      <div className="mt-2 p-3 bg-emerald-50 rounded-lg border border-emerald-200">
                        <p className="font-medium text-emerald-800">
                          {patientFullName(selectedPatient)}
                        </p>
                        <p className="text-sm text-emerald-600">
                          Hospital No: {selectedPatient.hospitalNumber} | Phone: {selectedPatient.phone}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Hospital Selection */}
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      <Building2 className="w-4 h-4 inline mr-2" />
                      Hospital *
                    </label>
                    <Controller
                      name="hospitalId"
                      control={control}
                      render={({ field }) => (
                        <HospitalSelector
                          value={field.value}
                          onChange={(hospitalId) => field.onChange(hospitalId || '')}
                          placeholder="Search hospital..."
                          required
                          error={errors.hospitalId?.message}
                          showAddNew={true}
                        />
                      )}
                    />
                  </div>

                  {/* Appointment Type */}
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      <Stethoscope className="w-4 h-4 inline mr-2" />
                      Appointment Type *
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {appointmentTypes.map(type => (
                        <label
                          key={type.value}
                          className={`relative flex items-center gap-2 p-3 border rounded-xl cursor-pointer transition-all ${
                            watchedType === type.value
                              ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500'
                              : 'border-gray-200 hover:border-gray-300'
                          }`}
                        >
                          <input
                            type="radio"
                            {...register('type')}
                            value={type.value}
                            className="sr-only"
                          />
                          <span className="text-lg">{type.icon}</span>
                          <span className="text-sm font-medium">{type.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Priority */}
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      <AlertCircle className="w-4 h-4 inline mr-2" />
                      Priority
                    </label>
                    <div className="flex gap-3">
                      {priorityOptions.map(option => (
                        <label
                          key={option.value}
                          className={`relative flex-1 flex items-center justify-center gap-2 p-3 border rounded-xl cursor-pointer transition-all ${
                            watch('priority') === option.value
                              ? `${option.color} border-current ring-2`
                              : 'border-gray-200 hover:border-gray-300'
                          }`}
                        >
                          <input
                            type="radio"
                            {...register('priority')}
                            value={option.value}
                            className="sr-only"
                          />
                          <span className="font-medium">{option.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Reason for Visit */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-sm font-semibold text-gray-700">
                        <FileText className="w-4 h-4 inline mr-2" />
                        Reason for Visit *
                      </label>
                      <ScanToText scanField="reasonForVisit" scanScope="appointment" scanPatient={watch('patientId') || null} onTextRecognized={(t) => setValue('reasonForVisit', appendScanText(getValues('reasonForVisit'), t))} iconOnly size="sm" />
                    </div>
                    <textarea
                      {...register('reasonForVisit')}
                      rows={3}
                      placeholder="Describe the reason for this appointment..."
                      className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                    />
                    {errors.reasonForVisit && (
                      <p className="text-red-500 text-sm mt-1">{errors.reasonForVisit.message}</p>
                    )}
                  </div>
                </motion.div>
              )}

              {/* Step 2: Schedule & Location */}
              {step === 2 && (
                <motion.div
                  key="step2"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-6"
                >
                  {/* Clinician Selection */}
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      <User className="w-4 h-4 inline mr-2" />
                      Clinician/Doctor <span className="text-gray-400 font-normal">(Optional)</span>
                    </label>
                    <select
                      {...register('clinicianId')}
                      className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                    >
                      <option value="">No specific clinician (assign later)</option>
                      {clinicians?.map(clinician => (
                        <option key={clinician.id} value={clinician.id}>
                          Dr. {clinician.firstName} {clinician.lastName} 
                          {clinician.specialization && ` - ${clinician.specialization}`}
                        </option>
                      ))}
                    </select>
                    {clinicians?.length === 0 && (
                      <p className="text-amber-600 text-sm mt-1">No clinicians registered. Appointment can be assigned later.</p>
                    )}
                  </div>

                  {/* Clash warning: same patient or same clinician, overlapping time */}
                  {clashes.length > 0 && (
                    <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-sm text-amber-900" role="alert">
                      <p className="font-semibold flex items-center gap-2">
                        <AlertCircle className="w-4 h-4" /> Possible double booking
                      </p>
                      <ul className="mt-2 space-y-1 list-disc pl-5">
                        {clashes.map((c, i) => (
                          <li key={c.existing.id || i}>
                            {c.reason === 'same_patient'
                              ? 'This patient already has'
                              : `${c.existing.clinicianName ? `Dr. ${c.existing.clinicianName}` : 'This clinician'} already has`}{' '}
                            an appointment at {c.existing.appointmentTime}
                            {c.existing.duration ? ` (${c.existing.duration} min)` : ''}
                            {c.existing.appointmentNumber ? `, ref ${c.existing.appointmentNumber}` : ''}.
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={() => setClashes([])} className="px-3 py-1.5 rounded-lg border border-amber-400 bg-white font-medium">
                          Change the time
                        </button>
                        <button type="button" onClick={acceptClash} className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium">
                          Book anyway
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Date & Time */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-2">
                        <Calendar className="w-4 h-4 inline mr-2" />
                        Appointment Date *
                      </label>
                      <input
                        type="date"
                        {...register('appointmentDate')}
                        min={format(new Date(), 'yyyy-MM-dd')}
                        className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                      />
                      {errors.appointmentDate && (
                        <p className="text-red-500 text-sm mt-1">{errors.appointmentDate.message}</p>
                      )}
                    </div>

                    <div>
                      <label className="block text-sm font-semibold text-gray-700 mb-2">
                        <Clock className="w-4 h-4 inline mr-2" />
                        Appointment Time *
                      </label>
                      {loadingSlots ? (
                        <div className="flex items-center gap-2 px-4 py-3 border border-gray-200 rounded-xl">
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                          <span className="text-gray-500">Loading available slots...</span>
                        </div>
                      ) : !watchedDate ? (
                        <div className="px-4 py-3 border border-gray-200 rounded-xl bg-gray-50 text-gray-500">
                          Please select a date first
                        </div>
                      ) : (
                        <select
                          {...register('appointmentTime')}
                          className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                        >
                          <option value="">Select time...</option>
                          {availableSlots.map(slot => (
                            <option key={slot} value={slot}>{slot}</option>
                          ))}
                        </select>
                      )}
                      {errors.appointmentTime && (
                        <p className="text-red-500 text-sm mt-1">{errors.appointmentTime.message}</p>
                      )}
                    </div>
                  </div>

                  {/* Timetable warning: the time falls in a ward round or theatre list */}
                  {timetableOverlaps.length > 0 && (
                    <div className="p-3 rounded-xl border border-sky-300 bg-sky-50 text-sm text-sky-900" role="alert">
                      <p className="font-semibold flex items-center gap-2">
                        <AlertCircle className="w-4 h-4" /> This time overlaps the timetable
                      </p>
                      <ul className="mt-1 list-disc pl-5">
                        {timetableOverlaps.map(b => (
                          <li key={b.id}>{b.label}</li>
                        ))}
                      </ul>
                      <p className="mt-1 text-xs text-sky-800">You can still book it, but you will be on the ward round or in theatre.</p>
                    </div>
                  )}

                  {/* Duration */}
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      Duration
                    </label>
                    <div className="flex gap-2 flex-wrap">
                      {durationOptions.map(option => (
                        <label
                          key={option.value}
                          className={`relative px-4 py-2 border rounded-xl cursor-pointer transition-all ${
                            watch('duration') === option.value
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                              : 'border-gray-200 hover:border-gray-300'
                          }`}
                        >
                          <input
                            type="radio"
                            {...register('duration', { valueAsNumber: true })}
                            value={option.value}
                            className="sr-only"
                          />
                          {option.label}
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Location Type */}
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      <MapPin className="w-4 h-4 inline mr-2" />
                      Location Type
                    </label>
                    <div className="grid grid-cols-3 gap-3">
                      <label
                        className={`relative flex flex-col items-center gap-2 p-4 border rounded-xl cursor-pointer transition-all ${
                          watchedLocationType === 'hospital'
                            ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500'
                            : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <input
                          type="radio"
                          {...register('locationType')}
                          value="hospital"
                          className="sr-only"
                        />
                        <Building2 className="w-6 h-6 text-emerald-600" />
                        <span className="font-medium">Hospital</span>
                      </label>
                      <label
                        className={`relative flex flex-col items-center gap-2 p-4 border rounded-xl cursor-pointer transition-all ${
                          watchedLocationType === 'home'
                            ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500'
                            : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <input
                          type="radio"
                          {...register('locationType')}
                          value="home"
                          className="sr-only"
                        />
                        <Home className="w-6 h-6 text-orange-600" />
                        <span className="font-medium">Home Visit</span>
                      </label>
                      <label
                        className={`relative flex flex-col items-center gap-2 p-4 border rounded-xl cursor-pointer transition-all ${
                          watchedLocationType === 'telemedicine'
                            ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500'
                            : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <input
                          type="radio"
                          {...register('locationType')}
                          value="telemedicine"
                          className="sr-only"
                        />
                        <Video className="w-6 h-6 text-blue-600" />
                        <span className="font-medium">Telemedicine</span>
                      </label>
                    </div>
                  </div>

                  {/* Hospital-specific fields */}
                  {watchedLocationType === 'hospital' && (
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Department
                        </label>
                        <input
                          type="text"
                          {...register('department')}
                          placeholder="e.g., Surgery OPD"
                          className="w-full px-4 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Room/Office
                        </label>
                        <input
                          type="text"
                          {...register('room')}
                          placeholder="e.g., Room 201"
                          className="w-full px-4 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    </div>
                  )}

                  {/* Home visit fields */}
                  {watchedLocationType === 'home' && (
                    <div className="space-y-4 p-4 bg-orange-50 rounded-xl border border-orange-200">
                      <h4 className="font-semibold text-orange-800 flex items-center gap-2">
                        <Home className="w-4 h-4" />
                        Home Visit Details
                      </h4>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-sm font-medium text-gray-700">
                            Home Address *
                          </label>
                          <ScanToText scanField="homeAddress" scanScope="appointment" scanPatient={watch('patientId') || null} onTextRecognized={(t) => setValue('homeAddress', appendScanText(getValues('homeAddress'), t))} iconOnly size="sm" />
                        </div>
                        <textarea
                          {...register('homeAddress')}
                          rows={2}
                          placeholder="Full home address..."
                          className="w-full px-4 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-orange-500"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">City</label>
                          <input
                            type="text"
                            {...register('homeCity')}
                            className="w-full px-4 py-2 border border-gray-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">State</label>
                          <input
                            type="text"
                            {...register('homeState')}
                            className="w-full px-4 py-2 border border-gray-300 rounded-xl"
                          />
                        </div>
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-sm font-medium text-gray-700">
                            Landmarks/Directions
                          </label>
                          <ScanToText scanField="homeLandmarks" scanScope="appointment" scanPatient={watch('patientId') || null} onTextRecognized={(t) => setValue('homeLandmarks', appendScanText(getValues('homeLandmarks'), t, ' '))} iconOnly size="sm" />
                        </div>
                        <input
                          type="text"
                          {...register('homeLandmarks')}
                          placeholder="Any helpful landmarks or directions..."
                          className="w-full px-4 py-2 border border-gray-300 rounded-xl"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Assign Driver
                          </label>
                          <select
                            {...register('assignedDriverId')}
                            className="w-full px-4 py-2 border border-gray-300 rounded-xl"
                          >
                            <option value="">Select driver...</option>
                            {drivers?.map(driver => (
                              <option key={driver.id} value={driver.id}>
                                {driver.firstName} {driver.lastName}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1">
                            Home Care Giver
                          </label>
                          <select
                            {...register('assignedHomeCareGiverId')}
                            className="w-full px-4 py-2 border border-gray-300 rounded-xl"
                          >
                            <option value="">Select care giver...</option>
                            {homeCareGivers?.map(cg => (
                              <option key={cg.id} value={cg.id}>
                                {cg.firstName} {cg.lastName}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}
                </motion.div>
              )}

              {/* Step 3: Contact & Reminders */}
              {step === 3 && (
                <motion.div
                  key="step3"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-6"
                >
                  <div className="p-4 bg-blue-50 rounded-xl border border-blue-200">
                    <h4 className="font-semibold text-blue-800 flex items-center gap-2 mb-3">
                      <MessageCircle className="w-4 h-4" />
                      Contact Details for Reminders
                    </h4>
                    <p className="text-sm text-blue-600 mb-4">
                      These details will be used to send appointment reminders via WhatsApp and SMS.
                    </p>

                    <div className="space-y-4">
                      <div>
                        <label className="block text-sm font-semibold text-gray-700 mb-1">
                          <Phone className="w-4 h-4 inline mr-1" />
                          WhatsApp Number *
                        </label>
                        <input
                          type="tel"
                          {...register('patientWhatsApp')}
                          placeholder="e.g., 08012345678"
                          className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500"
                        />
                        {errors.patientWhatsApp && (
                          <p className="text-red-500 text-sm mt-1">{errors.patientWhatsApp.message}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Alternative Phone
                        </label>
                        <input
                          type="tel"
                          {...register('patientPhone')}
                          placeholder="Alternative contact number"
                          className="w-full px-4 py-2 border border-gray-300 rounded-xl"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">
                          Email Address
                        </label>
                        <input
                          type="email"
                          {...register('patientEmail')}
                          placeholder="patient@email.com"
                          className="w-full px-4 py-2 border border-gray-300 rounded-xl"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Reminder Settings */}
                  <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200">
                    <h4 className="font-semibold text-emerald-800 flex items-center gap-2 mb-3">
                      <Bell className="w-4 h-4" />
                      Reminder Settings
                    </h4>

                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        {...register('reminderEnabled')}
                        className="w-5 h-5 text-emerald-600 border-gray-300 rounded focus:ring-emerald-500"
                      />
                      <div>
                        <span className="font-medium text-gray-700">Enable Automatic Reminders</span>
                        <p className="text-sm text-gray-500">
                          Patient will receive reminders at {reminderOffsetsSummary()} before the appointment
                        </p>
                      </div>
                    </label>

                    {watch('reminderEnabled') && (
                      <div className="mt-4 p-3 bg-white rounded-lg border border-emerald-200">
                        <p className="text-sm font-medium text-emerald-700 mb-2">
                          Scheduled Reminders:
                        </p>
                        <ul className="text-sm text-gray-600 space-y-1">
                          {reminderPlanLines().map((line) => (
                            <li key={line.text} className="flex items-center gap-2">
                              {line.channels.includes('whatsapp')
                                ? <MessageCircle className="w-4 h-4 text-green-500" />
                                : <Bell className="w-4 h-4 text-blue-500" />}
                              {line.text}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Additional Notes */}
                  <div>
                    <label className="block text-sm font-semibold text-gray-700 mb-2">
                      <FileText className="w-4 h-4 inline mr-2" />
                      Additional Notes
                    </label>
                    <textarea
                      {...register('notes')}
                      rows={3}
                      placeholder="Any additional notes or special instructions..."
                      className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Footer */}
          <div className="flex-shrink-0 px-4 sm:px-6 py-3 sm:py-4 bg-gray-50 border-t flex items-center justify-between">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (step === 1) {
                  close();
                } else {
                  prevStep();
                }
              }}
              className="px-3 sm:px-4 py-2 text-gray-600 hover:text-gray-800 font-medium text-sm sm:text-base"
            >
              {step === 1 ? 'Cancel' : '← Back'}
            </button>

            <div className="flex gap-2 sm:gap-3">
              {step < 3 ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    nextStep();
                  }}
                  className="px-4 sm:px-6 py-2 sm:py-2.5 bg-emerald-600 text-white rounded-xl font-semibold hover:bg-emerald-700 transition-colors flex items-center gap-1.5 sm:gap-2 text-sm sm:text-base"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <AsyncButton
                  type="submit"
                  busy={isSubmitting}
                  status={bookFx.status}
                  workingLabel={<><span className="hidden sm:inline">Booking...</span><span className="sm:hidden">...</span></>}
                  doneLabel="Booked"
                  errorLabel="Appointment not booked"
                  className="px-4 sm:px-6 py-2 sm:py-2.5 bg-emerald-600 text-white rounded-xl font-semibold hover:bg-emerald-700 transition-colors flex items-center gap-1.5 sm:gap-2 disabled:opacity-50 disabled:cursor-not-allowed text-sm sm:text-base"
                >
                  <Check className="w-4 h-4" />
                  <span className="hidden sm:inline">Book Appointment</span>
                  <span className="sm:hidden">Book</span>
                </AsyncButton>
              )}
            </div>
          </div>
        </form>
      </div>
      )}
    </Sheet>
  );
}
