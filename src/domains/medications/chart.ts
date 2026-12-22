/**
 * The day's medication chart (MAR) kept in step with the prescriptions. Pure.
 *
 * reconcileChart(chart | null, lines, ctx) returns the day's chart with
 *   - every ACTIVE line scheduled (a row per prescription line: key
 *     prescriptionId + medicationId; rows made before rows carried the line id
 *     are matched by prescriptionId + name and given the id);
 *   - rows whose line was withdrawn, completed or superseded ENDED (endDate),
 *     never deleted, so every administration stays on the chart;
 *   - a row of a superseded line moved onto the line that replaced it when the
 *     MDT harmonised prescription continues the same medicine at the same
 *     dose and frequency (the doses already given today stay with it);
 *   - totals recomputed (slots inside each row's start / end that day).
 * A stat dose is charted only on the day it was prescribed; a weekly medicine
 * only on its weekday. A new chart takes the id mar-<patientId>-<yyyy-MM-dd>,
 * so two devices do not make two charts for one day.
 *
 * The MAR page (/medication-chart) and the patient's Medications tab both use
 * it: a medicine prescribed later in the day now appears, and a withdrawn one
 * stops being due.
 */
import { format } from 'date-fns';
import type { Prescription } from '../../types';
import type { DailyMedicationChart, ScheduledMedication } from '../medication-chart/types';
import { chartRoute, chartSchedule } from '../mdt/prescription';
import { resolveDrug } from '../mdt/drugLexicon';
import { frequencyCode, sameDose, sameFrequency } from '../mdt/medParse';
import { DAY_MS, lineKeyOf, nameKeyOf, normName, type RxLine } from './lines';

export const chartIdFor = (patientId: string, day: Date) => `mar-${patientId}-${format(day, 'yyyy-MM-dd')}`;

/**
 * The local day a chart is for, read from its id (mar-<patientId>-<yyyy-MM-dd>),
 * or null for an older chart with a random id. The id is the truth: a cloud
 * DATE column keeps only the UTC date of local midnight (in Nigeria the day
 * before), so the stored chartDate can come back a day early.
 */
export function dayFromChartId(id: string | undefined | null): Date | null {
  const m = /^mar-.+-(\d{4})-(\d{2})-(\d{2})$/.exec(id ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export const startOfLocalDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const sameLocalDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const toDate = (v: unknown): Date | null => {
  if (v == null || v === '') return null;
  const d = v instanceof Date ? v : new Date(v as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** The clock time of a slot on the chart's day. "00:00" is midnight at the END of the day (the last QDS dose). */
export function slotTime(day: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const d = startOfLocalDay(day);
  if ((h === 0 && (m || 0) === 0) || h === 24) return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h || 0, m || 0);
}

/** The row's key, as the line's: prescriptionId|medicationId, else prescriptionId|name:<name>. */
export const rowKeys = (r: Pick<ScheduledMedication, 'prescriptionId' | 'medicationId' | 'medicationName'>) =>
  r.medicationId ? [`${r.prescriptionId}|${r.medicationId}`] : [nameKeyOf(r.prescriptionId, r.medicationName)];

const lineKeys = (l: RxLine) => [lineKeyOf(l.prescription.id, l.med), nameKeyOf(l.prescription.id, l.med.name)];

/** Is the row running at `at`? */
export const rowLiveAt = (r: Pick<ScheduledMedication, 'endDate'>, at: Date) => {
  const end = toDate(r.endDate);
  return !end || end.getTime() > at.getTime();
};

/** Slots of a row inside its start / end on the chart's day. */
export function rowSlotsInWindow(r: Pick<ScheduledMedication, 'scheduledTimes' | 'startDate' | 'endDate'>, day: Date): string[] {
  const start = toDate(r.startDate);
  const end = toDate(r.endDate);
  return (r.scheduledTimes ?? []).filter(t => {
    const at = slotTime(day, t).getTime();
    return (!start || at >= start.getTime() - 30 * 60_000) && (!end || at < end.getTime());
  });
}

/** Should this active line be on the chart of `day`? (stat: the day prescribed; weekly: its weekday). */
export function chartsOn(l: RxLine, day: Date): boolean {
  const d0 = startOfLocalDay(day).getTime();
  const s0 = startOfLocalDay(l.startedAt).getTime();
  if (d0 < s0) return false;
  if (l.courseEndsAt.getTime() <= d0) return false;
  if (l.stat) return d0 === s0;
  if (frequencyCode(l.med.frequency) === 'weekly') return Math.round((d0 - s0) / DAY_MS) % 7 === 0;
  return true;
}

export interface ReconcileCtx {
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  /** The chart's day (local). */
  day: Date;
  /** The moment of reconciliation (rows ended now when a line ended earlier). */
  now: Date;
  nurse?: { id: string; name: string };
  newId: () => string;
  /** The prescriber's name, for new rows. */
  nameOf?: (userId: string) => string | undefined;
}

export interface ReconcileResult {
  chart: DailyMedicationChart;
  /** Anything to write (a new chart, rows added / ended / moved, totals). */
  changed: boolean;
  added: ScheduledMedication[];
  ended: ScheduledMedication[];
}

const endNote = (l: RxLine, at: Date) => {
  const why = l.state === 'withdrawn' ? `withdrawn${l.med.withdrawnReason ? ` (${l.med.withdrawnReason})` : ''}`
    : l.state === 'completed' ? 'course completed'
      : l.state === 'superseded' ? 'replaced by the MDT harmonised prescription'
        : 'prescription cancelled';
  return `Ended ${format(at, 'd MMM HH:mm')}: ${why}`;
};

/** Totals for a chart: slots within each row's window, doses given (self-administered counts), compliance. */
export function chartTotals(chart: Pick<DailyMedicationChart, 'scheduledMedications' | 'administrations' | 'chartDate'>) {
  const day = toDate(chart.chartDate) ?? new Date();
  const totalScheduled = (chart.scheduledMedications ?? []).reduce((n, r) => n + rowSlotsInWindow(r, day).length, 0);
  const totalAdministered = (chart.administrations ?? []).filter(a => a.status === 'given' || a.status === 'self_administered').length;
  const complianceRate = totalScheduled > 0 ? Math.min(100, Math.round((totalAdministered / totalScheduled) * 100)) : 0;
  return { totalScheduled, totalAdministered, complianceRate };
}

/** The new row for a line. */
export function rowForLine(l: RxLine, ctx: ReconcileCtx): ScheduledMedication {
  const sched = chartSchedule(l.med.frequency);
  return {
    id: ctx.newId(),
    prescriptionId: l.prescription.id,
    medicationId: l.med.id || undefined,
    medicationName: l.med.name,
    genericName: l.med.genericName,
    dosage: l.med.dosage,
    route: chartRoute(l.med.route),
    frequency: sched.frequency,
    // A stat dose is due when prescribed; PRN has no times.
    scheduledTimes: l.stat ? [format(l.startedAt, 'HH:mm')] : sched.scheduledTimes,
    startDate: l.startedAt,
    ...(l.courseEndsAt.getTime() < startOfLocalDay(ctx.day).getTime() + DAY_MS && !l.courseAssumed ? { endDate: l.courseEndsAt } : {}),
    specialInstructions: l.med.instructions,
    prescribedBy: l.prescription.prescribedBy,
    prescribedByName: ctx.nameOf?.(l.prescription.prescribedBy) || '',
    ...(l.held && l.med.heldAt ? { heldAt: l.med.heldAt } : {}),
  };
}

/**
 * The day's chart reconciled with the patient's prescription lines (all of
 * them, any state: the active ones are scheduled, the others end their rows).
 */
export function reconcileChart(chart: DailyMedicationChart | null | undefined, lines: RxLine[], ctx: ReconcileCtx): ReconcileResult {
  const now = ctx.now;
  const byKey = new Map<string, RxLine>();
  for (const l of lines) for (const k of lineKeys(l)) if (!byKey.has(k)) byKey.set(k, l);
  const active = lines.filter(l => l.state === 'active' && chartsOn(l, ctx.day));

  const rows: ScheduledMedication[] = [];
  const ended: ScheduledMedication[] = [];
  const covered = new Set<string>();
  let changed = !chart;

  for (const r0 of chart?.scheduledMedications ?? []) {
    let r = r0;
    const line = rowKeys(r).map(k => byKey.get(k)).find(Boolean);
    if (line && !r.medicationId && line.med.id) { r = { ...r, medicationId: line.med.id }; changed = true; }
    if (!line) { rows.push(r); continue; } // a row this function does not own (no such prescription): left alone
    if (!rowLiveAt(r, now)) { covered.add(line.key); rows.push(r); continue; }
    if (line.state === 'active') {
      covered.add(line.key);
      // The hold follows the line: set while held, cleared when a doctor resumes it.
      const heldAt = line.held ? line.med.heldAt : undefined;
      if ((r.heldAt || undefined) !== heldAt) {
        const { heldAt: _old, ...rest } = r;
        r = heldAt ? { ...rest, heldAt } : rest;
        changed = true;
      }
      rows.push(r);
      continue;
    }
    // A continued medicine on the MDT harmonised prescription keeps today's row (and its doses).
    if (line.state === 'superseded' && line.prescription.supersededBy) {
      const key = resolveDrug(line.med.name || line.med.genericName || '').key;
      const next = active.find(a => a.prescription.id === line.prescription.supersededBy && !covered.has(a.key)
        && resolveDrug(a.med.name || a.med.genericName || '').key === key && sameDose(a.med.dosage, line.med.dosage) && sameFrequency(a.med.frequency, line.med.frequency));
      if (next) {
        covered.add(next.key);
        rows.push({ ...r, prescriptionId: next.prescription.id, medicationId: next.med.id || undefined });
        changed = true;
        continue;
      }
    }
    const at = line.endedAt && line.endedAt.getTime() < now.getTime() ? line.endedAt : now;
    const endedRow = { ...r, endDate: at, specialInstructions: [r.specialInstructions, endNote(line, at)].filter(Boolean).join(' · ') };
    rows.push(endedRow);
    ended.push(endedRow);
    covered.add(line.key);
    changed = true;
  }

  const added: ScheduledMedication[] = [];
  for (const l of active) {
    if (covered.has(l.key)) continue;
    // A legacy row matched by name covers the line too (same prescription, same name).
    if (rows.some(r => r.prescriptionId === l.prescription.id && !r.medicationId && normName(r.medicationName) === normName(l.med.name))) continue;
    const row = rowForLine(l, ctx);
    rows.push(row);
    added.push(row);
    covered.add(l.key);
    changed = true;
  }

  const base: DailyMedicationChart = chart ?? {
    id: chartIdFor(ctx.patientId, ctx.day),
    patientId: ctx.patientId,
    hospitalId: ctx.hospitalId || '',
    admissionId: ctx.admissionId || '',
    chartDate: startOfLocalDay(ctx.day),
    shiftType: 'morning',
    assignedNurseId: ctx.nurse?.id || '',
    assignedNurseName: ctx.nurse?.name || '',
    scheduledMedications: [],
    administrations: [],
    totalScheduled: 0, totalAdministered: 0, complianceRate: 0,
    isCompleted: false,
    createdAt: now, updatedAt: now,
    syncStatus: 'pending',
  };
  const totals = chartTotals({ scheduledMedications: rows, administrations: base.administrations ?? [], chartDate: base.chartDate });
  if (chart && (chart.totalScheduled !== totals.totalScheduled || chart.totalAdministered !== totals.totalAdministered || chart.complianceRate !== totals.complianceRate)) changed = true;
  const next: DailyMedicationChart = {
    ...base,
    // An admission that started after the chart was made (a clinic chart, then admitted).
    admissionId: base.admissionId || ctx.admissionId || '',
    scheduledMedications: rows, administrations: base.administrations ?? [], ...totals,
    ...(changed ? { updatedAt: now } : {}),
  };
  if (chart && !chart.admissionId && ctx.admissionId) changed = true;
  return { chart: next, changed, added, ended };
}

/** Of several charts for one patient and day (two devices before the deterministic id), the one to use. */
/** The chart with chartDate set from its id when the two disagree (see dayFromChartId). */
function withIdDay(c: DailyMedicationChart): DailyMedicationChart {
  const d = dayFromChartId(c.id);
  const stored = toDate(c.chartDate);
  return d && (!stored || stored.getTime() !== d.getTime()) ? { ...c, chartDate: d } : c;
}

export function pickDayChart(charts: DailyMedicationChart[], patientId: string, day: Date): DailyMedicationChart | null {
  // The deterministic id first, whatever its stored chartDate says (see dayFromChartId).
  const want = chartIdFor(patientId, day);
  const byId = charts.find(c => c.id === want && c.patientId === patientId);
  if (byId) return withIdDay(byId);
  const same = charts.filter(c => {
    if (c.patientId !== patientId) return false;
    const fromId = dayFromChartId(c.id);
    const d = fromId ?? toDate(c.chartDate);
    return !!d && sameLocalDay(d, day);
  });
  if (!same.length) return null;
  return withIdDay(same.find(c => c.id === want)
    ?? same.sort((a, b) => (b.administrations?.length ?? 0) - (a.administrations?.length ?? 0)
      || (toDate(b.updatedAt)?.getTime() ?? 0) - (toDate(a.updatedAt)?.getTime() ?? 0))[0]);
}

/** A chart without its rows or doses list (null / not an array): not as it was written. */
export const isDamagedChart = (c: Pick<DailyMedicationChart, 'scheduledMedications' | 'administrations'>) =>
  !Array.isArray(c.scheduledMedications) || !Array.isArray(c.administrations);

/**
 * Per admitted patient, what the chart depends on: the prescriptions (lines,
 * withdrawals, holds) and today's chart (rows; damaged or missing). A change
 * means the chart may need reconciling. Pure.
 */
export function chartSignature(prescriptions: Pick<Prescription, 'id' | 'status' | 'supersededAt' | 'medications'>[], charts: DailyMedicationChart[], patientId: string, now: Date): string {
  const rx = prescriptions.map(p => `${p.id}:${p.status}:${p.supersededAt ?? ''}:${(p.medications ?? []).map(m => `${m.id}${m.withdrawnAt ?? ''}${m.heldAt ?? ''}${m.completedAt ?? ''}`).join(',')}`).sort().join('|');
  const c = pickDayChart(charts, patientId, now);
  const chart = c ? `${c.id}:${Array.isArray(c.scheduledMedications) ? c.scheduledMedications.length : 'x'}:${Array.isArray(c.administrations) ? 'a' : 'x'}` : 'none';
  return `${startOfLocalDay(now).getTime()}#${rx}#${chart}`;
}
