import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import MainLayout from './components/layouts/MainLayout';
import AuthLayout from './components/layouts/AuthLayout';
import LoginPage from './domains/auth/pages/LoginPage';
const RegisterPage = lazy(() => import('./domains/auth/pages/RegisterPage'));
const UserAgreementPage = lazy(() => import('./domains/auth/pages/UserAgreementPage'));
const DashboardPage = lazy(() => import('./domains/dashboard/pages/DashboardPage'));
const AdminDashboard = lazy(() => import('./domains/dashboard/components/AdminDashboard'));
import { canSeeFamily } from './components/navigation/menuModel';
const PatientsListPage = lazy(() => import('./domains/patients/pages/PatientsListPage'));
const PatientDetailsPage = lazy(() => import('./domains/patients/pages/PatientDetailsPage'));
const NewPatientPage = lazy(() => import('./domains/patients/pages/NewPatientPage'));
const SlimNewPatientPage = lazy(() => import('./domains/patients/pages/SlimNewPatientPage'));
const DuplicatePatientsPage = lazy(() => import('./domains/patients/pages/DuplicatePatientsPage'));
const ClinicalEncounterPage = lazy(() => import('./domains/clinical/pages/ClinicalEncounterPage'));
const FollowUpEncounterPage = lazy(() => import('./domains/clinical/pages/FollowUpEncounterPage'));
const EnhancedFollowUpPage = lazy(() => import('./domains/clinical/pages/EnhancedFollowUpPage'));
const PatientClinicalSummaryPage = lazy(() => import('./domains/clinical/pages/PatientClinicalSummaryPage'));
const ProcedureReviewPage = lazy(() => import('./domains/clinical/pages/ProcedureReviewPage'));
const ClerkingPlanPage = lazy(() => import('./domains/clinical/clerkingPlan/components/ClerkingPlanPage'));
const VitalsPage = lazy(() => import('./domains/clinical/pages/VitalsPage'));
const MDTPage = lazy(() => import('./domains/clinical/pages/MDTPage'));
const BloodTransfusionPage = lazy(() => import('./domains/clinical/pages/BloodTransfusionPage'));
const ReferralPage = lazy(() => import('./domains/clinical/pages/ReferralPage'));
const TreatmentPlanPage = lazy(() => import('./domains/clinical/pages/TreatmentPlanPage'));
const TreatmentPlanningDashboardPage = lazy(() => import('./domains/treatment-planning/pages/TreatmentPlanningDashboardPage'));
const NewTreatmentPlanPage = lazy(() => import('./domains/treatment-planning/pages/NewTreatmentPlanPage'));
const TreatmentPlanDetailPage = lazy(() => import('./domains/treatment-planning/pages/TreatmentPlanDetailPage'));
const SurgeryListPage = lazy(() => import('./domains/surgery/pages/SurgeryListPage'));
const PreoperativeAssessmentDetailsPage = lazy(() => import('./domains/surgery/pages/PreoperativeAssessmentDetailsPage'));
const PostOperativeNotePage = lazy(() => import('./domains/surgery/pages/PostOperativeNotePage'));
const PostOpNotesListPage = lazy(() => import('./domains/surgery/pages/PostOpNotesListPage'));
const PostOpNoteFormPage = lazy(() => import('./domains/surgery/pages/PostOpNoteFormPage'));
const WoundProgressMonitorPage = lazy(() => import('./domains/wounds/pages/WoundProgressMonitorPage'));
const HealingTrackerPage = lazy(() => import('./domains/wounds/pages/HealingTrackerPage'));
const OutcomeAuditPage = lazy(() => import('./domains/analytics/pages/OutcomeAuditPage'));
const TranslationChecksPage = lazy(() => import('./domains/translation-check/TranslationChecksPage'));
const SkinGraftMonitorPage = lazy(() => import('./domains/skin-graft/pages/SkinGraftMonitorPage'));
const ScarMonitorPage = lazy(() => import('./domains/scar/pages/ScarMonitorPage'));
const VascularAssessmentPage = lazy(() => import('./domains/vascular/pages/VascularAssessmentPage'));
const TumourBoardPage = lazy(() => import('./domains/tumour-board/pages/TumourBoardPage'));
const ClinicianAssistantPage = lazy(() => import('./domains/clinician-assistant/pages/ClinicianAssistantPage'));
const DermRheumPage = lazy(() => import('./domains/derm-rheum/pages/DermRheumPage'));
const BurnsAssessmentPage = lazy(() => import('./domains/burns/pages/BurnsAssessmentPage'));
const LaboratoryPage = lazy(() => import('./domains/laboratory/pages/LaboratoryPage'));
const PharmacyPage = lazy(() => import('./domains/pharmacy/pages/PharmacyPage'));
// The nutrition planner (meal-plan optimiser UI, PDF renderer) is its own chunk, loaded on the route.
const NutritionPlannerPage = lazy(() => import('./domains/nutrition/pages/NutritionPlannerPage'));
// MDT entries (scan with Claude, medication harmonisation, prescription PDF): its own chunk.
const MdtEntriesPage = lazy(() => import('./domains/mdt/components/MdtEntriesPage'));
// Medical Scribe: case analysis (App rules or Claude), case summary PDF and report letters.
const MedicalScribePage = lazy(() => import('./domains/clinical/pages/MedicalScribePage'));
// Settings -> Owner sign-off (every item awaiting the owner's confirmation): its own chunk.
const OwnerSignoffPage = lazy(() => import('./domains/owner-signoff/pages/OwnerSignoffPage'));
const BillingPage = lazy(() => import('./domains/billing/pages/BillingPage'));
const PayrollDashboardPage = lazy(() => import('./domains/billing/pages/PayrollDashboardPage'));
const SurgicalEstimatePage = lazy(() => import('./domains/billing/pages/SurgicalEstimatePage'));
const HospitalsPage = lazy(() => import('./domains/hospitals/pages/HospitalsPage'));
const SettingsPage = lazy(() => import('./domains/settings/pages/SettingsPage'));
const UsersManagementPage = lazy(() => import('./domains/auth/pages/UsersManagementPage'));
const UserActivityAnalyticsPage = lazy(() => import('./domains/analytics/pages/UserActivityAnalyticsPage'));
const ClinicalCalculatorsPage = lazy(() => import('./domains/calculators/pages/ClinicalCalculatorsPage'));
const AdmissionsPage = lazy(() => import('./domains/admissions/pages/AdmissionsPage'));
const WardRoundsPage = lazy(() => import('./domains/ward-rounds/pages/WardRoundsPage'));
const UnifiedLabPage = lazy(() => import('./domains/investigations/pages/UnifiedLabPage'));
const InvestigationRequestsPage = lazy(() => import('./domains/investigations/pages/InvestigationRequestsPage'));
const InvestigationRequestForm = lazy(() => import('./domains/investigations/components/InvestigationRequestForm'));
const DischargePage = lazy(() => import('./domains/discharge/pages/DischargePage'));
const ADTPage = lazy(() => import('./domains/adt/pages/ADTPage'));
const PatientFlowPage = lazy(() => import('./domains/patient-flow/pages/PatientFlowPage'));
const LimbSalvagePage = lazy(() => import('./domains/limb-salvage/pages/LimbSalvagePage'));
const NPWTPage = lazy(() => import('./domains/npwt/pages/NPWTPage'));
const MedicationChartPage = lazy(() => import('./domains/medication-chart/pages/MedicationChartPage'));
const PatientEducationPage = lazy(() => import('./domains/patient-education/pages/PatientEducationPage'));
const PatientEducationDetailPage = lazy(() => import('./domains/patient-education/pages/PatientEducationDetailPage'));
const ChatPage = lazy(() => import('./domains/communication/pages/ChatPage'));
const VideoConferencePage = lazy(() => import('./domains/communication/pages/VideoConferencePage'));
const AppointmentsPage = lazy(() => import('./domains/appointments/pages/AppointmentsPage'));
const FollowUpTrackerPage = lazy(() => import('./domains/appointments/pages/FollowUpTrackerPage'));
const DrReviewsPage = lazy(() => import('./domains/dr-reviews/pages/DrReviewsPage'));
const ExternalReviewPage = lazy(() => import('./domains/external-review/pages/ExternalReviewPage'));
const PostOpCarePage = lazy(() => import('./domains/post-op-care/pages/PostOpCarePage'));
const PostOpMonitoringChartsPage = lazy(() => import('./domains/post-op-care/pages/PostOpMonitoringChartsPage'));
const ShoppingChecklistPage = lazy(() => import('./domains/shopping-checklist/pages/ShoppingChecklistPage'));
const SubstanceUseAssessmentPage = lazy(() => import('./domains/substance-use/pages/SubstanceUseAssessmentPage'));
const KeloidCarePlanningPage = lazy(() => import('./domains/keloid/pages/KeloidCarePlanningPage'));
const SurgicalWorkflowPage = lazy(() => import('./domains/surgery/pages/SurgicalWorkflowPage'));
const SurgeryFollowUpsPage = lazy(() => import('./domains/surgery/pages/SurgeryFollowUpsPage'));
const RecallListPage = lazy(() => import('./domains/surgery/pages/RecallListPage'));
const SurgicalOutcomePage = lazy(() => import('./domains/surgery/pages/SurgicalOutcomePage'));
const OutcomesSummaryPage = lazy(() => import('./domains/surgery/pages/OutcomesSummaryPage'));
const STIProtocolPage = lazy(() => import('./domains/soft-tissue-infection/pages/STIProtocolPage'));
const LymphedemaAssessmentPage = lazy(() => import('./domains/lymphedema/pages/LymphedemaAssessmentPage'));
const PreSurgicalConferencePage = lazy(() => import('./domains/pre-surgical-conference/pages/PreSurgicalConferencePage'));
// Finance (Part B – ZIGMA BOND)
const FinanceLayout = lazy(() => import('./domains/finance/components/FinanceLayout'));
const FinanceDashboard = lazy(() => import('./domains/finance/pages/FinanceDashboard'));
const FinanceIncome = lazy(() => import('./domains/finance/pages/FinanceIncome'));
const FinanceBuckets = lazy(() => import('./domains/finance/pages/FinanceBuckets'));
const FinanceExpenses = lazy(() => import('./domains/finance/pages/FinanceExpenses'));
const FinanceProjects = lazy(() => import('./domains/finance/pages/FinanceProjects'));
const FinanceInvestments = lazy(() => import('./domains/finance/pages/FinanceInvestments'));
const FinanceSettings = lazy(() => import('./domains/finance/pages/FinanceSettings'));
// Family (Part C) — native React + Supabase domain (family.* schema)
const FamilyShell = lazy(() => import('./domains/family/pages/FamilyShell'));
const FamilyDashboard = lazy(() => import('./domains/family/pages/FamilyDashboard'));
const FamilyChildren = lazy(() => import('./domains/family/pages/FamilyChildren'));
const FamilyTasks = lazy(() => import('./domains/family/pages/FamilyTasks'));
const FamilyWallets = lazy(() => import('./domains/family/pages/FamilyWallets'));
const FamilyEvents = lazy(() => import('./domains/family/pages/FamilyEvents'));
const FamilyPrayer = lazy(() => import('./domains/family/pages/FamilyPrayer'));
const FamilyGrowth = lazy(() => import('./domains/family/pages/FamilyGrowth'));
const FamilyHealth = lazy(() => import('./domains/family/pages/FamilyHealth'));
const FamilySchool = lazy(() => import('./domains/family/pages/FamilySchool'));
const FamilyNotifications = lazy(() => import('./domains/family/pages/FamilyNotifications'));
// Public Clinic Booking (No login required)
const PublicBookingPage = lazy(() => import('./domains/appointments/pages/public/PublicBookingPage'));
// Public no-login wound tool. A direct visit to /wound-tool never loads this
// file (src/main.tsx starts the tool on its own); this route only serves an
// in-app link to it, so it is lazy and stays out of the EMR bundle.
const PublicWoundToolApp = lazy(() => import('./domains/wounds/public-tool/WoundToolApp'));
// Public view-only review links. Like the wound tool, a direct visit to
// /review/<token> starts the viewer on its own (src/main.tsx); this route only
// covers an in-app navigation to a link.
const PublicReviewViewerApp = lazy(() => import('./domains/review-share/viewer/ReviewViewerApp'));
// Home-care visit-log links (/home-care-visit/<token>): same arrangement.
const PublicHomeCareVisitApp = lazy(() => import('./domains/home-care/visits/public/VisitLogApp'));
// Shared ward-round links (/ward-review/<token>): same arrangement.
const PublicWardReviewApp = lazy(() => import('./domains/ward-share/public/WardReviewApp'));
// Surgery links (/surgery-link/<token>, anaesthetist or nurses): same arrangement.
const PublicSurgeryLinkApp = lazy(() => import('./domains/surgery-share/public/SurgeryLinkApp'));
// Consent links (/consent-link/<token>, the patient signs the surgical consent): same arrangement.
const PublicConsentLinkApp = lazy(() => import('./domains/consent-share/public/ConsentLinkApp'));
// Video consultations (/teleconsult/book, /teleconsult/visit/<token>): same arrangement.
const PublicTeleconsultApp = lazy(() => import('./domains/teleconsult/public/PublicTeleconsultApp'));
const TeleconsultPage = lazy(() => import('./domains/teleconsult/staff/TeleconsultPage'));
const ClinicianCallPage = lazy(() => import('./domains/teleconsult/staff/ClinicianCallPage'));
// Nurse charting links for admitted patients (/nurse-link/<token>): same arrangement.
const PublicNurseLinkApp = lazy(() => import('./domains/ward-nurse/public/NurseApp'));
// Family briefing links (/family-briefing/<token>, PIN, opens twice): same arrangement.
const PublicFamilyBriefingApp = lazy(() => import('./domains/briefing/family/FamilyBriefingApp'));
// Home-care links (/home-care-link/<token>): same arrangement.
const PublicHomeCareLinkApp = lazy(() => import('./domains/home-care/public/HomeCareLinkApp'));
// The two OPEN home-care forms (/home-care-apply, /home-care-join): same arrangement.
const PublicHomeCareApplyApp = lazy(() => import('./domains/home-care/public/ApplyApp'));
const PublicHomeCareJoinApp = lazy(() => import('./domains/home-care/public/JoinApp'));
// The staff ID card check (/verify-staff/<code>, the card's QR code): same arrangement.
const PublicVerifyStaffApp = lazy(() => import('./domains/staff-id-cards/public/VerifyStaffApp'));
// The public website's editor (Settings -> Website); the site itself (/astrohealth) never loads the EMR.
const WebsiteEditorPage = lazy(() => import('./domains/public-site/admin/WebsiteEditorPage'));
const HomeCareListPage = lazy(() => import('./domains/home-care/pages/HomeCareListPage'));
const HomeCareEnrolmentPage = lazy(() => import('./domains/home-care/pages/HomeCareEnrolmentPage'));
const BriefingPage = lazy(() => import('./domains/briefing/BriefingPage'));
const ChildLoginPage = lazy(() => import('./domains/family/pages/child/ChildLoginPage'));
const ChildShell = lazy(() => import('./domains/family/pages/child/ChildShell'));
const ChildHome = lazy(() => import('./domains/family/pages/child/ChildHome'));
const ChildTasks = lazy(() => import('./domains/family/pages/child/ChildTasks'));
const ChildWallet = lazy(() => import('./domains/family/pages/child/ChildWallet'));
const ChildSchool = lazy(() => import('./domains/family/pages/child/ChildSchool'));
const ChildHomework = lazy(() => import('./domains/family/pages/child/ChildHomework'));
const ChildReadiness = lazy(() => import('./domains/family/pages/child/ChildReadiness'));
const ChildRoutines = lazy(() => import('./domains/family/pages/child/ChildRoutines'));
const FamilyReadiness = lazy(() => import('./domains/family/pages/FamilyReadiness'));
const FamilyRoutines = lazy(() => import('./domains/family/pages/FamilyRoutines'));
const FamilyComplianceDashboard = lazy(() => import('./domains/family/pages/FamilyComplianceDashboard'));
const FamilyApprovals = lazy(() => import('./domains/family/pages/FamilyApprovals'));
const FamilyRadio = lazy(() => import('./domains/family/pages/FamilyRadio'));
const BookingSharePage = lazy(() => import('./domains/appointments/pages/public/BookingSharePage'));
import NotFoundPage from './pages/NotFoundPage';
import LoadingScreen from './components/common/LoadingScreen';
import PageSuspense from './components/common/PageSuspense';
import InstallPrompt from './components/pwa/InstallPrompt';
import { UpdatePrompt } from './components/pwa';

// Component to check agreement status and redirect
function AgreementGuard({ children }: { children: React.ReactNode }) {
  const { needsAgreement } = useAuth();
  
  if (needsAgreement()) {
    return <Navigate to="/agreement" replace />;
  }
  
  return <>{children}</>;
}

/**
 * Redirect a superseded per-patient theatre URL into the Surgical Workflow,
 * keeping the patient id so the case opens rather than dropping the clinician
 * on an empty picker.
 */
function RedirectToWorkflow() {
  const { patientId } = useParams();
  return <Navigate to={patientId ? `/surgery/workflow/${patientId}` : '/surgery/workflow'} replace />;
}

/** /patients/:id/wounds used to drop the patient on the way to the monitor. */
function RedirectToWoundMonitor() {
  const { patientId } = useParams();
  return <Navigate to={patientId ? `/wound-monitor?patientId=${encodeURIComponent(patientId)}` : '/wound-monitor'} replace />;
}

/**
 * PatientsListPage reads ?search= once, into its initial state. Keying it on
 * the param remounts it when the header search runs again while already on
 * /patients, so a new search is applied instead of ignored.
 */
function PatientsListRoute() {
  const [searchParams] = useSearchParams();
  return <PatientsListPage key={searchParams.get('search') ?? ''} />;
}

function App() {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return <LoadingScreen />;
  }

  return (
    <>
    <PageSuspense>
    <Routes>
      {/* Public Routes */}
      <Route element={<AuthLayout />}>
        <Route path="/login" element={!isAuthenticated ? <LoginPage /> : <Navigate to="/" replace />} />
        <Route path="/register" element={!isAuthenticated ? <RegisterPage /> : <Navigate to="/" replace />} />
      </Route>

      {/* User Agreement Route - for authenticated users who haven't accepted */}
      <Route 
        path="/agreement" 
        element={
          isAuthenticated 
            ? (user?.hasAcceptedAgreement && !user?.mustChangePassword
                ? <Navigate to="/" replace />
                : <UserAgreementPage />)
            : <Navigate to="/login" replace />
        } 
      />

      {/* Public Clinic Booking - No Login Required */}
      <Route path="/book-appointment" element={<PublicBookingPage />} />

      {/* Public wound measurement tool - No Login Required, data stays on the device */}
      <Route path="/wound-tool/*" element={<Suspense fallback={null}><PublicWoundToolApp /></Suspense>} />

      {/* Public view-only patient review link - No Login Required, anon RPC only */}
      <Route path="/review/*" element={<Suspense fallback={null}><PublicReviewViewerApp /></Suspense>} />
      <Route path="/home-care-visit/*" element={<Suspense fallback={null}><PublicHomeCareVisitApp /></Suspense>} />

      {/* Public shared ward-round link - No Login Required, anon RPC only */}
      <Route path="/ward-review/*" element={<Suspense fallback={null}><PublicWardReviewApp /></Suspense>} />
      <Route path="/surgery-link/*" element={<Suspense fallback={null}><PublicSurgeryLinkApp /></Suspense>} />
      <Route path="/consent-link/*" element={<Suspense fallback={null}><PublicConsentLinkApp /></Suspense>} />
      <Route path="/teleconsult/*" element={<Suspense fallback={null}><PublicTeleconsultApp /></Suspense>} />
      <Route path="/nurse-link/*" element={<Suspense fallback={null}><PublicNurseLinkApp /></Suspense>} />
      <Route path="/family-briefing/*" element={<Suspense fallback={null}><PublicFamilyBriefingApp /></Suspense>} />
      <Route path="/home-care-link/*" element={<Suspense fallback={null}><PublicHomeCareLinkApp /></Suspense>} />
      <Route path="/home-care-apply/*" element={<Suspense fallback={null}><PublicHomeCareApplyApp /></Suspense>} />
      <Route path="/home-care-join/*" element={<Suspense fallback={null}><PublicHomeCareJoinApp /></Suspense>} />
      <Route path="/verify-staff/*" element={<Suspense fallback={null}><PublicVerifyStaffApp /></Suspense>} />

      {/* Family child self-service portal - No AstroHEALTH login required */}
      <Route path="/family/me/login" element={<ChildLoginPage />} />
      <Route path="/family/me" element={<ChildShell />}>
        <Route index element={<ChildHome />} />
        <Route path="readiness" element={<ChildReadiness />} />
        <Route path="routines" element={<ChildRoutines />} />
        <Route path="tasks" element={<ChildTasks />} />
        <Route path="homework" element={<ChildHomework />} />
        <Route path="wallet" element={<ChildWallet />} />
        <Route path="school" element={<ChildSchool />} />
      </Route>

      {/* Protected Routes - with Agreement Guard */}
      <Route element={isAuthenticated ? <AgreementGuard><MainLayout /></AgreementGuard> : <Navigate to="/login" replace />}>
        <Route index element={<DashboardPage />} />
        {/* The dashboard is the index route. Old links, bookmarks and already-sent
            notifications still point at /dashboard. */}
        <Route path="dashboard" element={<Navigate to="/" replace />} />
        
        {/* Patient Routes */}
        <Route path="patients">
          <Route index element={<PatientsListRoute />} />
          <Route path="new" element={<SlimNewPatientPage />} />
          <Route path="new-comprehensive" element={<NewPatientPage />} />
          {/* Merging double registrations: administrators only. */}
          <Route path="duplicates" element={
            (user?.role === 'super_admin' || user?.role === 'hospital_admin')
              ? <DuplicatePatientsPage />
              : <Navigate to="/patients" replace />
          } />
          <Route path=":patientId" element={<PatientDetailsPage />} />
          <Route path=":patientId/encounter" element={<ClinicalEncounterPage />} />
          <Route path=":patientId/follow-up" element={<EnhancedFollowUpPage />} />
          <Route path=":patientId/clinical-summary" element={<PatientClinicalSummaryPage />} />
          <Route path=":patientId/scribe" element={<Suspense fallback={<p className="p-6 text-sm text-gray-500">Loading the medical scribe…</p>}><MedicalScribePage /></Suspense>} />
          <Route path=":patientId/procedure-review" element={<ProcedureReviewPage />} />
          <Route path=":patientId/plan/:planId" element={<ClerkingPlanPage />} />
          <Route path=":patientId/mdt" element={<Suspense fallback={<p className="p-6 text-sm text-gray-500">Loading MDT entries…</p>}><MdtEntriesPage /></Suspense>} />
          <Route path=":patientId/vitals" element={<VitalsPage />} />
          <Route path=":patientId/wounds" element={<RedirectToWoundMonitor />} />
        </Route>

        {/* Surgery Routes
            Preoperative Planning, Preoperative Assessment, Surgery Planning and
            the abandoned Unified Surgical Prep page all covered overlapping
            ground. The Surgical Workflow is now the single theatre module, and
            the old URLs redirect into it rather than dead-ending. */}
        <Route path="surgery">
          <Route index element={<SurgeryListPage />} />
          <Route path="planning/:patientId" element={<RedirectToWorkflow />} />
          <Route path="surgical-prep/:patientId" element={<RedirectToWorkflow />} />
          <Route path="preoperative" element={<Navigate to="/surgery/workflow" replace />} />
          {/* Kept so historical preoperative assessments stay readable. */}
          <Route path="preop/:assessmentId" element={<PreoperativeAssessmentDetailsPage />} />
          <Route path="post-op-notes" element={<PostOpNotesListPage />} />
          <Route path="post-op-note/create/:surgeryId" element={<PostOpNoteFormPage />} />
          <Route path="post-op-note/:surgeryId" element={<PostOperativeNotePage />} />
          <Route path="workflow" element={<SurgicalWorkflowPage />} />
          <Route path="workflow/:patientId" element={<SurgicalWorkflowPage />} />
          {/* Reopen an existing case (also ?edit=<surgeryId> on the routes above). */}
          <Route path="workflow/:patientId/:surgeryId" element={<SurgicalWorkflowPage />} />
          {/* Surgical journey: follow-up confirmation, 30-day outcome, outcomes audit. */}
          <Route path="follow-ups/:surgeryId" element={<SurgeryFollowUpsPage />} />
          <Route path="outcome/:surgeryId" element={<SurgicalOutcomePage />} />
          <Route path="outcomes" element={<OutcomesSummaryPage />} />
        </Route>

        {/* Clinical Modules */}
        <Route path="appointments" element={<AppointmentsPage />} />
        <Route path="appointments/new" element={<AppointmentsPage />} />
        {/* Online bookings now live in the diary; old links keep working. */}
        <Route path="appointments/clinic-bookings" element={<Navigate to="/appointments?filter=online" replace />} />
        <Route path="appointments/share-booking" element={<BookingSharePage />} />
        <Route path="follow-ups" element={<FollowUpTrackerPage />} />
        <Route path="adt" element={<PatientFlowPage />} />
        <Route path="adt-legacy" element={<ADTPage />} />
        <Route path="admissions" element={<AdmissionsPage />} />
        <Route path="admissions/new" element={<AdmissionsPage />} />
        <Route path="discharge" element={<DischargePage />} />
        <Route path="ward-rounds" element={<WardRoundsPage />} />
        <Route path="post-op-care" element={<PostOpCarePage />} />
        <Route path="follow-ups/recall" element={<RecallListPage />} />
        <Route path="post-op-care/charts/:patientId/:surgeryId" element={<PostOpMonitoringChartsPage />} />
        {/* Merged into the Surgical Workflow (section 1: Preop Planning & Risk).
            Its WHO-aligned protocol library lives on and now drives that section. */}
        <Route path="preoperative-planning" element={<Navigate to="/surgery/workflow" replace />} />
        <Route path="treatment-plans/new" element={<TreatmentPlanPage />} />
        <Route path="treatment-planning" element={<TreatmentPlanningDashboardPage />} />
        <Route path="treatment-planning/new" element={<NewTreatmentPlanPage />} />
        <Route path="treatment-planning/:planId" element={<TreatmentPlanDetailPage />} />
        <Route path="mdt" element={<MDTPage />} />
        <Route path="tumour-board" element={<TumourBoardPage />} />
        <Route path="clinician-assistant" element={<ClinicianAssistantPage />} />
        <Route path="derm-rheum" element={<DermRheumPage />} />
        {/* Legacy/US spelling — keep the module reachable from either link. */}
        <Route path="tumor-board" element={<TumourBoardPage />} />
        <Route path="blood-transfusion" element={<BloodTransfusionPage />} />
        <Route path="referrals" element={<ReferralPage />} />
        <Route path="investigations" element={<UnifiedLabPage />} />
        <Route path="patients/:patientId/investigations/request" element={<InvestigationRequestsPage />} />
        <Route path="patients/:patientId/investigations/request/new" element={<InvestigationRequestForm />} />
        <Route path="investigation-requests/:bundleId" element={<InvestigationRequestForm />} />
        {/* The standalone Wounds module was merged into the WoundProgress
            Monitor, which now owns wound identity, the serial assessment
            timeline and the clinical documents. Old links redirect rather than
            dead-end; legacy wound records import themselves on first load. */}
        <Route path="wounds" element={<Navigate to="/wound-monitor" replace />} />
        <Route path="wound-monitor" element={<WoundProgressMonitorPage />} />
        <Route path="wound-tracker" element={<HealingTrackerPage />} />
        <Route path="skin-graft" element={<SkinGraftMonitorPage />} />
        <Route path="scar-monitor" element={<ScarMonitorPage />} />
        <Route path="vascular" element={<VascularAssessmentPage />} />
        <Route path="burns" element={<BurnsAssessmentPage />} />
        <Route path="limb-salvage" element={<LimbSalvagePage />} />
        <Route path="npwt" element={<NPWTPage />} />
        <Route path="keloid-care" element={<KeloidCarePlanningPage />} />
        <Route path="sti-protocol" element={<STIProtocolPage />} />
        <Route path="lymphedema" element={<LymphedemaAssessmentPage />} />
        <Route path="substance-use" element={<SubstanceUseAssessmentPage />} />
        <Route path="medication-chart" element={<MedicationChartPage />} />
        <Route path="patient-education" element={<PatientEducationPage />} />
        <Route path="patient-education/:conditionId" element={<PatientEducationDetailPage />} />
        <Route path="laboratory" element={<LaboratoryPage />} />
        <Route path="pharmacy" element={<PharmacyPage />} />
        <Route path="nutrition" element={<Suspense fallback={<p className="p-6 text-sm text-gray-500">Loading the nutrition planner…</p>}><NutritionPlannerPage /></Suspense>} />
        <Route path="billing" element={<BillingPage />} />
        <Route path="website" element={<Suspense fallback={null}><WebsiteEditorPage /></Suspense>} />
        <Route path="home-care" element={<Suspense fallback={null}><HomeCareListPage /></Suspense>} />
        <Route path="teleconsultations" element={<Suspense fallback={null}><TeleconsultPage /></Suspense>} />
        <Route path="teleconsultations/call/:bookingId" element={<Suspense fallback={null}><ClinicianCallPage /></Suspense>} />
        <Route path="home-care/:id" element={<Suspense fallback={null}><HomeCareEnrolmentPage /></Suspense>} />
        <Route path="briefing/home-care/:id" element={<Suspense fallback={null}><BriefingPage setting="home_care" /></Suspense>} />
        <Route path="briefing/ward/:patientId" element={<Suspense fallback={null}><BriefingPage setting="ward" /></Suspense>} />
        <Route path="billing/payroll" element={<PayrollDashboardPage />} />
        <Route path="billing/surgical-estimate" element={<SurgicalEstimatePage />} />
        <Route path="shopping-checklist" element={<ShoppingChecklistPage />} />
        <Route path="pre-surgical-conference" element={<PreSurgicalConferencePage />} />
        <Route path="calculators" element={<ClinicalCalculatorsPage />} />
        <Route path="dr-reviews" element={<DrReviewsPage />} />
        <Route path="external-review" element={
          (user?.role === 'super_admin' || user?.role === 'hospital_admin') 
            ? <ExternalReviewPage /> 
            : <Navigate to="/" replace />
        } />
        <Route path="hospitals" element={<HospitalsPage />} />
        {/* Administrators only (the server enforces this for every action too). */}
        <Route path="users" element={
          (user?.role === 'super_admin' || user?.role === 'hospital_admin')
            ? <UsersManagementPage />
            : <Navigate to="/" replace />
        } />
        <Route path="user-activity" element={
          user?.role === 'super_admin' 
            ? <UserActivityAnalyticsPage /> 
            : <Navigate to="/" replace />
        } />
        <Route path="settings" element={<SettingsPage />} />
        {/* The owner's sign-off: super_admin (the owner) only. */}
        <Route path="settings/sign-off" element={
          user?.role === 'super_admin'
            ? <Suspense fallback={<p className="p-6 text-sm text-gray-500">Loading the sign-off…</p>}><OwnerSignoffPage /></Suspense>
            : <Navigate to="/settings" replace />
        } />
        {/* The hospital/user-count dashboard admins used to land on at "/". */}
        <Route path="practice-admin" element={
          (user?.role === 'super_admin' || user?.role === 'hospital_admin')
            ? <AdminDashboard />
            : <Navigate to="/" replace />
        } />
        {/* Monthly outcome audit (owner, 30 Dec 2026): the same admins as Practice admin. */}
        <Route path="outcome-audit" element={
          (user?.role === 'super_admin' || user?.role === 'hospital_admin')
            ? <OutcomeAuditPage />
            : <Navigate to="/" replace />
        } />
        {/* Translation checks (owner, 30 Dec 2026): approving corrections changes patient handouts, so the owner (super_admin) only. */}
        <Route path="translation-checks" element={
          user?.role === 'super_admin'
            ? <TranslationChecksPage />
            : <Navigate to="/" replace />
        } />

        {/* Finance (Part B – ZIGMA BOND): super_admin & hospital_admin only.
            Layout enforces the role guard. */}
        <Route path="finance" element={<FinanceLayout />}>
          <Route index element={<FinanceDashboard />} />
          <Route path="income" element={<FinanceIncome />} />
          <Route path="buckets" element={<FinanceBuckets />} />
          <Route path="expenses" element={<FinanceExpenses />} />
          <Route path="projects" element={<FinanceProjects />} />
          <Route path="investments" element={<FinanceInvestments />} />
          <Route path="settings" element={<FinanceSettings />} />
        </Route>

        {/* Family (Part C) — native domain backed by family.* Supabase schema */}
        {/* The owner's own family workspace: owner (super_admin) only. */}
        <Route path="family" element={canSeeFamily(user?.role) ? <FamilyShell /> : <Navigate to="/" replace />}>
          <Route index element={<FamilyDashboard />} />
          <Route path="children" element={<FamilyChildren />} />
          <Route path="tasks" element={<FamilyTasks />} />
          <Route path="approvals" element={<FamilyApprovals />} />
          <Route path="radio" element={<FamilyRadio />} />
          <Route path="routines" element={<FamilyRoutines />} />
          <Route path="compliance" element={<FamilyComplianceDashboard />} />
          <Route path="readiness" element={<FamilyReadiness />} />
          <Route path="wallets" element={<FamilyWallets />} />
          <Route path="events" element={<FamilyEvents />} />
          <Route path="prayer" element={<FamilyPrayer />} />
          <Route path="growth" element={<FamilyGrowth />} />
          <Route path="health" element={<FamilyHealth />} />
          <Route path="school" element={<FamilySchool />} />
          <Route path="notifications" element={<FamilyNotifications />} />
        </Route>

        {/* Communication Routes */}
        <Route path="communication">
          <Route path="chat" element={<ChatPage />} />
          <Route path="video" element={<VideoConferencePage />} />
          <Route path="video/:conferenceId" element={<VideoConferencePage />} />
        </Route>
      </Route>

      {/* 404 Route */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </PageSuspense>
    
    {/* PWA install prompt: only once signed in, so it never covers the
        password field or Sign In button on /login. */}
    {isAuthenticated && <InstallPrompt />}
    <UpdatePrompt variant="banner" />
  </>
  );
}

export default App;
