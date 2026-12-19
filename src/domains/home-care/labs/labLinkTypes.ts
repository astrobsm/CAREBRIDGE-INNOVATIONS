/**
 * The lab link (owner's choice, 19 Dec 2026): each lab team member has their
 * own link and PIN for one home-care patient. They see the patient's home-care
 * lab requests, mark "sample collected" (time and place) and enter each
 * result; the results go straight into the request (the Laboratory page, the
 * trend charts), marked "entered on the lab link by <name>".
 *
 * Types and constants only: shared by the EMR, the public lab page and the
 * tests (the public page must import nothing of the EMR). The server checks
 * the same (supabase/migrations/20261230100000_home_care_role_links.sql).
 */

/** A GPS fix from the phone, or why there is none (the same shape as the visit link's). */
export type LabLocation = { lat: number; lng: number; accuracyM: number } | { error: 'denied' | 'unavailable' | 'timeout' | 'unsupported' };

export interface LabLinkDocument {
  kind: 'lab_link';
  practice: { name: string; phone?: string };
  patient: {
    name: string;
    address?: string;
    landmark?: string;
    accessNotes?: string;
    whoIsHome?: string;
    home?: { lat: number; lng: number };
  };
  /** The plan's lab schedule in words ("Full blood count every week, sample taken by ..."). */
  schedule: string[];
  coordinator: { name?: string; phone?: string };
  emergencyNumber: string;
}

export interface LabLinkSnapshot {
  v: 1;
  kind: 'lab_link';
  snapshotAt: string;
  contentHash: string;
  document: LabLinkDocument;
}

/** A test of a request, as the lab link reads it (no clinical notes). */
export interface LabLinkTest {
  id: string;
  name: string;
  specimen?: string;
  unit?: string;
  referenceRange?: string;
  result?: string;
  isAbnormal?: boolean;
  notes?: string;
  enteredOnLabLink?: boolean;
  uploadedByName?: string;
}

export type LabRequestStatus = 'pending' | 'collected' | 'processing' | 'completed' | 'cancelled';

export interface LabLinkRequest {
  id: string;
  status: LabRequestStatus | null;
  requested_at: string | null;
  collected_at: string | null;
  completed_at: string | null;
  updated_at: string | null;
  tests: LabLinkTest[];
}

export interface LabResultEntry { testId: string; result: string; isAbnormal?: boolean; notes?: string }

export interface LabEntryPayload {
  v: 1;
  kind: 'lab_entry';
  clientEntryId: string;
  requestId: string;
  action: 'collected' | 'results';
  /** When, on the phone's clock (ISO). */
  doneAt: string;
  deviceSubmittedAt: string;
  doneBy: string;
  location?: LabLocation;
  results?: LabResultEntry[];
  note?: string;
}

/** An entry as the lab page and the coordinator read it back. */
export interface LabEntry {
  id: string;
  client_entry_id?: string;
  request_id: string;
  action: 'collected' | 'results';
  done_at: string;
  done_by_name: string;
  note?: string | null;
  results?: LabResultEntry[] | null;
  flags?: string[];
}

export const LAB_LIMITS = { nameMax: 120, noteMax: 500, resultMax: 60, resultNotesMax: 200, results: 30, payloadMax: 12000, perDay: 60, maxAgeHours: 72 } as const;
export const MAX_OPEN_LAB_LINKS = 6;
