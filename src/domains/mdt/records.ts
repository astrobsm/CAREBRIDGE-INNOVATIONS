/**
 * MDT entries: the written review of a doctor from another specialty who was
 * invited to see the patient (Dexie `mdtEntries`, Supabase `mdt_entries`).
 *
 * This is NOT the MDT meeting (src/services/mdtService.ts, Dexie
 * `mdtMeetings`): a meeting is scheduled in the app and its members are app
 * users. An MDT entry is what the invited doctor wrote, recorded by our own
 * staff, typed or read from a photograph of the note. When the review came out
 * of an MDT meeting in the app, `mdtMeetingId` links the two.
 *
 * Nothing in an entry changes the patient's medicines by itself. The entry's
 * prescription is compared with the patient's current medicines
 * (reconcile.ts); the proposal is approved line by line by a doctor
 * (`harmonisation`), and only then are the prescriptions and the medication
 * chart changed (service.ts), each change shown before it is written.
 */

export const MDT_SETTINGS = ['ward', 'clinic', 'theatre', 'emergency', 'icu', 'virtual', 'other'] as const;
export type MdtSetting = typeof MDT_SETTINGS[number];

export const MDT_SETTING_LABEL: Record<MdtSetting, string> = {
  ward: 'Ward', clinic: 'Clinic', theatre: 'Theatre', emergency: 'Emergency', icu: 'ICU / HDU', virtual: 'Virtual / phone', other: 'Other',
};

/** Specialties offered in the form (free text is accepted too). */
export const MDT_SPECIALTIES = [
  'Internal medicine', 'Cardiology', 'Nephrology', 'Endocrinology', 'Haematology', 'Infectious diseases', 'Neurology',
  'Psychiatry', 'Paediatrics', 'Anaesthesia', 'Obstetrics & gynaecology', 'General surgery', 'Orthopaedics', 'Urology',
  'Vascular surgery', 'Oncology', 'Dermatology', 'Rheumatology', 'Physiotherapy', 'Dietetics', 'Pharmacy', 'Radiology', 'Other',
] as const;

/** What the MDT doctor wrote about a medicine. */
export const MDT_RX_ACTIONS = ['start', 'continue', 'change', 'stop'] as const;
export type MdtRxAction = typeof MDT_RX_ACTIONS[number];

export interface MdtPrescriptionLine {
  id: string;
  action: MdtRxAction;
  drug: string;
  dose?: string;
  route?: string;
  frequency?: string;
  duration?: string;
  indication?: string;
  note?: string;
  /** Read from a scan and part of it could not be read: the clinician must check it. */
  unreadable?: boolean;
}

export type AdviceKind = 'recommendation' | 'investigation';

/** The clinician's decision on one recommendation / investigation advised. */
export interface AdviceDecision {
  decision: 'accepted' | 'rejected';
  /** The plan item it became (clinicalPlanItems). */
  planItemId?: string;
  problemId?: string;
  /** Edited wording, when the clinician changed it before accepting. */
  text?: string;
  by: string;
  byName?: string;
  at: string;
}

export interface MdtAdvice {
  id: string;
  text: string;
  unreadable?: boolean;
  decision?: AdviceDecision;
}

// ── Harmonisation (reconcile.ts builds the proposal) ───────────────────────

export type HarmonisedAction = 'continue' | 'start' | 'stop' | 'change';
export type FlagSeverity = 'info' | 'caution' | 'major' | 'contraindicated';

export type FlagKind =
  | 'duplicate_drug' | 'duplicate_class' | 'interaction' | 'allergy' | 'renal' | 'hepatic'
  | 'dose_difference' | 'child_dose' | 'unreadable' | 'unmatched' | 'glucose' | 'adverse_reaction'
  /** The prescribing safety check (medications/safety): a condition or allergy the patient was asked about. */
  | 'prescribing_safety'
  /** A medicine against the patient's latest results (medications/safety/resultRules.ts). */
  | 'lab_result';

export interface SafetyFlag {
  id: string;
  kind: FlagKind;
  severity: FlagSeverity;
  message: string;
  /** What to do about it. */
  action?: string;
  /** Proposed line ids the flag is about. */
  lineIds: string[];
  /** The problem involves a medicine the MDT started or changed (not only the existing list). */
  newWithMdt?: boolean;
  /** An antimicrobial combination finding (medications/safety/antibioticCombos.ts): any warning needs a reason. */
  abxCombo?: boolean;
}

/** Where a current medicine was found. */
export type MedSourceKind = 'prescription' | 'chart' | 'clerking_plan' | 'drug_history' | 'comorbidity';

export const MED_SOURCE_LABEL: Record<MedSourceKind, string> = {
  prescription: 'Prescription', chart: 'Medication chart', clerking_plan: 'Treatment plan',
  drug_history: 'Drug history (clerking)', comorbidity: 'Chronic medicine (comorbidity)',
};

export interface MedSource {
  kind: MedSourceKind;
  /** Record id (prescription id, chart id, plan id, encounter id). */
  id?: string;
  /** "Prescription 12 Nov 2026". */
  label: string;
}

export interface MedLineValues {
  drug: string;
  dose?: string;
  route?: string;
  frequency?: string;
  duration?: string;
  indication?: string;
}

export interface ProposedLine extends MedLineValues {
  id: string;
  action: HarmonisedAction;
  /** The medicine as it is now, for a continue / change / stop. */
  before?: MedLineValues;
  /** Where the current medicine was found (empty for a new start). */
  sources: MedSource[];
  /** The MDT prescription line this came from. */
  mdtLineId?: string;
  /** Why the app proposes this action. */
  reason: string;
  /** Drug key in the lexicon (normalised generic), for grouping. */
  key: string;
}

/** The doctor's decision on one proposed line. */
export interface LineApproval {
  lineId: string;
  decision: 'accepted' | 'edited' | 'rejected';
  /** The values the doctor approved, when edited. */
  edited?: Partial<MedLineValues> & { action?: HarmonisedAction };
}

/** One line of the approved, harmonised prescription. */
export interface FinalMedLine extends MedLineValues {
  lineId: string;
  action: HarmonisedAction;
  before?: MedLineValues;
  /** The doctor edited the proposal. */
  edited: boolean;
  /** MDT, current list, or both. */
  origin: 'current' | 'mdt' | 'both';
}

export interface Harmonisation {
  status: 'pending' | 'approved' | 'not_needed';
  /** The proposal as built when the entry was saved (or rebuilt by the doctor). */
  proposedAt: string;
  lines: ProposedLine[];
  flags: SafetyFlag[];
  /** Facts the checks used, shown with the proposal and on the PDF. */
  basis: {
    allergies: string[]; weightKg?: number; ageYears?: number; egfr?: number; hepaticConcern?: string;
    /** When the weight was recorded (ISO), and the age in days: for children's dose suggestions (data/dosing). */
    weightAt?: string; ageDays?: number;
    /** Doctor-confirmed adverse reactions (riskScores/adverseEvents.ts): checked like allergies. */
    adverseReactions?: Array<{ eventId: string; agent: string; drugKey?: string; effects: string[]; severity: string; at: string; reported?: boolean }>;
  };
  approvals?: LineApproval[];
  approvedAt?: string;
  approvedBy?: string;
  approvedByName?: string;
  approvedByRole?: string;
  /** Major / contraindicated flags the doctor acknowledged at approval. */
  acknowledgedFlagIds?: string[];
  final?: FinalMedLine[];
  /** The prescription written at approval, and those it superseded. */
  prescriptionId?: string;
  supersededPrescriptionIds?: string[];
  /** The medication chart rows changed at approval. */
  chartIds?: string[];
  pdfFileName?: string;
}

export interface MdtEntry {
  id: string;
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  /** The in-app MDT meeting this review came from, if any (mdtMeetings). */
  mdtMeetingId?: string;
  specialty: string;
  mdtDoctorName: string;
  mdtDoctorDesignation?: string;
  /** When the MDT doctor reviewed the patient. */
  reviewedAt: string;
  setting: MdtSetting;
  /** Why the review was asked for / the question put to the MDT doctor. */
  reason?: string;
  findings?: string;
  impression?: string;
  diagnoses: string[];
  recommendations: MdtAdvice[];
  investigations: MdtAdvice[];
  prescriptions: MdtPrescriptionLine[];
  followUp?: string;
  inputMode: 'typed' | 'scan';
  /** The photographed note (patientPhotos ids, kind 'document') and what Claude could not read. */
  scan?: { photoIds: string[]; unreadable: string[]; at: string };
  /** Mirrors harmonisation.status (an indexed column, for Today). */
  harmonisationStatus: Harmonisation['status'];
  harmonisation: Harmonisation;
  authorId: string;
  authorName?: string;
  authorRole?: string;
  createdAt: string;
  updatedAt: string;
}

export const ADVICE_OPEN = (a: MdtAdvice) => !a.decision;

/** Recommendations and investigations still waiting for the clinician's decision. */
export const openAdvice = (e: Pick<MdtEntry, 'recommendations' | 'investigations'>) =>
  [...e.recommendations, ...e.investigations].filter(ADVICE_OPEN);
