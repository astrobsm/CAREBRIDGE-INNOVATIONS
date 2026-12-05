/**
 * The weekly report to the patient / family. Type-only.
 *
 * Stored in its own table (home_care_reports; Dexie homeCareReports, synced)
 * rather than inside the enrolment JSON: a report is written weekly for the
 * whole of the care, must never change once sent, and would otherwise grow
 * the enrolment row and race with the coordinator's open edits of the plan.
 */

import type { HivConsent } from './hivConsent';

export interface ReportSection {
  id: 'summary' | 'services' | 'progress' | 'concerns' | 'next' | 'family' | 'help' | 'billing' | (string & {});
  title: string;
  lines: string[];
}

export type Progress = 'improving' | 'stable' | 'worse' | 'unknown';

export interface ReportContent {
  title: string;
  greeting: string;
  sections: ReportSection[];
  closing: string;
  progress: Progress;
  /** For the clinician only (never printed): what was left out and why. */
  notices: string[];
  /** HIV information going to someone other than the patient: the clinician's
   *  confirmation that the patient agreed in writing (never printed). */
  hivConsent?: HivConsent;
  /** Visit photos of the week the clinician chose to include (none unless
   *  ticked; at most MAX_REPORT_PHOTOS): printed in the PDF and shown on the
   *  patient's plan link with the report. */
  photoIds?: string[];
}

export type ReportStatus = 'draft' | 'approved' | 'sent';

export interface HomeCareReport {
  id: string;
  enrolmentId: string;
  patientId: string;
  hospitalId?: string;
  /** YYYY-MM-DD (Lagos). */
  periodStart: string;
  periodEnd: string;
  status: ReportStatus;
  content: ReportContent;
  /** The plain text as sent on WhatsApp. */
  body?: string;
  includeHiv: boolean;
  assisted: boolean;
  recipientName?: string;
  recipientPhone?: string;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  sentAt?: string;
  sentByName?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}
