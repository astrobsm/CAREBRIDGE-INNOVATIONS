/**
 * Structured clinical clerking — shared types.
 *
 * Everything the clerking forms show (complaints, questions, answers,
 * examination findings, differentials) is DATA in this folder. The forms, the
 * narrative generator and the rule-based suggestion engine all read the same
 * data, so a question added here appears everywhere at once.
 *
 * HOW THIS RELATES TO THE GUIDED HISTORY
 * ../data/encounterTemplates.ts is the single-complaint guided history of the
 * classic encounter form (TIME, IWGDF, SOCRATES templates). This is the full
 * structured clerking: several complaints, the whole history, examination,
 * red flags and rule-based differentials, with a draft / review / sign
 * lifecycle. Both write prose into the same ClinicalEncounter fields, so every
 * existing reader (PDF, discharge summary, clinical summary) works on either.
 *
 * Absent / not assessed / unknown are different things and are kept apart:
 * an unanswered question is simply absent from `answers` and is reported as
 * "not documented"; "None", "No" and "Unknown" are real answers the clinician
 * chose.
 */

/**
 * 'wound_rows': one row per wound at the sites chosen in `wound_site` (side,
 * stage from `options`, clinical phase), kept as readable strings (woundSites.ts).
 */
export type FieldType = 'select' | 'multiselect' | 'text' | 'number' | 'textarea' | 'wound_rows';

export interface Question {
  id: string;
  label: string;
  type: FieldType;
  options?: string[];
  unit?: string;
  placeholder?: string;
  /**
   * Show only when another question in the same scope is answered as stated
   * (engine: isVisible). `{ q, in }`: one of these answers (any of a
   * multi-answer); `{ q, notIn }`: answered with something other than these
   * ("Response to treatment" unless the treatment was None / Unknown);
   * `{ q, gte }` / `{ q, lte }`: a numeric answer at least / at most; `{ q }`
   * alone: answered at all; `{ anyOf: [...] }`: any of several conditions.
   */
  showIf?: ShowIf;
  /**
   * 'patient': the question is about the patient, not the complaint
   * (diabetes, sickle cell disease, carer, continence…). It is asked once
   * for all the complaints, in the "About the patient" section, and its
   * answer is kept in every complaint's answers (engine: setSharedAnswer).
   * Questions in profiles.ts PATIENT_LEVEL_IDS are treated the same way.
   */
  scope?: 'patient';
  /**
   * Options narrowed by another question in the same scope: while `q` holds
   * one of the keys, only that key's options are offered (plus the saved
   * answer, so it is never hidden). With `q` unanswered or holding any other
   * value, every option is offered. Engine: visibleOptions.
   */
  optionsIf?: { q: string; options: Record<string, string[]> };
  /** Answers that are red flags (highlighted, surfaced in the summary). */
  redFlags?: string[];
  hint?: string;
  /**
   * The answer this question takes from other answers in its section and the
   * patient's age, sex and height (eGFR from the creatinine). Filled while the
   * box is empty or still holds the derived value; a typed value is kept.
   * Applied by the examination editor (templateEngine.applyDerived).
   */
  derive?: (answers: Record<string, any>, ctx?: DeriveContext) => string | number | undefined;
  /** With `derive`: an emptied box takes the derived value again. */
  deriveRefill?: boolean;
}

/** One condition of Question.showIf. With no `in` / `notIn` / `gte` / `lte`: shown once `q` is answered. */
export interface ShowIfCond {
  q: string;
  in?: string[];
  notIn?: string[];
  gte?: number;
  lte?: number;
}
export type ShowIf = ShowIfCond | { anyOf: ShowIfCond[] };

export interface QuestionModule {
  id: string;
  title: string;
  questions: Question[];
}

/**
 * How a complaint (or its system) adapts a shared question without copying
 * its module (profiles.ts). Option text the differential rules match on is
 * never renamed: a profile only chooses which options are offered. A saved
 * answer outside the offered list is still shown (engine: visibleOptions), and
 * a hidden question that already has an answer is still shown.
 */
export interface QuestionTailor {
  /** Replace the option list. */
  options?: string[];
  /** Add options (placed before None / Unknown / Other). */
  addOptions?: string[];
  /** Remove options. */
  removeOptions?: string[];
  /** Not asked for this complaint. */
  hide?: boolean;
  label?: string;
  hint?: string;
  showIf?: ShowIf;
  /** Extra red-flag answers for this complaint. */
  redFlags?: string[];
}

export interface ComplaintProfile {
  tailor?: Record<string, QuestionTailor>;
  /** Questions asked first within their module, in this order (the most discriminating and red-flag questions). */
  first?: string[];
}

export interface Complaint {
  id: string;
  label: string;
  system: string;
  synonyms?: string[];
  /** Question modules beyond the general symptom analysis. */
  modules: string[];
  /** Focused examination sections relevant to this complaint. */
  exams: string[];
  /** Differential diagnosis rule ids to consider. */
  differentials?: string[];
}

/** A selected presenting complaint with its answers. */
export interface ComplaintEntry {
  uid: string;
  complaintId: string;      // catalogue id, or 'other'
  label: string;            // display text (free text for 'other')
  duration?: { value: number | null; unit: string };
  answers: Record<string, string | string[] | number>;
  /**
   * Question modules Claude drafted for a condition with no template
   * (clerkingPlan/aiFields.ts): validated against this file's Question shape,
   * shown labelled "AI-drafted fields", editable, and approved by a clinician.
   * Answers go into `answers` like any other module's.
   */
  aiFields?: {
    modules: QuestionModule[];
    status: 'draft' | 'approved';
    draftedAt: string;
    approvedBy?: string;
    approvedAt?: string;
    source: string;
  };
  /**
   * Treatment so far for this complaint (stagedCare/priorTreatment.ts): treated
   * here / elsewhere, each previous intervention with its implants and outcome,
   * where things stand, and a proposed staged pathway. Inside the clerking JSONB.
   */
  priorTreatment?: PriorTreatment;
  /**
   * Combination sections (combinations.ts) the clinician dismissed as not
   * relevant. Kept the same on every complaint of the clerking, like the
   * answers to patient-level questions.
   */
  dismissedCombos?: string[];
}

export type FindingStatus = 'present' | 'absent' | 'not_assessed' | 'unable';

export interface ExamSection {
  id: string;
  title: string;
  questions: Question[];
}

export interface DifferentialRule {
  id: string;
  label: string;
  icd10?: string;
  /** Can't-miss diagnosis: shown with a warning whenever considered. */
  dangerous?: boolean;
  /** Feature → weight; key is "<scope>.<questionId>" with matching answers. */
  /**
   * Answers that record the same fact (a CRP ticked in the history and a CRP
   * entered in Results) share a `group`: the group scores once.
   */
  supports: Array<{ key: string; any: string[]; weight: number; reason: string; group?: string }>;
  against?: Array<{ key: string; any: string[]; weight: number; reason: string; group?: string }>;
  /**
   * Entered results (`lab.*` keys) are diagnostic on their own for this rule
   * (hyperkalaemia, DKA, AKI…), so they may bring it in for any complaint.
   * Otherwise a lab adds weight but never, by itself, pulls in a diagnosis
   * unrelated to the chosen complaints (a high CRP is not septic arthritis).
   */
  labDiagnostic?: boolean;
  investigations: string[];
  management: string[];
  /** Only for this sex (e.g. testicular torsion: male). Never suggested for the other sex; when the sex is not recorded, only if linked to a chosen complaint. */
  sex?: 'male' | 'female';
  /** Only within this age range (years), when the age is known. */
  minAgeYears?: number;
  maxAgeYears?: number;
}

import type { ClerkingRiskScores } from '../../riskScores/clerkingRisk';
import type { DeriveContext } from '../data/encounterModel';
import type { ConfirmedReaction } from '../../riskScores/records';
import type { PriorTreatment } from '../stagedCare/priorTreatment';
import type { StagedCarePlanInput } from '../stagedCare/pathwayEngine';

export interface Medication { name: string; dose?: string; route?: string; frequency?: string; indication?: string; adherence?: string }
export interface Allergy { substance: string; reaction?: string; severity?: string; certainty?: string }

export interface ClerkingData {
  version: 1;
  source: { informant: string; reliability: string };
  complaints: ComplaintEntry[];
  history: Record<string, any>;          // pmh, psh, family, social, gyn, ros …
  medications: Medication[];
  medicationStatus?: 'documented' | 'none' | 'unknown';
  allergyStatus?: 'not_asked' | 'nkda' | 'has_allergies' | 'unable';
  allergies: Allergy[];
  exam: Record<string, Record<string, string | string[] | number>>;   // section id → answers
  vitals: Record<string, number | string>;
  impression?: string;
  /** Caprini and Braden scored in the clerking (riskScores/clerkingRisk.ts); rows are written at signing. */
  riskScores?: ClerkingRiskScores;
  /** Confirmed adverse reactions known when the clerking was written (riskScores/adverseEvents.ts): the plan reads them. */
  adverseReactions?: ConfirmedReaction[];
  /**
   * The patient's staged pathways with their gate state, put here by the
   * follow-up form for the plan (stagedCare/pathwayEngine.ts
   * stagedCarePlanLines): next-stage actions when the gates are met, gate
   * investigations when not. Not stored by the initial clerking.
   */
  stagedCare?: StagedCarePlanInput[];
}

/** A suggestion awaiting the clinician's decision. */
export interface Suggestion {
  id: string;
  kind: 'differential' | 'investigation' | 'treatment';
  text: string;
  reasons: string[];
  against?: string[];
  source: 'rules' | 'ai';
  dangerous?: boolean;
  priority?: 'urgent' | 'routine';
  decision: 'pending' | 'accepted' | 'rejected';
  edited?: string;
}

export interface FollowUpProblemReview {
  problemId: string;
  label: string;
  status: 'improved' | 'unchanged' | 'worse' | 'resolved' | 'not_reviewed';
  note?: string;
}
export interface FollowUpPlanReview {
  itemId: string;
  text: string;
  status: 'done' | 'in_progress' | 'not_done' | 'stopped' | 'not_reviewed';
  note?: string;
}
