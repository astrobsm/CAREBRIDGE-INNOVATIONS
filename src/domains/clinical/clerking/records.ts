/**
 * Stored shapes for structured clerking: the encounter's clerking block and
 * the problem list / plan items it feeds.
 *
 * The clerking itself is not a separate table. It rides on the existing
 * ClinicalEncounter row (field `clerking`), and its prose is written into the
 * encounter's ordinary free-text fields, so every existing reader — the
 * encounter PDF, the clinical summary, the discharge summary — sees a normal
 * encounter. What is stored here is what makes it reviewable, signable and
 * trackable.
 *
 * Status flow: draft → pending_review (author cannot sign) → signed; a signer
 * may go straight to signed. entered_in_error withdraws everything it fed.
 * Every update carries `version`, so two people editing the same draft on two
 * devices cannot silently overwrite each other.
 */
import type { ClerkingData, Suggestion } from './types';
import type { FollowUpData } from './engine';
import type { ClerkingReview } from './nurseClerking';
import type { ProblemPathway } from '../stagedCare/pathwayEngine';

export type ClerkingKind = 'initial' | 'follow_up';
export type ClerkingStatus = 'draft' | 'pending_review' | 'signed' | 'entered_in_error';

export interface StructuredClerking {
  kind: ClerkingKind;
  status: ClerkingStatus;
  /** ClerkingData for an initial clerking, FollowUpData for a follow-up. */
  data: ClerkingData | FollowUpData;
  suggestions: Suggestion[];
  /** Compact digest for lists and the summary: complaints, red flags, accepted items. */
  summary: Record<string, any>;
  narrative: string;
  version: number;
  parentEncounterId?: string;
  createdBy: string;
  createdByName?: string;
  createdByRole?: string;
  submittedAt?: string;
  signedBy?: string;
  signedByName?: string;
  signedAt?: string;
  errorReason?: string;
  /**
   * A few paragraphs of plain clinical prose, written from the structured
   * data by the app (clerking/summary.ts) or by Claude on request, and then
   * editable. Optional: clerkings saved before it existed have none, and
   * signing creates the app one when it is missing.
   */
  proseSummary?: ProseSummary;
  /**
   * The doctor's review of a clerking written by someone who cannot sign
   * (nurse's clerking, clerking/nurseClerking.ts): what was sent, returns
   * with comments, who approved it and what they changed.
   */
  review?: ClerkingReview;
}

export interface ProseSummary {
  text: string;
  source: 'app' | 'claude';
  /** The clinician changed the text after it was written. */
  edited: boolean;
  at: string;
  by?: string;
}

export const PROBLEM_STATUSES = ['active', 'improving', 'worsening', 'resolved', 'ruled_out', 'withdrawn'] as const;
export const PLAN_STATUSES = ['pending', 'in_progress', 'done', 'not_done', 'stopped', 'withdrawn'] as const;
export type ProblemStatus = typeof PROBLEM_STATUSES[number];
export type PlanStatus = typeof PLAN_STATUSES[number];

export interface TrackedReview { status?: string; note?: string | null; at?: string; by?: string | null; encounterId?: string }

/**
 * A diagnosis the clinician ACCEPTED in a clerking — tracked until resolved
 * or ruled out. Keyed by (encounterId, suggestionId): resubmitting never
 * duplicates, and an un-accepted suggestion is withdrawn rather than deleted.
 */
export interface ClinicalProblem {
  id: string;
  patientId: string;
  hospitalId?: string;
  encounterId: string;
  suggestionId: string;
  label: string;
  reasons: string[];
  dangerous: boolean;
  source?: string;
  status: ProblemStatus;
  lastReview?: TrackedReview | null;
  /**
   * The staged care pathway this problem follows and its current stage
   * (stagedCare/pathwayEngine.ts; Supabase clinical_problems.pathway JSONB,
   * migration 20261201100000_staged_care.sql). Changed by doctors only.
   */
  pathway?: ProblemPathway;
  createdAt: string;
  updatedAt: string;
}

/** An investigation or treatment the clinician ACCEPTED — tracked until done or stopped. */
export interface ClinicalPlanItem {
  id: string;
  patientId: string;
  hospitalId?: string;
  encounterId: string;
  suggestionId: string;
  kind: 'investigation' | 'treatment';
  text: string;
  reason?: string;
  priority?: string;
  source?: string;
  status: PlanStatus;
  lastReview?: TrackedReview | null;
  /**
   * The tracked problem this investigation / treatment is for. Linked at
   * signing (problemTracking.linkPlanItems) and re-assignable from the
   * problem view. undefined = never linked; null = the clinician unlinked it
   * on purpose, so automatic linking leaves it alone.
   */
  problemId?: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── Per-problem progress ───────────────────────────────────────────────────

export const PROGRESS_KINDS = ['intervention', 'response', 'complication', 'review', 'note'] as const;
export const PROGRESS_RESPONSES = ['improved', 'unchanged', 'worse', 'resolved', 'adverse_effect'] as const;
export const COMPLICATION_SEVERITIES = ['mild', 'moderate', 'severe'] as const;
export type ProgressKind = typeof PROGRESS_KINDS[number];
export type ProgressResponse = typeof PROGRESS_RESPONSES[number];
export type ComplicationSeverity = typeof COMPLICATION_SEVERITIES[number];

/**
 * One dated event in the course of a problem (Dexie `problemProgress`,
 * Supabase `problem_progress`): an intervention, the response to it, a
 * complication, a review, or a note. Without problemId it is a general
 * progress note on the patient. Entries accumulate; a problem's lastReview
 * only mirrors the newest one that set a status.
 */
export interface ProblemProgressEntry {
  id: string;
  patientId: string;
  hospitalId?: string;
  problemId?: string;
  encounterId?: string;
  /** When the event happened (not when it was typed). */
  at: string;
  kind: ProgressKind;
  intervention?: string;
  /** The tracked plan item the intervention carried out, when there is one. */
  interventionPlanItemId?: string;
  response?: ProgressResponse;
  /**
   * From a follow-up's complication screen (clerking/conditionFollowUp.ts)
   * also the template complication id, its condition, whether it is a red
   * flag and the template's action (inside the complication JSONB: no migration).
   */
  complication?: {
    name: string; anticipated: boolean; severity: ComplicationSeverity;
    templateId?: string; conditionId?: string; redFlag?: boolean; action?: string;
  };
  /** The problem's status after this entry (changes the problem when set). */
  status?: ProblemStatus;
  note?: string;
  /** Stage B: clinical photographs attached to the entry (patientPhotos ids). */
  photoIds?: string[];
  /** Stage B: the patient-page ward round that wrote this entry (one id per save). */
  roundId?: string;
  /** Stage B: the ward round's tasks for the day (on its general note entry). */
  tasks?: string[];
  authorId: string;
  authorName?: string;
  authorRole?: string;
  createdAt: string;
  updatedAt: string;
}
