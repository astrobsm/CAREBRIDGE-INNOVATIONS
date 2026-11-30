/**
 * Shapes shared by the owner's EMR and the public ward-round page:
 *
 *   WardShareSnapshot   what the reviewer sees — frozen on the owner's device
 *                       when the link is made (snapshotBuilder.ts)
 *   WardReviewPayload   what the reviewer sends back — SUGGESTIONS only, held
 *                       as pending until the owner approves (approval.ts)
 *   LIMITS              the size limits, the same numbers the database checks
 *                       in app_ward_share_payload_problem()
 *
 * Types and constants only, no imports: the public page must not reach the EMR.
 */

export const WARD_SNAPSHOT_VERSION = 1;
export const WARD_PAYLOAD_VERSION = 1;

export interface WardSnapPatient {
  name: string;
  /** "45 y" or '' */
  age: string;
  sex: string;
  hospitalNumber?: string;
  hospital?: string;
  ward?: string;
  bed?: string;
  diagnosis?: string;
  /** Day 1 = the day of admission. */
  dayOfAdmission: number | null;
  postOpDay: number | null;
  procedure?: string;
  admittedOn?: string;
}

export interface WardSnapProblem {
  id: string;
  label: string;
  status: string;
  dangerous: boolean;
  lastNote?: string;
  lastAt?: string;
}

export interface WardSnapWound {
  /** monitoredWounds id; the reviewer's entry for this wound carries it back. */
  id: string;
  label: string;
  lastAt?: string;
  lengthCm?: number | null;
  widthCm?: number | null;
  depthCm?: number | null;
  areaCm2?: number | null;
  exudate?: string;
  tissue?: string;
  infectionSigns?: string[];
  dressing?: string;
}

export interface WardSnapPhoto {
  caption?: string;
  takenAt?: string;
  mime: 'image/jpeg';
  /** base64, no data: prefix; a small thumbnail. */
  data: string;
}

export interface WardSnapVitals {
  at: string;
  temperature?: number;
  pulse?: number;
  systolic?: number;
  diastolic?: number;
  respiratoryRate?: number;
  spo2?: number;
  pain?: number;
}

export interface WardSnapResult {
  name: string;
  at?: string;
  lines: string[];
  flagged: boolean;
}

export interface WardSnapPending {
  name: string;
  status: string;
  since?: string;
}

export interface WardSnapPlanItem {
  text: string;
  kind: string;
  status: string;
}

export interface WardShareSnapshot {
  version: number;
  snapshotAt: string;
  patient: WardSnapPatient;
  allergies: string[];
  /** Key findings of the initial clerking: complaint, examination, diagnoses. */
  clerking: { at?: string; by?: string; findings: string[] } | null;
  problems: WardSnapProblem[];
  wounds: WardSnapWound[];
  photos: WardSnapPhoto[];
  vitals: WardSnapVitals[];
  results: WardSnapResult[];
  pending: WardSnapPending[];
  plan: WardSnapPlanItem[];
  /** The last ward round's plan and tasks, when there was one. */
  lastRound?: { at: string; by?: string; lines: string[] };
  /** The fluid chart in words (last chart day, today so far, verdicts), read-only. Older snapshots have none. */
  fluids?: { lines: string[] };
  /** What was left out to stay small, in words. */
  notes: string[];
}

// ── What the reviewer sends ────────────────────────────────────────────────

export const REVIEWER_ROLES = ['doctor', 'nurse', 'other'] as const;
export type ReviewerRole = typeof REVIEWER_ROLES[number];
export const REVIEWER_ROLE_LABEL: Record<ReviewerRole, string> = { doctor: 'Doctor', nurse: 'Nurse', other: 'Other clinician' };

export const PROBLEM_TRENDS = ['improving', 'same', 'worse', 'resolved'] as const;
export type ProblemTrend = typeof PROBLEM_TRENDS[number];
export const PROBLEM_TREND_LABEL: Record<ProblemTrend, string> = { improving: 'Improving', same: 'Same', worse: 'Worse', resolved: 'Resolved' };

export const EXUDATE_AMOUNTS = ['none', 'light', 'moderate', 'heavy'] as const;
export type ExudateLevel = typeof EXUDATE_AMOUNTS[number];
export const WOUND_BED_TISSUES = ['granulation', 'slough', 'necrotic', 'epithelial', 'eschar'] as const;
export const WOUND_INFECTION_SIGNS = ['Erythema', 'Warmth', 'Swelling', 'Purulent discharge', 'Malodour', 'Increasing pain'] as const;
export const RESULT_FLAGS = ['normal', 'high', 'low', 'critical'] as const;
export type ResultFlag = typeof RESULT_FLAGS[number];

export interface ReviewerIdentity {
  name: string;
  role: ReviewerRole;
  phone: string;
  /** What the browser says about itself (platform, screen); the server adds IP and user agent. */
  device?: string;
}

export interface WardReviewVitals {
  temperature?: number;
  pulse?: number;
  systolic?: number;
  diastolic?: number;
  respiratoryRate?: number;
  spo2?: number;
  pain?: number;
  urineOutputMl?: number;
  urinePeriodHours?: number;
  note?: string;
}

export interface WardReviewProblem {
  problemId: string;
  status: ProblemTrend;
  note?: string;
}

export interface WardReviewWound {
  /** The snapshot wound this is about; null for a wound not in the record. */
  woundId?: string | null;
  label?: string;
  lengthCm?: number;
  widthCm?: number;
  depthCm?: number;
  woundBed?: string[];
  exudateAmount?: ExudateLevel;
  infectionSigns?: string[];
  note?: string;
}

export interface WardReviewResult {
  name: string;
  value: string | number;
  unit?: string;
  flag?: ResultFlag;
  note?: string;
}

export interface WardReviewPhoto {
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  /** base64, no data: prefix */
  data: string;
  width?: number;
  height?: number;
  caption?: string;
  woundId?: string | null;
}

export interface WardReviewPayload {
  v: number;
  reviewer: ReviewerIdentity;
  /** When the reviewer saw the patient (ISO). */
  seenAt?: string;
  vitals?: WardReviewVitals;
  problems?: WardReviewProblem[];
  wounds?: WardReviewWound[];
  results?: WardReviewResult[];
  planSuggestions?: string[];
  generalNote?: string;
  /** The patient agreed to the photographs (required with any photo). */
  photoConsent?: boolean;
  photos?: WardReviewPhoto[];
}

/** The limits, identical to the database's (app_ward_share_payload_problem). */
export const LIMITS = {
  payloadBytes: 65_536,
  problems: 50,
  wounds: 10,
  results: 30,
  planSuggestions: 20,
  photos: 4,
  /** base64 characters in one photo (~450 kB of JPEG). */
  photoChars: 620_000,
  /** base64 characters in all photos together. */
  photoTotalChars: 2_000_000,
  nameMax: 120,
  noteMax: 1000,
  generalNoteMax: 2000,
  planMax: 500,
  vitalsNoteMax: 500,
  resultNameMax: 120,
  resultValueMax: 60,
  resultUnitMax: 30,
  resultNoteMax: 300,
  captionMax: 200,
  deviceMax: 300,
  tagMax: 40,
  tagCount: 10,
} as const;

export const VITAL_BOUNDS: Record<Exclude<keyof WardReviewVitals, 'note'>, [number, number]> = {
  temperature: [25, 45],
  pulse: [20, 250],
  systolic: [40, 300],
  diastolic: [20, 200],
  respiratoryRate: [4, 80],
  spo2: [50, 100],
  pain: [0, 10],
  urineOutputMl: [0, 20_000],
  urinePeriodHours: [1, 24],
};

export const VITAL_LABEL: Record<Exclude<keyof WardReviewVitals, 'note'>, string> = {
  temperature: 'Temperature (°C)',
  pulse: 'Pulse (/min)',
  systolic: 'BP systolic (mmHg)',
  diastolic: 'BP diastolic (mmHg)',
  respiratoryRate: 'Resp rate (/min)',
  spo2: 'SpO₂ (%)',
  pain: 'Pain (0–10)',
  urineOutputMl: 'Urine output (mL)',
  urinePeriodHours: 'Over (hours)',
};
