/**
 * The family link: what it shows (a frozen snapshot of the family's care
 * tasks and their steps) and what a tick sends. Types and constants only:
 * shared by the EMR, the public family page and the tests (the public page
 * must import nothing of the EMR).
 *
 * The server enforces the same rules
 * (supabase/migrations/20261229100000_home_care_family_link.sql, with the
 * vital signs and the intake and output chart in 20261231110000_home_care_family_vitals_io.sql).
 */

export type FamilyTaskKind = 'wound' | 'reposition' | 'oral' | 'continence' | 'vitals' | 'medicine' | 'exercise' | 'feeding' | 'fluids';

export interface FamilyTaskDoc {
  id: string;
  kind: FamilyTaskKind;
  title: string;
  frequencyLabel: string;
  /** Hours between one and the next, for "next due"; null when it is not on the clock. */
  everyHours: number | null;
  steps: string[];
  /** Vital signs: the readings the plan asks for (careTaskProtocol VITAL_ITEMS ids). Links made before 20 Dec 2026 have none: the default four. */
  items?: string[];
}

export interface FamilyLinkDocument {
  kind: 'family_tasks';
  practice: { name: string; phone?: string };
  patient: { firstName: string; ageGroup: 'child' | 'adult' | 'older' | 'unknown' };
  tasks: FamilyTaskDoc[];
  /** The plan's warning signs and what to do (never HIV). */
  warningSigns: { sign: string; action: string }[];
  coordinator: { name?: string; phone?: string };
  emergencyNumber: string;
}

export interface FamilyLinkSnapshot {
  v: 1;
  kind: 'family_tasks';
  snapshotAt: string;
  contentHash: string;
  document: FamilyLinkDocument;
}

export const TURN_SIDES = ['left', 'back', 'right'] as const;
export type TurnSide = typeof TURN_SIDES[number];
export const TURN_SIDE_LABEL: Record<TurnSide, string> = { left: 'Left side', back: 'Back', right: 'Right side' };

export const DIAPER_OUTPUTS = ['dry', 'urine', 'stool', 'both'] as const;
export type DiaperOutput = typeof DIAPER_OUTPUTS[number];
export const DIAPER_OUTPUT_LABEL: Record<DiaperOutput, string> = { dry: 'Dry', urine: 'Wet (urine)', stool: 'Stool', both: 'Urine and stool' };

export type SkinCheck = 'ok' | 'red';

/** A medicine entry: was the dose given, refused by the patient, or not given (missed, ran out). */
export const MED_OUTCOMES = ['given', 'refused', 'missed'] as const;
export type MedOutcome = typeof MED_OUTCOMES[number];
export const MED_OUTCOME_LABEL: Record<MedOutcome, string> = { given: 'Given', refused: 'Refused by the patient', missed: 'Not given' };

/** The feeding chart: a meal by mouth, a tube feed (NG/PEG) or a drink. */
export const FEED_KINDS = ['meal', 'tube', 'drink'] as const;
export type FeedKind = typeof FEED_KINDS[number];
export const FEED_KIND_LABEL: Record<FeedKind, string> = { meal: 'Meal by mouth', tube: 'Tube feed', drink: 'Drink' };

export const EATEN_LEVELS = ['all', 'three_quarters', 'half', 'quarter', 'none'] as const;
export type EatenLevel = typeof EATEN_LEVELS[number];
export const EATEN_LABEL: Record<EatenLevel, string> = { all: 'All', three_quarters: 'Three-quarters', half: 'Half', quarter: 'A quarter', none: 'None' };
/** Share of the meal eaten, for the chart. */
export const EATEN_SHARE: Record<EatenLevel, number> = { all: 1, three_quarters: 0.75, half: 0.5, quarter: 0.25, none: 0 };

/** The readings a caregiver can enter, by plan item (careTaskProtocol VITAL_ITEMS ids). */
export const FAMILY_VITAL_ITEMS = ['bp', 'pulse', 'temp', 'spo2', 'rr', 'glucose', 'pain', 'weight'] as const;
export type FamilyVitalItem = typeof FAMILY_VITAL_ITEMS[number];
export const FAMILY_VITALS_DEFAULT: FamilyVitalItem[] = ['bp', 'pulse', 'temp', 'spo2'];

/** One stored reading: its key in the tick's details, the plan item it belongs to, its label and unit, the range accepted, and whether it may have a decimal. */
export interface VitalField { key: VitalKey; item: FamilyVitalItem; label: string; unit: string; min: number; max: number; decimals: 0 | 1 }
export type VitalKey = 'sbp' | 'dbp' | 'pulse' | 'temp' | 'spo2' | 'rr' | 'glucose' | 'pain' | 'weightKg';
/** The same ranges as the nurse's visit link (visitValidate.ts), so an impossible number is refused but a dangerous one is kept. */
export const VITAL_FIELDS: VitalField[] = [
  { key: 'sbp', item: 'bp', label: 'Blood pressure: top number', unit: 'mmHg', min: 40, max: 300, decimals: 0 },
  { key: 'dbp', item: 'bp', label: 'Blood pressure: bottom number', unit: 'mmHg', min: 15, max: 200, decimals: 0 },
  { key: 'pulse', item: 'pulse', label: 'Pulse', unit: 'beats a minute', min: 20, max: 260, decimals: 0 },
  { key: 'temp', item: 'temp', label: 'Temperature', unit: '\u00b0C', min: 25, max: 45, decimals: 1 },
  { key: 'spo2', item: 'spo2', label: 'Oxygen (SpO2)', unit: '%', min: 50, max: 100, decimals: 0 },
  { key: 'rr', item: 'rr', label: 'Breathing rate', unit: 'breaths a minute', min: 3, max: 90, decimals: 0 },
  { key: 'glucose', item: 'glucose', label: 'Blood sugar', unit: 'mmol/L', min: 0.5, max: 60, decimals: 1 },
  { key: 'pain', item: 'pain', label: 'Pain score', unit: 'out of 10', min: 0, max: 10, decimals: 0 },
  { key: 'weightKg', item: 'weight', label: 'Weight', unit: 'kg', min: 0.5, max: 400, decimals: 1 },
];
export const VITAL_KEYS: VitalKey[] = VITAL_FIELDS.map(f => f.key);

/** The intake and output chart: what went in, what came out. Stored in the patient's fluid chart too (fluid_balance_entries). */
export const IO_IN = ['drink', 'tube', 'other_in'] as const;
export const IO_OUT = ['urine', 'vomit', 'stool', 'drain', 'other_out'] as const;
export type IoIn = typeof IO_IN[number];
export type IoOut = typeof IO_OUT[number];
export type IoWhat = IoIn | IoOut;
export const IO_LABEL: Record<IoWhat, string> = {
  drink: 'Drink', tube: 'Tube feed', other_in: 'Other (in)',
  urine: 'Urine', vomit: 'Vomit', stool: 'Loose stool', drain: 'Drain', other_out: 'Other (out)',
};
export const URINE_ROUTES = ['voided', 'catheter'] as const;
export type UrineRoute = typeof URINE_ROUTES[number];
export const URINE_ROUTE_LABEL: Record<UrineRoute, string> = { voided: 'Passed (jug or urinal)', catheter: 'Catheter bag' };

export interface FamilyTickDetails {
  position?: TurnSide; skin?: SkinCheck; output?: DiaperOutput;
  /** Medicine: given, refused or not given (entries made before 21 Dec 2026 have none: given). */
  med?: MedOutcome;
  feed?: FeedKind;
  /** What was offered (a meal or a drink). */
  offered?: string;
  eaten?: EatenLevel;
  /** Tube feed or drink, whole ml. */
  ml?: number;
  /** Water flushed through the tube, whole ml. */
  flushMl?: number;
  /** Vital signs (each optional; at least one). */
  sbp?: number; dbp?: number; pulse?: number; temp?: number; spo2?: number; rr?: number; glucose?: number; pain?: number; weightKg?: number;
  /** Readings that could not be taken (never weight; never one also entered). Saved as fieldStatus. */
  notAvailable?: VitalKey[];
  /** Intake and output: in or out, what, and (in `ml`) how much. */
  io?: 'in' | 'out';
  what?: IoWhat;
  /** The volume is a guess (vomit, stool, a soaked pad). */
  estimated?: boolean;
  urineRoute?: UrineRoute;
  /** The drain's name, the same each time ("right side drain"). */
  site?: string;
}

export interface FamilyTickPayload {
  v: 1;
  kind: 'family_tick';
  clientTickId: string;
  taskId: string;
  /** When it was done, on the phone's clock (ISO). */
  doneAt: string;
  deviceSubmittedAt: string;
  doneBy: string;
  details?: FamilyTickDetails;
  note?: string;
}

/** A tick as the family page and the coordinator read it back. */
export interface FamilyTick {
  id: string;
  client_tick_id?: string;
  task_id: string;
  task_kind: string;
  task_title?: string | null;
  done_at: string;
  done_by_name: string;
  details?: FamilyTickDetails | null;
  note?: string | null;
  flags?: string[];
}

export const FAMILY_LIMITS = { nameMax: 120, noteMax: 500, payloadMax: 4000, perDay: 150, maxAgeHours: 48, lateHours: 6, offeredMax: 120, mlMax: 3000, flushMax: 1000, siteMax: 60 } as const;

/** Hours between ticks for each plan frequency (careTaskProtocol.ts CARE_FREQUENCIES); null = not on the clock. */
export const EVERY_HOURS: Record<string, number | null> = {
  every_visit: null, every_2h: 2, every_3h: 3, every_4h: 4, every_6h: 6, when_soiled: 4,
  three_daily: 8, twice_daily: 12, daily: 24, alternate_days: 48, twice_weekly: 84, weekly: 168,
  every_8h: 8, when_needed: null, once: null, as_prescribed: null,
};
