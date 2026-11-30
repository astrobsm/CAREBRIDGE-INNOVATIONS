/**
 * The fluid balance chart (Dexie fluidBalanceEntries, cloud
 * fluid_balance_entries, supabase/migrations/20261130171500_fluid_balance_entries.sql).
 *
 * One row per entry. Intake ('in'), output ('out'), or a doctor's daily
 * target / restriction ('target'). An IV infusion is one row that is started
 * ('running'), then finished or stopped with the actual volume. A wrong entry
 * is never deleted: it is marked entered in error and left out of every total.
 * Times are ISO strings.
 */

export type FluidDirection = 'in' | 'out' | 'target';

export type IntakeCategory = 'iv_fluid' | 'iv_drug' | 'oral' | 'enteral' | 'other_in';
export type OutputCategory = 'urine' | 'drain' | 'vomit' | 'ng_aspirate' | 'stool' | 'exudate' | 'blood_loss' | 'other_out';
export type FluidCategory = IntakeCategory | OutputCategory | 'target';

export type InfusionStatus = 'running' | 'completed' | 'stopped';
export type TargetKind = 'target' | 'restriction' | 'cleared';

export interface FluidCharacteristics {
  colour?: string;
  odour?: string;
  character?: string;
  clots?: boolean;
  notes?: string;
}

export interface FluidBalanceEntry {
  id: string;
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  direction: FluidDirection;
  category: FluidCategory;
  /** Urine: voided / catheter / nephrostomy. */
  route?: string;
  /** The drain's name, e.g. "Right thigh drain". */
  site?: string;
  /** A vocabulary id (vocab.ts) or free text for "other". */
  fluidType?: string;
  /** Missing only while an infusion is running. */
  volumeMl?: number;
  /** An estimated volume (stool, exudate, blood loss). */
  estimated?: boolean;
  /** Time of the entry; for an infusion, when it ended (the start while running). */
  at: string;
  startedAt?: string;
  rateMlPerHour?: number;
  bagVolumeMl?: number;
  infusionStatus?: InfusionStatus;
  characteristics?: FluidCharacteristics;
  /** direction 'target': the daily figure (mL/day) and what it is. */
  targetMlPerDay?: number;
  targetKind?: TargetKind;
  /** Free text; for a target, the doctor's reason. */
  note?: string;
  recordedBy: string;
  recordedByName?: string;
  recordedByRole?: string;
  createdAt: string;
  updatedAt: string;
  enteredInErrorAt?: string;
  enteredInErrorBy?: string;
  enteredInErrorReason?: string;
}

export const isLive = (e: Pick<FluidBalanceEntry, 'enteredInErrorAt'>) => !e.enteredInErrorAt;
