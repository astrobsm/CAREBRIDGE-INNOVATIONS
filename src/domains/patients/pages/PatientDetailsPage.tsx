import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useBriefingPublisher } from '../../briefing/useBriefingPublisher';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Edit,
  Stethoscope,
  Activity,
  Scissors,
  FileText,
  Phone,
  Calendar,
  AlertTriangle,
  BedDouble,
  X,
  Save,
  ClipboardList,
  FileScan,
  Sparkles,
  TestTube2,
  CircleDot,
  ListChecks,
  Pill,
  BookOpen,
  ChevronRight,
  MessageCircle,
  MoreHorizontal,
  Camera,
  GalleryHorizontal,
  Image as ImageIcon,
  ClipboardCheck,
  Users,
  Package,
  LogOut,
  Presentation,
} from 'lucide-react';
import { sickleUlcerReviewHref } from '../../clinical/procedureReview/procedures/wound/sickleUlcerLink';
import toast from 'react-hot-toast';
import { db } from '../../../database';
import { format } from 'date-fns';
import ScannedDocumentsPanel from '../../document-scanner/components/ScannedDocumentsPanel';
import { filterHiddenScanPages } from '../../scan-queue/hiddenPages';
import StructuredEncountersPanel from '../../clinical/components/clerking/StructuredEncounters';
import PatientVideoVisits from '../../teleconsult/record/PatientVideoVisits';
import { ProgressSheet } from '../../clinical/components/clerking/ProblemTracker';
import { patientContext, patientIdentifiers, patientLabelOf } from '../../clinical/services/clerkingService';
import AIClinicalAssistant from '../../ai-assistant/components/AIClinicalAssistant';
import AdmissionDurationClock, { AdmissionDurationBadge } from '../../admissions/components/AdmissionDurationClock';
import { generateEncounterPDFFromEntity } from '../../../utils/clinicalPdfGenerators';
import { EntryTrackingBadge } from '../../../components/common';
import { linkEntryTracking } from '../../../utils/linkEntryTracking';
import { syncRecord } from '../../../services/cloudSyncService';
import type { EntryTrackingInfo } from '../../../components/common';
import type { User as UserType, VitalSigns, ClinicalEncounter, Patient, BloodGroup, Genotype } from '../../../types';
import { ageInYears } from '../../../utils/safeDate';
import { formatDate, formatDateTime } from '../../../utils/formatDate';
import { isArchivedPatient } from '../services/patientArchiveRules';
import {
  buildPatientTimeline, joinAddress, whatsappNumber, TAB_OF_KIND,
  type HubTab, type TimelineItem, type TimelineKind,
} from '../patientTimeline';
import { hubQuickActions, hubModuleLinks } from '../patientHubLinks';
import { reviewedConditions } from '../../clinical/procedureReview/condition/catalog';
import StartConsultationSheet from '../components/StartConsultationSheet';
import ProgrammeSection from '../components/ProgrammeSection';
import { patientProgrammes, type Programme, type ProgrammeId } from '../patientProgrammes';
import ReviewShareSheets, { type ReviewShareMode } from '../../review-share/components/ReviewShareSheets';
import { Sheet, Skeleton, SkeletonGroup, SkeletonRows } from '../../../components/motion';
import PhotoGallery from '../../photos/components/PhotoGallery';
import { AddPhotoSheet } from '../../photos/components/PhotoCapture';
import ResultsInsights from '../../results/components/ResultsInsights';
import { TrendAlertBanner, usePatientTrendAlerts } from '../../results/components/TrendAlerts';
import { KeyTrendCharts } from '../../results/components/KeyTrendCharts';
import PreopChecksCard from '../../surgery/components/PreopChecksCard';
import { usePreopChecksMap } from '../../surgery/journey/preopChecksData';
import { isUpcoming } from '../../surgery/journey/preopChecks';
import { PendingRepeatChips, usePendingRepeats } from '../../results/components/RepeatRequest';
import { MissedFollowUpChips } from '../../appointments/components/MissedFollowUpChips';
import { WOUND_WORDS } from '../../results/interpret';
import WardRoundTab from '../wardRound/WardRoundTab';
import PatientSubstanceUseCard from '../../substance-use/components/PatientSubstanceUseCard';
import PatientMdtCard from '../../mdt/components/PatientMdtCard';
import PatientImplantsCard from '../../clinical/components/stagedCare/PatientImplantsCard';
import RiskTrendPanel from '../../riskScores/components/RiskTrendPanel';
import AdverseEventsPanel from '../../riskScores/components/AdverseEventsPanel';
import MedicationsTab from '../../medications/components/MedicationsTab';
import ReactionBanner from '../../medications/components/ReactionBanner';
import PrescribingAlertsStrip from '../../medications/safety/components/PrescribingAlertsStrip';
import AdmissionPlanBanner from '../../admissions/plan/components/AdmissionPlanBanner';
import { patientLines } from '../../medications/lines';
import FluidsTab from '../../fluids/components/FluidsTab';
import type { TimelinePhoto } from '../patientTimeline';
import { patientFullName } from '../../../utils/patientName';
import { ReadableClerking } from '../../clinical/components/clerking/ReadableClerking';
// Discharge assessment, take-home medicines, care plan and follow-up (loaded when opened).
const PatientDischargeSheet = lazy(() => import('../../discharge/components/PatientDischargeSheet'));
const ConsultInviteSheet = lazy(() => import('../../consults/components/ConsultInviteSheet'));
// "Photo series": the in-app camera, loaded only when opened.
const PhotoSeriesCamera = lazy(() => import('../../photos/components/PhotoSeriesCamera'));

// Blood groups and genotypes for select options
const bloodGroups: BloodGroup[] = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const genotypes: Genotype[] = ['AA', 'AS', 'SS', 'AC', 'SC'];

// Edit Patient Modal Component
interface EditPatientModalProps {
  patient: Patient;
  onClose: () => void;
  onSave: (updates: Partial<Patient>) => Promise<void>;
}

function EditPatientModal({ patient, onClose, onSave }: EditPatientModalProps) {
  // A patient can now be registered from the wound module with only a name,
  // folder number and gender, so every date on the record must tolerate being
  // absent or unparseable. date-fns format() throws on an invalid date rather
  // than returning something harmless.
  const getDateString = (date: Date | string | undefined | null) => {
    if (!date) return '';
    if (typeof date === 'string') {
      return date.split('T')[0];
    }
    const d = new Date(date);
    return Number.isNaN(d.getTime()) ? '' : format(d, 'yyyy-MM-dd');
  };

  const [formData, setFormData] = useState({
    firstName: patient.firstName,
    lastName: patient.lastName,
    middleName: patient.middleName || '',
    dateOfBirth: getDateString(patient.dateOfBirth),
    gender: patient.gender,
    bloodGroup: patient.bloodGroup || '',
    genotype: patient.genotype || '',
    maritalStatus: patient.maritalStatus,
    phone: patient.phone,
    alternatePhone: patient.alternatePhone || '',
    email: patient.email || '',
    address: patient.address || '',
    city: patient.city || '',
    state: patient.state || '',
    occupation: patient.occupation || '',
    religion: patient.religion || '',
    tribe: patient.tribe || '',
    nextOfKinName: patient.nextOfKin?.name || '',
    nextOfKinRelationship: patient.nextOfKin?.relationship || '',
    nextOfKinPhone: patient.nextOfKin?.phone || '',
    nextOfKinAddress: patient.nextOfKin?.address || '',
  });
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await onSave({
        firstName: formData.firstName,
        lastName: formData.lastName,
        middleName: formData.middleName || undefined,
        dateOfBirth: new Date(formData.dateOfBirth),
        // An age-only registration stores an estimated DOB; entering a date
        // here replaces the estimate with a real date of birth.
        dobEstimated: formData.dateOfBirth === getDateString(patient.dateOfBirth) ? patient.dobEstimated : false,
        gender: formData.gender as 'male' | 'female',
        bloodGroup: formData.bloodGroup as BloodGroup || undefined,
        genotype: formData.genotype as Genotype || undefined,
        maritalStatus: (formData.maritalStatus || undefined) as 'single' | 'married' | 'divorced' | 'widowed',
        phone: formData.phone,
        alternatePhone: formData.alternatePhone || undefined,
        email: formData.email || undefined,
        address: formData.address,
        city: formData.city,
        state: formData.state,
        occupation: formData.occupation || undefined,
        religion: formData.religion || undefined,
        tribe: formData.tribe || undefined,
        nextOfKin: {
          name: formData.nextOfKinName,
          relationship: formData.nextOfKinRelationship,
          phone: formData.nextOfKinPhone,
          address: formData.nextOfKinAddress,
        },
        updatedAt: new Date(),
      });
      toast.success('Patient details updated successfully');
      onClose();
    } catch (error) {
      console.error('Error updating patient:', error);
      toast.error('Failed to update patient details');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Sheet onClose={onClose} label="Edit patient details" size="2xl" closeOnBackdrop={false}>
      {close => (
      <div>
        <div className="sticky top-0 bg-white border-b px-4 py-3 flex items-center justify-between z-10">
          <h3 className="text-lg font-semibold">Edit Patient Details</h3>
          <button onClick={close} className="p-2 hover:bg-gray-100 rounded-full" title="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-6">
          {/* Personal Information */}
          <div>
            <h4 className="font-medium text-gray-900 mb-3">Personal Information</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="label">First Name *</label>
                <input
                  type="text"
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  className="input"
                  required
                  placeholder="First name"
                />
              </div>
              <div>
                <label className="label">Middle Name</label>
                <input
                  type="text"
                  value={formData.middleName}
                  onChange={(e) => setFormData({ ...formData, middleName: e.target.value })}
                  className="input"
                  placeholder="Middle name"
                />
              </div>
              <div>
                <label className="label">Last Name *</label>
                <input
                  type="text"
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  className="input"
                  required
                  placeholder="Last name"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
              <div>
                <label className="label">Date of Birth *</label>
                <input
                  type="date"
                  value={formData.dateOfBirth}
                  onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                  className="input"
                  required
                  title="Select date of birth"
                />
              </div>
              <div>
                <label className="label">Gender *</label>
                <select
                  value={formData.gender}
                  onChange={(e) => setFormData({ ...formData, gender: e.target.value as 'male' | 'female' })}
                  className="input"
                  required
                  title="Select gender"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </div>
              <div>
                <label className="label">Marital Status</label>
                <select
                  value={formData.maritalStatus || ''}
                  onChange={(e) => setFormData({ ...formData, maritalStatus: e.target.value as 'single' | 'married' | 'divorced' | 'widowed' })}
                  className="input"
                  title="Select marital status"
                >
                  <option value="">Not recorded</option>
                  <option value="single">Single</option>
                  <option value="married">Married</option>
                  <option value="divorced">Divorced</option>
                  <option value="widowed">Widowed</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
              <div>
                <label className="label">Blood Group</label>
                <select
                  value={formData.bloodGroup}
                  onChange={(e) => setFormData({ ...formData, bloodGroup: e.target.value })}
                  className="input"
                  title="Select blood group"
                >
                  <option value="">Select blood group</option>
                  {bloodGroups.map(bg => (
                    <option key={bg} value={bg}>{bg}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">Genotype</label>
                <select
                  value={formData.genotype}
                  onChange={(e) => setFormData({ ...formData, genotype: e.target.value })}
                  className="input"
                  title="Select genotype"
                >
                  <option value="">Select genotype</option>
                  {genotypes.map(g => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Contact Information */}
          <div>
            <h4 className="font-medium text-gray-900 mb-3">Contact Information</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Phone *</label>
                <input
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="input"
                  required
                  placeholder="+234 xxx xxx xxxx"
                />
              </div>
              <div>
                <label className="label">Alternate Phone</label>
                <input
                  type="tel"
                  value={formData.alternatePhone}
                  onChange={(e) => setFormData({ ...formData, alternatePhone: e.target.value })}
                  className="input"
                  placeholder="+234 xxx xxx xxxx"
                />
              </div>
            </div>
            <div className="mt-4">
              <label className="label">Email</label>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="input"
                placeholder="patient@example.com"
              />
            </div>
          </div>

          {/* Address */}
          <div>
            <h4 className="font-medium text-gray-900 mb-3">Address</h4>
            <div>
              <label className="label">Street Address</label>
              <input
                type="text"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className="input"
                placeholder="Enter address"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
              <div>
                <label className="label">City</label>
                <input
                  type="text"
                  value={formData.city}
                  onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                  className="input"
                  placeholder="City"
                />
              </div>
              <div>
                <label className="label">State</label>
                <input
                  type="text"
                  value={formData.state}
                  onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                  className="input"
                  placeholder="State"
                />
              </div>
            </div>
          </div>

          {/* Other Details */}
          <div>
            <h4 className="font-medium text-gray-900 mb-3">Other Details</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="label">Occupation</label>
                <input
                  type="text"
                  value={formData.occupation}
                  onChange={(e) => setFormData({ ...formData, occupation: e.target.value })}
                  className="input"
                  placeholder="Occupation"
                />
              </div>
              <div>
                <label className="label">Religion</label>
                <input
                  type="text"
                  value={formData.religion}
                  onChange={(e) => setFormData({ ...formData, religion: e.target.value })}
                  className="input"
                  placeholder="Religion"
                />
              </div>
              <div>
                <label className="label">Tribe</label>
                <input
                  type="text"
                  value={formData.tribe}
                  onChange={(e) => setFormData({ ...formData, tribe: e.target.value })}
                  className="input"
                  placeholder="Tribe"
                />
              </div>
            </div>
          </div>

          {/* Next of Kin */}
          <div>
            <h4 className="font-medium text-gray-900 mb-3">Next of Kin</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Name</label>
                <input
                  type="text"
                  value={formData.nextOfKinName}
                  onChange={(e) => setFormData({ ...formData, nextOfKinName: e.target.value })}
                  className="input"
                  placeholder="Next of kin name"
                />
              </div>
              <div>
                <label className="label">Relationship</label>
                <input
                  type="text"
                  value={formData.nextOfKinRelationship}
                  onChange={(e) => setFormData({ ...formData, nextOfKinRelationship: e.target.value })}
                  className="input"
                  placeholder="e.g., Spouse, Parent"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
              <div>
                <label className="label">Phone</label>
                <input
                  type="tel"
                  value={formData.nextOfKinPhone}
                  onChange={(e) => setFormData({ ...formData, nextOfKinPhone: e.target.value })}
                  className="input"
                  placeholder="+234 xxx xxx xxxx"
                />
              </div>
              <div>
                <label className="label">Address</label>
                <input
                  type="text"
                  value={formData.nextOfKinAddress}
                  onChange={(e) => setFormData({ ...formData, nextOfKinAddress: e.target.value })}
                  className="input"
                  placeholder="Next of kin address"
                />
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-3 pt-4 border-t">
            <button
              type="button"
              onClick={close}
              className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
              disabled={isSaving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center justify-center gap-2"
              disabled={isSaving}
            >
              {isSaving ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  Save Changes
                </>
              )}
            </button>
          </div>
        </form>
      </div>
      )}
    </Sheet>
  );
}

const HUB_TABS: { id: HubTab; label: string }[] = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'visits', label: 'Visits' },
  { id: 'ward_round', label: 'Ward round' },
  { id: 'medications', label: 'Medications' },
  { id: 'fluids', label: 'Fluids' },
  { id: 'surgery', label: 'Surgery' },
  { id: 'wounds', label: 'Wounds & photos' },
  { id: 'results', label: 'Results' },
  { id: 'plans', label: 'Plans' },
  { id: 'appointments', label: 'Appointments' },
  { id: 'documents', label: 'Documents' },
];

const KIND_ICON: Record<TimelineKind, ReactNode> = {
  visit: <Stethoscope size={16} className="text-sky-600" />,
  clerking: <ClipboardList size={16} className="text-emerald-600" />,
  procedure_review: <ClipboardList size={16} className="text-indigo-600" />,
  surgery: <Scissors size={16} className="text-purple-600" />,
  post_op_note: <FileText size={16} className="text-purple-500" />,
  investigation: <TestTube2 size={16} className="text-violet-600" />,
  lab_request: <TestTube2 size={16} className="text-violet-500" />,
  wound_assessment: <CircleDot size={16} className="text-rose-600" />,
  treatment_plan: <ListChecks size={16} className="text-teal-600" />,
  appointment: <Calendar size={16} className="text-emerald-600" />,
  admission: <BedDouble size={16} className="text-amber-600" />,
  discharge: <BedDouble size={16} className="text-gray-500" />,
  prescription: <Pill size={16} className="text-pink-600" />,
  document: <FileScan size={16} className="text-indigo-500" />,
  education: <BookOpen size={16} className="text-sky-500" />,
  problem: <AlertTriangle size={16} className="text-blue-600" />,
  progress: <Activity size={16} className="text-sky-600" />,
  result: <TestTube2 size={16} className="text-violet-700" />,
  photo: <ImageIcon size={16} className="text-rose-500" />,
  ward_round: <ClipboardCheck size={16} className="text-emerald-700" />,
  mdt: <Users size={16} className="text-cyan-700" />,
  risk: <Activity size={16} className="text-violet-700" />,
  adverse_event: <AlertTriangle size={16} className="text-red-600" />,
  consumables: <Package size={16} className="text-teal-600" />,
};

const isTab = (t: string | null): t is HubTab => !!t && HUB_TABS.some(x => x.id === t);
const statusLabel = (s?: string) => (s || '').replace(/[_-]+/g, ' ');

function TimelineList({ items, empty }: { items: TimelineItem[]; empty: string }) {
  if (items.length === 0) return <p className="px-4 py-6 text-sm text-gray-500 text-center">{empty}</p>;
  return (
    <ol className="divide-y divide-gray-100">
      {items.map(i => (
        <li key={`${i.kind}-${i.id}`}>
          <Link to={i.href} className="flex items-start gap-3 px-4 py-3 hover:bg-gray-50 focus:bg-gray-50 focus:outline-none">
            <span className="mt-0.5 p-1.5 rounded-lg bg-gray-50 flex-shrink-0" aria-hidden="true">{KIND_ICON[i.kind]}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-medium text-gray-900">{i.title}</span>
              {i.detail && <span className="block text-sm text-gray-600 truncate">{i.detail}</span>}
              {i.thumbs && i.thumbs.length > 0 && (
                <span className="mt-1 flex gap-1" aria-hidden="true">
                  {i.thumbs.map((t, n) => <img key={n} src={t} alt="" loading="lazy" className="h-10 w-10 rounded object-cover border" />)}
                </span>
              )}
              <span className="block text-xs text-gray-500 mt-0.5">
                {formatDateTime(i.at)}
                {i.upcoming && <span className="ml-2 text-emerald-700 font-medium">Upcoming</span>}
                {i.status && <span className="ml-2 capitalize">· {statusLabel(i.status)}</span>}
              </span>
            </span>
            <ChevronRight size={16} className="text-gray-300 mt-1 flex-shrink-0" aria-hidden="true" />
          </Link>
          {i.summary && (
            <div className="pl-14 pr-4 pb-3 -mt-1">
              <ReadableClerking text={i.summary} collapsible className="rounded-lg bg-gray-50/70 border border-gray-100 px-3.5 py-2.5" />
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card card-compact" aria-label={title}>
      <div className="card-header flex items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function PatientDetailsPage() {
  const { patientId } = useParams<{ patientId: string }>();
  const navigate = useNavigate();
  const [showEditModal, setShowEditModal] = useState(false);
  const [showAIAssistant, setShowAIAssistant] = useState(false);
  const [showConsult, setShowConsult] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showDischarge, setShowDischarge] = useState(false);
  const [shareMode, setShareMode] = useState<ReviewShareMode>(null);
  // "Clinical photo" quick action: a lesion seen at a review, visit or consultation.
  const [addingPhoto, setAddingPhoto] = useState(false);
  // "Photo series" quick action: many photos of this patient, saved to the To analyse list.
  const [takingSeries, setTakingSeries] = useState(false);
  // "Invite specialties": consult letters (PDF or link) with reason, target and location.
  const [inviting, setInviting] = useState(false);
  const [showProgress, setShowProgress] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const tab: HubTab = isTab(tabParam) ? tabParam : 'timeline';
  const clerk = searchParams.get('clerk');
  const autoOpen = clerk === 'initial' || clerk === 'follow_up' ? clerk : undefined;
  const initialCondition = searchParams.get('condition') || undefined;

  const setTab = (t: HubTab) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', t);
    next.delete('clerk');
    next.delete('condition');
    setSearchParams(next, { replace: true });
  };

  const patient = useLiveQuery(
    () => patientId ? db.patients.get(patientId) : undefined,
    [patientId]
  );

  // The patient list's Edit icon links here with ?edit=true: open the edit
  // modal once the patient has loaded, then drop the flag so closing the
  // modal (or a reload) does not reopen it.
  useEffect(() => {
    if (patient && searchParams.get('edit') === 'true') {
      setShowEditModal(true);
      const next = new URLSearchParams(searchParams);
      next.delete('edit');
      setSearchParams(next, { replace: true });
    }
  }, [patient, searchParams, setSearchParams]);

  // ?consult=1 (the link back from the encounter form) opens the chooser.
  useEffect(() => {
    if (patient && searchParams.get('consult') === '1') {
      setShowConsult(true);
      const next = new URLSearchParams(searchParams);
      next.delete('consult');
      setSearchParams(next, { replace: true });
    }
  }, [patient, searchParams, setSearchParams]);

  // Everything recorded about this patient, read live from each table.
  const records = useLiveQuery(async () => {
    if (!patientId) return undefined;
    const pid = patientId;
    const [
      encounters, surgeries, postOpNotes, investigations, labRequests, woundAssessments, monitoredWounds,
      treatmentPlans, appointments, admissions, dischargeSummaries, prescriptions, scannedDocuments,
      educationRecords, vitals, clerkingPlans, problems, planItems, progress, photoRows,
      substanceAssessments, detoxEpisodes, detoxRecords, mdtEntries, riskAssessments, adverseEvents, consumableRequests,
    ] = await Promise.all([
      db.clinicalEncounters.where('patientId').equals(pid).toArray(),
      db.surgeries.where('patientId').equals(pid).toArray(),
      db.postOperativeNotes.where('patientId').equals(pid).toArray(),
      db.investigations.where('patientId').equals(pid).toArray(),
      db.labRequests.where('patientId').equals(pid).toArray(),
      db.woundAssessments.where('patientId').equals(pid).toArray(),
      db.monitoredWounds.where('patientId').equals(pid).toArray(),
      db.treatmentPlans.where('patientId').equals(pid).toArray(),
      db.appointments.where('patientId').equals(pid).toArray(),
      db.admissions.where('patientId').equals(pid).toArray(),
      db.dischargeSummaries.where('patientId').equals(pid).toArray(),
      db.prescriptions.where('patientId').equals(pid).toArray(),
      db.scannedDocuments.where('patientId').equals(pid).toArray(),
      db.patientEducationRecords.where('patientId').equals(pid).toArray(),
      db.vitalSigns.where('patientId').equals(pid).toArray(),
      db.clerkingPlans.where('patientId').equals(pid).toArray(),
      db.clinicalProblems.where('patientId').equals(pid).toArray(),
      db.clinicalPlanItems.where('patientId').equals(pid).toArray(),
      db.problemProgress.where('patientId').equals(pid).toArray(),
      db.patientPhotos.where('patientId').equals(pid).toArray(),
      db.substanceUseAssessments.where('patientId').equals(pid).toArray(),
      db.detoxEpisodes.where('patientId').equals(pid).toArray(),
      db.detoxMonitoringRecords.where('patientId').equals(pid).toArray(),
      db.mdtEntries.where('patientId').equals(pid).toArray(),
      db.calculatorResults.where('patientId').equals(pid).toArray(),
      db.adverseEvents.where('patientId').equals(pid).toArray(),
      db.consumableRequests.where('patientId').equals(pid).toArray(),
    ]);
    // The hub keeps only thumbnails; the gallery reads the full images itself.
    // Pages of a discarded scan are hidden (kept, never deleted): scan-queue/hiddenPages.ts.
    const photos: TimelinePhoto[] = (await filterHiddenScanPages(photoRows, pid)).map(({ id, takenAt, kind, thumbDataUrl, progressEntryId, investigationId, problemId, caption }) => ({
      id, takenAt, kind, thumbDataUrl, progressEntryId, investigationId, problemId, caption,
    }));
    return {
      encounters, surgeries, postOpNotes, investigations, labRequests, woundAssessments, monitoredWounds,
      treatmentPlans, appointments, admissions, dischargeSummaries, prescriptions, scannedDocuments,
      educationRecords, vitals, clerkingPlans, problems, planItems, progress, photos,
      substanceAssessments, detoxEpisodes, detoxRecords, mdtEntries, riskAssessments, adverseEvents, consumableRequests,
    };
  }, [patientId]);
  const nutritionPlans = useLiveQuery(() => (patientId ? db.nutritionPlans.where('patientId').equals(patientId).toArray() : []), [patientId]);

  // Limb salvage, lymphoedema, tumour board and shopping checklist records.
  // Tumour board cases also carry a hospital number, so the whole (small)
  // table is read and matched in patientProgrammes.
  const programmeRows = useLiveQuery(async () => {
    if (!patientId) return undefined;
    const [limbSalvage, lymphoedema, tumourBoard, shoppingChecklists] = await Promise.all([
      db.limbSalvageAssessments.where('patientId').equals(patientId).toArray(),
      db.lymphedemaAssessments.where('patientId').equals(patientId).toArray(),
      db.tumourBoardCases.toArray(),
      db.shoppingChecklists.where('patientId').equals(patientId).toArray(),
    ]);
    return { limbSalvage, lymphoedema, tumourBoard, shoppingChecklists };
  }, [patientId]);
  const programmes = useMemo(() => {
    const m = new Map<ProgrammeId, Programme>();
    if (patientId) {
      for (const p of patientProgrammes({ id: patientId, hospitalNumber: patient?.hospitalNumber }, programmeRows ?? {})) m.set(p.id, p);
    }
    return m;
  }, [patientId, patient?.hospitalNumber, programmeRows]);
  const programmeSection = (id: ProgrammeId) => {
    const p = programmes.get(id);
    return p ? <ProgrammeSection key={id} programme={p} /> : null;
  };

  const timeline = useMemo(
    () => (patientId && records ? buildPatientTimeline({ patientId, ...records, nutritionPlans }) : []),
    [patientId, records, nutritionPlans],
  );
  const byTab = useMemo(() => {
    const m = new Map<HubTab, TimelineItem[]>();
    for (const i of timeline) {
      const t = TAB_OF_KIND[i.kind];
      m.set(t, [...(m.get(t) ?? []), i]);
    }
    return m;
  }, [timeline]);

  const activeAdmission = records?.admissions.find(a => a.status === 'active');
  // Keeps the nurse links' copy of the team briefing current while staff work on the patient.
  useBriefingPublisher(activeAdmission && patientId ? { setting: 'ward', patientId } : null);
  // Discharge quick access: while admitted, and afterwards to see what was given.
  const canDischarge = !!activeAdmission || (records?.dischargeSummaries?.length ?? 0) > 0;
  // The Ward round tab: while admitted, or once a ward round has been recorded.
  const showWardRound = !!activeAdmission || (records?.progress ?? []).some(e => e.roundId);
  const woundPatient = (records?.monitoredWounds.length ?? 0) > 0 || (records?.woundAssessments.length ?? 0) > 0
    || (records?.problems ?? []).some(p => WOUND_WORDS.test(p.label));
  const vitals = useMemo(
    () => [...(records?.vitals ?? [])]
      .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())
      .slice(0, 5),
    [records?.vitals],
  );
  const visitNotes = useMemo(
    () => (records?.encounters ?? [])
      .filter(e => !e.clerking && !e.procedureReview)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 10),
    [records?.encounters],
  );
  const hasInitialClerking = (records?.encounters ?? []).some(
    e => e.clerking?.kind === 'initial' && !['entered_in_error', 'draft'].includes(e.clerking.status),
  );

  // Fetch users for entry tracking display
  const users = useLiveQuery(() => db.users.toArray(), []);
  const usersMap = useMemo(() => {
    const map = new Map<string, UserType>();
    if (users) {
      users.forEach(u => map.set(u.id!, u));
    }
    return map;
  }, [users]);

  // Results trend warnings (sodium too fast, creatinine rising, Hb falling…) from the last 7 days.
  const trendAlerts = usePatientTrendAlerts(patient, records?.investigations, records?.surgeries);
  const pendingRepeats = usePendingRepeats(patientId ? [patientId] : []);
  // Pre-op results and safety checks for each booked operation (owner 30 Dec 2026): flags only.
  const upcomingSurgeries = useMemo(() => (records?.surgeries ?? []).filter(s => isUpcoming(s)), [records?.surgeries]);
  const preopMap = usePreopChecksMap(upcomingSurgeries);

  const getVitalTracking = (vital: VitalSigns): EntryTrackingInfo | undefined => {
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

  const getEncounterTracking = (encounter: ClinicalEncounter): EntryTrackingInfo | undefined => {
    const clinicianUser = usersMap.get(encounter.attendingClinician);
    if (clinicianUser) {
      return {
        userId: clinicianUser.id!,
        userName: `${clinicianUser.firstName} ${clinicianUser.lastName}`,
        userRole: clinicianUser.role,
        timestamp: encounter.createdAt,
      };
    }
    return undefined;
  };

  if (!patient) {
    return (
      <SkeletonGroup label="Loading patient details..." className="space-y-4">
        <div className="card card-compact p-4 flex items-center gap-4">
          <Skeleton className="h-14 w-14 rounded-full flex-shrink-0" />
          <span className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </span>
        </div>
        <div className="card card-compact"><SkeletonRows count={4} /></div>
        <p className="text-center text-sm text-gray-500">Loading patient details...</p>
      </SkeletonGroup>
    );
  }

  const age = ageInYears(patient.dateOfBirth);
  const ageText = age === null
    ? 'Age not recorded'
    : patient.dobEstimated ? `~${age} y (estimated)` : `${age} y`;
  const sexText = patient.gender ? patient.gender[0].toUpperCase() + patient.gender.slice(1) : '';
  const fullName = patientFullName(patient);
  const archived = isArchivedPatient(patient);
  const wa = whatsappNumber(patient.phone);
  const conditions = (patient.chronicConditions ?? []).filter(Boolean);
  const address = joinAddress(patient.address, patient.city, patient.state);
  const nok = patient.nextOfKin;
  const quick = hubQuickActions(patient.id);
  // A condition already reviewed opens as a follow-up (with a new-episode chip beside it).
  const modules = hubModuleLinks(patient.id, reviewedConditions(records?.encounters ?? []));
  // The Medications tab counts the medicines running now.
  const activeMedCount = patientLines(records?.prescriptions ?? []).active.length;
  const count = (t: HubTab) => (t === 'timeline' ? timeline.length : t === 'medications' ? activeMedCount : byTab.get(t)?.length ?? 0);
  const upcoming = timeline.filter(i => i.upcoming).reverse();
  const tabItems = (t: HubTab) => byTab.get(t) ?? [];

  const quickActionsCard = (
    <Card title="Quick actions">
      <div className="p-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setAddingPhoto(true)} className="col-span-2 px-3 py-2.5 text-sm font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center justify-center gap-2" data-testid="quick-clinical-photo">
          <Camera size={18} aria-hidden="true" /> Upload clinical photo
        </button>
        <button type="button" onClick={() => setTakingSeries(true)} className="col-span-2 px-3 py-2.5 text-sm font-semibold rounded-lg bg-rose-700 hover:bg-rose-800 text-white inline-flex items-center justify-center gap-2" data-testid="quick-photo-series">
          <GalleryHorizontal size={18} aria-hidden="true" /> Photo series (camera)
        </button>
        <Link to={sickleUlcerReviewHref(patient.id)} className="col-span-2 px-3 py-2.5 text-sm font-semibold rounded-lg bg-red-800 hover:bg-red-900 text-white inline-flex items-center justify-center gap-2" data-testid="quick-sickle-ulcer">
          <Activity size={18} aria-hidden="true" /> Sickle cell ulcer care
        </Link>
        <button type="button" onClick={() => setInviting(true)} className="col-span-2 px-3 py-2.5 text-sm font-semibold rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white inline-flex items-center justify-center gap-2" data-testid="quick-invite-specialties">
          <Users size={18} aria-hidden="true" /> Invite specialties (consult)
        </button>
        <Link to={`/patients/${patient.id}?tab=results&report=1`} className="col-span-2 px-3 py-2.5 text-sm font-semibold rounded-lg bg-sky-700 hover:bg-sky-800 text-white inline-flex items-center justify-center gap-2" data-testid="quick-upload-report">
          <FileScan size={18} aria-hidden="true" /> Upload scan report (ultrasound, Doppler, X-ray, echo)
        </Link>
        {quick.map(a => (
          <Link key={a.id} to={a.href} className="px-3 py-2.5 text-sm font-medium rounded-lg bg-gray-50 hover:bg-gray-100 text-gray-800">
            {a.label}
          </Link>
        ))}
        <Link to={`/briefing/ward/${patient.id}`} className="px-3 py-2.5 text-sm font-medium rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-900" data-testid="quick-team-briefing">
          Team briefing
        </Link>
        {canDischarge && (
          <button type="button" onClick={() => setShowDischarge(true)} className="px-3 py-2.5 text-sm font-medium rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-left" data-testid="quick-discharge">
            Discharge
          </button>
        )}
        <button type="button" onClick={() => setShowEditModal(true)} className="px-3 py-2.5 text-sm font-medium rounded-lg bg-gray-50 hover:bg-gray-100 text-gray-800 text-left">
          Edit patient
        </button>
        <button type="button" onClick={() => setShareMode('share')} className="px-3 py-2.5 text-sm font-medium rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-left" data-testid="hub-share-for-review">
          Share for review
        </button>
        <button type="button" onClick={() => setShareMode('manage')} className="px-3 py-2.5 text-sm font-medium rounded-lg bg-gray-50 hover:bg-gray-100 text-gray-800 text-left" data-testid="hub-manage-links">
          Manage shared links
        </button>
      </div>
      <div className="px-3 pb-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 px-1 mb-2">Open with this patient</p>
        <div className="flex flex-wrap gap-2">
          {modules.map(m => (
            <Link key={m.id} to={m.href} className="px-3 py-1.5 text-sm rounded-full border border-gray-200 text-gray-700 hover:bg-gray-50">
              {m.label}
            </Link>
          ))}
        </div>
      </div>
    </Card>
  );

  return (
    <div className="space-y-4 pb-24 sm:pb-0">
      <button
        onClick={() => navigate('/patients')}
        className="flex items-center gap-2 text-gray-600 hover:text-gray-900 text-sm"
      >
        <ArrowLeft size={18} />
        Patients
      </button>

      {/* A registration retired by a duplicate merge: everything moved to the kept record. */}
      {patient.mergedInto && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          This was a duplicate registration and has been merged. Its records are now on{' '}
          <Link to={`/patients/${patient.mergedInto}`} className="font-semibold underline">the kept patient record</Link>.
        </div>
      )}

      {/* Header */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="card">
        <div className="p-4 sm:p-6">
          <div className="flex items-start gap-3 sm:gap-5">
            <div className="w-12 h-12 sm:w-16 sm:h-16 bg-gradient-to-br from-sky-400 to-indigo-500 rounded-xl flex items-center justify-center text-white text-lg sm:text-2xl font-bold flex-shrink-0">
              {(patient.firstName || '?')[0]}{(patient.lastName || '?')[0]}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-gray-900 break-words">{fullName}</h1>
                {archived && <span className="badge badge-warning">Archived</span>}
                {activeAdmission && <span className="badge badge-success">Admitted</span>}
              </div>
              <p className="text-sm text-gray-600 mt-0.5">
                {[ageText, sexText].filter(Boolean).join(' · ')}
                {patient.dateOfBirth && age !== null && (
                  <span className="text-gray-400"> · born {formatDate(patient.dateOfBirth)}</span>
                )}
              </p>
              <p className="text-sm text-gray-600 font-mono mt-0.5">{patient.hospitalNumber}</p>
            </div>
          </div>

          {patient.phone && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <a href={`tel:${patient.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-sky-50 text-sky-800 text-sm font-medium hover:bg-sky-100">
                <Phone size={16} aria-hidden="true" /> {patient.phone}
              </a>
              {wa && (
                <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 text-emerald-800 text-sm font-medium hover:bg-emerald-100">
                  <MessageCircle size={16} aria-hidden="true" /> WhatsApp
                </a>
              )}
            </div>
          )}

          {/* Allergies and drug reactions (confirmed in red, reported awaiting review in amber), for everyone who prescribes or gives a medicine. */}
          <ReactionBanner patient={patient} className="mt-3" />
          {/* The prescribing safety check's positives (G6PD deficient · Sulpha allergy · Peptic ulcer disease). */}
          <PrescribingAlertsStrip patient={patient} className="mt-2" />
          {/* The admission plan drafted on admission, until the admitting doctor approves it. */}
          {activeAdmission && <AdmissionPlanBanner patientId={patient.id} className="mt-3" />}
          {/* Results changing fast since the previous result: tap to open the results review. */}
          <TrendAlertBanner alerts={trendAlerts} onOpen={() => setTab('results')} className="mt-3" />
          {pendingRepeats.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs"><span className="font-semibold text-gray-800">Repeat tests:</span><PendingRepeatChips pending={pendingRepeats} /></div>
          )}
          {/* Follow-up visits missed (more than 3 days late): tap to open the follow-up tracker. */}
          <MissedFollowUpChips patientId={patient.id} className="mt-2" />
          {upcomingSurgeries.map(s => (
            <PreopChecksCard key={s.id} checks={preopMap?.get(s.id)} className="mt-3"
              title={`${s.procedureName}${s.scheduledDate ? `, ${formatDate(s.scheduledDate)}` : ''}`} />
          ))}
          {/* Key result trends, small: tap to open the Results tab (owner 30 Dec). */}
          <KeyTrendCharts patientId={patient.id} investigations={records?.investigations} sex={patient.gender === 'male' || patient.gender === 'female' ? patient.gender : 'unspecified'}
            compact onOpen={() => setTab('results')} className="mt-3" />
          {conditions.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Chronic conditions">
              <span className="text-xs font-semibold text-amber-700">Conditions:</span>
              {conditions.map((c, i) => <span key={`c${i}`} className="badge badge-warning">{c}</span>)}
            </div>
          )}

          {/* Actions: wrap on narrow screens; the phone uses the bottom bar. */}
          <div className="hidden sm:flex flex-wrap gap-2 mt-4">
            <button type="button" onClick={() => setShowConsult(true)} className="btn btn-primary">
              <Stethoscope size={18} /> Start consultation
            </button>
            <Link to={quick[0].href} className="btn btn-secondary"><Calendar size={18} /> Book appointment</Link>
            <Link to={`/patients/${patient.id}/vitals`} className="btn btn-secondary"><Activity size={18} /> Record vitals</Link>
            {canDischarge && (
              <button type="button" onClick={() => setShowDischarge(true)} className="btn btn-secondary !bg-emerald-50 !text-emerald-800 hover:!bg-emerald-100" data-testid="hub-discharge">
                <LogOut size={18} /> Discharge
              </button>
            )}
            <Link to={`/briefing/ward/${patient.id}`} className="btn btn-secondary !bg-sky-50 !text-sky-900 hover:!bg-sky-100" data-testid="hub-team-briefing">
              <Presentation size={18} /> Team briefing
            </Link>
            <button type="button" onClick={() => setShowEditModal(true)} className="btn btn-secondary"><Edit size={18} /> Edit</button>
            <button type="button" onClick={() => setShowAIAssistant(true)} className="btn btn-secondary" title="Clinical Assistant (draft support)">
              <Sparkles size={18} /> Clinical assistant
            </button>
          </div>

          <details className="mt-3 group">
            <summary className="cursor-pointer text-sm text-sky-700 select-none">Contact and next of kin</summary>
            <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <div><dt className="text-xs text-gray-500">Address</dt><dd className="text-gray-900">{address || 'Not recorded'}</dd></div>
              {patient.email && <div><dt className="text-xs text-gray-500">Email</dt><dd className="text-gray-900 break-all">{patient.email}</dd></div>}
              {patient.alternatePhone && <div><dt className="text-xs text-gray-500">Other phone</dt><dd><a className="text-sky-700" href={`tel:${patient.alternatePhone}`}>{patient.alternatePhone}</a></dd></div>}
              {patient.maritalStatus && <div><dt className="text-xs text-gray-500">Marital status</dt><dd className="text-gray-900 capitalize">{patient.maritalStatus}</dd></div>}
              {patient.occupation && <div><dt className="text-xs text-gray-500">Occupation</dt><dd className="text-gray-900">{patient.occupation}</dd></div>}
              {(patient.bloodGroup || patient.genotype) && (
                <div><dt className="text-xs text-gray-500">Blood group / genotype</dt><dd className="text-gray-900">{[patient.bloodGroup, patient.genotype].filter(Boolean).join(' · ')}</dd></div>
              )}
              <div>
                <dt className="text-xs text-gray-500">Next of kin</dt>
                <dd className="text-gray-900">
                  {nok?.name ? [nok.name, nok.relationship].filter(Boolean).join(' · ') : 'Not recorded'}
                  {nok?.phone && <> · <a className="text-sky-700" href={`tel:${nok.phone}`}>{nok.phone}</a></>}
                </dd>
              </div>
            </dl>
          </details>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <div className="lg:col-span-2 space-y-4 min-w-0">
          {/* Tabs */}
          <div className="card card-compact">
            <div role="tablist" aria-label="Patient record" className="flex overflow-x-auto scrollbar-thin border-b border-gray-200">
              {HUB_TABS.filter(t => t.id !== 'ward_round' || showWardRound || tab === 'ward_round').map(t => (
                <button
                  key={t.id}
                  role="tab"
                  type="button"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={`flex-shrink-0 px-3 sm:px-4 py-3 text-sm font-medium border-b-2 whitespace-nowrap ${
                    tab === t.id ? 'border-sky-600 text-sky-700' : 'border-transparent text-gray-500 hover:text-gray-800'
                  }`}
                >
                  {t.label}
                  {count(t.id) > 0 && <span className="ml-1.5 text-xs text-gray-400">{count(t.id)}</span>}
                </button>
              ))}
            </div>

            <div role="tabpanel">
              {tab === 'timeline' && (
                <>
                  <div className="flex justify-end px-4 pt-3">
                    <button type="button" onClick={() => setShowProgress(true)} className="btn btn-secondary text-sm" data-testid="timeline-add-entry">
                      Add entry
                    </button>
                  </div>
                  {upcoming.length > 0 && (
                    <div className="border-b border-gray-100">
                      <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wider text-emerald-700">Coming up</p>
                      <TimelineList items={upcoming} empty="" />
                    </div>
                  )}
                  <TimelineList items={timeline.filter(i => !i.upcoming)} empty="Nothing recorded yet. Start a consultation to begin the record." />
                </>
              )}

              {tab === 'visits' && (
                <div className="space-y-4 p-3 sm:p-4">
                  {activeAdmission && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium text-emerald-800">
                          Admitted · {activeAdmission.wardName} · Bed {activeAdmission.bedNumber}
                        </p>
                        <AdmissionDurationBadge admissionDate={activeAdmission.admissionDate} />
                      </div>
                      <p className="text-sm text-emerald-700 mt-1">{activeAdmission.admissionDiagnosis}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Link to="/admissions" className="btn btn-secondary text-sm">View admission</Link>
                        {activeAdmission.treatmentPlanId && (
                          <Link to={`/treatment-planning/${activeAdmission.treatmentPlanId}`} className="btn btn-primary text-sm">
                            View Treatment Plan
                          </Link>
                        )}
                      </div>
                      <div className="mt-3 max-w-xs">
                        <AdmissionDurationClock admissionDate={activeAdmission.admissionDate} estimatedStayDays={activeAdmission.estimatedStayDays} size="sm" />
                      </div>
                    </div>
                  )}

                  {/* Structured clerking: initial encounter, follow-ups, problem list and plan */}
                  <StructuredEncountersPanel
                    key={autoOpen ?? 'panel'}
                    autoOpen={autoOpen}
                    initialComplaintId={initialCondition}
                    patientId={patient.id}
                    patientLabel={patientLabelOf(patient)}
                    ctx={patientContext(patient)}
                    identifiers={patientIdentifiers(patient)}
                    hospitalId={patient.hospitalId || patient.registeredHospitalId}
                  />

                  {visitNotes.length > 0 && (
                    <div className="rounded-xl border border-gray-200">
                      <p className="px-4 pt-3 text-sm font-semibold text-gray-900">Visit notes (quick note form)</p>
                      <ul className="divide-y divide-gray-100">
                        {visitNotes.map(encounter => (
                          <li key={encounter.id} className="px-4 py-3 flex items-start gap-3">
                            <Link to={`/patients/${patient.id}/clinical-summary`} className="flex-1 min-w-0">
                              <span className="block text-sm font-medium text-gray-900 capitalize">{statusLabel(encounter.type)} visit</span>
                              {encounter.chiefComplaint && <span className="block text-sm text-gray-600 truncate">{encounter.chiefComplaint}</span>}
                              <span className="block text-xs text-gray-500">{formatDateTime(encounter.createdAt)}</span>
                              {getEncounterTracking(encounter) && (
                                <span className="block mt-1">
                                  <EntryTrackingBadge tracking={getEncounterTracking(encounter)!} mode="compact" showTimestamp={false} />
                                </span>
                              )}
                            </Link>
                            <button
                              type="button"
                              onClick={() => generateEncounterPDFFromEntity(encounter, patient)}
                              className="p-2 text-sky-600 hover:bg-sky-50 rounded-lg"
                              aria-label="Export visit note as PDF"
                              title="Export as PDF"
                            >
                              <FileText size={16} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Video consultations: kept online; staff who may see teleconsultations only. */}
                  <PatientVideoVisits patientId={patient.id} />

                  <div className="rounded-xl border border-gray-200">
                    <p className="px-4 pt-3 text-sm font-semibold text-gray-900">Clerkings, reviews, admissions and prescriptions</p>
                    <TimelineList items={tabItems('visits').filter(i => i.kind !== 'visit')} empty="None recorded yet." />
                  </div>
                </div>
              )}

              {tab === 'ward_round' && records && (
                <WardRoundTab
                  patient={patient}
                  admissions={records.admissions}
                  surgeries={records.surgeries}
                  vitals={records.vitals}
                  problems={records.problems}
                  planItems={records.planItems}
                  investigations={records.investigations}
                  progress={records.progress}
                  photos={records.photos}
                />
              )}

              {tab === 'medications' && records && (
                <MedicationsTab patient={patient} prescriptions={records.prescriptions} admissions={records.admissions} />
              )}
              {tab === 'fluids' && <FluidsTab patientId={patient.id} />}

              {tab === 'surgery' && (
                <>
                  <div className="px-4 pt-3 flex flex-wrap gap-2">
                    <Link to={`/surgery/workflow/${patient.id}`} className="btn btn-primary text-sm"><Scissors size={16} /> Schedule surgery</Link>
                    <Link to={`/patients/${patient.id}/procedure-review?phase=pre_op`} className="btn btn-secondary text-sm">Pre-op review</Link>
                    <Link to={`/patients/${patient.id}/procedure-review?phase=post_op`} className="btn btn-secondary text-sm">Post-op review</Link>
                  </div>
                  <TimelineList items={tabItems('surgery')} empty="No operations recorded." />
                  <div className="px-3 sm:px-4 pb-3 sm:pb-4">{programmeSection('shopping-checklist')}</div>
                </>
              )}

              {tab === 'wounds' && (
                <div className="p-3 sm:p-4 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <Link to={`/wound-monitor?patientId=${encodeURIComponent(patient.id)}`} className="btn btn-primary text-sm"><Camera size={16} /> Wound monitor</Link>
                    <Link to={`/patients/${patient.id}/procedure-review?phase=wound_review`} className="btn btn-secondary text-sm">Wound review</Link>
                  </div>
                  {(records?.monitoredWounds.length ?? 0) > 0 && (
                    <ul className="flex flex-wrap gap-2" aria-label="Monitored wounds">
                      {records!.monitoredWounds.map(wound => (
                        <li key={wound.id} className="text-sm px-3 py-1.5 rounded-full bg-rose-50 text-rose-800">
                          {wound.label || wound.anatomicalLocation || wound.woundType || 'Wound'}{wound.status ? ` · ${statusLabel(wound.status)}` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                  <PhotoGallery
                    patientId={patient.id}
                    hospitalId={patient.hospitalId || patient.registeredHospitalId}
                    problems={records?.problems ?? []}
                    woundAssessments={records?.woundAssessments}
                    monitoredWounds={records?.monitoredWounds}
                  />
                  <div className="rounded-xl border border-gray-200">
                    <TimelineList items={tabItems('wounds')} empty="No wound assessments yet." />
                  </div>
                  {programmeSection('limb-salvage')}
                  {programmeSection('lymphoedema')}
                  <div className="flex flex-wrap gap-2">
                    {modules.filter(m => ['burns', 'npwt', 'skin-graft', 'scar', 'keloid', 'vascular'].includes(m.id)).map(m => (
                      <Link key={m.id} to={m.href} className="px-3 py-1.5 text-sm rounded-full border border-gray-200 text-gray-700 hover:bg-gray-50">{m.label}</Link>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'results' && (
                <>
                  <div className="px-4 pt-3 flex flex-wrap gap-2">
                    <Link to={`/patients/${patient.id}/investigations/request`} className="btn btn-primary text-sm"><TestTube2 size={16} /> Request investigations</Link>
                    <Link to={`/patients/${patient.id}/vitals`} className="btn btn-secondary text-sm"><Activity size={16} /> Vitals</Link>
                  </div>
                  {records && (
                    <div className="px-4 pt-3">
                      <ResultsInsights
                        patient={patient}
                        investigations={records.investigations}
                        problems={records.problems}
                        planItems={records.planItems}
                        woundPatient={woundPatient}
                        admissionId={activeAdmission?.id}
                      />
                    </div>
                  )}
                  {/* Caprini / Braden trends, and side effects and reactions. */}
                  <div className="px-4 pt-3 grid lg:grid-cols-2 gap-3">
                    <RiskTrendPanel patient={patient} mode="patient" />
                    <AdverseEventsPanel patient={patient} mode="patient" />
                  </div>
                  <TimelineList items={tabItems('results')} empty="No investigations requested." />
                  <div className="border-t border-gray-100">
                    <p className="px-4 pt-3 text-sm font-semibold text-gray-900">Recent vital signs</p>
                    {vitals.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead className="text-xs text-gray-500">
                            <tr>
                              <th className="px-4 py-2 text-left font-medium">Date</th>
                              <th className="px-3 py-2 text-left font-medium">Temp</th>
                              <th className="px-3 py-2 text-left font-medium">BP</th>
                              <th className="px-3 py-2 text-left font-medium">Pulse</th>
                              <th className="px-3 py-2 text-left font-medium">SpO2</th>
                              <th className="px-3 py-2 text-left font-medium">By</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {vitals.map(vital => (
                              <tr key={vital.id}>
                                <td className="px-4 py-2 whitespace-nowrap">{formatDateTime(vital.recordedAt)}</td>
                                <td className="px-3 py-2">{vital.temperature}°C</td>
                                <td className="px-3 py-2 whitespace-nowrap">{vital.bloodPressureSystolic}/{vital.bloodPressureDiastolic}</td>
                                <td className="px-3 py-2">{vital.pulse}</td>
                                <td className="px-3 py-2">{vital.oxygenSaturation}%</td>
                                <td className="px-3 py-2">
                                  {getVitalTracking(vital)
                                    ? <EntryTrackingBadge tracking={getVitalTracking(vital)!} mode="compact" showTimestamp={false} />
                                    : <span className="text-gray-400 text-xs">-</span>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="px-4 py-4 text-sm text-gray-500">No vital signs recorded yet.</p>
                    )}
                  </div>
                </>
              )}

              {tab === 'plans' && (
                <>
                  <div className="px-4 pt-3 flex flex-wrap gap-2">
                    <Link to={`/treatment-planning/new?patientId=${encodeURIComponent(patient.id)}`} className="btn btn-primary text-sm"><ListChecks size={16} /> New treatment plan</Link>
                    <Link to={`/nutrition?patientId=${encodeURIComponent(patient.id)}`} className="btn btn-secondary text-sm">Nutrition plan</Link>
                  </div>
                  <TimelineList items={tabItems('plans')} empty="No treatment plans yet." />
                  <div className="px-3 sm:px-4 pb-3 sm:pb-4">{programmeSection('tumour-board')}</div>
                </>
              )}

              {tab === 'appointments' && (
                <>
                  <div className="px-4 pt-3">
                    <Link to={quick[0].href} className="btn btn-primary text-sm"><Calendar size={16} /> Book appointment</Link>
                  </div>
                  <TimelineList items={tabItems('appointments')} empty="No appointments booked." />
                </>
              )}

              {tab === 'documents' && (
                <div className="p-3 sm:p-4 space-y-4">
                  <ScannedDocumentsPanel patientId={patient.id} withScanJobs patient={patient} />
                  <div className="rounded-xl border border-gray-200">
                    <div className="px-4 pt-3 flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-gray-900">Documents and education given</p>
                      <Link to={quick[1].href} className="text-sm text-sky-700">Patient education</Link>
                    </div>
                    <TimelineList items={tabItems('documents')} empty="No documents or education recorded." />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-4">{quickActionsCard}<PatientMdtCard patientId={patient.id} entries={records?.mdtEntries} /><PatientImplantsCard patientId={patient.id} hospitalId={patient.hospitalId} /><PatientSubstanceUseCard patientId={patient.id} /></div>
      </div>

      {/* Phone: the primary action stays in reach. */}
      <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-gray-200 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex gap-2">
        <button type="button" onClick={() => setShowConsult(true)} className="btn btn-primary flex-1 min-w-0 justify-center whitespace-nowrap">
          <Stethoscope size={18} /> Start consultation
        </button>
        <button type="button" onClick={() => setShowMore(true)} className="btn btn-secondary flex-none w-auto px-4 whitespace-nowrap" aria-haspopup="dialog">
          <MoreHorizontal size={18} /> More
        </button>
      </div>

      {/* A menu, not a form: it can be pulled down to close. */}
      <Sheet open={showMore} onClose={() => setShowMore(false)} label="More actions" placement="bottom" dragToDismiss className="!max-h-[85vh]">
            <div className="flex items-center justify-between px-4 pt-2 pb-1">
              <h2 className="text-lg font-semibold text-gray-900">More</h2>
              <button type="button" onClick={() => setShowMore(false)} className="p-2 -mr-2 rounded-full hover:bg-gray-100" aria-label="Close"><X size={20} /></button>
            </div>
            <div className="p-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setShowMore(false); setAddingPhoto(true); }} className="col-span-2 px-3 py-3 text-sm font-semibold rounded-lg bg-rose-600 text-white inline-flex items-center justify-center gap-2" data-testid="more-clinical-photo">
                <Camera size={18} aria-hidden="true" /> Upload clinical photo
              </button>
              <button type="button" onClick={() => { setShowMore(false); setTakingSeries(true); }} className="col-span-2 px-3 py-3 text-sm font-semibold rounded-lg bg-rose-700 text-white inline-flex items-center justify-center gap-2" data-testid="more-photo-series">
                <GalleryHorizontal size={18} aria-hidden="true" /> Photo series (camera)
              </button>
              <Link to={sickleUlcerReviewHref(patient.id)} onClick={() => setShowMore(false)} className="col-span-2 px-3 py-3 text-sm font-semibold rounded-lg bg-red-800 text-white inline-flex items-center justify-center gap-2" data-testid="more-sickle-ulcer">
                <Activity size={18} aria-hidden="true" /> Sickle cell ulcer care
              </Link>
              <button type="button" onClick={() => { setShowMore(false); setInviting(true); }} className="col-span-2 px-3 py-3 text-sm font-semibold rounded-lg bg-indigo-700 text-white inline-flex items-center justify-center gap-2" data-testid="more-invite-specialties">
                <Users size={18} aria-hidden="true" /> Invite specialties (consult)
              </button>
              {quick.map(a => (
                <Link key={a.id} to={a.href} onClick={() => setShowMore(false)} className="px-3 py-3 text-sm font-medium rounded-lg bg-gray-50 text-gray-800">{a.label}</Link>
              ))}
              {canDischarge && (
                <button type="button" onClick={() => { setShowMore(false); setShowDischarge(true); }} className="px-3 py-3 text-sm font-medium rounded-lg bg-emerald-50 text-emerald-900 text-left" data-testid="more-discharge">Discharge</button>
              )}
              <Link to={`/briefing/ward/${patient.id}`} onClick={() => setShowMore(false)} className="px-3 py-3 text-sm font-medium rounded-lg bg-sky-50 text-sky-900" data-testid="more-team-briefing">Team briefing</Link>
              <button type="button" onClick={() => { setShowMore(false); setShowEditModal(true); }} className="px-3 py-3 text-sm font-medium rounded-lg bg-gray-50 text-gray-800 text-left">Edit patient</button>
              <button type="button" onClick={() => { setShowMore(false); setShowAIAssistant(true); }} className="px-3 py-3 text-sm font-medium rounded-lg bg-gray-50 text-gray-800 text-left">Clinical assistant</button>
              <button type="button" onClick={() => { setShowMore(false); setShareMode('share'); }} className="px-3 py-3 text-sm font-medium rounded-lg bg-indigo-50 text-indigo-900 text-left" data-testid="more-share-for-review">Share for review</button>
              <button type="button" onClick={() => { setShowMore(false); setShareMode('manage'); }} className="px-3 py-3 text-sm font-medium rounded-lg bg-gray-50 text-gray-800 text-left" data-testid="more-manage-links">Manage shared links</button>
            </div>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-400 px-4 mb-2">Open with this patient</p>
            <div className="px-3 pb-4 flex flex-wrap gap-2">
              {modules.map(m => (
                <Link key={m.id} to={m.href} onClick={() => setShowMore(false)} className="px-3 py-2 text-sm rounded-full border border-gray-200 text-gray-700">{m.label}</Link>
              ))}
            </div>
      </Sheet>

      {inviting && (
        <Suspense fallback={null}>
          <ConsultInviteSheet open onClose={() => setInviting(false)} patientId={patient.id} />
        </Suspense>
      )}

      {takingSeries && (
        <Suspense fallback={null}>
          <PhotoSeriesCamera
            patient={{ id: patient.id, name: patientFullName(patient).trim() || 'This patient', hospitalNumber: patient.hospitalNumber, hospitalId: patient.hospitalId || patient.registeredHospitalId }}
            onClose={() => setTakingSeries(false)}
          />
        </Suspense>
      )}

      {addingPhoto && (
        <AddPhotoSheet
          patientId={patient.id}
          hospitalId={patient.hospitalId || patient.registeredHospitalId}
          problems={records?.problems ?? []}
          askOccasion
          title="Clinical photo"
          onClose={() => setAddingPhoto(false)}
        />
      )}

      {showDischarge && records && (
        <Suspense fallback={null}>
          <PatientDischargeSheet
            open={showDischarge}
            onClose={() => setShowDischarge(false)}
            patient={patient}
            admissions={records.admissions}
            dischargeSummaries={records.dischargeSummaries}
            appointments={records.appointments}
          />
        </Suspense>
      )}

      <ReviewShareSheets
        mode={shareMode}
        onModeChange={setShareMode}
        patient={{ id: patient.id, name: fullName || 'Unnamed patient', hospitalId: patient.registeredHospitalId || patient.hospitalId }}
      />

      <StartConsultationSheet
        open={showConsult}
        patientId={patient.id}
        patientName={fullName}
        hasInitialClerking={hasInitialClerking}
        onClose={() => setShowConsult(false)}
      />

      {showProgress && (
        <ProgressSheet
          patientId={patient.id}
          hospitalId={patient.hospitalId || patient.registeredHospitalId}
          problems={records?.problems ?? []}
          planItems={records?.planItems ?? []}
          onClose={() => setShowProgress(false)}
        />
      )}

      {/* Edit Patient Modal */}
      <AnimatePresence>
        {showEditModal && patient && (
          <EditPatientModal
            patient={patient}
            onClose={() => setShowEditModal(false)}
            onSave={async (updates) => {
              await db.patients.update(patient.id, updates as unknown as Record<string, unknown>);
              // Sync to cloud
              const updatedPatient = await db.patients.get(patient.id);
              if (updatedPatient) {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                await syncRecord('patients', updatedPatient as any);
              }
            }}
          />
        )}
      </AnimatePresence>

      {showAIAssistant && patient && (
        <AIClinicalAssistant
          patientId={patient.id}
          patientName={patientFullName(patient).trim()}
          onClose={() => setShowAIAssistant(false)}
        />
      )}
    </div>
  );
}
