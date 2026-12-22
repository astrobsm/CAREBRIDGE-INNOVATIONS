/**
 * Home care: the enrolment record and everything that travels with it.
 *
 * One enrolment = one patient cared for at home by a team. Everything except
 * the patient is optional while it is a draft; the lifecycle (lifecycle.ts)
 * says what is still missing before care may start.
 *
 * Stored on the device (Dexie homeCareEnrolments, v106) and synced to the
 * cloud table home_care_enrolments. Nested parts are JSONB columns, so dates
 * inside them are ISO strings, never Date objects.
 *
 * Type-only imports: shared by the EMR side, the public link page and the tests.
 */

import type { CareTask } from './careTasks';
import type { LabScheduleItem } from './labs/labProtocol';
import type { ConditionPlans } from './conditions';
export type { ConditionPlans };

// ── Team ───────────────────────────────────────────────────────────────────

export const TEAM_ROLES = [
  'nurse', 'doctor', 'physiotherapist', 'dietician', 'wound_care_nurse', 'care_assistant',
  'occupational_therapist', 'pharmacist', 'phlebotomist', 'other',
] as const;
export type TeamRole = typeof TEAM_ROLES[number];

export const TEAM_ROLE_LABEL: Record<TeamRole, string> = {
  nurse: 'Nurse',
  doctor: 'Doctor',
  physiotherapist: 'Physiotherapist',
  dietician: 'Dietician',
  wound_care_nurse: 'Wound-care nurse',
  care_assistant: 'Care assistant / caregiver',
  occupational_therapist: 'Occupational therapist',
  pharmacist: 'Pharmacist',
  phlebotomist: 'Phlebotomist / lab',
  other: 'Other',
};

/** The usual Nigerian registration body for each role (a suggestion; editable). */
export const DEFAULT_REGISTRATION_BODY: Record<TeamRole, string> = {
  nurse: 'NMCN',
  doctor: 'MDCN',
  physiotherapist: 'MRTB',
  dietician: 'DIN / licensing body',
  wound_care_nurse: 'NMCN',
  care_assistant: '',
  occupational_therapist: 'MRTB',
  pharmacist: 'PCN',
  phlebotomist: 'MLSCN',
  other: '',
};

export const REGISTRATION_BODIES = [
  { id: 'MDCN', label: 'MDCN — Medical and Dental Council of Nigeria' },
  { id: 'NMCN', label: 'NMCN — Nursing and Midwifery Council of Nigeria' },
  { id: 'MRTB', label: 'MRTB — Medical Rehabilitation Therapists Board' },
  { id: 'PCN', label: 'PCN — Pharmacy Council of Nigeria' },
  { id: 'MLSCN', label: 'MLSCN — Medical Laboratory Science Council of Nigeria' },
  { id: 'DIN / licensing body', label: 'Dietitians (DIN / licensing body)' },
] as const;

/** A team member's own answer through their link, once the coordinator accepted it. */
export interface MemberResponse {
  decision: 'accept' | 'decline';
  feePerVisit?: number;
  availability?: string;
  notes?: string;
  declineReason?: string;
  registrationBody?: string;
  registrationNumber?: string;
  respondedAt: string;
  submissionId: string;
  confirmations?: string[];
  acceptedBy?: string;
  acceptedAt?: string;
}

export interface MemberInvite {
  shareId: string;
  sentAt: string;
  expiresAt: string;
  sentBy?: string;
}

export interface TeamMember {
  /** Stable key within the enrolment (also the link's recipient key). */
  id: string;
  role: TeamRole;
  /** Free text when role is 'other', or a refinement ("Senior wound nurse"). */
  roleDetail?: string;
  /** 'app' = one of the app's users (userId set); 'external' = typed in. */
  source: 'app' | 'external';
  userId?: string;
  name: string;
  phone?: string;
  email?: string;
  profession?: string;
  registrationBody?: string;
  registrationNumber?: string;
  /** The lead / coordinator of the home-care team. */
  isLead?: boolean;
  /** Competent in paediatric care (coordinator's record; the member confirms it on their link). */
  paediatricCompetent?: boolean;
  /** Include the HIV section in this member's duty link (default by role: conditions.ts). */
  shareHivInfo?: boolean;
  visitsPerWeek?: number;
  /**
   * How many weeks this member works, from the start of care (a nurse for the
   * first week only). Blank: the whole package. Fees and expected visits stop
   * after it.
   */
  weeks?: number;
  /** Usual visit length in minutes. */
  visitMinutes?: number;
  /** Preferred days / times ("Mon, Wed, Fri mornings"). */
  visitPattern?: string;
  duties?: string;
  /** Naira per visit: from the member's accepted response or entered by the coordinator. */
  feePerVisit?: number;
  feeSource?: 'member' | 'coordinator';
  invite?: MemberInvite;
  response?: MemberResponse;
  /** Added from the team directory: the approved home_care_team_profiles row. */
  profileId?: string;
  /** YYYY-MM-DD: when their registration / licence expires (from the profile). */
  registrationExpiresOn?: string;
  /** Skills from their profile (intake.ts COMPETENCIES ids). */
  competencies?: string[];
}

// ── Needs assessment (the first stage) ─────────────────────────────────────

export const ASSESSMENT_PLACES = [
  { id: 'home', label: 'At home' },
  { id: 'clinic', label: 'In clinic' },
  { id: 'phone', label: 'By phone / video' },
] as const;
export type AssessmentPlace = typeof ASSESSMENT_PLACES[number]['id'];

export const CARE_LEVELS = [
  { id: 'occasional', label: 'Occasional (1–2 visits a week)' },
  { id: 'regular', label: 'Regular (3–5 visits a week)' },
  { id: 'daily', label: 'Daily visits' },
  { id: 'intensive', label: 'Intensive (several visits a day / long shifts)' },
] as const;
export type CareLevel = typeof CARE_LEVELS[number]['id'];

/**
 * The needs assessment: done (at home, in clinic or by phone) before the
 * fees are finalised and the plan is sent. An enrolment from an application
 * starts with it prefilled; a direct enrolment gets an empty one (and the
 * coordinator may complete it in one tap with a short note).
 */
export interface NeedsAssessment {
  source?: 'application' | 'direct';
  /** YYYY-MM-DD */
  date?: string;
  assessedBy?: string;
  assessedByName?: string;
  place?: AssessmentPlace;
  findings?: string;
  needs?: string[];
  careLevel?: CareLevel;
  /** A home visit is (or was) needed for the assessment. */
  homeVisit?: boolean;
  /** Optional assessment-visit fee, told to the applicant before the visit. NOT added to the package automatically. */
  visitFee?: number;
  /** The assessment visit booked from the enrolment page (assessmentVisit.ts): day, time, and when the family was told. */
  visit?: AssessmentVisitBooking;
  /** The assessment-visit fee received (or waived, with a reason). Until then the visit is not confirmed. */
  visitFeeRecord?: AssessmentVisitFeeRecord;
  completedAt?: string;
  completedBy?: string;
  completedByName?: string;
  /** Completed in one tap with a short note. */
  quick?: boolean;
}

/** The planned assessment visit (date YYYY-MM-DD, time HH:MM). */
export interface AssessmentVisitBooking {
  date?: string;
  time?: string;
  /** When the day, time and fee were last sent to the family on WhatsApp. */
  notifiedAt?: string;
  /** When the confirmation (fee received, visit confirmed) was last sent. */
  confirmedSentAt?: string;
}

export interface AssessmentVisitFeeRecord {
  status: 'paid' | 'waived';
  /** Naira received (paid). */
  amount?: number;
  /** How it was paid, or why it was waived. */
  note: string;
  at: string;
  by: string;
  byName: string;
  /** Confirmed on the online application (its fee page receipt or the Applications tab). */
  viaApplication?: boolean;
}

// ── Address and home ───────────────────────────────────────────────────────

export const HOME_SAFETY_CHECKS = [
  { id: 'access', label: 'Safe access to the house (steps, lighting, gate, dogs secured)' },
  { id: 'space', label: 'Enough space and light at the bedside to give care' },
  { id: 'water', label: 'Clean running water and soap for hand washing' },
  { id: 'power', label: 'Electricity or a backup for equipment and lighting' },
  { id: 'toilet', label: 'Safe toilet / bathroom access (rails, non-slip)' },
  { id: 'falls', label: 'Fall hazards removed (loose rugs, cables, clutter)' },
  { id: 'storage', label: 'Medicines and supplies stored safely, out of reach of children' },
  { id: 'sharps', label: 'Sharps and clinical waste can be disposed of safely' },
  { id: 'adult', label: 'A responsible adult will be present during visits where needed' },
  { id: 'signal', label: 'Phone signal / a way to call for help from the house' },
  { id: 'pets', label: 'Pets kept away during visits' },
  { id: 'smoke', label: 'No smoking near oxygen or during visits' },
] as const;
export type HomeSafetyCheckId = typeof HOME_SAFETY_CHECKS[number]['id'];

export interface HomeAddress {
  houseAddress?: string;
  landmark?: string;
  directions?: string;
  lga?: string;
  state?: string;
  gps?: { lat: number; lng: number; accuracyM?: number; at: string };
  accessNotes?: string;
  /** Who will be at home during visits (name, relationship, phone). */
  whoIsHome?: string;
  /** HOME_SAFETY_CHECKS ids, plus the age-specific ones (ageProfile.ts). */
  safety?: Partial<Record<HomeSafetyCheckId | (string & {}), boolean>>;
  safetyNotes?: string;
}

// ── Schedule ───────────────────────────────────────────────────────────────

export interface HomeCareSchedule {
  /** YYYY-MM-DD */
  startDate?: string;
  /** YYYY-MM-DD; or durationWeeks. */
  endDate?: string;
  durationWeeks?: number;
  /** YYYY-MM-DD: the first planned review of the plan. */
  reviewDate?: string;
  notes?: string;
}

// ── Management plan ────────────────────────────────────────────────────────

export interface EscalationRule {
  /** The red flag ("Temperature 38.5 °C or more"). */
  sign: string;
  /** What to do ("Call the coordinator now; if unreachable, go to hospital"). */
  action: string;
  urgency: 'call_coordinator' | 'same_day_review' | 'go_to_hospital';
}

export const ESCALATION_URGENCY_LABEL: Record<EscalationRule['urgency'], string> = {
  call_coordinator: 'Call the coordinator',
  same_day_review: 'Same-day review',
  go_to_hospital: 'Go to hospital / call 112',
};

export interface EmergencyContact {
  name: string;
  relationship?: string;
  phone: string;
}

export interface HomeMedication {
  name: string;
  dose?: string;
  frequency?: string;
  route?: string;
  /** Who gives it: 'self', 'family', or a team role. */
  givenBy?: string;
  notes?: string;
}

export interface DisciplineIntervention {
  role: TeamRole;
  text: string;
}

export interface ManagementPlan {
  problems?: string[];
  allergies?: string[];
  goals?: string[];
  interventions?: DisciplineIntervention[];
  medications?: HomeMedication[];
  woundCare?: string;
  equipment?: string[];
  consumables?: string[];
  monitoring?: {
    vitalsFrequency?: string;
    record?: string[];
    notes?: string;
  };
  escalation?: EscalationRule[];
  emergencyContacts?: EmergencyContact[];
  nearestFacility?: { name?: string; address?: string; phone?: string };
  infectionPrevention?: string[];
  documentation?: string[];
  reviewCriteria?: string;
  dischargeCriteria?: string;
  /** Children (under 18). */
  paediatric?: PaediatricPlan;
  /** Older people (65 and over). */
  older?: OlderAdultPlan;
  /** Sickle cell disease and HIV (conditions.ts). */
  conditions?: ConditionPlans;
  /** Risk tools scored with the admission tools (ITEM_TOOLS), by tool id. */
  riskTools?: Record<string, RiskToolResult>;
  /**
   * A doctor's note of why an adult patient cannot decide for themselves
   * (agreement v3, clause "Adults who cannot make their own decisions"). Kept
   * in the plan JSON (no server change) but never put in any link document,
   * so it does not change what was signed.
   */
  capacityNote?: CapacityNote;
  /** Structured care tasks: who does what, how often (careTasks.ts). */
  careTasks?: CareTask[];
  /** When the care tasks were last changed (ISO): visit links made before it lack the change. */
  careTasksChangedAt?: string;
  /** Lab tests and swabs on a schedule; each makes a lab request the day before it is due (labs/labSchedule.ts). */
  labSchedule?: LabScheduleItem[];
}

export interface CapacityNote {
  /** The doctor who assessed the patient's capacity. */
  assessedByName: string;
  /** YYYY-MM-DD */
  assessedOn: string;
  /** Why the patient cannot make this decision. */
  reason: string;
  recordedBy: string;
  recordedByName?: string;
  recordedAt: string;
}

export interface RiskToolResult {
  answers: Record<string, number>;
  score: number;
  complete: boolean;
  band?: string;
  at: string;
}

export interface PaediatricPlan {
  weightKg?: number;
  /** YYYY-MM-DD */
  weighedOn?: string;
  weightCheckFrequency?: string;
  /** Doses in the plan are weight-based (mg/kg) and are re-checked at each weighing. */
  weightBasedDoses?: boolean;
  dosingNotes?: string;
  growthFeeding?: string;
  development?: string;
  school?: string;
  immunisations?: string;
  painTool?: 'FLACC' | 'Wong-Baker FACES' | 'Numeric 0–10';
  /** Who has parental responsibility, and who the responsible adult at visits is. */
  parentsGuardians?: string;
  responsibleAdult?: string;
}

export interface OlderAdultPlan {
  /** Clinical Frailty Scale 1–9. */
  frailtyScore?: number;
  fallsHistory?: string;
  /** Braden score (6–23), from the Braden calculator. */
  bradenScore?: number;
  /** The six Braden subscales picked one by one (bradenScore is their total once all six are picked). */
  bradenItems?: Record<string, number>;
  pressureCare?: string;
  /** Usual cognition, and what a change would look like (delirium watch). */
  cognition?: string;
  capacityConcern?: string;
  continence?: string;
  nutritionHydration?: string;
  medicinesReview?: string;
  polypharmacy?: boolean;
  /** Who administers medicines and keeps the medication-administration record. */
  marKeptBy?: string;
  hearingVisionAids?: string;
  socialIsolation?: string;
  carerStrain?: string;
  carerSupport?: string;
  advanceCarePlan?: string;
  escalationWishes?: string;
}

// ── Diet (reuses the nutrition module) ─────────────────────────────────────

export interface DietPlanLink {
  /** A NutritionPlan row (db.nutritionPlans) for this patient. */
  nutritionPlanId?: string;
  /** Frozen at the time of linking, for the plan document and the links. */
  summary?: string[];
  instructions?: string;
}

// ── Fees and payments ──────────────────────────────────────────────────────

export type FeeBasis = 'one_off' | 'per_week' | 'per_month';

export const FEE_BASIS_LABEL: Record<FeeBasis, string> = {
  one_off: 'once',
  per_week: 'per week',
  per_month: 'per month',
};

export interface FeeItem {
  id: string;
  label: string;
  amount: number;
  basis: FeeBasis;
}

export type PaymentTerms = 'full_package' | 'first_period';

/**
 * The two plans the family chooses between on the signing link (owner,
 * 14 Dec 2026): the same weekly rate, paid up front for the whole period,
 * renewed before it ends. Monthly = 4 weeks.
 */
export const PLAN_OPTIONS = [
  { id: '2_weekly', label: '2-weekly plan', weeks: 2 },
  { id: 'monthly', label: 'Monthly plan', weeks: 4 },
] as const;
export type PlanChoiceId = typeof PLAN_OPTIONS[number]['id'];

export interface HomeCareFees {
  /** Practice coordination / admin fee. */
  coordinationFee?: { amount: number; basis: FeeBasis };
  /** Estimated consumables. */
  consumables?: { amount: number; basis: FeeBasis };
  otherItems?: FeeItem[];
  terms?: PaymentTerms;
  /** With 'first_period': how many weeks are paid before care starts (and then each period in advance). */
  periodWeeks?: number;
  /** The family chooses a 2-weekly or monthly plan on the signing link (each paid up front, then renewed). */
  planOptions?: boolean;
  /** The plan the family chose and signed (set when the signature is accepted). */
  planChoice?: PlanChoiceId;
  notes?: string;
}

export const PAYMENT_METHODS = ['cash', 'transfer', 'pos'] as const;
export type PaymentMethod = typeof PAYMENT_METHODS[number];
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = { cash: 'Cash', transfer: 'Bank transfer', pos: 'POS' };

export interface HomeCarePayment {
  id: string;
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  method: PaymentMethod;
  reference?: string;
  receivedBy: string;
  receivedByName?: string;
  note?: string;
  recordedAt: string;
  /** Voided payments are kept, never deleted, and do not count. */
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
}

// ── The signed agreement ───────────────────────────────────────────────────

export const SIGNER_CAPACITIES = ['patient', 'parent_guardian', 'relative', 'legal_representative'] as const;
export type SignerCapacity = typeof SIGNER_CAPACITIES[number];
export const SIGNER_CAPACITY_LABEL: Record<SignerCapacity, string> = {
  patient: 'The patient',
  parent_guardian: 'Parent / legal guardian',
  relative: 'Relative / next of kin',
  legal_representative: 'Legally authorised representative',
};

export const CHILD_ASSENT = ['given', 'declined', 'unable'] as const;
export type ChildAssent = typeof CHILD_ASSENT[number];

/**
 * Agreement v3: who may sign for an adult who cannot decide, when no one is
 * legally authorised — next of kin in THIS order (the server checks the ids).
 */
export const NEXT_OF_KIN_ORDER = [
  { id: 'spouse', label: 'Spouse (husband or wife)' },
  { id: 'adult_child', label: 'Adult son or daughter' },
  { id: 'parent', label: 'Parent' },
  { id: 'adult_sibling', label: 'Adult brother or sister' },
] as const;
export type NextOfKinRank = typeof NEXT_OF_KIN_ORDER[number]['id'];

/**
 * Agreement v3: a patient of 16 or 17 signs as well as the parent / guardian
 * (who gives the legal consent), or the parent / guardian says why they cannot.
 */
export interface YoungPersonSignature {
  name?: string;
  signature?: { mime: 'image/png'; data: string };
  unable?: boolean;
  /** Required when unable. */
  unableReason?: string;
}

export interface SignerDetails {
  name: string;
  capacity: SignerCapacity;
  relationship?: string;
  /** Why the patient is not signing (anyone but the patient). */
  reasonPatientNotSigning?: string;
  phone?: string;
  /** Child: the signer confirms they hold parental responsibility. */
  parentalResponsibility?: boolean;
  /** Child of ASSENT_AGE or more: the child's own agreement. */
  childAssent?: ChildAssent;
  /** Adult signed for by someone else: does the patient lack capacity to decide? */
  patientLacksCapacity?: boolean;
  /** What makes the signer think so (required when patientLacksCapacity). */
  capacityConcern?: string;
  /** v3, a relative signing for an adult who cannot decide: their place in NEXT_OF_KIN_ORDER. */
  kinRank?: NextOfKinRank;
  /** v3, with kinRank: no one higher in the order is available and willing to sign. */
  noHigherKin?: boolean;
}

export interface SignedAgreement {
  agreementVersion: string;
  /** SHA-256 of canonicalJson(the plan + agreement document shown). */
  contentHash: string;
  signer: SignerDetails;
  clauses: string[];
  /** PNG data URL of the signature. */
  signatureDataUrl: string;
  /** Server time of the submission. */
  signedAt: string;
  device?: string;
  ip?: string | null;
  /** The browser the server saw (home_care_submissions.user_agent); absent on agreements accepted before v3. */
  userAgent?: string | null;
  /** v3: the 16- or 17-year-old patient's own signature (or why they could not sign). */
  youngPerson?: YoungPersonSignature;
  shareId: string;
  submissionId: string;
  acceptedBy: string;
  acceptedByName?: string;
  acceptedAt: string;
}

/** One renewal of the chosen plan: the period it pays for and the payment. */
export interface PlanRenewal {
  id: string;
  plan: PlanChoiceId;
  /** YYYY-MM-DD, inclusive. */
  periodStart: string;
  periodEnd: string;
  amount: number;
  paymentId: string;
  at: string;
  by: string;
  byName: string;
}

// ── Status ─────────────────────────────────────────────────────────────────

export const ENROLMENT_STATUSES = [
  'draft', 'team_invited', 'fees_received', 'plan_sent', 'signed', 'paid', 'active', 'completed', 'withdrawn',
] as const;
export type EnrolmentStatus = typeof ENROLMENT_STATUSES[number];

export const STATUS_LABEL: Record<EnrolmentStatus, string> = {
  draft: 'Draft',
  team_invited: 'Team invited',
  fees_received: 'Fees received',
  plan_sent: 'Plan sent to patient',
  signed: 'Signed by patient',
  paid: 'Paid — ready to start',
  active: 'Active',
  completed: 'Completed',
  withdrawn: 'Withdrawn',
};

export interface StatusEvent {
  status: EnrolmentStatus | 'note';
  at: string;
  by?: string;
  byName?: string;
  note?: string;
}

export interface PatientLinkInfo {
  shareId: string;
  sentAt: string;
  expiresAt: string;
  contentHash: string;
  sentBy?: string;
}

// ── The enrolment ──────────────────────────────────────────────────────────

export interface HomeCareEnrolment {
  id: string;
  patientId: string;
  hospitalId?: string;
  /** Kept current from lifecycle.deriveStatus on every save (indexed). */
  status: EnrolmentStatus;
  coordinatorId?: string;
  coordinatorName?: string;
  coordinatorPhone?: string;
  team: TeamMember[];
  address: HomeAddress;
  schedule: HomeCareSchedule;
  plan: ManagementPlan;
  diet: DietPlanLink;
  fees: HomeCareFees;
  payments: HomeCarePayment[];
  /** Kept current on save (the server checks them before 'active'). */
  requiredUpfront?: number;
  paidTotal?: number;
  patientLink?: PatientLinkInfo | null;
  agreement?: SignedAgreement | null;
  /** The needs assessment (missing on enrolments made before this step). */
  assessment?: NeedsAssessment | null;
  /** The application this enrolment came from (home_care_applications.id). */
  applicationId?: string;
  history: StatusEvent[];
  /** Plan options: each renewal paid (a further period of the chosen plan). Never read by a link document. */
  renewals?: PlanRenewal[];
  /** The period end (YYYY-MM-DD) a renewal reminder was last sent for. */
  renewalReminderSentFor?: string;
  renewalReminderSentAt?: string;
  notes?: string;
  activatedAt?: string;
  completedAt?: string;
  withdrawnAt?: string;
  withdrawnReason?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

// ── Practice settings (per device) ─────────────────────────────────────────

export interface HomeCareSettings {
  practiceName: string;
  practiceAddress: string;
  practicePhone: string;
  practiceEmail: string;
  practiceWhatsApp: string;
  /** Payment instructions shown on the patient link. */
  bankName: string;
  accountName: string;
  accountNumber: string;
  paymentNote: string;
  /** The home assessment fee quoted on the application's welcome page (N; 0 = none). */
  assessmentFee: number;
  /** Default coordination fee for a new enrolment. */
  defaultCoordinationFee: number;
  defaultCoordinationBasis: FeeBasis;
  /** Notice the patient gives to cancel a visit without charge (hours). */
  visitCancellationHours: number;
  /** Notice to end the agreement (days). */
  terminationNoticeDays: number;
  /** Refunds are made within this many days. */
  refundDays: number;
  /** Complaints go to this person / role. */
  complaintsContact: string;
  /** The national emergency number. */
  emergencyNumber: string;
  /** Where disputes are heard. */
  disputeVenue: string;
  /** The named safeguarding lead (children and vulnerable adults). */
  safeguardingLead: string;
  safeguardingPhone: string;
}

/**
 * The settings shared by every device of a hospital (Dexie homeCareSettings,
 * synced to home_care_settings): one row per hospital, id = the hospital's id,
 * or 'practice' when the user has no hospital. Last write wins by updatedAt.
 */
export interface SharedHomeCareSettings {
  id: string;
  hospitalId?: string;
  settings: HomeCareSettings;
  /** The app user who last changed them (set by the server too). */
  updatedBy: string;
  updatedByName?: string;
  createdAt: string;
  updatedAt: string;
}

// ── The public links ───────────────────────────────────────────────────────

export type LinkKind = 'member' | 'patient';

/** What a team member's link shows: the minimum necessary information. */
export interface MemberLinkDocument {
  kind: 'member';
  practice: { name: string; phone?: string; email?: string };
  patient: {
    name: string;
    age?: string;
    sex?: string;
    address?: string;
    landmark?: string;
    lga?: string;
    accessNotes?: string;
    whoIsHome?: string;
    diagnosisSummary: string[];
    allergies: string[];
    ageGroup: 'child' | 'adult' | 'older' | 'unknown';
    weightKg?: number;
  };
  /** Age-specific precautions for this patient (children, older people). */
  agePrecautions: { title: string; points: string[] }[];
  /** Sickle cell (everyone) and HIV (only members it is shared with). */
  conditions: { title: string; points: string[] }[];
  safeguarding?: { lead?: string; phone?: string };
  member: {
    id: string;
    name: string;
    role: string;
    duties?: string;
    visitsPerWeek?: number;
    /** Only when the member works fewer weeks than the package (from the start of care). */
    weeks?: number;
    visitMinutes?: number;
    visitPattern?: string;
    registrationBody?: string;
    registrationNumber?: string;
    feePerVisit?: number;
    isLead?: boolean;
    /** A registration number is required to accept (registered professions). */
    registrationRequired: boolean;
  };
  schedule: { startDate?: string; endDate?: string; reviewDate?: string };
  interventions: string[];
  coordinator: { name?: string; phone?: string };
  escalation: { sign: string; action: string; urgency: string }[];
  nearestFacility?: string;
  infectionPrevention: string[];
  documentation: string[];
  standards: { title: string; points: string[] }[];
  confirmations: { id: string; text: string }[];
}

/** What the patient / relative link shows. */
export interface PatientLinkDocument {
  kind: 'patient';
  practice: { name: string; address?: string; phone?: string; email?: string; whatsapp?: string };
  patient: {
    name: string;
    hospitalNumber?: string;
    address?: string;
    /** Decides who may sign (a child: a parent or legal guardian only). */
    ageGroup: 'child' | 'adult' | 'older' | 'unknown';
    /** A child of 7 or more: their assent is recorded too. */
    assentExpected: boolean;
  };
  /**
   * Agreement v3 on (absent on v1 / v2 documents, whose hash must not change):
   * youngPersonSigns — the patient is 16 or 17 and signs too;
   * nextOfKinOrder — a relative signing for an adult who cannot decide gives
   * their place in NEXT_OF_KIN_ORDER and confirms no one higher is available.
   */
  signingRules?: { youngPersonSigns: boolean; nextOfKinOrder: boolean };
  /** Plan options on: which plan this document is (absent otherwise, so older hashes do not change). */
  planOption?: { id: PlanChoiceId; label: string; weeks: number; total: number };
  safeguarding: { lead?: string; phone?: string };
  plan: { title: string; lines: string[] }[];
  team: { role: string; name: string; visitsPerWeek?: number; feePerVisit?: number; isLead?: boolean; /** Only when the member works fewer weeks than the package. */ weeks?: number }[];
  schedule: { startDate?: string; endDate?: string; reviewDate?: string; weeks: number; visitsPerWeek: number };
  fees: {
    lines: { label: string; amount: number; note?: string }[];
    perWeek: number;
    perVisitAverage: number;
    packageTotal: number;
    requiredUpfront: number;
    upfrontLabel: string;
    weeks: number;
    /** Agreement v2 on: what the fees do NOT cover (medicines, laboratory…). Absent on v1 links, whose hash must not change. */
    excludedNotice?: string;
  };
  payment: { bankName?: string; accountName?: string; accountNumber?: string; note?: string };
  agreement: {
    version: string;
    title: string;
    sections: { id: string; title: string; paragraphs: string[] }[];
    clauses: { id: string; text: string }[];
    reviewNotice: string;
  };
}

export type LinkDocument = MemberLinkDocument | PatientLinkDocument;

/** The frozen snapshot stored with a link. `document` is what the hash covers. */
export interface LinkSnapshot {
  v: 1;
  kind: LinkKind;
  snapshotAt: string;
  contentHash: string;
  document: LinkDocument;
  /**
   * Plan options on (patient links): one complete document per plan, each with
   * its own hash. `document` / `contentHash` are the first option, so an
   * older page still opens it.
   */
  options?: { id: PlanChoiceId; label: string; weeks: number; total: number; contentHash: string; document: PatientLinkDocument }[];
}

/** A team member's submission. */
export interface MemberSubmissionPayload {
  v: 1;
  kind: 'member';
  decision: 'accept' | 'decline';
  name: string;
  phone: string;
  registrationBody?: string;
  registrationNumber?: string;
  feePerVisit?: number;
  availability?: string;
  notes?: string;
  declineReason?: string;
  confirmations: string[];
  device?: string;
}

/** The patient's (or relative's) signature. */
export interface PatientSubmissionPayload {
  v: 1;
  kind: 'patient';
  signer: SignerDetails;
  clauses: string[];
  signature: { mime: 'image/png'; data: string };
  agreementVersion: string;
  contentHash: string;
  device?: string;
  /** Only when the document's signingRules.youngPersonSigns. */
  youngPerson?: YoungPersonSignature;
  /** Only on a link with plan options: the plan chosen (contentHash is that plan's document). */
  planChoice?: PlanChoiceId;
}

export type SubmissionPayload = MemberSubmissionPayload | PatientSubmissionPayload;
