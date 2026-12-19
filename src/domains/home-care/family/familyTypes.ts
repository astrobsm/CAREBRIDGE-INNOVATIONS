/**
 * The family link: what it shows (a frozen snapshot of the family's care
 * tasks and their steps) and what a tick sends. Types and constants only:
 * shared by the EMR, the public family page and the tests (the public page
 * must import nothing of the EMR).
 *
 * The server enforces the same rules
 * (supabase/migrations/20261229100000_home_care_family_link.sql).
 */

export type FamilyTaskKind = 'wound' | 'reposition' | 'oral' | 'continence' | 'vitals' | 'medicine' | 'exercise' | 'feeding';

export interface FamilyTaskDoc {
  id: string;
  kind: FamilyTaskKind;
  title: string;
  frequencyLabel: string;
  /** Hours between one and the next, for "next due"; null when it is not on the clock. */
  everyHours: number | null;
  steps: string[];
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

/** The feeding chart: a meal by mouth, a tube feed (NG/PEG) or a drink. */
export const FEED_KINDS = ['meal', 'tube', 'drink'] as const;
export type FeedKind = typeof FEED_KINDS[number];
export const FEED_KIND_LABEL: Record<FeedKind, string> = { meal: 'Meal by mouth', tube: 'Tube feed', drink: 'Drink' };

export const EATEN_LEVELS = ['all', 'three_quarters', 'half', 'quarter', 'none'] as const;
export type EatenLevel = typeof EATEN_LEVELS[number];
export const EATEN_LABEL: Record<EatenLevel, string> = { all: 'All', three_quarters: 'Three-quarters', half: 'Half', quarter: 'A quarter', none: 'None' };
/** Share of the meal eaten, for the chart. */
export const EATEN_SHARE: Record<EatenLevel, number> = { all: 1, three_quarters: 0.75, half: 0.5, quarter: 0.25, none: 0 };

export interface FamilyTickDetails {
  position?: TurnSide; skin?: SkinCheck; output?: DiaperOutput;
  feed?: FeedKind;
  /** What was offered (a meal or a drink). */
  offered?: string;
  eaten?: EatenLevel;
  /** Tube feed or drink, whole ml. */
  ml?: number;
  /** Water flushed through the tube, whole ml. */
  flushMl?: number;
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

export const FAMILY_LIMITS = { nameMax: 120, noteMax: 500, payloadMax: 4000, perDay: 80, maxAgeHours: 48, lateHours: 6, offeredMax: 120, mlMax: 3000, flushMax: 1000 } as const;

/** Hours between ticks for each plan frequency (careTaskProtocol.ts CARE_FREQUENCIES); null = not on the clock. */
export const EVERY_HOURS: Record<string, number | null> = {
  every_visit: null, every_2h: 2, every_3h: 3, every_4h: 4, every_6h: 6, when_soiled: 4,
  three_daily: 8, twice_daily: 12, daily: 24, alternate_days: 48, twice_weekly: 84, weekly: 168,
  every_8h: 8, when_needed: null, once: null, as_prescribed: null,
};
