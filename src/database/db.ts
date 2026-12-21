import Dexie, { Table } from 'dexie';
import { v4 as uuidv4 } from 'uuid';
import { toActiveFlag } from '../utils/loginIdentity';
import type {
  SkinGraftEpisode, GraftSite, GraftPhotoAssessment,
} from '../domains/skin-graft/types';
import type {
  ScarCase, ScarAssessment, ScarTreatment, ScarAlert,
} from '../domains/scar/types';
import type {
  PadAssessment, VascularIntervention,
} from '../domains/vascular/types';
import type {
  ClinicalProblem, ClinicalPlanItem,
} from '../domains/clinical/clerking/records';
import type {
  ScribeTreatmentPlan, ScribePlanAction, ScribePlanAttachment,
} from '../domains/clinical/scribe/records';
import type {
  User,
  Hospital,
  Patient,
  VitalSigns,
  ClinicalEncounter,
  Surgery,
  Wound,
  BurnAssessment,
  LabRequest,
  Prescription,
  NutritionAssessment,
  Invoice,
  AuditLog,
  SyncStatus,
  Admission,
  AdmissionNote,
  BedAssignment,
  TreatmentPlan,
  TreatmentProgress,
  TreatmentSession,
  TreatmentReminder,
  TreatmentVoiceNote,
  ChatRoom,
  ChatMessage,
  VideoConference,
  WardRound,
  DoctorPatientAssignment,
  NursePatientAssignment,
  Investigation,
  EnhancedVideoConference,
  DischargeSummary,
  ConsumableBOM,
  HistopathologyRequest,
  BloodTransfusion,
  MDTMeeting,
  NutritionPlan,
  LimbSalvageAssessment,
  BurnMonitoringRecord,
  EscharotomyRecord,
  SkinGraftRecord,
  BurnCarePlan,
  TransfusionOrder,
  TransfusionMonitoringChart,
  Appointment,
  AppointmentReminder,
  AppointmentSlot,
  ClinicSession,
  StaffPatientAssignment,
  ActivityBillingRecord,
  PayrollPeriod,
  StaffPayrollRecord,
  PostOperativeNote,
  Payslip,
  PreoperativeAssessment,
  ExternalReview,
  // New types for complete sync coverage
  Referral,
  PatientEducationRecord,
  CalculatorResult,
  UserSettings,
  HospitalSettings,
  MeetingMinutes,
  // Substance Use Disorder Assessment types
  SubstanceUseAssessment,
  DetoxMonitoringRecord,
  DetoxFollowUp,
  SubstanceUseConsent,
  SubstanceUseClinicalSummary,
  // Clinical Comments (Post-Submission Notes)
  ClinicalComment,
  // Investigation Approval Workflow
  InvestigationApprovalLog,
  // Keloid Care Planning
  KeloidCarePlanRecord,
  // Soft Tissue Infection
  STIAssessment,
  STIDebridementRecord,
  // Public Clinic Booking
  PublicClinicBooking,
  // Calibrated Wound Measurements
  WoundMeasurementRecord,
  // Investigation Request Bundles
  InvestigationRequestBundle,
  // Scanned Documents (OCR)
  ScannedDocument,
} from '../types';
import type { DailyMedicationChart } from '../domains/medication-chart/types';
import type { MonitoredWound, WoundAssessment } from '../domains/wounds/monitorTypes';
import type { ClinicianAnalysis } from '../domains/clinician-assistant/services/clinicianAssistantService';
import type {
  TumourBoardCase,
  TumourBoardAssessment,
  TumourBoardPlan,
  TumourBoardReferral,
  TumourBoardSurveillanceItem,
} from '../domains/tumour-board/tumourBoardTypes';
import type { NPWTSession, NPWTNotification } from '../domains/npwt/types';
import type {
  NutritionMeasurement, NutritionIntake, Food, Recipe, HouseholdMeasure, NutritionApproval,
} from '../domains/nutrition/types';
import { normaliseLegacyMust } from '../domains/nutrition/services/assessmentRecord';
import type { LymphedemaAssessment, LymphedemaMonitoringRecord, PostOpLymphedemaMonitoring } from '../domains/lymphedema/types';
import type { PostOpCarePlan, PostOpObservation } from '../domains/post-op-care/types';
import type { SurgicalOutcome } from '../types';
import type { ClerkingPlanRecord } from '../domains/clinical/clerkingPlan/records';
import type { ProblemProgressEntry } from '../domains/clinical/clerking/records';
import type { DetoxEpisode } from '../domains/substance-use/episodeTypes';
import type { PatientPhoto } from '../domains/photos/records';
import type { MdtEntry } from '../domains/mdt/records';
import type { PatientImplantRecord } from '../domains/clinical/stagedCare/implants';
import type { AdverseEvent } from '../domains/riskScores/records';
import type { FluidBalanceEntry } from '../domains/fluids/types';
import type { ConsumableRequest } from '../domains/consumables/types';
import type { OwnerSignoffAnswer } from '../domains/owner-signoff/types';
import type { HomeCareEnrolment, SharedHomeCareSettings } from '../domains/home-care/types';
import type { ShoppingChecklistRecord } from '../domains/shopping-checklist/types';
import type { ScanJob, ScanPage } from '../domains/scan-queue/records';
import type { WoundReview } from '../domains/wounds/assisted/core';
import type { SavedClerkingTemplate } from '../domains/clinical/clerkingPlan/savedTemplates';
import type { HomeCareDutyEvent, HomeCareVisit, HomeCareVisitPhoto } from '../domains/home-care/visits/visitTypes';
import type { HomeCareReport } from '../domains/home-care/reports/reportTypes';
import type {
  FinanceBucket,
  FinanceIncome,
  FinanceTransaction,
  FinanceExpense,
  FinanceProject,
  FinanceInvestment,
  FinanceAuditLog,
} from '../domains/finance/types';

// Re-export types for convenient access
export type { NPWTSession, NPWTNotification } from '../domains/npwt/types';

export class AstroHEALTHDatabase extends Dexie {
  users!: Table<User, string>;
  hospitals!: Table<Hospital, string>;
  patients!: Table<Patient, string>;
  vitalSigns!: Table<VitalSigns, string>;
  clinicalEncounters!: Table<ClinicalEncounter, string>;
  surgeries!: Table<Surgery, string>;
  wounds!: Table<Wound, string>;
  burnAssessments!: Table<BurnAssessment, string>;
  labRequests!: Table<LabRequest, string>;
  prescriptions!: Table<Prescription, string>;
  nutritionAssessments!: Table<NutritionAssessment, string>;
  invoices!: Table<Invoice, string>;
  auditLogs!: Table<AuditLog, string>;
  syncStatus!: Table<SyncStatus, string>;
  admissions!: Table<Admission, string>;
  admissionNotes!: Table<AdmissionNote, string>;
  bedAssignments!: Table<BedAssignment, string>;
  treatmentPlans!: Table<TreatmentPlan, string>;
  treatmentProgress!: Table<TreatmentProgress, string>;
  treatmentSessions!: Table<TreatmentSession, string>;
  treatmentReminders!: Table<TreatmentReminder, string>;
  treatmentVoiceNotes!: Table<TreatmentVoiceNote, string>;
  chatRooms!: Table<ChatRoom, string>;
  chatMessages!: Table<ChatMessage, string>;
  videoConferences!: Table<VideoConference, string>;
  // Ward rounds and investigations
  wardRounds!: Table<WardRound, string>;
  doctorAssignments!: Table<DoctorPatientAssignment, string>;
  nurseAssignments!: Table<NursePatientAssignment, string>;
  investigations!: Table<Investigation, string>;
  enhancedVideoConferences!: Table<EnhancedVideoConference, string>;
  // Discharge, consumables, and histopathology
  dischargeSummaries!: Table<DischargeSummary, string>;
  consumableBOMs!: Table<ConsumableBOM, string>;
  histopathologyRequests!: Table<HistopathologyRequest, string>;
  // Blood transfusion, MDT, and nutrition plans
  bloodTransfusions!: Table<BloodTransfusion, string>;
  mdtMeetings!: Table<MDTMeeting, string>;
  nutritionPlans!: Table<NutritionPlan, string>;
  // Limb Salvage Assessments
  limbSalvageAssessments!: Table<LimbSalvageAssessment, string>;
  // Burn Care Monitoring Tables
  burnMonitoringRecords!: Table<BurnMonitoringRecord, string>;
  escharotomyRecords!: Table<EscharotomyRecord, string>;
  skinGraftRecords!: Table<SkinGraftRecord, string>;
  burnCarePlans!: Table<BurnCarePlan, string>;
  // NPWT (Negative Pressure Wound Therapy)
  npwtSessions!: Table<NPWTSession, string>;
  npwtNotifications!: Table<NPWTNotification, string>;
  // Nurse Patient Assignments for Medication Charts
  nursePatientAssignments!: Table<NursePatientAssignment, string>;
  // Transfusion Orders and Monitoring Charts
  transfusionOrders!: Table<TransfusionOrder, string>;
  transfusionMonitoringCharts!: Table<TransfusionMonitoringChart, string>;
  // Appointment Diary Module
  appointments!: Table<Appointment, string>;
  appointmentReminders!: Table<AppointmentReminder, string>;
  appointmentSlots!: Table<AppointmentSlot, string>;
  clinicSessions!: Table<ClinicSession, string>;
  // Billing & Payroll
  staffPatientAssignments!: Table<StaffPatientAssignment, string>;
  activityBillingRecords!: Table<ActivityBillingRecord, string>;
  payrollPeriods!: Table<PayrollPeriod, string>;
  staffPayrollRecords!: Table<StaffPayrollRecord, string>;
  // Post-Operative Notes & Payslips
  postOperativeNotes!: Table<PostOperativeNote, string>;
  payslips!: Table<Payslip, string>;
  // Preoperative Assessments
  preoperativeAssessments!: Table<PreoperativeAssessment, string>;
  // Medication Charts
  medicationCharts!: Table<DailyMedicationChart, string>;
  // External Reviews (Admin only)
  externalReviews!: Table<ExternalReview, string>;
  // Referrals Module
  referrals!: Table<Referral, string>;
  // Patient Education Records
  patientEducationRecords!: Table<PatientEducationRecord, string>;
  // Calculator Results
  calculatorResults!: Table<CalculatorResult, string>;
  // User & Hospital Settings
  userSettings!: Table<UserSettings, string>;
  hospitalSettings!: Table<HospitalSettings, string>;
  // Meeting Minutes & Transcriptions
  meetingMinutes!: Table<MeetingMinutes, string>;
  // Substance Use Disorder Assessment & Detoxification
  substanceUseAssessments!: Table<SubstanceUseAssessment, string>;
  detoxMonitoringRecords!: Table<DetoxMonitoringRecord, string>;
  detoxFollowUps!: Table<DetoxFollowUp, string>;
  substanceUseConsents!: Table<SubstanceUseConsent, string>;
  substanceUseClinicalSummaries!: Table<SubstanceUseClinicalSummary, string>;
  // Withdrawal monitoring episodes (cloud: detox_episodes, 20261129150000).
  detoxEpisodes!: Table<DetoxEpisode, string>;
  // Clinical Comments (Post-Submission Notes)
  clinicalComments!: Table<ClinicalComment, string>;
  // Investigation Approval Workflow
  investigationApprovalLogs!: Table<InvestigationApprovalLog, string>;
  // Keloid Care Planning
  keloidCarePlans!: Table<KeloidCarePlanRecord, string>;
  // Soft Tissue Infection Assessments
  stiAssessments!: Table<STIAssessment, string>;
  stiDebridementRecords!: Table<STIDebridementRecord, string>;
  // Public Clinic Booking (No Login Required)
  publicClinicBookings!: Table<PublicClinicBooking, string>;
  // Lymphedema Assessment & Management
  lymphedemaAssessments!: Table<LymphedemaAssessment, string>;
  lymphedemaMonitoringRecords!: Table<LymphedemaMonitoringRecord, string>;
  postOpLymphedemaMonitoring!: Table<PostOpLymphedemaMonitoring, string>;
  // Calibrated Wound Measurements
  woundMeasurements!: Table<WoundMeasurementRecord, string>;
  // Investigation Request Bundles (dynamic checkbox form)
  investigationRequestBundles!: Table<InvestigationRequestBundle, string>;
  // Finance (Part B – ZIGMA BOND)
  financeBuckets!: Table<FinanceBucket, string>;
  financeIncome!: Table<FinanceIncome, string>;
  financeTransactions!: Table<FinanceTransaction, string>;
  financeExpenses!: Table<FinanceExpense, string>;
  financeProjects!: Table<FinanceProject, string>;
  financeInvestments!: Table<FinanceInvestment, string>;
  financeAuditLogs!: Table<FinanceAuditLog, string>;
  // Scanned Documents (OCR Document Scanner)
  scannedDocuments!: Table<ScannedDocument, string>;
  // WoundProgress Monitor — longitudinal wound identity + serial assessments
  monitoredWounds!: Table<MonitoredWound, string>;
  // Photographic skin graft monitoring: one episode binds its recipient and
  // donor sites, and every assessment is a photograph measured against them.
  skinGraftEpisodes!: Table<SkinGraftEpisode, string>;
  graftSites!: Table<GraftSite, string>;
  graftPhotoAssessments!: Table<GraftPhotoAssessment, string>;

  // Scar and keloid longitudinal assessment. A scar is a persistent entity
  // with its own baseline and trajectory; assessments and treatments hang off
  // it, and are never merged across scars.
  scarCases!: Table<ScarCase, string>;
  scarAssessments!: Table<ScarAssessment, string>;
  scarTreatments!: Table<ScarTreatment, string>;
  scarAlerts!: Table<ScarAlert, string>;

  // Peripheral arterial disease. One assessment per limb, so a patient with
  // bilateral disease carries two independent trajectories.
  padAssessments!: Table<PadAssessment, string>;
  vascularInterventions!: Table<VascularIntervention, string>;

  // Structured clerking: the diagnoses and plan items a clinician ACCEPTED,
  // tracked across encounters until resolved / done. The clerking itself rides
  // on clinicalEncounters (field `clerking`).
  clinicalProblems!: Table<ClinicalProblem, string>;
  clinicalPlanItems!: Table<ClinicalPlanItem, string>;
  // The medical scribe's treatment plans (consultant approval) and the log of
  // how each approved item was carried out.
  scribeTreatmentPlans!: Table<ScribeTreatmentPlan, string>;
  scribePlanActions!: Table<ScribePlanAction, string>;
  scribePlanAttachments!: Table<ScribePlanAttachment, string>;
  woundAssessments!: Table<WoundAssessment, string>;
  // Tumour Board — oncology cases + append-only staging timeline and artefacts
  tumourBoardCases!: Table<TumourBoardCase, string>;
  tumourBoardAssessments!: Table<TumourBoardAssessment, string>;
  tumourBoardPlans!: Table<TumourBoardPlan, string>;
  tumourBoardReferrals!: Table<TumourBoardReferral, string>;
  tumourBoardSurveillance!: Table<TumourBoardSurveillanceItem, string>;
  // Clinician Assistant — saved diagnostic engine analyses
  clinicianAnalyses!: Table<ClinicianAnalysis, string>;
  // Adult clinical nutrition (stage 2): anthropometry series, daily intake,
  // plan approvals (patient data) and food / recipe / household-measure
  // reference data (shared by every hospital; written by dietitians).
  nutritionMeasurements!: Table<NutritionMeasurement, string>;
  nutritionIntake!: Table<NutritionIntake, string>;
  nutritionApprovals!: Table<NutritionApproval, string>;
  foods!: Table<Food, string>;
  recipes!: Table<Recipe, string>;
  householdMeasures!: Table<HouseholdMeasure, string>;
  // Post-operative care plans and the full monitoring observations
  // (cloud: post_op_care_plans / post_op_observations, 20261126140000).
  postOpCarePlans!: Table<PostOpCarePlan, string>;
  postOpObservations!: Table<PostOpObservation, string>;
  // The 30-day (90 with an implant) outcome of each operation.
  surgicalOutcomes!: Table<SurgicalOutcome, string>;
  // The clerking treatment plan (stage 5): rules plan snapshot, Claude draft,
  // final plan, approvals, results, shares and booked follow-up.
  clerkingPlans!: Table<ClerkingPlanRecord, string>;
  // Per-problem progress (interventions, responses, complications, reviews,
  // notes) and general progress notes, accumulating (cloud: problem_progress).
  problemProgress!: Table<ProblemProgressEntry, string>;
  // Patient-level clinical photographs and lab slips (cloud: patient_photos).
  patientPhotos!: Table<PatientPhoto, string>;
  // MDT entries: an invited specialist's review, typed or scanned, with the
  // medication harmonisation and its approval (cloud: mdt_entries).
  mdtEntries!: Table<MdtEntry, string>;
  // Implant register corrections and additions (cloud: patient_implants); the
  // register itself is derived from the treatment histories and operations.
  patientImplants!: Table<PatientImplantRecord, string>;
  // Side effects and reactions to medicines and interventions (cloud: adverse_events).
  adverseEvents!: Table<AdverseEvent, string>;
  // The fluid balance chart: intake, output and a doctor's daily target (cloud: fluid_balance_entries).
  fluidBalanceEntries!: Table<FluidBalanceEntry, string>;
  // Consumable requests for a patient, dispensed by the in-hospital pharmacy (cloud: consumable_requests).
  consumableRequests!: Table<ConsumableRequest, string>;
  // The owner's answers to the sign-off items (Settings -> Owner sign-off; cloud: owner_signoff_answers).
  ownerSignoffAnswers!: Table<OwnerSignoffAnswer, string>;
  // Home-care enrolments: team, plan, fees, payments, signed agreement (cloud: home_care_enrolments).
  homeCareEnrolments!: Table<HomeCareEnrolment, string>;
  // Home-care visits recorded on the members' visit links: a device cache of
  // the cloud-only home_care_visits (never pushed; see visits/visitService.ts).
  homeCareVisits!: Table<HomeCareVisit, string>;
  // WhatsApp chases and commendations of home-care duties (cloud: home_care_duty_events).
  homeCareDutyEvents!: Table<HomeCareDutyEvent, string>;
  // Weekly home-care reports to the patient / family (cloud: home_care_reports).
  homeCareReports!: Table<HomeCareReport, string>;
  // The practice's home-care settings, one row per hospital (cloud: home_care_settings).
  homeCareSettings!: Table<SharedHomeCareSettings, string>;
  // Photos on home-care visits: a device cache of the cloud-only
  // home_care_visit_photos (never pushed; see visits/visitService.ts).
  homeCareVisitPhotos!: Table<HomeCareVisitPhoto, string>;
  // Saved shopping checklists for a patient (cloud: shopping_checklists).
  shoppingChecklists!: Table<ShoppingChecklistRecord, string>;
  // Offline-first scanning: jobs (synced, scan_jobs) and pages with no patient (this device only)
  scanJobs!: Table<ScanJob, string>;
  scanPages!: Table<ScanPage, string>;
  // Assisted reviews of wound photographs: draft, edited, approved by a doctor (synced, wound_reviews)
  woundReviews!: Table<WoundReview, string>;
  // Saved clerking templates drafted for complaints with no built-in template (synced, clerking_condition_templates)
  clerkingTemplates!: Table<SavedClerkingTemplate, string>;

  constructor() {
    super('AstroHEALTHDB');

    this.version(76).stores({
      users: 'id, email, role, hospitalId, isActive, createdAt',
      hospitals: 'id, name, city, state, type, isActive, createdAt',
      patients: 'id, hospitalNumber, firstName, lastName, phone, registeredHospitalId, isActive, createdAt',
      vitalSigns: 'id, patientId, encounterId, recordedAt',
      clinicalEncounters: 'id, patientId, hospitalId, type, status, attendingClinician, createdAt',
      surgeries: 'id, patientId, hospitalId, status, scheduledDate, surgeon, createdAt',
      wounds: 'id, patientId, encounterId, type, createdAt',
      burnAssessments: 'id, patientId, encounterId, createdAt',
      labRequests: 'id, patientId, hospitalId, status, requestedAt',
      prescriptions: 'id, patientId, hospitalId, status, prescribedAt',
      nutritionAssessments: 'id, patientId, assessedAt',
      invoices: 'id, invoiceNumber, patientId, hospitalId, status, createdAt',
      auditLogs: 'id, userId, entityType, entityId, timestamp',
      syncStatus: 'id, entityType, entityId, status',
      admissions: 'id, admissionNumber, patientId, hospitalId, status, wardType, primaryDoctor, primaryNurse, admissionDate, createdAt',
      admissionNotes: 'id, admissionId, noteType, authorId, createdAt',
      bedAssignments: 'id, admissionId, wardName, bedNumber, assignedFrom',
      treatmentPlans: 'id, patientId, relatedEntityId, relatedEntityType, status, startDate, createdAt',
      treatmentProgress: 'id, treatmentPlanId, date, recordedAt',
      chatRooms: 'id, type, hospitalId, patientId, lastMessageAt, createdBy, createdAt, isArchived',
      chatMessages: 'id, roomId, senderId, type, createdAt',
      videoConferences: 'id, hostId, status, roomCode, scheduledStart, hospitalId, patientId, createdAt',
      wardRounds: 'id, patientId, hospitalId, wardName, roundDate, roundType, status, leadDoctorId, createdAt',
      doctorAssignments: 'id, hospitalId, doctorId, patientId, assignmentType, status, assignedAt, createdAt',
      nurseAssignments: 'id, hospitalId, nurseId, patientId, shiftType, assignmentDate, status, createdAt',
      investigations: 'id, patientId, hospitalId, type, category, status, approvalStatus, requestedBy, requestedAt, approvedBy, approvedAt, createdAt',
      enhancedVideoConferences: 'id, roomId, hostId, hospitalId, type, status, scheduledAt, createdAt',
      // Discharge, consumables, and histopathology
      dischargeSummaries: 'id, patientId, admissionId, hospitalId, dischargeDate, dischargeType, dischargedBy, createdAt',
      consumableBOMs: 'id, patientId, encounterId, admissionId, serviceType, performedBy, performedAt, createdAt',
      histopathologyRequests: 'id, patientId, encounterId, surgeryId, status, requestedBy, requestDate, createdAt',
      // Blood transfusion, MDT, and nutrition plans
      bloodTransfusions: 'id, patientId, encounterId, admissionId, surgeryId, status, requestDate, createdAt',
      mdtMeetings: 'id, patientId, hospitalId, meetingType, status, meetingDate, createdAt',
      nutritionPlans: 'id, patientId, encounterId, admissionId, planType, status, startDate, createdAt',
      // Limb Salvage Assessments
      limbSalvageAssessments: 'id, patientId, encounterId, admissionId, hospitalId, status, assessmentDate, assessedBy, createdAt',
      // Burn Care Monitoring Tables
      burnMonitoringRecords: 'id, patientId, burnAssessmentId, admissionId, recordedAt, createdAt',
      escharotomyRecords: 'id, patientId, burnAssessmentId, performedAt, createdAt',
      skinGraftRecords: 'id, patientId, burnAssessmentId, surgeryId, performedAt, createdAt',
      burnCarePlans: 'id, patientId, burnAssessmentId, admissionId, status, createdAt',
      // NPWT (Negative Pressure Wound Therapy) Sessions
      npwtSessions: 'id, patientId, hospitalId, woundType, cycleType, cycleNumber, sessionDate, nextChangeDate, performedBy, createdAt',
      npwtNotifications: 'id, sessionId, patientId, scheduledTime, sent, createdAt',
      // Medication Charts (MAR)
      medicationCharts: 'id, patientId, hospitalId, admissionId, chartDate, shiftType, assignedNurseId, isCompleted, createdAt',
      nursePatientAssignments: 'id, nurseId, hospitalId, patientId, shiftDate, shiftType, isActive, createdAt',
      // Transfusion Orders and Monitoring Charts
      transfusionOrders: 'id, patientId, hospitalId, orderId, requestId, status, orderDate, orderedBy, createdAt',
      transfusionMonitoringCharts: 'id, patientId, transfusionOrderId, chartDate, status, uploadedChartUrl, ocrText, createdAt',
      // Appointment Diary Module
      appointments: 'id, appointmentNumber, patientId, hospitalId, appointmentDate, type, status, priority, clinicianId, bookedBy, createdAt',
      appointmentReminders: 'id, appointmentId, patientId, hospitalId, channel, scheduledFor, status, sentAt, createdAt',
      appointmentSlots: 'id, hospitalId, clinicianId, dayOfWeek, isActive, createdAt',
      clinicSessions: 'id, hospitalId, clinicianId, sessionDate, status, createdAt',
      // Billing & Payroll
      staffPatientAssignments: 'id, admissionId, patientId, staffId, staffRole, assignmentType, isActive, hospitalId, createdAt',
      activityBillingRecords: 'id, patientId, performedBy, performedByRole, category, paymentStatus, invoiceId, hospitalId, performedAt, createdAt',
      payrollPeriods: 'id, hospitalId, status, startDate, endDate, createdAt',
      staffPayrollRecords: 'id, payrollPeriodId, staffId, staffRole, paymentStatus, hospitalId, createdAt',
      // Post-Operative Notes & Payslips
      postOperativeNotes: 'id, surgeryId, patientId, hospitalId, admissionId, status, procedureDate, surgeonId, completedBy, createdAt',
      payslips: 'id, staffId, staffRole, hospitalId, periodId, paymentStatus, createdAt',
      // Preoperative Assessments
      preoperativeAssessments: 'id, patientId, surgeryName, surgeryType, scheduledDate, asaClass, status, clearanceStatus, assessedBy, createdAt',
      // External Reviews (Admin only)
      externalReviews: 'id, patientId, hospitalId, folderNumber, serviceDate, createdBy, createdAt',
      // Referrals Module
      referrals: 'id, referralNumber, patientId, fromHospitalId, toHospitalId, referralType, status, priority, referralDate, referredBy, createdAt',
      // Patient Education Records
      patientEducationRecords: 'id, patientId, hospitalId, encounterId, admissionId, topicId, category, educatorId, deliveredAt, createdAt',
      // Calculator Results
      calculatorResults: 'id, patientId, hospitalId, encounterId, calculatorType, calculatedBy, calculatedAt, createdAt',
      // User & Hospital Settings
      userSettings: 'id, userId, createdAt',
      hospitalSettings: 'id, hospitalId, createdAt',
      // Meeting Minutes & Transcriptions
      meetingMinutes: 'id, conferenceId, hospitalId, patientId, hostId, status, meetingDate, meetingType, createdAt',
      // Substance Use Disorder Assessment & Detoxification (CSUD-DSM)
      substanceUseAssessments: 'id, patientId, hospitalId, encounterId, admissionId, status, primarySubstance, assessedBy, assessmentDate, createdAt',
      detoxMonitoringRecords: 'id, assessmentId, patientId, recordedBy, recordedAt, createdAt',
      detoxFollowUps: 'id, assessmentId, patientId, status, scheduledDate, actualDate, createdAt',
      substanceUseConsents: 'id, assessmentId, consentTimestamp, createdAt',
      substanceUseClinicalSummaries: 'id, assessmentId, patientId, generatedAt, createdAt',
      // Clinical Comments (Post-Submission Notes)
      clinicalComments: 'id, entityType, entityId, [entityType+entityId], patientId, hospitalId, priority, authorId, isResolved, createdAt',
      // Investigation Approval Workflow
      investigationApprovalLogs: 'id, investigationId, patientId, hospitalId, action, performedBy, performedAt, labRequestId, createdAt',
      // Keloid Care Planning
      keloidCarePlans: 'id, patientId, hospitalId, status, createdBy, createdAt, updatedAt',
      // Soft Tissue Infection Assessments
      stiAssessments: 'id, patientId, hospitalId, classification, severity, status, assessedBy, createdAt, updatedAt',
      stiDebridementRecords: 'id, assessmentId, patientId, hospitalId, debridementNumber, debridementDate, surgeon, createdAt',
      // Public Clinic Booking (No Login Required)
      publicClinicBookings: 'id, bookingNumber, hospitalCode, appointmentDate, timeSlot, status, phoneNumber, [hospitalCode+appointmentDate], [hospitalCode+appointmentDate+timeSlot], createdAt',
      // Lymphedema Assessment & Management
      lymphedemaAssessments: 'id, patientId, hospitalId, encounterId, admissionId, status, islStage, assessedBy, assessmentDate, createdAt',
      lymphedemaMonitoringRecords: 'id, assessmentId, patientId, recordedBy, recordedAt, createdAt',
      postOpLymphedemaMonitoring: 'id, assessmentId, patientId, surgeryId, phase, recordedBy, recordedAt, createdAt',
      // Calibrated Wound Measurements
      woundMeasurements: 'id, woundId, patientId, hospitalId, encounterId, calibrationMethod, segmentationMethod, measuredBy, createdAt',
    });

    // v77 – Treatment Planning timeline & reminders
    this.version(77).stores({
      treatmentSessions: 'id, treatmentPlanId, patientId, hospitalId, status, scheduledAt, attendedAt, createdAt',
      treatmentReminders: 'id, treatmentSessionId, treatmentPlanId, patientId, scheduledFor, status, kind, channel, createdAt',
      treatmentVoiceNotes: 'id, treatmentPlanId, treatmentSessionId, patientId, recordedBy, recordedAt, createdAt',
    });

    // v78 – Finance Domain (Part B: ZIGMA BOND port)
    this.version(78).stores({
      financeBuckets: 'id, hospitalId, name, [hospitalId+name], createdAt',
      financeIncome: 'id, hospitalId, source, date, createdBy, distributed, createdAt',
      financeTransactions: 'id, hospitalId, bucketId, type, date, linkedIncomeId, linkedExpenseId, linkedProjectId, createdAt',
      financeExpenses: 'id, hospitalId, bucketId, category, date, createdBy, createdAt',
      financeProjects: 'id, hospitalId, name, status, createdBy, createdAt',
      financeInvestments: 'id, hospitalId, type, date, createdBy, createdAt',
      financeAuditLogs: 'id, hospitalId, actor, action, timestamp',
    });

    // v79 – Investigation Request Bundles (dynamic checkbox request form)
    this.version(79).stores({
      investigationRequestBundles:
        'id, patientId, hospitalId, encounterId, admissionId, sourceModule, sourceAssessmentId, requestedBy, requestDate, status, createdAt',
    });

    // v80 – Scanned Documents (OCR Document Scanner)
    this.version(80).stores({
      scannedDocuments:
        'id, patientId, hospitalId, wardRoundId, encounterId, admissionId, documentType, createdBy, createdAt',
    });

    // v81 – WoundProgress Monitor (longitudinal wound identity + serial assessments)
    this.version(81).stores({
      monitoredWounds: 'id, patientId, hospitalId, status, createdBy, createdAt, updatedAt',
      woundAssessments: 'id, woundId, patientId, assessedBy, assessedAt, createdAt, updatedAt',
    });

    // v82 – Tumour Board (multidisciplinary oncology: staging, plan, referrals,
    // surveillance). `tumourBoardAssessments` is append-only — a case is staged
    // clinically, re-staged on histology, and re-staged post-neoadjuvant, and
    // every version is kept.
    this.version(82).stores({
      tumourBoardCases: 'id, patientId, hospitalId, tumorFamily, status, createdBy, createdAt, updatedAt',
      tumourBoardAssessments: 'id, caseId, patientId, basis, assessedBy, assessedAt, createdAt, updatedAt',
      tumourBoardPlans: 'id, caseId, patientId, assessmentId, createdAt, updatedAt',
      tumourBoardReferrals: 'id, caseId, patientId, planId, specialty, status, createdAt, updatedAt',
      tumourBoardSurveillance: 'id, caseId, patientId, dueDate, status, createdAt, updatedAt',
    });

    // v83 - Clinician Assistant. Analyses are append-only: an impression is a
    // record of what was thought at a point in time, so it is never rewritten
    // (a clinician's disagreement goes in `notes` beside it).
    this.version(83).stores({
      clinicianAnalyses: 'id, patientId, hospitalId, source, analysedBy, analysedAt, createdAt, updatedAt',
    });

    this.version(84).stores({
      skinGraftEpisodes: 'id, patientId, hospitalId, surgeryId, status, graftedAt, createdAt, updatedAt',
      graftSites: 'id, episodeId, patientId, kind, status, createdAt, updatedAt',
      graftPhotoAssessments: 'id, episodeId, siteId, patientId, kind, capturedAt, status, createdAt, updatedAt',
    });

    this.version(85).stores({
      scarCases: 'id, patientId, hospitalId, anatomicalSite, status, createdAt, updatedAt',
      scarAssessments: 'id, scarId, patientId, assessedAt, status, isBaseline, createdAt, updatedAt',
      scarTreatments: 'id, scarId, patientId, kind, administeredAt, createdAt, updatedAt',
      scarAlerts: 'id, scarId, patientId, assessmentId, kind, priority, createdAt, updatedAt',
    });

    this.version(86).stores({
      padAssessments: 'id, patientId, hospitalId, side, assessedAt, status, isBaseline, createdAt, updatedAt',
      vascularInterventions: 'id, patientId, side, kind, performedAt, createdAt, updatedAt',
    });

    // Structured clerking and the medical scribe's treatment plans.
    this.version(87).stores({
      clinicalProblems: 'id, patientId, encounterId, status, createdAt, updatedAt',
      clinicalPlanItems: 'id, patientId, encounterId, kind, status, createdAt, updatedAt',
      scribeTreatmentPlans: 'id, patientId, status, version, generatedAt, createdAt, updatedAt',
      scribePlanActions: 'id, scribePlanId, patientId, itemKey, status, loggedAt, createdAt, updatedAt',
      scribePlanAttachments: 'id, actionId, patientId, createdAt, updatedAt',
    });

    // v91 – users.isActive back to a boolean. User Management stored 1/0, so
    // deactivated staff (0) stayed in every `isActive !== false` staff picker
    // and edited staff (1) dropped out of every `isActive === true` list.
    // Schema unchanged; the upgrade only rewrites the flag. updatedAt is left
    // alone so the rewrite is not pushed over newer cloud copies.
    this.version(91).stores({
      users: 'id, email, role, hospitalId, isActive, createdAt',
    }).upgrade(tx =>
      tx.table('users').toCollection().modify((u: { isActive?: unknown }) => {
        const flag = toActiveFlag(u.isActive);
        if (flag !== u.isActive) u.isActive = flag;
      })
    );

    // v92: sign-in moved to Supabase Auth. Index the link to the Auth account
    // (sign-in finds the person by it), and drop the plaintext passwords that
    // older builds copied onto this device from the cloud. updatedAt is left
    // alone so the clean-up is not pushed over newer cloud copies.
    this.version(92).stores({
      users: 'id, email, role, hospitalId, isActive, createdAt, authUserId',
    }).upgrade(tx =>
      tx.table('users').toCollection().modify((u: { password?: unknown; passwordHash?: unknown }) => {
        if ('password' in u) delete u.password;
        if ('passwordHash' in u) delete u.passwordHash;
      })
    );

    // v93: adult clinical nutrition, stage 2. New tables for the
    // anthropometry series, daily intake, plan approvals and the food /
    // recipe / household-measure reference data. The reference rows that
    // ship with the app (WAFCT 2019, seed recipes) are seeded on first use
    // WITHOUT updatedAt, so the sync never pushes them; only rows a
    // dietitian adds or edits carry updatedAt and sync.
    // The upgrade moves an old MUST breakdown object out of mustScore (the
    // cloud column is INTEGER) into mustBreakdown, keeping the total in
    // mustScore. updatedAt is left alone, as in v91/v92.
    this.version(93).stores({
      nutritionMeasurements: 'id, patientId, kind, measuredAt, [patientId+kind], updatedAt',
      nutritionIntake: 'id, patientId, date, [patientId+date], updatedAt',
      nutritionApprovals: 'id, patientId, planId, [planId+planVersion], decidedAt, updatedAt',
      foods: 'id, code, groupCode, name, updatedAt',
      recipes: 'id, name, category, verificationStatus, updatedAt',
      householdMeasures: 'id, appliesTo, updatedAt',
    }).upgrade(tx =>
      tx.table('nutritionAssessments').toCollection().modify((a: Record<string, unknown>) => {
        normaliseLegacyMust(a);
      })
    );

    // v94: post-op care. The care-plan modal wrote to a postOpCarePlans store
    // that was never declared, so every save threw; the monitoring modal kept
    // only the vitals and dropped wound, drain and complication findings.
    // Both stores are device-local until a Supabase migration adds them.
    this.version(94).stores({
      postOpCarePlans: 'id, patientId, surgeryId, hospitalId, status, createdAt, updatedAt',
      postOpObservations: 'id, patientId, surgeryId, carePlanId, recordedAt, createdAt, updatedAt',
    });

    // v95: surgical journey. The outcome registry (one row per operation),
    // and appointments indexed by their surgery so follow-up booking can find
    // what it already booked.
    this.version(95).stores({
      surgicalOutcomes: 'id, surgeryId, patientId, hospitalId, operationDate, createdAt, updatedAt',
      appointments: 'id, appointmentNumber, patientId, hospitalId, appointmentDate, type, status, priority, clinicianId, bookedBy, createdAt, relatedSurgeryId',
    });

    // v96: the clerking treatment plan (stage 5). Its own table, linked to the
    // encounter by encounterId (see clinical/clerkingPlan/records.ts for why
    // it is not a field on the signed encounter).
    this.version(96).stores({
      clerkingPlans: 'id, patientId, hospitalId, encounterId, status, createdAt, updatedAt',
    });

    // v97: per-problem progress tracking (stage A). A new store only; every
    // existing store string is unchanged. clinicalPlanItems.problemId is an
    // unindexed field and needs no schema change.
    this.version(97).stores({
      problemProgress: 'id, patientId, hospitalId, problemId, encounterId, at, kind, createdAt, updatedAt',
    });

    // v98: patient-level clinical photographs and photographed lab slips
    // (stage B). A new store only; every existing store string is unchanged.
    this.version(98).stores({
      patientPhotos: 'id, patientId, hospitalId, takenAt, kind, problemId, progressEntryId, investigationId, createdAt, updatedAt',
    });

    // v99: withdrawal monitoring (substance use). Episodes get their own store;
    // detoxMonitoringRecords gains an episodeId index (observations and doses
    // given are rows of it). Every other store string is unchanged.
    this.version(99).stores({
      detoxEpisodes: 'id, patientId, hospitalId, assessmentId, status, startedAt, createdAt, updatedAt',
      detoxMonitoringRecords: 'id, assessmentId, patientId, episodeId, recordedBy, recordedAt, createdAt',
    });

    // v100: MDT entries (an invited specialist's review and the medication
    // harmonisation). A new store only; every existing store string is unchanged.
    this.version(100).stores({
      mdtEntries: 'id, patientId, hospitalId, specialty, reviewedAt, harmonisationStatus, createdAt, updatedAt',
    });

    // v101: adverse events (side effects of medicines given and reactions to
    // interventions). A new store only; every existing store string is
    // unchanged. Risk assessments use the existing calculatorResults store.
    this.version(101).stores({
      adverseEvents: 'id, patientId, hospitalId, admissionId, status, severity, onsetAt, administrationId, createdAt, updatedAt',
    });

    // v102: the fluid balance chart (intake, output, running infusions and a
    // doctor's daily target, one row per entry). A new store only; every
    // existing store string is unchanged.
    this.version(102).stores({
      fluidBalanceEntries: 'id, patientId, hospitalId, admissionId, direction, category, at, infusionStatus, createdAt, updatedAt',
    });

    // v103: the implant
    // register's corrections and additions. A new store only; every existing
    // store string is unchanged. Staged pathways ride on clinicalProblems
    // (an unindexed `pathway` field), so that store is unchanged too.
    this.version(103).stores({
      patientImplants: 'id, patientId, hospitalId, derivedKey, status, createdAt, updatedAt',
    });

    // v104: consumable requests (cannulas, giving sets, dressings... for a
    // patient, dispensed line by line by the in-hospital pharmacy). A new
    // store only; every existing store string is unchanged.
    this.version(104).stores({
      consumableRequests: 'id, patientId, hospitalId, admissionId, status, requestedBy, createdAt, updatedAt',
    });

    // v105: the owner's sign-off answers (one record per item: confirmed
    // consumable prices and procedure fees, applied to bills once submitted;
    // clinical, dose and reaction answers recorded for the developer). A new
    // store only; every existing store string is unchanged.
    this.version(105).stores({
      ownerSignoffAnswers: 'id, itemId, section, status, updatedAt',
    });

    // v106: home-care enrolments (src/domains/home-care). A new store only;
    // every existing store string is unchanged.
    this.version(106).stores({
      homeCareEnrolments: 'id, patientId, hospitalId, status, createdAt, updatedAt',
    });

    // v108: home-care visits (a device cache of the cloud-only
    // home_care_visits, refreshed by visits/visitService.ts), the WhatsApp
    // chases / commendations, and the weekly patient reports (both synced).
    // New stores only; every existing store string is unchanged.
    this.version(108).stores({
      homeCareVisits: 'id, enrolmentId, patientId, memberKey, status, createdAt, updatedAt',
      homeCareDutyEvents: 'id, enrolmentId, patientId, memberKey, kind, dutyKey, createdAt, updatedAt',
      homeCareReports: 'id, enrolmentId, patientId, status, periodEnd, createdAt, updatedAt',
    });

    // Shared home-care settings (synced) and the visit-photo cache (20261208100000).
    this.version(109).stores({
      homeCareSettings: 'id, hospitalId, updatedAt',
      homeCareVisitPhotos: 'id, visitId, enrolmentId, patientId, createdAt',
    });

    // v110: saved shopping checklists (20261217100000). A new store only;
    // every existing store string is unchanged.
    this.version(110).stores({
      shoppingChecklists: 'id, patientId, hospitalId, status, createdAt, updatedAt',
    });

    // v111: offline-first scanning (src/domains/scan-queue). scanJobs is
    // synced (scan_jobs, 20261218100000); scanPages holds the pages of a scan
    // with no patient and never leaves the device (a patient's pages are
    // patientPhotos). New stores only; every existing store string is unchanged.
    this.version(111).stores({
      scanJobs: 'id, status, target, patientId, hospitalId, deviceId, createdAt, updatedAt',
      scanPages: 'id, jobId, createdAt',
    });

    // v112: assisted reviews of wound photographs (src/domains/wounds/assisted),
    // synced as wound_reviews (20261223100000). New store only.
    this.version(112).stores({
      woundReviews: 'id, patientId, sourceId, woundId, status, updatedAt',
    });

    // v113: saved clerking templates (src/domains/clinical/clerkingPlan/savedTemplates.ts),
    // synced as clerking_condition_templates (20270103100000). New store only.
    this.version(113).stores({
      clerkingTemplates: 'id, slug, status, updatedAt',
    });
  }
}

export const db = new AstroHEALTHDatabase();

// ============================================================
// AUTOMATIC AUDIT LOGGING
// Patches core Dexie Table methods (add, put, update, delete)
// to log all write operations to the auditLogs table.
// ============================================================

// Tables to skip auditing (avoid infinite loops and noise)
const AUDIT_SKIP_TABLES = new Set([
  'auditLogs',
  'syncStatus',
  'chatMessages',
  'webrtcSignaling',
  // Base64 photos: a read cache of the cloud; an audit copy of each would double the device storage.
  'homeCareVisitPhotos',
  // Scanned pages kept on this device only (base64), as above.
  'scanPages',
]);

// Flag to suppress audit during bulk sync operations
let _auditSuppressed = false;

/** Suppress audit logging (e.g., during cloud sync pulls) */
export function suppressAudit() { _auditSuppressed = true; }

/** Re-enable audit logging */
export function resumeAudit() { _auditSuppressed = false; }

/**
 * Write an audit log entry. Fire-and-forget — never throws.
 */
function writeAuditLog(
  action: 'create' | 'update' | 'delete',
  entityType: string,
  entityId: string,
  details?: { oldValue?: Record<string, unknown>; newValue?: Record<string, unknown> }
): void {
  if (_auditSuppressed) return;
  if (AUDIT_SKIP_TABLES.has(entityType)) return;

  try {
    const userId = localStorage.getItem('AstroHEALTH_user_id') || 'system';
    const entry = {
      id: uuidv4(),
      userId,
      action,
      entityType,
      entityId: String(entityId || 'unknown'),
      oldValue: details?.oldValue ? summarizeRecord(details.oldValue) : undefined,
      newValue: details?.newValue ? summarizeRecord(details.newValue) : undefined,
      timestamp: new Date(),
    };

    // Use a fresh transaction outside any current one
    db.transaction('rw!', db.auditLogs, async () => {
      await db.auditLogs.add(entry);
    }).catch((err) => {
      console.warn('[Audit] Failed to write log:', err?.message || err);
    });
  } catch (err) {
    console.warn('[Audit] Error preparing log:', err);
  }
}

/**
 * Patch all Dexie Table methods to automatically log write operations.
 */
function patchTablesForAudit() {
  let patchedCount = 0;

  for (const table of db.tables) {
    const tableName = table.name;
    if (AUDIT_SKIP_TABLES.has(tableName)) continue;

    // Save original methods
    const originalAdd = table.add.bind(table);
    const originalPut = table.put.bind(table);
    const originalUpdate = table.update.bind(table);
    const originalDelete = table.delete.bind(table);
    const originalBulkAdd = table.bulkAdd.bind(table);
    const originalBulkPut = table.bulkPut.bind(table);
    const originalBulkDelete = table.bulkDelete.bind(table);

    // Patch add()
    (table as any).add = async function (obj: any, key?: any) {
      const result = await originalAdd(obj, key);
      writeAuditLog('create', tableName, obj?.id || result, { newValue: obj });
      return result;
    };

    // Patch put()
    (table as any).put = async function (obj: any, key?: any) {
      const result = await originalPut(obj, key);
      writeAuditLog('update', tableName, obj?.id || key || result, { newValue: obj });
      return result;
    };

    // Patch update()
    (table as any).update = async function (key: any, changes: any) {
      const result = await originalUpdate(key, changes);
      if (result > 0) {
        writeAuditLog('update', tableName, key, { newValue: changes });
      }
      return result;
    };

    // Patch delete()
    (table as any).delete = async function (key: any) {
      const result = await originalDelete(key);
      writeAuditLog('delete', tableName, key);
      return result;
    };

    // Patch bulkAdd()
    (table as any).bulkAdd = async function (objects: any[], keys?: any, options?: any) {
      const result = await originalBulkAdd(objects, keys, options);
      for (const obj of objects) {
        writeAuditLog('create', tableName, obj?.id || 'bulk', { newValue: obj });
      }
      return result;
    };

    // Patch bulkPut()
    (table as any).bulkPut = async function (objects: any[], keys?: any, options?: any) {
      const result = await originalBulkPut(objects, keys, options);
      // Only log first 5 items of bulk ops to avoid flooding
      const logItems = objects.slice(0, 5);
      for (const obj of logItems) {
        writeAuditLog('update', tableName, obj?.id || 'bulk', { newValue: obj });
      }
      return result;
    };

    // Patch bulkDelete()
    (table as any).bulkDelete = async function (keys: any[]) {
      const result = await originalBulkDelete(keys);
      for (const key of keys.slice(0, 5)) {
        writeAuditLog('delete', tableName, key);
      }
      return result;
    };

    patchedCount++;
  }

  console.log('[Audit] Patched', patchedCount, 'tables for automatic activity logging');
}

/**
 * Create a concise summary of a record for audit logging.
 */
function summarizeRecord(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  const summary: Record<string, unknown> = {};
  const MAX_FIELDS = 15;
  let count = 0;

  for (const [key, value] of Object.entries(obj)) {
    if (count >= MAX_FIELDS) {
      summary._truncated = true;
      break;
    }
    if (value instanceof ArrayBuffer || value instanceof Blob || value instanceof Uint8Array) {
      summary[key] = '[binary data]';
    } else if (typeof value === 'string' && value.length > 200) {
      summary[key] = value.substring(0, 200) + '...';
    } else if (Array.isArray(value) && value.length > 10) {
      summary[key] = `[Array(${value.length})]`;
    } else {
      summary[key] = value;
    }
    count++;
  }
  return summary;
}

// Patch tables immediately
patchTablesForAudit();

// Database utility functions
export async function clearAllData(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const table of db.tables) {
      await table.clear();
    }
  });
}

export async function exportData(): Promise<Record<string, unknown[]>> {
  const data: Record<string, unknown[]> = {};
  
  for (const table of db.tables) {
    data[table.name] = await table.toArray();
  }
  
  return data;
}

export async function importData(data: Record<string, unknown[]>): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const [tableName, records] of Object.entries(data)) {
      const table = db.table(tableName);
      if (table) {
        await table.bulkPut(records);
      }
    }
  });
}

/** The practice itself: the one hospital record a fresh install starts with. */
export const PRACTICE_HOSPITAL = {
  name: 'AstroHEALTH Services',
  address: 'Enugu, Nigeria',
  city: 'Enugu',
  state: 'Enugu',
} as const;

/** The name the seed used before the practice was renamed (2026-11). */
export const FORMER_PRACTICE_NAME = 'AstroHEALTH General Hospital';

// Initialize with the practice hospital if empty
export async function initializeDemoData(): Promise<void> {
  const hospitalCount = await db.hospitals.count();

  // A device seeded before the rename still holds the old name and the
  // placeholder Lagos address. Rename it once; the new updatedAt lets the
  // change sync. (The cloud row is renamed by migration 20261126120000.)
  const former = await db.hospitals.where('name').equals(FORMER_PRACTICE_NAME).toArray().catch(() => []);
  for (const h of former) {
    await db.hospitals.update(h.id, { ...PRACTICE_HOSPITAL, updatedAt: new Date() });
  }

  if (hospitalCount === 0) {
    // Add the practice hospital
    await db.hospitals.add({
      id: 'hospital-1',
      ...PRACTICE_HOSPITAL,
      phone: '+234 902 872 4839',
      email: 'info.astrohealth@gmail.com',
      type: 'tertiary',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  // No user is seeded. Accounts are Supabase Auth accounts, created by an
  // administrator (/api/admin-users) or by scripts/migrate-users-to-auth.mjs;
  // a users row on this device without one could never sign in. (This used to
  // seed a super admin with a password in the source code.)
}
