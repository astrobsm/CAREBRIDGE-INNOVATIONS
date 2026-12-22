/**
 * Caregiver medicine doses on the medication chart. Pure.
 *
 * A dose the caregiver records on their link (Given / Refused by the patient /
 * Not given) is copied onto the patient's medication chart for that day, on
 * the row of the same prescription line, as a dose outside the schedule (the
 * way a dose given in the clinic is charted for a patient who is not
 * admitted). Its id is hcfam-<tick id>, so a dose is never copied twice, on
 * any device: the chart merge keeps one administration per id.
 *
 * Not copied: a medicine task with no prescription line (typed in by hand),
 * and a medicine whose line is not on that day's chart (a weekly or stat
 * medicine not due that day).
 */
import { format } from 'date-fns';
import type { AdministrationStatus, DailyMedicationChart, MedicationAdministration, ScheduledMedication } from '../../medication-chart/types';
import { chartTotals, rowKeys, rowLiveAt } from '../../medications/chart';
import { nameKeyOf } from '../../medications/lines';
import type { CareTask } from '../careTasks';
import type { FamilyTick, MedOutcome } from './familyTypes';

export const CAREGIVER_DOSE_PREFIX = 'hcfam-';
export const caregiverDoseId = (tickId: string) => `${CAREGIVER_DOSE_PREFIX}${tickId}`;
export const isCaregiverDose = (a: Pick<MedicationAdministration, 'id'>) => a.id.startsWith(CAREGIVER_DOSE_PREFIX);

/** How the caregiver's answer reads on the chart. */
export const CHART_STATUS: Record<MedOutcome, AdministrationStatus> = { given: 'given', refused: 'refused', missed: 'withheld' };
const NOT_GIVEN_REASON: Record<Exclude<MedOutcome, 'given'>, string> = {
  refused: 'Refused by the patient (caregiver link)',
  missed: 'Not given (caregiver link)',
};

/** The caregiver's medicine entries, with the prescription line of their task. */
export function caregiverMedicineTicks(ticks: readonly FamilyTick[], tasks: readonly CareTask[]): Array<{ tick: FamilyTick; task: CareTask }> {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const out: Array<{ tick: FamilyTick; task: CareTask }> = [];
  for (const tick of ticks) {
    if (tick.task_kind !== 'medicine' || !tick.id || !Number.isFinite(Date.parse(tick.done_at))) continue;
    const task = byId.get(tick.task_id);
    if (task?.kind === 'medicine' && task.rx?.prescriptionId) out.push({ tick, task });
  }
  return out;
}

/** The chart row of the task's prescription line (live at the time of the dose, else any on that day's chart). */
export function rowForTask(chart: Pick<DailyMedicationChart, 'scheduledMedications'>, task: CareTask, at: Date): ScheduledMedication | undefined {
  const rx = task.rx;
  if (!rx) return undefined;
  const keys = new Set([rx.key, nameKeyOf(rx.prescriptionId, rx.name)]);
  const rows = (Array.isArray(chart.scheduledMedications) ? chart.scheduledMedications : []).filter(r => rowKeys(r).some(k => keys.has(k))
    || (r.prescriptionId === rx.prescriptionId && nameKeyOf(r.prescriptionId, r.medicationName) === nameKeyOf(rx.prescriptionId, rx.name)));
  return rows.find(r => rowLiveAt(r, at)) ?? rows[0];
}

/** The administration a caregiver entry becomes on the chart. */
export function caregiverAdministration(chart: Pick<DailyMedicationChart, 'id'>, row: ScheduledMedication, tick: FamilyTick, now: Date): MedicationAdministration {
  const outcome: MedOutcome = tick.details?.med ?? 'given';
  const at = new Date(tick.done_at);
  const time = format(at, 'HH:mm');
  const who = (tick.done_by_name || '').trim() || 'Caregiver';
  const note = (tick.note || '').trim();
  return {
    id: caregiverDoseId(tick.id),
    chartId: chart.id,
    scheduledMedicationId: row.id,
    medicationName: row.medicationName,
    dosage: row.dosage,
    route: row.route,
    scheduledTime: time,
    actualTime: time,
    status: CHART_STATUS[outcome],
    unscheduled: true,
    ...(outcome !== 'given' ? { reasonNotGiven: note ? `${NOT_GIVEN_REASON[outcome]}: ${note}` : NOT_GIVEN_REASON[outcome] } : {}),
    administeredBy: `family-link:${tick.id}`,
    administeredByName: `${who} (caregiver link)`,
    notes: [`Entered on the caregiver link by ${who}`, outcome === 'given' ? note : ''].filter(Boolean).join(' · ').slice(0, 600),
    createdAt: now,
  };
}

/**
 * The chart with the caregiver entries of its day that it does not have yet
 * (totals recomputed), and how many were added and skipped. `added` 0: leave
 * the chart as it is.
 */
export function withCaregiverDoses(chart: DailyMedicationChart, entries: ReadonlyArray<{ tick: FamilyTick; task: CareTask }>, now: Date): { chart: DailyMedicationChart; added: number; notOnChart: number } {
  const have = new Set((Array.isArray(chart.administrations) ? chart.administrations : []).map(a => a.id));
  const add: MedicationAdministration[] = [];
  let notOnChart = 0;
  for (const { tick, task } of entries) {
    const id = caregiverDoseId(tick.id);
    if (have.has(id)) continue;
    const row = rowForTask(chart, task, new Date(tick.done_at));
    if (!row) { notOnChart++; continue; }
    add.push(caregiverAdministration(chart, row, tick, now));
    have.add(id);
  }
  if (!add.length) return { chart, added: 0, notOnChart };
  const administrations = [...(Array.isArray(chart.administrations) ? chart.administrations : []), ...add];
  const next: DailyMedicationChart = { ...chart, administrations, updatedAt: now };
  return { chart: { ...next, ...chartTotals(next) }, added: add.length, notOnChart };
}

/** The local days (yyyy-MM-dd, with a Date on that day) the entries fall on, newest first. */
export function daysOf(entries: ReadonlyArray<{ tick: FamilyTick }>): Array<{ key: string; day: Date }> {
  const m = new Map<string, Date>();
  for (const { tick } of entries) {
    const d = new Date(tick.done_at);
    const k = format(d, 'yyyy-MM-dd');
    if (!m.has(k)) m.set(k, d);
  }
  return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, day]) => ({ key, day }));
}
