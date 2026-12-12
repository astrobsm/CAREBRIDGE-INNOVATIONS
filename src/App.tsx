import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import MainLayout from './components/layouts/MainLayout';
import AuthLayout from './components/layouts/AuthLayout';
import LoginPage from './domains/auth/pages/LoginPage';
import RegisterPage from './domains/auth/pages/RegisterPage';
import UserAgreementPage from './domains/auth/pages/UserAgreementPage';
import DashboardPage from './domains/dashboard/pages/DashboardPage';
import AdminDashboard from './domains/dashboard/components/AdminDashboard';
import { canSeeFamily } from './components/navigation/menuModel';
import PatientsListPage from './domains/patients/pages/PatientsListPage';
import PatientDetailsPage from './domains/patients/pages/PatientDetailsPage';
import NewPatientPage from './domains/patients/pages/NewPatientPage';
import SlimNewPatientPage from './domains/patients/pages/SlimNewPatientPage';
import DuplicatePatientsPage from './domains/patients/pages/DuplicatePatientsPage';
import ClinicalEncounterPage from './domains/clinical/pages/ClinicalEncounterPage';
import FollowUpEncounterPage from './domains/clinical/pages/FollowUpEncounterPage';
import EnhancedFollowUpPage from './domains/clinical/pages/EnhancedFollowUpPage';
import PatientClinicalSummaryPage from './domains/clinical/pages/PatientClinicalSummaryPage';
import ProcedureReviewPage from './domains/clinical/pages/ProcedureReviewPage';
import ClerkingPlanPage from './domains/clinical/clerkingPlan/components/ClerkingPlanPage';
import VitalsPage from './domains/clinical/pages/VitalsPage';
import MDTPage from './domains/clinical/pages/MDTPage';
import BloodTransfusionPage from './domains/clinical/pages/BloodTransfusionPage';
import ReferralPage from './domains/clinical/pages/ReferralPage';
import TreatmentPlanPage from './domains/clinical/pages/TreatmentPlanPage';
import TreatmentPlanningDashboardPage from './domains/treatment-planning/pages/TreatmentPlanningDashboardPage';
import NewTreatmentPlanPage from './domains/treatment-planning/pages/NewTreatmentPlanPage';
import TreatmentPlanDetailPage from './domains/treatment-planning/pages/TreatmentPlanDetailPage';
import SurgeryListPage from './domains/surgery/pages/SurgeryListPage';
import PreoperativeAssessmentDetailsPage from './domains/surgery/pages/PreoperativeAssessmentDetailsPage';
import PostOperativeNotePage from './domains/surgery/pages/PostOperativeNotePage';
import PostOpNotesListPage from './domains/surgery/pages/PostOpNotesListPage';
import PostOpNoteFormPage from './domains/surgery/pages/PostOpNoteFormPage';
import WoundProgressMonitorPage from './domains/wounds/pages/WoundProgressMonitorPage';
import SkinGraftMonitorPage from './domains/skin-graft/pages/SkinGraftMonitorPage';
import ScarMonitorPage from './domains/scar/pages/ScarMonitorPage';
import VascularAssessmentPage from './domains/vascular/pages/VascularAssessmentPage';
import TumourBoardPage from './domains/tumour-board/pages/TumourBoardPage';
import ClinicianAssistantPage from './domains/clinician-assistant/pages/ClinicianAssistantPage';
import DermRheumPage from './domains/derm-rheum/pages/DermRheumPage';
import BurnsAssessmentPage from './domains/burns/pages/BurnsAssessmentPage';
import LaboratoryPage from './domains/laboratory/pages/LaboratoryPage';
import PharmacyPage from './domains/pharmacy/pages/PharmacyPage';
// The nutrition planner (meal-plan optimiser UI, PDF renderer) is its own chunk, loaded on the route.
const NutritionPlannerPage = lazy(() => import('./domains/nutrition/pages/NutritionPlannerPage'));
// MDT entries (scan with Claude, medication harmonisation, prescription PDF): its own chunk.
const MdtEntriesPage = lazy(() => import('./domains/mdt/components/MdtEntriesPage'));
// Medical Scribe: case analysis (App rules or Claude), case summary PDF and report letters.
const MedicalScribePage = lazy(() => import('./domains/clinical/pages/MedicalScribePage'));
// Settings -> Owner sign-off (every item awaiting the owner's confirmation): its own chunk.
const OwnerSignoffPage = lazy(() => import('./domains/owner-signoff/pages/OwnerSignoffPage'));
import BillingPage from './domains/billing/pages/BillingPage';
import PayrollDashboardPage from './domains/billing/pages/PayrollDashboardPage';
import SurgicalEstimatePage from './domains/billing/pages/SurgicalEstimatePage';
import HospitalsPage from './domains/hospitals/pages/HospitalsPage';
import SettingsPage from './domains/settings/pages/SettingsPage';
import UsersManagementPage from './domains/auth/pages/UsersManagementPage';
import UserActivityAnalyticsPage from './domains/analytics/pages/UserActivityAnalyticsPage';
import ClinicalCalculatorsPage from './domains/calculators/pages/ClinicalCalculatorsPage';
import AdmissionsPage from './domains/admissions/pages/AdmissionsPage';
import WardRoundsPage from './domains/ward-rounds/pages/WardRoundsPage';
import UnifiedLabPage from './domains/investigations/pages/UnifiedLabPage';
import InvestigationRequestsPage from './domains/investigations/pages/InvestigationRequestsPage';
import InvestigationRequestForm from './domains/investigations/components/InvestigationRequestForm';
import DischargePage from './domains/discharge/pages/DischargePage';
import ADTPage from './domains/adt/pages/ADTPage';
import PatientFlowPage from './domains/patient-flow/pages/PatientFlowPage';
import LimbSalvagePage from './domains/limb-salvage/pages/LimbSalvagePage';
import NPWTPage from './domains/npwt/pages/NPWTPage';
import MedicationChartPage from './domains/medication-chart/pages/MedicationChartPage';
import PatientEducationPage from './domains/patient-education/pages/PatientEducationPage';
import PatientEducationDetailPage from './domains/patient-education/pages/PatientEducationDetailPage';
import ChatPage from './domains/communication/pages/ChatPage';
import VideoConferencePage from './domains/communication/pages/VideoConferencePage';
import AppointmentsPage from './domains/appointments/pages/AppointmentsPage';
import DrReviewsPage from './domains/dr-reviews/pages/DrReviewsPage';
import ExternalReviewPage from './domains/external-review/pages/ExternalReviewPage';
import PostOpCarePage from './domains/post-op-care/pages/PostOpCarePage';
import PostOpMonitoringChartsPage from './domains/post-op-care/pages/PostOpMonitoringChartsPage';
import ShoppingChecklistPage from './domains/shopping-checklist/pages/ShoppingChecklistPage';
import SubstanceUseAssessmentPage from './domains/substance-use/pages/SubstanceUseAssessmentPage';
import KeloidCarePlanningPage from './domains/keloid/pages/KeloidCarePlanningPage';
import SurgicalWorkflowPage from './domains/surgery/pages/SurgicalWorkflowPage';
import SurgeryFollowUpsPage from './domains/surgery/pages/SurgeryFollowUpsPage';
import RecallListPage from './domains/surgery/pages/RecallListPage';
import SurgicalOutcomePage from './domains/surgery/pages/SurgicalOutcomePage';
import OutcomesSummaryPage from './domains/surgery/pages/OutcomesSummaryPage';
import STIProtocolPage from './domains/soft-tissue-infection/pages/STIProtocolPage';
import LymphedemaAssessmentPage from './domains/lymphedema/pages/LymphedemaAssessmentPage';
import PreSurgicalConferencePage from './domains/pre-surgical-conference/pages/PreSurgicalConferencePage';
// Finance (Part B – ZIGMA BOND)
import FinanceLayout from './domains/finance/components/FinanceLayout';
import FinanceDashboard from './domains/finance/pages/FinanceDashboard';
import FinanceIncome from './domains/finance/pages/FinanceIncome';
import FinanceBuckets from './domains/finance/pages/FinanceBuckets';
import FinanceExpenses from './domains/finance/pages/FinanceExpenses';
import FinanceProjects from './domains/finance/pages/FinanceProjects';
import FinanceInvestments from './domains/finance/pages/FinanceInvestments';
import FinanceSettings from './domains/finance/pages/FinanceSettings';
// Family (Part C) — native React + Supabase domain (family.* schema)
import FamilyShell from './domains/family/pages/FamilyShell';
import FamilyDashboard from './domains/family/pages/FamilyDashboard';
import FamilyChildren from './domains/family/pages/FamilyChildren';
import FamilyTasks from './domains/family/pages/FamilyTasks';
import FamilyWallets from './domains/family/pages/FamilyWallets';
import FamilyEvents from './domains/family/pages/FamilyEvents';
import FamilyPrayer from './domains/family/pages/FamilyPrayer';
import FamilyGrowth from './domains/family/pages/FamilyGrowth';
import FamilyHealth from './domains/family/pages/FamilyHealth';
import FamilySchool from './domains/family/pages/FamilySchool';
import FamilyNotifications from './domains/family/pages/FamilyNotifications';
// Public Clinic Booking (No login required)
import PublicBookingPage from './domains/appointments/pages/public/PublicBookingPage';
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
import ChildLoginPage from './domains/family/pages/child/ChildLoginPage';
import ChildShell from './domains/family/pages/child/ChildShell';
import ChildHome from './domains/family/pages/child/ChildHome';
import ChildTasks from './domains/family/pages/child/ChildTasks';
import ChildWallet from './domains/family/pages/child/ChildWallet';
import ChildSchool from './domains/family/pages/child/ChildSchool';
import ChildHomework from './domains/family/pages/child/ChildHomework';
import ChildReadiness from './domains/family/pages/child/ChildReadiness';
import ChildRoutines from './domains/family/pages/child/ChildRoutines';
import FamilyReadiness from './domains/family/pages/FamilyReadiness';
import FamilyRoutines from './domains/family/pages/FamilyRoutines';
import FamilyComplianceDashboard from './domains/family/pages/FamilyComplianceDashboard';
import FamilyApprovals from './domains/family/pages/FamilyApprovals';
import FamilyRadio from './domains/family/pages/FamilyRadio';
import BookingSharePage from './domains/appointments/pages/public/BookingSharePage';
import NotFoundPage from './pages/NotFoundPage';
import LoadingScreen from './components/common/LoadingScreen';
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
        <Route path="home-care/:id" element={<Suspense fallback={null}><HomeCareEnrolmentPage /></Suspense>} />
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
    
    {/* PWA install prompt: only once signed in, so it never covers the
        password field or Sign In button on /login. */}
    {isAuthenticated && <InstallPrompt />}
    <UpdatePrompt variant="banner" />
  </>
  );
}

export default App;
