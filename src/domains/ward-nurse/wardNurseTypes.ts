/**
 * Nurse links for ADMITTED patients (owner's choices, 20 Dec 2026): one link
 * and PIN per nurse covering the patients staff assign; vital signs, fluid
 * intake and output, medicines given against today's chart, and wound
 * dressings with photographs, all going straight into the record, signed
 * "<name> (nurse link)". The server rules are in
 * supabase/migrations/20261231120000_ward_nurse_links.sql
 * (app_ward_nurse_problem); wardNurseLogic.ts keeps the same rules for the
 * phone, and a test holds the two together.
 *
 * Imports nothing: the public page and the staff screens both read it.
 */

export const NURSE_LINKS_TABLE = 'ward_nurse_links';
export const NURSE_LINK_PATIENTS_TABLE = 'ward_nurse_link_patients';
export const NURSE_ENTRIES_TABLE = 'ward_nurse_entries';
export const NURSE_LINK_MIGRATION = 'supabase/migrations/20261231120000_ward_nurse_links.sql';

export const NURSE_LINK_LIMITS = {
  /** Days a link stays open (the server clamps 1 to 30). */
  defaultDays: 14,
  maxDays: 30,
  maxPatients: 30,
  maxOpenLinks: 40,
  entriesPerDay: 300,
  photosPerDay: 60,
  photosPerDressing: 6,
  noteMax: 500,
  reasonMin: 3,
  reasonMax: 300,
  dressingMin: 2,
  dressingMax: 300,
  siteMax: 60,
  photoSiteMax: 80,
  captionMax: 200,
  /** Entries older than this are refused by the server. */
  maxAgeHours: 24,
} as const;

// ── Vital signs: a full set, the same ranges as the Vitals page ─────────────

export const NURSE_VITAL_KEYS = ['temp', 'pulse', 'rr', 'sbp', 'dbp', 'spo2', 'pain', 'glucose'] as const;
export type NurseVitalKey = typeof NURSE_VITAL_KEYS[number];
export const NURSE_VITALS_REQUIRED: readonly NurseVitalKey[] = ['temp', 'pulse', 'rr', 'sbp', 'dbp', 'spo2'];

export const NURSE_VITAL_FIELDS: Record<NurseVitalKey, { label: string; unit: string; min: number; max: number; decimals: 0 | 1 }> = {
  temp: { label: 'Temperature', unit: '°C', min: 30, max: 45, decimals: 1 },
  pulse: { label: 'Pulse', unit: '/min', min: 20, max: 250, decimals: 0 },
  rr: { label: 'Breathing rate', unit: '/min', min: 5, max: 60, decimals: 0 },
  sbp: { label: 'BP top number', unit: 'mmHg', min: 50, max: 300, decimals: 0 },
  dbp: { label: 'BP bottom number', unit: 'mmHg', min: 20, max: 200, decimals: 0 },
  spo2: { label: 'Oxygen (SpO₂)', unit: '%', min: 50, max: 100, decimals: 0 },
  pain: { label: 'Pain score', unit: '/10', min: 0, max: 10, decimals: 0 },
  glucose: { label: 'Blood glucose', unit: 'mmol/L', min: 0.5, max: 60, decimals: 1 },
};

/** The readings, plus any marked "Not available" (never also entered; saved as fieldStatus). */
export type NurseVitals = Partial<Record<NurseVitalKey, number>> & { notAvailable?: NurseVitalKey[] };

// ── Fluids: the categories of the patient's Fluids tab ──────────────────────

export const NURSE_FLUID_IN = ['iv_fluid', 'iv_drug', 'oral', 'enteral', 'other_in'] as const;
export const NURSE_FLUID_OUT = ['urine', 'drain', 'vomit', 'ng_aspirate', 'stool', 'exudate', 'blood_loss', 'other_out'] as const;
export type NurseFluidIn = typeof NURSE_FLUID_IN[number];
export type NurseFluidOut = typeof NURSE_FLUID_OUT[number];
export type NurseFluidCategory = NurseFluidIn | NurseFluidOut;
export const NURSE_FLUID_LABEL: Record<NurseFluidCategory, string> = {
  iv_fluid: 'IV fluid', iv_drug: 'IV medicine (volume)', oral: 'By mouth', enteral: 'Tube feed (NG / PEG)', other_in: 'Other intake',
  urine: 'Urine', drain: 'Drain', vomit: 'Vomit', ng_aspirate: 'NG aspirate', stool: 'Stool', exudate: 'Wound exudate', blood_loss: 'Blood loss', other_out: 'Other output',
};
export const NURSE_URINE_ROUTES = ['voided', 'catheter', 'nephrostomy'] as const;
export type NurseUrineRoute = typeof NURSE_URINE_ROUTES[number];
export const NURSE_URINE_ROUTE_LABEL: Record<NurseUrineRoute, string> = { voided: 'Passed urine', catheter: 'Catheter', nephrostomy: 'Nephrostomy' };
export const NURSE_FLUID_MAX_ML = 5000;

export interface NurseFluid {
  io: 'in' | 'out';
  category: NurseFluidCategory;
  ml: number;
  estimated?: true;
  route?: NurseUrineRoute;
  site?: string;
  fluidType?: string;
}

// ── Medicines: a dose against today's chart ─────────────────────────────────

export const NURSE_DOSE_STATUSES = ['given', 'withheld', 'refused', 'not_available', 'patient_away'] as const;
export type NurseDoseStatus = typeof NURSE_DOSE_STATUSES[number];
export const NURSE_DOSE_LABEL: Record<NurseDoseStatus, string> = {
  given: 'Given', withheld: 'Held (not given)', refused: 'Patient refused', not_available: 'Medicine not available', patient_away: 'Patient away from the ward',
};

export interface NurseDose {
  rowId: string;
  /** 'HH:mm' of the chart's dose time; absent for an extra (PRN) dose. */
  scheduledTime?: string;
  status: NurseDoseStatus;
  reason?: string;
  /** The pre-dose reaction questions (UNIVERSAL_SCREEN), asked before every dose given. */
  screen?: { positives: string[]; none: boolean };
}

// ── Wounds: a dressing record on a monitored wound ──────────────────────────

export const NURSE_EXUDATE = ['none', 'light', 'moderate', 'heavy'] as const;
export type NurseExudate = typeof NURSE_EXUDATE[number];
export const NURSE_EXUDATE_LABEL: Record<NurseExudate, string> = { none: 'None', light: 'Light', moderate: 'Moderate', heavy: 'Heavy' };
/** The infection signs of the wound assessment form. */
export const NURSE_INFECTION_SIGNS = ['Erythema', 'Warmth', 'Swelling', 'Purulent discharge', 'Malodour', 'Increasing pain', 'Delayed healing', 'Friable granulation'] as const;

export interface NurseWound {
  woundId: string;
  dressing: string;
  exudate?: NurseExudate;
  infectionSigns?: string[];
  pain?: number;
}

// ── What the phone sends ────────────────────────────────────────────────────

export type NurseEntryKind = 'vitals' | 'fluid' | 'dose' | 'wound';
type Base<K extends NurseEntryKind, D> = {
  v: 1; kind: K; clientEntryId: string; patientId: string; doneAt: string; deviceSubmittedAt: string; details: D; note?: string;
};
export type NurseEntryPayload =
  | Base<'vitals', NurseVitals> | Base<'fluid', NurseFluid> | Base<'dose', NurseDose> | Base<'wound', NurseWound>;

export interface NursePhotoPayload {
  v: 1;
  clientPhotoId: string;
  /** On a dressing record made on this link... */
  entryClientId?: string;
  /** ...or on its own, for a patient. */
  patientId?: string;
  kind?: 'wound' | 'clinical';
  site?: string;
  caption?: string;
  /** JPEG, base64 without the data: prefix. */
  data: string;
  thumb: string;
  width: number;
  height: number;
  takenAt: string;
  consent: true;
}

// ── What the server answers ─────────────────────────────────────────────────

export interface NurseChartRow {
  id: string; medicationName: string; dosage?: string; route?: string; frequency?: string;
  scheduledTimes?: string[]; startDate?: string; endDate?: string; heldAt?: string; specialInstructions?: string;
}
export interface NurseChartDose {
  id: string; scheduledMedicationId: string; scheduledTime?: string; actualTime?: string; status: string;
  unscheduled?: boolean; administeredByName?: string; reasonNotGiven?: string;
}
export interface NursePatient {
  patientId: string;
  admissionId: string;
  error?: 'unreadable';
  firstName?: string; lastName?: string; hospitalNumber?: string; dateOfBirth?: string; gender?: string;
  ward?: string; bed?: string; admissionNumber?: string;
  allergies?: unknown[];
  chart?: { exists: boolean; id: string; rows?: NurseChartRow[]; doses?: NurseChartDose[] };
  vitals?: Array<{ at: string } & NurseVitals>;
  fluids?: { inMl: number; outMl: number; urineMl: number; entries: Array<{ at: string; direction: 'in' | 'out'; category: NurseFluidCategory; ml: number; site?: string; estimated?: boolean; by?: string }> };
  wounds?: Array<{ id: string; label?: string; location?: string; side?: string; stage?: string; type?: string }>;
  recent?: Array<{ kind: NurseEntryKind | 'photo'; at: string; by: string; summary?: string }>;
}
export interface NurseLinkMeta {
  nurse_name: string; shared_by: string | null; created_at: string; expires_at: string; server_now: string; today: string; discharged: number;
}
