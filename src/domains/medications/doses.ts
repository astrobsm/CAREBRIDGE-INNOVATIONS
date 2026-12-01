/**
 * Today's doses from the medication chart. Pure; local time (the practice is
 * in Enugu, WAT).
 *
 * Each scheduled time of a running row is one slot:
 *   given        a dose recorded as given (or self-administered)
 *   not_given    recorded as withheld / refused / not available / patient away
 *   due          from 30 minutes before to 60 minutes after the time
 *   overdue      more than 60 minutes after the time, nothing recorded
 *   upcoming     more than 30 minutes ahead
 *   held         the line is on hold after a reaction (awaiting a doctor):
 *                not due, never overdue
 * Times before the row started (prescribed later in the day) or after it
 * ended are not slots at all. When needed (PRN) rows have no slots: "Give a
 * dose" any time, with the last dose shown. A stat dose is one slot at the time
 * it was prescribed.
 */
import type { AdministrationStatus, DailyMedicationChart, MedicationAdministration, ScheduledMedication } from '../medication-chart/types';
import { rowLiveAt, rowSlotsInWindow, slotTime } from './chart';

export const DUE_BEFORE_MIN = 30;
export const OVERDUE_AFTER_MIN = 60;

export type SlotStatus = 'given' | 'not_given' | 'due' | 'overdue' | 'upcoming' | 'held';

export interface DoseSlot {
  row: ScheduledMedication;
  /** "08:00", as on the chart. */
  time: string;
  at: Date;
  status: SlotStatus;
  /** The record for the slot (the latest when there are several). */
  administration?: MedicationAdministration;
}

export interface RowDoses {
  row: ScheduledMedication;
  /** Running at `now` (not ended). */
  live: boolean;
  /** Given when needed: no slots. */
  prn: boolean;
  slots: DoseSlot[];
  /** Every record for the row today, newest first (scheduled and extra doses). */
  records: MedicationAdministration[];
  lastGiven?: MedicationAdministration;
  /** On hold after a reaction. */
  held: boolean;
}

const GIVEN: AdministrationStatus[] = ['given', 'self_administered'];
export const isGivenStatus = (s: AdministrationStatus) => GIVEN.includes(s);

const created = (a: MedicationAdministration) => new Date(a.createdAt as unknown as string).getTime() || 0;

export function slotStatus(at: Date, now: Date, record?: MedicationAdministration, heldAt?: string): SlotStatus {
  if (record) return isGivenStatus(record.status) ? 'given' : 'not_given';
  const held = heldAt ? new Date(heldAt).getTime() : NaN;
  if (Number.isFinite(held) && at.getTime() + OVERDUE_AFTER_MIN * 60_000 >= held) return 'held';
  const diffMin = (now.getTime() - at.getTime()) / 60_000;
  if (diffMin > OVERDUE_AFTER_MIN) return 'overdue';
  if (diffMin >= -DUE_BEFORE_MIN) return 'due';
  return 'upcoming';
}

const SLOT_ORDER = (t: string) => (t === '00:00' ? '24:00' : t);

export function rowDoses(row: ScheduledMedication, administrations: MedicationAdministration[], day: Date, now: Date): RowDoses {
  const records = administrations.filter(a => a.scheduledMedicationId === row.id).sort((a, b) => created(b) - created(a));
  const prn = row.frequency === 'as_needed' || !(row.scheduledTimes ?? []).length;
  const slots: DoseSlot[] = prn ? [] : [...new Set(rowSlotsInWindow(row, day))]
    .sort((a, b) => SLOT_ORDER(a).localeCompare(SLOT_ORDER(b)))
    .map(time => {
      const at = slotTime(day, time);
      const administration = records.find(a => !a.unscheduled && a.scheduledTime === time);
      return { row, time, at, status: slotStatus(at, now, administration, row.heldAt), administration };
    });
  return { row, live: rowLiveAt(row, now), prn, slots, records, lastGiven: records.find(a => isGivenStatus(a.status)), held: !!row.heldAt };
}

export interface ChartDoses {
  rows: RowDoses[];
  /** Due now, earliest first. */
  due: DoseSlot[];
  /** Overdue, earliest first. */
  overdue: DoseSlot[];
}

/** Every row's doses for the chart's day. Ended rows keep the slots recorded before they ended. */
export function chartDoses(chart: DailyMedicationChart | null | undefined, now: Date): ChartDoses {
  if (!chart) return { rows: [], due: [], overdue: [] };
  const day = new Date(chart.chartDate as unknown as string);
  const rows = (chart.scheduledMedications ?? []).map(r => rowDoses(r, chart.administrations ?? [], day, now));
  const slots = rows.flatMap(r => r.slots);
  const byTime = (a: DoseSlot, b: DoseSlot) => a.at.getTime() - b.at.getTime() || a.row.medicationName.localeCompare(b.row.medicationName);
  return {
    rows,
    due: slots.filter(s => s.status === 'due').sort(byTime),
    overdue: slots.filter(s => s.status === 'overdue').sort(byTime),
  };
}

/**
 * The slot a "Give dose" records against: the one due now; else the latest
 * overdue (a late dose); else the next upcoming (given early). Undefined when
 * nothing is left today, the row is when needed (PRN) or on hold: the dose is
 * then recorded as an extra dose outside the schedule.
 */
export function slotToGive(r: Pick<RowDoses, 'slots' | 'prn' | 'held'>): DoseSlot | undefined {
  if (r.prn || r.held) return undefined;
  const open = r.slots.filter(s => !s.administration);
  return open.find(s => s.status === 'due')
    ?? [...open].reverse().find(s => s.status === 'overdue')
    ?? open.find(s => s.status === 'upcoming');
}

/** "Ceftriaxone 08:00, Paracetamol 08:00 +2". */
export function overdueSummary(slots: DoseSlot[], max = 3): string {
  const parts = slots.slice(0, max).map(s => `${s.row.medicationName} ${s.time}`);
  return parts.join(', ') + (slots.length > max ? ` +${slots.length - max}` : '');
}
