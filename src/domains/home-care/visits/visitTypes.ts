/**
 * Home-care visits: the duty / visit-log link a team member keeps for the
 * whole of the care, what it shows, what each visit sends, and the visit as
 * the coordinator reads it back.
 *
 * Type-only and constants: shared by the EMR side, the public visit page and
 * the tests (the public page must import nothing of the EMR).
 *
 * The thresholds live here so the page, the app and the server
 * (supabase/migrations/20261206140000_home_care_visits.sql) agree.
 */

/** Recorded away from home: the device was more than this far from the home GPS, even allowing for its own accuracy. */
export const AWAY_THRESHOLD_M = 300;
/** A fix worse than this cannot confirm where the visit was. */
export const POOR_ACCURACY_M = 500;
/** Device clock differs from the server clock by more than this: flagged. */
export const CLOCK_SKEW_LIMIT_S = 600;
/** Entered more than this long after leaving: flagged as a late entry. */
export const LATE_ENTRY_HOURS = 6;
/** A visit shorter than this share of the planned minutes: flagged as short. */
export const SHORT_VISIT_SHARE = 0.5;
/** Visits one link may record in a Lagos day (the server refuses more). */
export const MAX_VISITS_PER_DAY = 20;
/** How long a visit link may last. */
export const MAX_VISIT_LINK_DAYS = 120;
/** Days after the end / review date that the link keeps working (late entries). */
export const VISIT_LINK_GRACE_DAYS = 7;
/** The whole payload, signature included. */
export const MAX_VISIT_PAYLOAD_BYTES = 250_000;
/** The confirming signature (base64 PNG). */
export const MAX_SIGNATURE_CHARS = 150_000;

export const VISIT_LIMITS = {
  textMax: 2000,
  otherMax: 500,
  nameMax: 120,
  relationshipMax: 60,
  sbarMax: 600,
  medNoteMax: 200,
  dressingMax: 200,
  services: 40,
  medicines: 30,
  redFlags: 60,
  infectionSigns: 10,
  deviceMax: 300,
  woundProducts: 8,
  medReasonMax: 200,
} as const;

// ── Location ───────────────────────────────────────────────────────────────

export type LocationError = 'denied' | 'unavailable' | 'timeout' | 'unsupported';

/** A GPS fix from the phone, or why there is none. */
export type VisitLocation =
  | { lat: number; lng: number; accuracyM: number }
  | { error: LocationError };

export const hasFix = (l: VisitLocation | undefined | null): l is { lat: number; lng: number; accuracyM: number } =>
  !!l && typeof (l as { lat?: unknown }).lat === 'number' && typeof (l as { lng?: unknown }).lng === 'number';

export interface VisitStamp {
  /** The phone's clock (ISO). */
  deviceAt: string;
  location: VisitLocation;
}

// ── What the link shows ────────────────────────────────────────────────────

export interface VisitService { id: string; text: string }
export interface VisitMedicine { id: string; name: string; detail?: string }
/** A formulary product the nurse can tick as used (planned = on this patient's wound plan). */
export interface VisitWoundProduct { id: string; name: string; role: 'cleansing' | 'primary' | 'secondary' | 'analgesia'; planned?: boolean }
export interface VisitRedFlag { id: string; sign: string; action: string; urgency: string }

export type PainTool = 'Numeric 0–10' | 'Wong-Baker FACES' | 'FLACC' | 'PAINAD';

/** The frozen document a visit link carries (its SHA-256 is the link's content hash). */
export interface VisitLinkDocument {
  kind: 'visit_log';
  practice: { name: string; phone?: string };
  patient: {
    name: string;
    age?: string;
    sex?: string;
    ageGroup: 'child' | 'adult' | 'older' | 'unknown';
    address?: string;
    landmark?: string;
    accessNotes?: string;
    whoIsHome?: string;
    /** The home's GPS as recorded on the enrolment, or none. */
    home?: { lat: number; lng: number; accuracyM?: number };
    allergies: string[];
    diagnosisSummary: string[];
    weightKg?: number;
  };
  member: {
    id: string;
    name: string;
    role: string;
    duties?: string;
    visitsPerWeek?: number;
    visitMinutes?: number;
    visitPattern?: string;
  };
  schedule: { startDate?: string; endDate?: string; reviewDate?: string; whenText?: string };
  /** The checklist of what this member does at a visit. */
  services: VisitService[];
  /** The plan's home medicines (for "given at"). */
  medicines: VisitMedicine[];
  /** Each one is asked at every visit; any "yes" makes the visit urgent. */
  redFlags: VisitRedFlag[];
  /** Age- and condition-specific precautions (HIV only for members it is shared with). */
  precautions: { title: string; points: string[] }[];
  painTool: PainTool;
  /** Show the wound section (wound care in the plan or a wound-care role). */
  woundCare: boolean;
  woundCareText?: string;
  /** The unit's wound formulary (links made from 19 Dec 2026); older links have none and take free text only. */
  woundProducts?: VisitWoundProduct[];
  coordinator: { name?: string; phone?: string };
  nearestFacility?: string;
  emergencyNumber: string;
  thresholds: { awayM: number; maxPerDay: number };
}

export interface VisitLinkSnapshot {
  v: 1;
  kind: 'visit_log';
  snapshotAt: string;
  contentHash: string;
  document: VisitLinkDocument;
}

// ── What a visit sends ─────────────────────────────────────────────────────

export interface VisitVitals {
  sbp?: number;
  dbp?: number;
  hr?: number;
  temp?: number;
  spo2?: number;
  rr?: number;
  /** mmol/L */
  glucose?: number;
  /** 0–10 on the tool named. */
  pain?: number;
  painTool?: PainTool;
  /** Readings the nurse could not take, marked "Not available" (never one also entered). */
  notAvailable?: Array<'sbp' | 'dbp' | 'hr' | 'temp' | 'spo2' | 'rr' | 'glucose' | 'pain'>;
}

export const EXUDATE_LEVELS = ['none', 'light', 'moderate', 'heavy'] as const;
export type ExudateLevel = typeof EXUDATE_LEVELS[number];

export const WOUND_INFECTION_SIGNS = ['redness spreading', 'warmth', 'swelling', 'pus', 'bad smell', 'increasing pain', 'fever'] as const;

/** Tissue in the wound bed, as on the wound assessment (percent of the bed; together at most 100). */
export const WOUND_TISSUES = ['granulation', 'slough', 'necrotic', 'eschar', 'epithelial'] as const;
export type WoundTissue = typeof WOUND_TISSUES[number];
export const WOUND_TISSUE_LABEL: Record<WoundTissue, string> = {
  granulation: 'Granulation (red)', slough: 'Slough (yellow)', necrotic: 'Necrotic (dead)', eschar: 'Eschar (black, dry)', epithelial: 'Epithelial (pink, new skin)',
};

export const WOUND_PRODUCT_ROLE_LABEL: Record<VisitWoundProduct['role'], string> = {
  cleansing: 'Cleansing', analgesia: 'Before the change (pain)', primary: 'On the wound bed', secondary: 'Cover / retention',
};

export interface VisitWound {
  lengthCm?: number;
  widthCm?: number;
  depthCm?: number;
  exudate?: ExudateLevel;
  infectionSigns?: string[];
  /** Free text: anything not in the formulary list. */
  dressing?: string;
  note?: string;
  /** Formulary products used (ids from the link's woundProducts). */
  products?: string[];
  tissue?: Partial<Record<WoundTissue, number>>;
}

/** Each dose: given, refused by the patient, or held (not given on purpose). */
export const DOSE_STATUSES = ['given', 'refused', 'held'] as const;
export type DoseStatus = typeof DOSE_STATUSES[number];
export const DOSE_STATUS_LABEL: Record<DoseStatus, string> = { given: 'Given', refused: 'Refused', held: 'Held' };

export interface VisitMedicineGiven {
  /** The plan medicine's id on the link, or absent for one typed in. */
  id?: string;
  name: string;
  /** HH:MM, Lagos time on the phone. */
  time: string;
  /** True only when status is 'given' (kept for older readers). */
  given: boolean;
  /** Absent on visits recorded before 19 Dec 2026 (then given says it all). */
  status?: DoseStatus;
  /** Why it was refused or held (needed then). */
  reason?: string;
  note?: string;
}

export interface VisitHandover { s?: string; b?: string; a?: string; r?: string }

export interface VisitConfirmation {
  name: string;
  relationship?: string;
  signature?: { mime: 'image/png'; data: string };
}

export interface VisitArrivePayload {
  v: 1;
  kind: 'visit';
  phase: 'arrive';
  clientVisitId: string;
  arrive: VisitStamp;
  deviceSubmittedAt: string;
  device?: string;
}

export interface VisitCompletePayload {
  v: 1;
  kind: 'visit';
  phase: 'complete';
  clientVisitId: string;
  arrive: VisitStamp;
  leave: VisitStamp;
  deviceSubmittedAt: string;
  services: { done: string[]; other?: string };
  vitals?: VisitVitals;
  wound?: VisitWound;
  medicines?: VisitMedicineGiven[];
  redFlags: { id: string; present: boolean }[];
  notes?: string;
  handover?: VisitHandover;
  confirmation: VisitConfirmation;
  device?: string;
}

export type VisitPayload = VisitArrivePayload | VisitCompletePayload;

// ── The visit as stored (home_care_visits) and read back by the coordinator ─

export const VISIT_FLAGS = [
  'away_arrive', 'away_leave', 'no_location_arrive', 'no_location_leave', 'poor_accuracy', 'no_home_gps',
  'clock', 'late_entry', 'short_visit', 'red_flag',
] as const;
export type VisitFlag = typeof VISIT_FLAGS[number];

export const VISIT_FLAG_LABEL: Record<VisitFlag, string> = {
  away_arrive: 'Arrival recorded away from the patient\'s home',
  away_leave: 'Leaving recorded away from the patient\'s home',
  no_location_arrive: 'No location at arrival',
  no_location_leave: 'No location at leaving',
  poor_accuracy: 'Location too imprecise to confirm',
  no_home_gps: 'Home GPS not recorded on the enrolment (location not checked)',
  clock: 'Phone clock differs from the server clock',
  late_entry: 'Entered long after the visit',
  short_visit: 'Much shorter than planned',
  red_flag: 'Red flag raised',
};

/** Flags that are an anomaly to look at (not merely missing setup). */
export const ANOMALY_FLAGS: VisitFlag[] = ['away_arrive', 'away_leave', 'no_location_arrive', 'no_location_leave', 'poor_accuracy', 'clock', 'late_entry', 'short_visit'];

export type VisitStatus = 'in_progress' | 'submitted' | 'reviewed' | 'queried';

export const VISIT_STATUS_LABEL: Record<VisitStatus, string> = {
  in_progress: 'Arrived, not yet completed',
  submitted: 'Submitted',
  reviewed: 'Reviewed',
  queried: 'Queried',
};

/** A point as stored: the fix, its distance from home, or the reason there is none. */
export interface StoredPoint {
  deviceAt?: string | null;
  serverAt?: string | null;
  lat?: number | null;
  lng?: number | null;
  accuracyM?: number | null;
  distanceM?: number | null;
  error?: string | null;
}

/** home_care_visits, camel-cased (also the device cache, Dexie homeCareVisits). */
export interface HomeCareVisit {
  id: string;
  clientVisitId: string;
  linkId: string;
  enrolmentId: string;
  patientId: string;
  hospitalId?: string | null;
  memberKey: string;
  memberName?: string | null;
  memberRole?: string | null;
  status: VisitStatus;
  arrive: StoredPoint;
  leave?: StoredPoint | null;
  durationMinutes?: number | null;
  plannedMinutes?: number | null;
  deviceSubmittedAt?: string | null;
  submittedAt?: string | null;
  clockSkewSeconds?: number | null;
  /** Every planned service with whether it was done, plus "other". */
  services?: { items: { id: string; text: string; done: boolean }[]; other?: string | null } | null;
  vitals?: VisitVitals | null;
  wound?: VisitWound | null;
  medicines?: VisitMedicineGiven[] | null;
  redFlags?: { id: string; sign: string; action: string; present: boolean }[] | null;
  urgent: boolean;
  notes?: string | null;
  handover?: VisitHandover | null;
  confirmedByName?: string | null;
  confirmedByRelationship?: string | null;
  /** Base64 PNG (no data: prefix). */
  signature?: string | null;
  flags: VisitFlag[];
  reviewNote?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What the member's own link lists of their past visits. */
export interface OwnVisitSummary {
  id: string;
  status: VisitStatus;
  arrived_at: string | null;
  left_at: string | null;
  duration_minutes: number | null;
  services_done: string[];
  urgent: boolean;
  flags: VisitFlag[];
  review_note: string | null;
}

// ── Photos on a visit (home_care_visit_photos) ─────────────────────────────

/**
 * A photo a team member added to their visit (wound, dressing, meal...),
 * cached on the staff device (Dexie homeCareVisitPhotos). The list is fetched
 * without the image; the image (data) arrives when the photo is first shown.
 */
export interface HomeCareVisitPhoto {
  id: string;
  visitId: string;
  clientPhotoId: string;
  enrolmentId: string;
  patientId: string;
  memberKey: string;
  memberName?: string | null;
  kind: string;
  caption?: string | null;
  mime: string;
  /** Base64 (no data: prefix), once fetched. */
  data?: string;
  bytes: number;
  width?: number | null;
  height?: number | null;
  takenAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── Chases and commendations (home_care_duty_events) ───────────────────────

export type DutyEventKind = 'chase' | 'commend';

export interface HomeCareDutyEvent {
  id: string;
  enrolmentId: string;
  patientId: string;
  hospitalId?: string;
  memberKey: string;
  memberName?: string;
  kind: DutyEventKind;
  /** The duty slot (schedule.ts slotKey), or the visit for a commendation of an extra visit. */
  dutyKey: string;
  visitId?: string;
  dueAt?: string;
  message: string;
  channel: 'whatsapp';
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}
