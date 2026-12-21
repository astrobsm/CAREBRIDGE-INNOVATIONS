// Supabase Client Configuration for AstroHEALTH
// This provides cloud sync capabilities for the offline-first PWA

import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Environment variables for Supabase connection
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

/**
 * Where supabase-js keeps the signed-in session (localStorage). Fixed rather
 * than derived from the project URL so sign-out can remove it even when the
 * server cannot be reached: supabase-js only clears its stored session after
 * the server confirms the sign-out, and a ward phone signed out offline must
 * not come back signed in on the next load.
 */
export const AUTH_STORAGE_KEY = 'astrohealth.auth.session';

// Create Supabase client (only if credentials are provided)
let supabase: SupabaseClient | null = null;

if (supabaseUrl && supabaseAnonKey) {
  supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      storageKey: AUTH_STORAGE_KEY,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });
}

export { supabase };

// Check if Supabase is configured
export function isSupabaseConfigured(): boolean {
  return supabase !== null;
}

// Database table names (matching local IndexedDB structure)
export const TABLES = {
  // Core tables
  users: 'users',
  hospitals: 'hospitals',
  patients: 'patients',
  
  // Clinical tables
  vitalSigns: 'vital_signs',
  clinicalEncounters: 'clinical_encounters',
  surgeries: 'surgeries',
  wounds: 'wounds',
  burnAssessments: 'burn_assessments',
  
  // Lab & Pharmacy
  labRequests: 'lab_requests',
  prescriptions: 'prescriptions',
  
  // Nutrition
  nutritionAssessments: 'nutrition_assessments',
  nutritionPlans: 'nutrition_plans',
  nutritionMeasurements: 'nutrition_measurements',
  nutritionIntake: 'nutrition_intake',
  nutritionApprovals: 'nutrition_approvals',
  foods: 'nutrition_foods',
  recipes: 'nutrition_recipes',
  householdMeasures: 'nutrition_household_measures',
  
  // Billing
  invoices: 'invoices',
  
  // Admission & Ward
  admissions: 'admissions',
  admissionNotes: 'admission_notes',
  bedAssignments: 'bed_assignments',
  
  // Treatment
  treatmentPlans: 'treatment_plans',
  treatmentProgress: 'treatment_progress',
  treatmentSessions: 'treatment_sessions',
  treatmentReminders: 'treatment_reminders',
  treatmentVoiceNotes: 'treatment_voice_notes',
  
  // Ward Rounds & Assignments
  wardRounds: 'ward_rounds',
  doctorAssignments: 'doctor_assignments',
  nurseAssignments: 'nurse_assignments',
  
  // Investigations
  investigations: 'investigations',
  
  // Communication
  chatRooms: 'chat_rooms',
  chatMessages: 'chat_messages',
  videoConferences: 'video_conferences',
  enhancedVideoConferences: 'enhanced_video_conferences',
  
  // Discharge & Documentation
  dischargeSummaries: 'discharge_summaries',
  consumableBOMs: 'consumable_boms',
  histopathologyRequests: 'histopathology_requests',
  
  // Blood Transfusion & MDT
  bloodTransfusions: 'blood_transfusions',
  mdtMeetings: 'mdt_meetings',
  
  // Limb Salvage
  limbSalvageAssessments: 'limb_salvage_assessments',
  
  // Burn Care Monitoring
  burnMonitoringRecords: 'burn_monitoring_records',
  escharotomyRecords: 'escharotomy_records',
  skinGraftRecords: 'skin_graft_records',
  burnCarePlans: 'burn_care_plans',
  
  // Appointments
  appointments: 'appointments',
  appointmentReminders: 'appointment_reminders',
  appointmentSlots: 'appointment_slots',
  clinicSessions: 'clinic_sessions',
  
  // NPWT (Negative Pressure Wound Therapy)
  npwtSessions: 'npwt_sessions',
  npwtNotifications: 'npwt_notifications',
  
  // Medication Charts
  medicationCharts: 'medication_charts',
  nursePatientAssignments: 'nurse_patient_assignments',
  
  // Transfusion Orders & Monitoring
  transfusionOrders: 'transfusion_orders',
  transfusionMonitoringCharts: 'transfusion_monitoring_charts',
  
  // Audit & Sync
  auditLogs: 'audit_logs',
  syncStatus: 'sync_status',
  
  // Staff Assignments & Billing
  staffPatientAssignments: 'staff_patient_assignments',
  activityBillingRecords: 'activity_billing_records',
  
  // Payroll
  payrollPeriods: 'payroll_periods',
  staffPayrollRecords: 'staff_payroll_records',
  payslips: 'payslips',
  
  // Post-Operative Notes
  postOperativeNotes: 'post_operative_notes',
  // Post-operative care and the outcome registry (20261126140000)
  postOpCarePlans: 'post_op_care_plans',
  postOpObservations: 'post_op_observations',
  surgicalOutcomes: 'surgical_outcomes',
  // The clerking treatment plan (20261127120000)
  clerkingPlans: 'clerking_plans',
  // Per-problem progress (20261129120000)
  problemProgress: 'problem_progress',
  // Patient-level clinical photographs and lab slips (20261129130000)
  patientPhotos: 'patient_photos',
  // Withdrawal monitoring episodes (20261129150000)
  detoxEpisodes: 'detox_episodes',
  // MDT entries and medication harmonisation (20261130140000)
  mdtEntries: 'mdt_entries',
  // Adverse events: side effects and reactions (20261130150000)
  adverseEvents: 'adverse_events',
  // Fluid balance chart (20261130171500)
  fluidBalanceEntries: 'fluid_balance_entries',
  // Implant register corrections and additions (20261201100000)
  patientImplants: 'patient_implants',
  // Consumable requests, dispensed by the in-hospital pharmacy (20261201120000)
  consumableRequests: 'consumable_requests',
  // The owner's sign-off answers (20261201180000)
  ownerSignoffAnswers: 'owner_signoff_answers',
  // Home-care enrolments (20261205120000)
  homeCareEnrolments: 'home_care_enrolments',

  // Preoperative Assessments
  preoperativeAssessments: 'preoperative_assessments',
  
  // External Reviews (Admin only)
  externalReviews: 'external_reviews',
  
  // Referrals
  referrals: 'referrals',
  
  // Patient Education Records
  patientEducationRecords: 'patient_education_records',
  
  // Calculator Results
  calculatorResults: 'calculator_results',
  
  // User & Hospital Settings
  userSettings: 'user_settings',
  hospitalSettings: 'hospital_settings',
  
  // Meeting Minutes & Transcription
  meetingMinutes: 'meeting_minutes',
  
  // Substance Use Disorder Assessment & Detoxification (CSUD-DSM)
  substanceUseAssessments: 'substance_use_assessments',
  detoxMonitoringRecords: 'detox_monitoring_records',
  detoxFollowUps: 'detox_follow_ups',
  substanceUseConsents: 'substance_use_consents',
  substanceUseClinicalSummaries: 'substance_use_clinical_summaries',
  
  // Home-care duty chases / commendations and weekly reports (20261206140000)
  homeCareDutyEvents: 'home_care_duty_events',
  homeCareReports: 'home_care_reports',
  // Shared home-care settings, one row per hospital (20261208100000)
  homeCareSettings: 'home_care_settings',
  // Saved shopping checklists (20261217100000)
  shoppingChecklists: 'shopping_checklists',
  // Offline-first scanning: scan jobs (20261218100000)
  scanJobs: 'scan_jobs',
  // Assisted reviews of wound photographs (20261223100000)
  woundReviews: 'wound_reviews',
  // Saved clerking templates (20270103100000)
  clerkingTemplates: 'clerking_condition_templates',

  // Clinical Comments (Post-Submission Notes)
  clinicalComments: 'clinical_comments',
  
  // Investigation Approval Logs
  investigationApprovalLogs: 'investigation_approval_logs',
  
  // Keloid Care Planning
  keloidCarePlans: 'keloid_care_plans',
  
  // Public Clinic Bookings
  publicClinicBookings: 'public_clinic_bookings',

  // Scanned Documents (OCR)
  scannedDocuments: 'scanned_documents',

  // WoundProgress Monitor (longitudinal wound identity + serial assessments)
  monitoredWounds: 'monitored_wounds',
  woundAssessments: 'wound_assessments',

  // Tumour Board (multidisciplinary oncology)
  tumourBoardCases: 'tumour_board_cases',
  tumourBoardAssessments: 'tumour_board_assessments',
  tumourBoardPlans: 'tumour_board_plans',
  tumourBoardReferrals: 'tumour_board_referrals',
  tumourBoardSurveillance: 'tumour_board_surveillance',

  // Clinician Assistant (saved diagnostic engine analyses)
  clinicianAnalyses: 'clinician_analyses',

  // Soft Tissue Infection (STI)
  stiAssessments: 'sti_assessments',
  stiDebridementRecords: 'sti_debridement_records',

  // Lymphedema
  lymphedemaAssessments: 'lymphedema_assessments',
  lymphedemaMonitoringRecords: 'lymphedema_monitoring_records',
  postOpLymphedemaMonitoring: 'post_op_lymphedema_monitoring',

  // Wound measurements (WoundProgress capture records)
  woundMeasurements: 'wound_measurements',

  // Investigation request bundles
  investigationRequestBundles: 'investigation_request_bundles',

  // Photographic skin graft monitoring
  skinGraftEpisodes: 'skin_graft_episodes',
  graftSites: 'graft_sites',
  graftPhotoAssessments: 'graft_photo_assessments',
  scarCases: 'scar_cases',
  scarAssessments: 'scar_assessments',
  scarTreatments: 'scar_treatments',
  scarAlerts: 'scar_alerts',
  padAssessments: 'pad_assessments',
  vascularInterventions: 'vascular_interventions',
  clinicalProblems: 'clinical_problems',
  clinicalPlanItems: 'clinical_plan_items',
  scribeTreatmentPlans: 'scribe_treatment_plans',
  scribePlanActions: 'scribe_plan_actions',
  scribePlanAttachments: 'scribe_plan_attachments',

  // Finance
  financeBuckets: 'finance_buckets',
  financeIncome: 'finance_income',
  financeTransactions: 'finance_transactions',
  financeExpenses: 'finance_expenses',
  financeProjects: 'finance_projects',
  financeInvestments: 'finance_investments',
  financeAuditLogs: 'finance_audit_logs',
} as const;

// Local to cloud table name mapping
export const LOCAL_TO_CLOUD_TABLE: Record<string, string> = {
  users: 'users',
  hospitals: 'hospitals',
  patients: 'patients',
  vitalSigns: 'vital_signs',
  clinicalEncounters: 'clinical_encounters',
  surgeries: 'surgeries',
  wounds: 'wounds',
  burnAssessments: 'burn_assessments',
  labRequests: 'lab_requests',
  prescriptions: 'prescriptions',
  nutritionAssessments: 'nutrition_assessments',
  nutritionPlans: 'nutrition_plans',
  nutritionMeasurements: 'nutrition_measurements',
  nutritionIntake: 'nutrition_intake',
  nutritionApprovals: 'nutrition_approvals',
  foods: 'nutrition_foods',
  recipes: 'nutrition_recipes',
  householdMeasures: 'nutrition_household_measures',
  invoices: 'invoices',
  admissions: 'admissions',
  admissionNotes: 'admission_notes',
  bedAssignments: 'bed_assignments',
  treatmentPlans: 'treatment_plans',
  treatmentProgress: 'treatment_progress',
  treatmentSessions: 'treatment_sessions',
  treatmentReminders: 'treatment_reminders',
  treatmentVoiceNotes: 'treatment_voice_notes',
  wardRounds: 'ward_rounds',
  doctorAssignments: 'doctor_assignments',
  nurseAssignments: 'nurse_assignments',
  investigations: 'investigations',
  chatRooms: 'chat_rooms',
  chatMessages: 'chat_messages',
  videoConferences: 'video_conferences',
  enhancedVideoConferences: 'enhanced_video_conferences',
  dischargeSummaries: 'discharge_summaries',
  consumableBOMs: 'consumable_boms',
  histopathologyRequests: 'histopathology_requests',
  bloodTransfusions: 'blood_transfusions',
  mdtMeetings: 'mdt_meetings',
  limbSalvageAssessments: 'limb_salvage_assessments',
  burnMonitoringRecords: 'burn_monitoring_records',
  escharotomyRecords: 'escharotomy_records',
  skinGraftRecords: 'skin_graft_records',
  burnCarePlans: 'burn_care_plans',
  // Appointments
  appointments: 'appointments',
  appointmentReminders: 'appointment_reminders',
  appointmentSlots: 'appointment_slots',
  clinicSessions: 'clinic_sessions',
  // NPWT
  npwtSessions: 'npwt_sessions',
  npwtNotifications: 'npwt_notifications',
  // Medication Charts
  medicationCharts: 'medication_charts',
  nursePatientAssignments: 'nurse_patient_assignments',
  // Transfusion
  transfusionOrders: 'transfusion_orders',
  transfusionMonitoringCharts: 'transfusion_monitoring_charts',
  auditLogs: 'audit_logs',
  syncStatus: 'sync_status',
  // Staff Assignments & Billing
  staffPatientAssignments: 'staff_patient_assignments',
  activityBillingRecords: 'activity_billing_records',
  // Payroll
  payrollPeriods: 'payroll_periods',
  staffPayrollRecords: 'staff_payroll_records',
  payslips: 'payslips',
  // Post-Operative Notes
  postOperativeNotes: 'post_operative_notes',
  // Post-operative care and the outcome registry (20261126140000)
  postOpCarePlans: 'post_op_care_plans',
  postOpObservations: 'post_op_observations',
  surgicalOutcomes: 'surgical_outcomes',
  // The clerking treatment plan (20261127120000)
  clerkingPlans: 'clerking_plans',
  // Per-problem progress (20261129120000)
  problemProgress: 'problem_progress',
  // Patient-level clinical photographs and lab slips (20261129130000)
  patientPhotos: 'patient_photos',
  // Withdrawal monitoring episodes (20261129150000)
  detoxEpisodes: 'detox_episodes',
  // MDT entries and medication harmonisation (20261130140000)
  mdtEntries: 'mdt_entries',
  // Adverse events: side effects and reactions (20261130150000)
  adverseEvents: 'adverse_events',
  // Fluid balance chart (20261130171500)
  fluidBalanceEntries: 'fluid_balance_entries',
  // Implant register corrections and additions (20261201100000)
  patientImplants: 'patient_implants',
  // Consumable requests, dispensed by the in-hospital pharmacy (20261201120000)
  consumableRequests: 'consumable_requests',
  // The owner's sign-off answers (20261201180000)
  ownerSignoffAnswers: 'owner_signoff_answers',
  // Home-care enrolments (20261205120000)
  homeCareEnrolments: 'home_care_enrolments',
  // Preoperative Assessments
  preoperativeAssessments: 'preoperative_assessments',
  // External Reviews (Admin only)
  externalReviews: 'external_reviews',
  // Referrals
  referrals: 'referrals',
  // Patient Education Records
  patientEducationRecords: 'patient_education_records',
  // Calculator Results
  calculatorResults: 'calculator_results',
  // User & Hospital Settings
  userSettings: 'user_settings',
  hospitalSettings: 'hospital_settings',
  // Meeting Minutes & Transcription
  meetingMinutes: 'meeting_minutes',
  
  // Substance Use Disorder Assessment & Detoxification (CSUD-DSM)
  substanceUseAssessments: 'substance_use_assessments',
  detoxMonitoringRecords: 'detox_monitoring_records',
  detoxFollowUps: 'detox_follow_ups',
  substanceUseConsents: 'substance_use_consents',
  substanceUseClinicalSummaries: 'substance_use_clinical_summaries',
  
  // Home-care duty chases / commendations and weekly reports (20261206140000)
  homeCareDutyEvents: 'home_care_duty_events',
  homeCareReports: 'home_care_reports',
  // Shared home-care settings, one row per hospital (20261208100000)
  homeCareSettings: 'home_care_settings',
  // Saved shopping checklists (20261217100000)
  shoppingChecklists: 'shopping_checklists',
  // Offline-first scanning: scan jobs (20261218100000)
  scanJobs: 'scan_jobs',
  // Assisted reviews of wound photographs (20261223100000)
  woundReviews: 'wound_reviews',
  // Saved clerking templates (20270103100000)
  clerkingTemplates: 'clerking_condition_templates',

  // Clinical Comments (Post-Submission Notes)
  clinicalComments: 'clinical_comments',
  
  // Investigation Approval Logs
  investigationApprovalLogs: 'investigation_approval_logs',
  
  // Keloid Care Planning
  keloidCarePlans: 'keloid_care_plans',
  
  // Public Clinic Bookings
  publicClinicBookings: 'public_clinic_bookings',
  // Scanned Documents (OCR)
  scannedDocuments: 'scanned_documents',
  // WoundProgress Monitor
  monitoredWounds: 'monitored_wounds',
  woundAssessments: 'wound_assessments',
  // Tumour Board
  tumourBoardCases: 'tumour_board_cases',
  tumourBoardAssessments: 'tumour_board_assessments',
  tumourBoardPlans: 'tumour_board_plans',
  tumourBoardReferrals: 'tumour_board_referrals',
  tumourBoardSurveillance: 'tumour_board_surveillance',
  // Clinician Assistant
  clinicianAnalyses: 'clinician_analyses',
  // Soft Tissue Infection (STI)
  stiAssessments: 'sti_assessments',
  stiDebridementRecords: 'sti_debridement_records',
  // Lymphedema
  lymphedemaAssessments: 'lymphedema_assessments',
  lymphedemaMonitoringRecords: 'lymphedema_monitoring_records',
  postOpLymphedemaMonitoring: 'post_op_lymphedema_monitoring',
  // Wound measurements
  woundMeasurements: 'wound_measurements',
  // Investigation request bundles
  investigationRequestBundles: 'investigation_request_bundles',
  // Finance
  financeBuckets: 'finance_buckets',
  financeIncome: 'finance_income',
  financeTransactions: 'finance_transactions',
  financeExpenses: 'finance_expenses',
  financeProjects: 'finance_projects',
  financeInvestments: 'finance_investments',
  financeAuditLogs: 'finance_audit_logs',
  // Photographic skin graft monitoring
  skinGraftEpisodes: 'skin_graft_episodes',
  graftSites: 'graft_sites',
  graftPhotoAssessments: 'graft_photo_assessments',
  scarCases: 'scar_cases',
  scarAssessments: 'scar_assessments',
  scarTreatments: 'scar_treatments',
  scarAlerts: 'scar_alerts',
  padAssessments: 'pad_assessments',
  vascularInterventions: 'vascular_interventions',
  clinicalProblems: 'clinical_problems',
  clinicalPlanItems: 'clinical_plan_items',
  scribeTreatmentPlans: 'scribe_treatment_plans',
  scribePlanActions: 'scribe_plan_actions',
  scribePlanAttachments: 'scribe_plan_attachments',
};

// Type for sync status
export interface SyncRecord {
  id: string;
  table_name: string;
  record_id: string;
  operation: 'create' | 'update' | 'delete';
  data: Record<string, unknown>;
  synced: boolean;
  created_at: string;
  device_id: string;
}
