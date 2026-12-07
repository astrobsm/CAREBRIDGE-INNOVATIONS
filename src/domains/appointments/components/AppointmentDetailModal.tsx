// Appointment Detail Modal
// Shows full appointment details with action buttons

import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { format, differenceInMinutes, differenceInHours, isPast } from 'date-fns';
import {
  X,
  Calendar,
  Clock,
  User,
  Phone,
  Mail,
  MessageCircle,
  Building2,
  Home,
  Video,
  Bell,
  CheckCircle,
  XCircle,
  UserX,
  AlertTriangle,
  Activity,
  Stethoscope,
  CalendarClock,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { Sheet } from '../../../components/motion';
import toast from 'react-hot-toast';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import {
  checkInPatient,
  completeAppointment,
  markNoShow,
  cancelAppointment,
  rescheduleAppointment,
} from '../../../services/appointmentService';
import type { Appointment, AppointmentStatus } from '../../../types';
import WhatsAppReminder from './WhatsAppReminder';
import { patientFullName } from '../../../utils/patientName';
import { actorName } from '../../surgery/journey/surgeryWrite';
import { findBookingClashes, bookingSlotKey } from '../bookingRules';
import {
  RESCHEDULE_REASONS,
  canReschedule,
  dateFromInput,
  dateToInput,
  reasonText,
  rescheduleNoteLine,
  rescheduleProblem,
  rescheduleWhatsAppText,
  rescheduleWhatsAppUrl,
} from '../reschedule';

interface AppointmentDetailModalProps {
  appointment: Appointment;
  onClose: () => void;
  onUpdate?: () => void;
}

const statusColors: Record<AppointmentStatus, { bg: string; text: string; icon: React.ReactNode }> = {
  scheduled: { bg: 'bg-blue-100', text: 'text-blue-700', icon: <Calendar className="w-4 h-4" /> },
  confirmed: { bg: 'bg-green-100', text: 'text-green-700', icon: <CheckCircle className="w-4 h-4" /> },
  checked_in: { bg: 'bg-purple-100', text: 'text-purple-700', icon: <User className="w-4 h-4" /> },
  in_progress: { bg: 'bg-yellow-100', text: 'text-yellow-700', icon: <Activity className="w-4 h-4" /> },
  completed: { bg: 'bg-emerald-100', text: 'text-emerald-700', icon: <CheckCircle className="w-4 h-4" /> },
  no_show: { bg: 'bg-red-100', text: 'text-red-700', icon: <UserX className="w-4 h-4" /> },
  cancelled: { bg: 'bg-gray-100', text: 'text-gray-500', icon: <XCircle className="w-4 h-4" /> },
  rescheduled: { bg: 'bg-orange-100', text: 'text-orange-700', icon: <Calendar className="w-4 h-4" /> },
};

const typeLabels: Record<string, string> = {
  follow_up: 'Follow-up Visit',
  fresh_consultation: 'Fresh Consultation',
  review: 'Routine Review',
  procedure: 'Minor Procedure',
  dressing_change: 'Dressing Change',
  suture_removal: 'Suture Removal',
  home_visit: 'Home Visit',
  telemedicine: 'Telemedicine',
  pre_operative: 'Pre-operative Assessment',
  post_operative: 'Post-operative Check',
  emergency: 'Emergency',
  other: 'Other',
};

export default function AppointmentDetailModal({
  appointment: initialAppointment,
  onClose,
  onUpdate,
}: AppointmentDetailModalProps) {
  const { user } = useAuth();
  // Read live, so a check-in or a reschedule shows here at once.
  const appointment = useLiveQuery(() => db.appointments.get(initialAppointment.id), [initialAppointment.id]) ?? initialAppointment;
  const [showWhatsApp, setShowWhatsApp] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [showReschedule, setShowReschedule] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [rescheduleDetails, setRescheduleDetails] = useState('');
  const [notifyPatient, setNotifyPatient] = useState(true);
  const [acceptedClash, setAcceptedClash] = useState('');

  // This patient's and this clinician's appointments: the only ones that can clash
  // (the same query as the booking form).
  const clashPool = useLiveQuery(async () => {
    if (!showReschedule) return [];
    return db.appointments
      .where('patientId').equals(appointment.patientId)
      .or('clinicianId').equals(appointment.clinicianId || '\u0000')
      .toArray()
      .catch(() => []);
  }, [showReschedule, appointment.patientId, appointment.clinicianId]);

  const rescheduleInput = { date: newDate, time: newTime, reason: rescheduleReason, details: rescheduleDetails };
  const rescheduleError = rescheduleProblem(rescheduleInput, appointment);
  const candidateSlot = {
    id: appointment.id,
    patientId: appointment.patientId,
    clinicianId: appointment.clinicianId || null,
    appointmentDate: dateFromInput(newDate) ?? newDate,
    appointmentTime: newTime,
    duration: appointment.duration || 30,
  };
  const clashes = !rescheduleError && clashPool ? findBookingClashes(candidateSlot, clashPool) : [];
  const clashAccepted = clashes.length > 0 && acceptedClash === bookingSlotKey(candidateSlot);

  const openReschedule = () => {
    setNewDate(dateToInput(appointment.appointmentDate));
    setNewTime(appointment.appointmentTime);
    setRescheduleReason('');
    setRescheduleDetails('');
    setNotifyPatient(true);
    setAcceptedClash('');
    setShowReschedule(true);
  };

  // Fetch patient details
  const patient = useLiveQuery(() => 
    db.patients.get(appointment.patientId),
    [appointment.patientId]
  );

  // Fetch hospital details
  const hospital = useLiveQuery(() => 
    db.hospitals.get(appointment.hospitalId),
    [appointment.hospitalId]
  );

  // Calculate time until appointment
  const getTimeStatus = () => {
    const aptDateTime = new Date(appointment.appointmentDate);
    const [hours, minutes] = appointment.appointmentTime.split(':').map(Number);
    aptDateTime.setHours(hours, minutes, 0, 0);
    
    const now = new Date();
    
    if (isPast(aptDateTime)) {
      const hoursAgo = differenceInHours(now, aptDateTime);
      if (hoursAgo < 1) {
        return { text: 'Started', color: 'text-yellow-600', urgent: true };
      }
      return { text: `${hoursAgo}h ago`, color: 'text-red-600', urgent: true };
    }

    const minutesUntil = differenceInMinutes(aptDateTime, now);
    const hoursUntil = differenceInHours(aptDateTime, now);

    if (minutesUntil < 30) {
      return { text: `In ${minutesUntil} min`, color: 'text-orange-600', urgent: true };
    }
    if (hoursUntil < 2) {
      return { text: `In ${minutesUntil} min`, color: 'text-yellow-600', urgent: false };
    }
    if (hoursUntil < 24) {
      return { text: `In ${hoursUntil}h`, color: 'text-blue-600', urgent: false };
    }
    return { text: format(aptDateTime, 'MMM d'), color: 'text-gray-600', urgent: false };
  };

  const timeStatus = getTimeStatus();
  const statusInfo = statusColors[appointment.status];

  const handleCheckIn = async () => {
    if (!user) return;
    setIsProcessing(true);
    try {
      await checkInPatient(appointment.id, user.id);
      toast.success('Patient checked in successfully');
      onUpdate?.();
    } catch (error) {
      toast.error('Failed to check in patient');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleComplete = async () => {
    if (!user) return;
    setIsProcessing(true);
    try {
      await completeAppointment(appointment.id, user.id);
      toast.success('Appointment completed');
      onUpdate?.();
    } catch (error) {
      toast.error('Failed to complete appointment');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleNoShow = async () => {
    if (!user) return;
    setIsProcessing(true);
    try {
      await markNoShow(appointment.id, user.id);
      toast.success('Marked as no-show');
      onUpdate?.();
    } catch (error) {
      toast.error('Failed to mark as no-show');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCancel = async () => {
    if (!user) return;
    setIsProcessing(true);
    try {
      await cancelAppointment(appointment.id, user.id, cancelReason);
      toast.success('Appointment cancelled');
      setShowCancelConfirm(false);
      onUpdate?.();
      onClose();
    } catch (error) {
      toast.error('Failed to cancel appointment');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReschedule = async () => {
    if (!user || rescheduleError) return;
    if (clashes.length > 0 && !clashAccepted) return;
    const date = dateFromInput(newDate);
    if (!date) return;
    const reason = reasonText(rescheduleReason, rescheduleDetails);
    // Open WhatsApp now, inside the tap, so the browser does not block the new tab.
    const waText = rescheduleWhatsAppText({
      patientName: patient ? patientFullName(patient) : '',
      reference: appointment.appointmentNumber,
      place: appointment.location.type === 'hospital'
        ? (appointment.location.hospitalName || hospital?.name)
        : appointment.location.type === 'telemedicine' ? 'Telemedicine (video/phone call)' : 'Home visit',
      to: { date, time: newTime },
      reason,
    });
    const waTab = notifyPatient && appointment.patientWhatsApp ? window.open('about:blank', '_blank') : null;
    setIsProcessing(true);
    try {
      await rescheduleAppointment(appointment.id, user.id, {
        date,
        time: newTime,
        noteLine: rescheduleNoteLine({
          from: appointment,
          to: { date, time: newTime },
          reason,
          by: actorName(user) || undefined,
        }),
      });
      if (waTab) waTab.location.href = rescheduleWhatsAppUrl(appointment.patientWhatsApp, waText);
      toast.success('Appointment rescheduled');
      setShowReschedule(false);
      onUpdate?.();
    } catch (error) {
      waTab?.close();
      toast.error('Failed to reschedule the appointment');
    } finally {
      setIsProcessing(false);
    }
  };

  const getLocationDisplay = () => {
    const loc = appointment.location;
    if (loc.type === 'hospital') {
      return (
        <div className="flex items-start gap-3">
          <Building2 className="w-5 h-5 text-emerald-600 mt-0.5" />
          <div>
            <p className="font-medium">{loc.hospitalName || hospital?.name}</p>
            {loc.department && <p className="text-sm text-gray-500">{loc.department}</p>}
            {loc.room && <p className="text-sm text-gray-500">Room: {loc.room}</p>}
          </div>
        </div>
      );
    }
    if (loc.type === 'home') {
      return (
        <div className="flex items-start gap-3">
          <Home className="w-5 h-5 text-orange-600 mt-0.5" />
          <div>
            <p className="font-medium">Home Visit</p>
            <p className="text-sm text-gray-500">{loc.homeAddress}</p>
            <p className="text-sm text-gray-500">{loc.homeCity}, {loc.homeState}</p>
            {loc.homeLandmarks && (
              <p className="text-sm text-gray-400">Landmarks: {loc.homeLandmarks}</p>
            )}
          </div>
        </div>
      );
    }
    if (loc.type === 'telemedicine') {
      return (
        <div className="flex items-start gap-3">
          <Video className="w-5 h-5 text-blue-600 mt-0.5" />
          <div>
            <p className="font-medium">Telemedicine Consultation</p>
            <p className="text-sm text-gray-500">Video/Phone call at scheduled time</p>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <Sheet onClose={onClose} label="Appointment details" size="2xl" scroll="content" closeOnBackdrop={false} dragToDismiss>
      {close => (
        <>
          {/* Header */}
          <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-4 relative">
            <button
              onClick={close}
              className="absolute top-4 right-4 text-white/80 hover:text-white p-2 rounded-lg hover:bg-white/10"
              title="Close modal"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center">
                <Calendar className="w-6 h-6 text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-white">
                  Appointment Details
                </h2>
                <p className="text-emerald-100 text-sm mt-1">
                  {appointment.appointmentNumber}
                </p>
              </div>
            </div>

            {/* Status & Time */}
            <div className="flex items-center gap-3 mt-4">
              <span className={`px-3 py-1.5 rounded-full text-sm font-medium flex items-center gap-1.5 ${statusInfo.bg} ${statusInfo.text}`}>
                {statusInfo.icon}
                {appointment.status.replace('_', ' ')}
              </span>
              <span className={`px-3 py-1.5 rounded-full text-sm font-medium bg-white/20 text-white ${timeStatus.urgent ? 'animate-pulse' : ''}`}>
                <Clock className="w-4 h-4 inline mr-1" />
                {timeStatus.text}
              </span>
              {appointment.priority !== 'routine' && (
                <span className={`px-3 py-1.5 rounded-full text-sm font-medium ${
                  appointment.priority === 'emergency' ? 'bg-red-500 text-white' : 'bg-orange-500 text-white'
                }`}>
                  <AlertTriangle className="w-4 h-4 inline mr-1" />
                  {appointment.priority}
                </span>
              )}
            </div>
          </div>

          {/* Content */}
          <div className="overflow-y-auto max-h-[calc(90vh-250px)] p-6 space-y-6">
            {/* Patient Info */}
            <div className="bg-gray-50 rounded-xl p-4">
              <h3 className="font-semibold text-gray-800 flex items-center gap-2 mb-3">
                <User className="w-5 h-5 text-emerald-600" />
                Patient Information
              </h3>
              {patient ? (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-lg font-medium text-gray-900">
                      {patientFullName(patient)}
                    </p>
                    <p className="text-sm text-gray-500">
                      Hospital No: {patient.hospitalNumber}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm flex items-center gap-2 text-gray-600">
                      <Phone className="w-4 h-4" />
                      {appointment.patientWhatsApp}
                    </p>
                    {appointment.patientEmail && (
                      <p className="text-sm flex items-center gap-2 text-gray-600">
                        <Mail className="w-4 h-4" />
                        {appointment.patientEmail}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-gray-500">Loading patient details...</p>
              )}
            </div>

            {/* Appointment Details */}
            <div className="grid grid-cols-2 gap-6">
              <div className="space-y-4">
                <div>
                  <label className="text-xs text-gray-500 uppercase tracking-wide">Date & Time</label>
                  <p className="font-medium flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-600" />
                    {format(new Date(appointment.appointmentDate), 'EEEE, MMMM d, yyyy')}
                  </p>
                  <p className="font-medium flex items-center gap-2 mt-1">
                    <Clock className="w-4 h-4 text-emerald-600" />
                    {appointment.appointmentTime} ({appointment.duration} mins)
                  </p>
                </div>

                <div>
                  <label className="text-xs text-gray-500 uppercase tracking-wide">Type</label>
                  <p className="font-medium flex items-center gap-2">
                    <Stethoscope className="w-4 h-4 text-emerald-600" />
                    {typeLabels[appointment.type] || appointment.type}
                  </p>
                </div>

                <div>
                  <label className="text-xs text-gray-500 uppercase tracking-wide">Clinician</label>
                  <p className="font-medium">
                    Dr. {appointment.clinicianName || 'Not assigned'}
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-xs text-gray-500 uppercase tracking-wide">Location</label>
                  {getLocationDisplay()}
                </div>

                <div>
                  <label className="text-xs text-gray-500 uppercase tracking-wide">Reminders</label>
                  <p className="flex items-center gap-2">
                    <Bell className={`w-4 h-4 ${appointment.reminderEnabled ? 'text-green-600' : 'text-gray-400'}`} />
                    {appointment.reminderEnabled ? 'Enabled' : 'Disabled'}
                  </p>
                </div>
              </div>
            </div>

            {/* Reason for Visit */}
            <div>
              <label className="text-xs text-gray-500 uppercase tracking-wide">Reason for Visit</label>
              <div className="mt-1 p-3 bg-gray-50 rounded-lg">
                <p className="text-gray-700">{appointment.reasonForVisit}</p>
              </div>
            </div>

            {/* Notes */}
            {appointment.notes && (
              <div>
                <label className="text-xs text-gray-500 uppercase tracking-wide">Additional Notes</label>
                <div className="mt-1 p-3 bg-yellow-50 rounded-lg border border-yellow-200">
                  <p className="text-gray-700">{appointment.notes}</p>
                </div>
              </div>
            )}

            {/* Outcome Notes (if completed) */}
            {appointment.outcomeNotes && (
              <div>
                <label className="text-xs text-gray-500 uppercase tracking-wide">Outcome Notes</label>
                <div className="mt-1 p-3 bg-emerald-50 rounded-lg border border-emerald-200">
                  <p className="text-gray-700">{appointment.outcomeNotes}</p>
                </div>
              </div>
            )}

            {/* Reminder Schedule */}
            {appointment.reminderSchedule && appointment.reminderSchedule.length > 0 && (
              <div>
                <label className="text-xs text-gray-500 uppercase tracking-wide">Reminder Schedule</label>
                <div className="mt-2 space-y-2">
                  {appointment.reminderSchedule.map((reminder, idx) => (
                    <div
                      key={idx}
                      className={`flex items-center justify-between p-2 rounded-lg ${
                        reminder.status === 'sent' ? 'bg-green-50' :
                        reminder.status === 'pending' ? 'bg-blue-50' : 'bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {reminder.channel === 'whatsapp' ? (
                          <MessageCircle className="w-4 h-4 text-green-600" />
                        ) : (
                          <Bell className="w-4 h-4 text-blue-600" />
                        )}
                        <span className="text-sm">
                          {reminder.offsetHours}h before - {reminder.channel.replace('_', ' ')}
                        </span>
                      </div>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${
                        reminder.status === 'sent' ? 'bg-green-100 text-green-700' :
                        reminder.status === 'pending' ? 'bg-blue-100 text-blue-700' :
                        'bg-gray-100 text-gray-600'
                      }`}>
                        {reminder.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="px-6 py-4 bg-gray-50 border-t space-y-3">
            {/* Quick Actions based on status */}
            {['scheduled', 'confirmed'].includes(appointment.status) && (
              <div className="flex gap-2">
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={handleCheckIn}
                  disabled={isProcessing}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-purple-600 text-white rounded-xl font-medium hover:bg-purple-700 disabled:opacity-50"
                >
                  <CheckCircle className="w-5 h-5" />
                  Check In Patient
                </motion.button>
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={handleNoShow}
                  disabled={isProcessing}
                  className="px-4 py-2.5 border border-orange-300 text-orange-600 rounded-xl font-medium hover:bg-orange-50"
                >
                  <UserX className="w-5 h-5" />
                </motion.button>
              </div>
            )}

            {appointment.status === 'checked_in' && (
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={handleComplete}
                disabled={isProcessing}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 text-white rounded-xl font-medium hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle className="w-5 h-5" />
                Complete Appointment
              </motion.button>
            )}

            {/* Communication Actions */}
            <div className="flex gap-2">
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => setShowWhatsApp(true)}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-xl font-medium hover:bg-green-700"
              >
                <MessageCircle className="w-5 h-5" />
                Send WhatsApp
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => window.location.href = `tel:${appointment.patientWhatsApp}`}
                className="px-4 py-2.5 border border-gray-300 rounded-xl font-medium hover:bg-gray-50"
              >
                <Phone className="w-5 h-5" />
              </motion.button>
            </div>

            {/* Reschedule */}
            {canReschedule(appointment.status) && (
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={openReschedule}
                disabled={isProcessing}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 border border-indigo-300 bg-indigo-50 text-indigo-700 rounded-xl font-medium hover:bg-indigo-100 disabled:opacity-50"
              >
                <CalendarClock className="w-5 h-5" />
                Reschedule Appointment
              </motion.button>
            )}

            {/* Cancel Button */}
            {!['completed', 'cancelled', 'no_show'].includes(appointment.status) && (
              <button
                onClick={() => setShowCancelConfirm(true)}
                className="w-full py-2 text-red-600 hover:text-red-700 font-medium"
              >
                Cancel Appointment
              </button>
            )}
          </div>

          {/* WhatsApp Modal */}
          <Sheet open={showWhatsApp && !!patient} onClose={() => setShowWhatsApp(false)} label="WhatsApp reminder" size="lg" scroll="content" closeOnBackdrop={false} zClassName="z-[70]">
            {() => patient && (
              <WhatsAppReminder
                appointment={appointment}
                patient={patient}
                hospital={hospital}
                onClose={() => setShowWhatsApp(false)}
              />
            )}
          </Sheet>

          {/* Reschedule */}
          <Sheet open={showReschedule} onClose={() => setShowReschedule(false)} label="Reschedule appointment" size="md" scroll="content" closeOnBackdrop={false} zClassName="z-[70]">
            <div className="p-4 sm:p-6 space-y-4">
              <div>
                <h3 className="text-lg font-bold text-indigo-700 flex items-center gap-2">
                  <CalendarClock className="w-6 h-6" />
                  Reschedule Appointment
                </h3>
                <p className="text-sm text-gray-600 mt-1">
                  Now: {format(new Date(appointment.appointmentDate), 'EEE d MMM yyyy')} at {appointment.appointmentTime}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-sm font-medium text-gray-700 mb-1">New date</span>
                  <input
                    type="date"
                    value={newDate}
                    min={dateToInput(new Date())}
                    onChange={e => setNewDate(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500"
                  />
                </label>
                <label className="block">
                  <span className="block text-sm font-medium text-gray-700 mb-1">New time</span>
                  <input
                    type="time"
                    value={newTime}
                    onChange={e => setNewTime(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500"
                  />
                </label>
              </div>

              <div>
                <span className="block text-sm font-medium text-gray-700 mb-1">Reason for rescheduling</span>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Reason for rescheduling">
                  {RESCHEDULE_REASONS.map(r => (
                    <button
                      key={r}
                      type="button"
                      role="radio"
                      aria-checked={rescheduleReason === r}
                      onClick={() => setRescheduleReason(r)}
                      className={`px-3 py-1.5 rounded-full text-sm border ${
                        rescheduleReason === r
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block">
                <span className="block text-sm font-medium text-gray-700 mb-1">
                  {rescheduleReason === 'Other' ? 'Reason' : 'Details (optional)'}
                </span>
                <textarea
                  value={rescheduleDetails}
                  onChange={e => setRescheduleDetails(e.target.value)}
                  rows={2}
                  placeholder={rescheduleReason === 'Other' ? 'Write the reason…' : 'e.g. back from travel on the 12th'}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500"
                />
              </label>

              {appointment.patientWhatsApp && (
                <label className="flex items-start gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={notifyPatient}
                    onChange={e => setNotifyPatient(e.target.checked)}
                    className="mt-0.5 h-4 w-4"
                  />
                  Send the new date and time to the patient on WhatsApp
                </label>
              )}

              {clashes.length > 0 && (
                <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-sm text-amber-900 space-y-1" role="alert">
                  <p className="font-medium flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> This time overlaps:</p>
                  {clashes.map(c => (
                    <p key={c.existing.id}>
                      {c.reason === 'same_patient' ? 'Another appointment for this patient' : 'Another patient with the same clinician'}
                      {' '}at {c.existing.appointmentTime}
                      {c.existing.appointmentNumber ? ` (${c.existing.appointmentNumber})` : ''}
                    </p>
                  ))}
                  {!clashAccepted && (
                    <button type="button" onClick={() => setAcceptedClash(bookingSlotKey(candidateSlot))} className="underline font-medium">
                      Book it anyway
                    </button>
                  )}
                </div>
              )}

              {rescheduleError && (newDate || rescheduleReason) && (
                <p className="text-sm text-gray-500">{rescheduleError}</p>
              )}

              <div className="flex gap-3">
                <button
                  onClick={() => setShowReschedule(false)}
                  className="flex-1 py-2 border border-gray-300 rounded-lg font-medium hover:bg-gray-50"
                >
                  Back
                </button>
                <button
                  onClick={handleReschedule}
                  disabled={isProcessing || !!rescheduleError || (clashes.length > 0 && !clashAccepted)}
                  className="flex-1 py-2 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700 disabled:opacity-50"
                >
                  Reschedule
                </button>
              </div>
            </div>
          </Sheet>

          {/* Cancel Confirmation Modal */}
          <Sheet open={showCancelConfirm} onClose={() => setShowCancelConfirm(false)} label="Cancel appointment" size="md" closeOnBackdrop={false} zClassName="z-[70]">
              <div className="p-6">
                <h3 className="text-lg font-bold text-red-600 flex items-center gap-2">
                  <XCircle className="w-6 h-6" />
                  Cancel Appointment?
                </h3>
                <p className="text-gray-600 mt-2">
                  Are you sure you want to cancel this appointment? This action cannot be undone.
                </p>
                <div className="mt-4">
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Reason for cancellation
                  </label>
                  <textarea
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    rows={3}
                    placeholder="Optional: Provide a reason..."
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500"
                  />
                </div>
                <div className="flex gap-3 mt-4">
                  <button
                    onClick={() => setShowCancelConfirm(false)}
                    className="flex-1 py-2 border border-gray-300 rounded-lg font-medium hover:bg-gray-50"
                  >
                    Keep Appointment
                  </button>
                  <button
                    onClick={handleCancel}
                    disabled={isProcessing}
                    className="flex-1 py-2 bg-red-600 text-white rounded-lg font-medium hover:bg-red-700 disabled:opacity-50"
                  >
                    Yes, Cancel
                  </button>
                </div>
              </div>
          </Sheet>
        </>
      )}
    </Sheet>
  );
}
