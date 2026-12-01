/**
 * Two copies of one day's medication chart made into one. Pure.
 *
 * A chart row (mar-<patientId>-<yyyy-MM-dd>) is written whole by every device
 * (Dexie put, Supabase upsert), so a copy written from a stale read (another
 * device that had not seen the dose yet, a reconciliation that read the chart
 * before the nurse recorded on it, an upsert that reached the server after a
 * newer one) silently removed doses already given: the slot came back as
 * overdue minutes after it was recorded. Every path that writes a chart from
 * elsewhere (realtime, pull, refresh from the cloud, the keeper, the MDT
 * approval) now merges instead:
 *
 *  - administrations are a union by id: a dose recorded on any copy is kept;
 *    the same administration on both copies keeps the later version (its own
 *    updatedAt, else createdAt);
 *  - scheduled rows are a union by id: the same row keeps the newer copy's
 *    fields, and an end (endDate) on either copy stays (the earlier end);
 *  - two rows for the same prescription line made independently (two devices
 *    building the day's chart before they saw each other's) become one (the
 *    smaller id, the same on every device) and the doses given on the other
 *    are moved onto it;
 *  - every other field comes from the newer copy (updatedAt); totals are
 *    recomputed.
 *
 * mergeChartCopies also says whether the merged chart holds anything either
 * copy lacked, so the caller can store it (local lacked) or push it so the
 * cloud heals (remote lacked).
 */
import type { DailyMedicationChart, MedicationAdministration, ScheduledMedication } from '../medication-chart/types';
import { chartTotals } from './chart';

const ms = (v: unknown): number => {
  if (v == null || v === '') return 0;
  const d = v instanceof Date ? v : new Date(v as string | number);
  const t = d.getTime();
  return Number.isNaN(t) ? 0 : t;
};

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** An administration's version: its own updatedAt (an edit or void), else when it was recorded. */
const adminStamp = (a: MedicationAdministration) => ms((a as unknown as { updatedAt?: unknown }).updatedAt) || ms(a.createdAt);

/** The prescription line a row charts (prescriptionId + medicationId, else + name). */
const rowLineKey = (r: ScheduledMedication) =>
  `${r.prescriptionId}|${r.medicationId ? r.medicationId : `name:${(r.medicationName || '').trim().toLowerCase()}`}`;

const earlier = (a: unknown, b: unknown): unknown => {
  const ta = ms(a), tb = ms(b);
  if (!ta) return tb ? b : undefined;
  if (!tb) return a;
  return ta <= tb ? a : b;
};

/** What a copy holds that matters for doses: rows (line, end, hold) and administrations (id, version, status). */
export function chartContent(c: Pick<DailyMedicationChart, 'scheduledMedications' | 'administrations'> | null | undefined): string {
  if (!c) return '';
  const rows = arr<ScheduledMedication>(c.scheduledMedications)
    .map(r => `${r.id}|${r.prescriptionId}|${r.medicationId ?? ''}|${ms(r.endDate)}|${r.heldAt ?? ''}`).sort();
  const admins = arr<MedicationAdministration>(c.administrations)
    .map(a => `${a.id}|${a.scheduledMedicationId}|${a.status}|${adminStamp(a)}`).sort();
  return `${rows.join(';')}#${admins.join(';')}`;
}

/** The two copies as one (see the file comment). Either may be damaged (rows or doses not an array). */
export function mergeCharts(local: DailyMedicationChart, remote: DailyMedicationChart): DailyMedicationChart {
  const remoteNewer = ms(remote.updatedAt) > ms(local.updatedAt);
  const newer = remoteNewer ? remote : local;
  const older = remoteNewer ? local : remote;

  // Rows: union by id, the newer copy's fields, an end kept from either.
  const rowsById = new Map<string, ScheduledMedication>();
  for (const r of arr<ScheduledMedication>(newer.scheduledMedications)) if (r?.id) rowsById.set(r.id, r);
  for (const r of arr<ScheduledMedication>(older.scheduledMedications)) {
    if (!r?.id) continue;
    const have = rowsById.get(r.id);
    if (!have) { rowsById.set(r.id, r); continue; }
    const end = earlier(have.endDate, r.endDate);
    if (ms(end) !== ms(have.endDate)) rowsById.set(r.id, { ...have, endDate: end as Date });
  }

  // One row per prescription line: the smaller id stays, the doses on the others move onto it.
  const byLine = new Map<string, ScheduledMedication[]>();
  for (const r of rowsById.values()) {
    const k = rowLineKey(r);
    byLine.set(k, [...(byLine.get(k) ?? []), r]);
  }
  const movedTo = new Map<string, string>();
  for (const group of byLine.values()) {
    if (group.length < 2) continue;
    const keep = [...group].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
    let end: unknown = keep.endDate;
    let allEnded = true;
    for (const r of group) {
      if (!r.endDate) allEnded = false;
      if (r.id === keep.id) continue;
      movedTo.set(r.id, keep.id);
      rowsById.delete(r.id);
      end = earlier(end, r.endDate);
    }
    // The kept row ends only when every copy of it ended (a live duplicate keeps it running).
    if (allEnded && ms(end) !== ms(keep.endDate)) rowsById.set(keep.id, { ...keep, endDate: end as Date });
  }

  // Administrations: union by id, the later version of the same one.
  const adminsById = new Map<string, MedicationAdministration>();
  const order: string[] = [];
  for (const a of [...arr<MedicationAdministration>(older.administrations), ...arr<MedicationAdministration>(newer.administrations)]) {
    if (!a?.id) continue;
    const have = adminsById.get(a.id);
    if (!have) { adminsById.set(a.id, a); order.push(a.id); continue; }
    if (adminStamp(a) > adminStamp(have)) adminsById.set(a.id, a);
  }
  const administrations = order
    .map(id => adminsById.get(id)!)
    .map(a => (movedTo.has(a.scheduledMedicationId) ? { ...a, scheduledMedicationId: movedTo.get(a.scheduledMedicationId)! } : a))
    .sort((a, b) => ms(a.createdAt) - ms(b.createdAt));

  // Rows in the newer copy's order, then any only the older copy had.
  const seen = new Set<string>();
  const scheduledMedications: ScheduledMedication[] = [];
  for (const r of [...arr<ScheduledMedication>(newer.scheduledMedications), ...arr<ScheduledMedication>(older.scheduledMedications)]) {
    if (!r?.id || seen.has(r.id) || !rowsById.has(r.id)) continue;
    seen.add(r.id);
    scheduledMedications.push(rowsById.get(r.id)!);
  }

  const merged: DailyMedicationChart = {
    ...older,
    ...newer,
    scheduledMedications,
    administrations,
    updatedAt: (remoteNewer ? remote.updatedAt : local.updatedAt) ?? newer.updatedAt,
  };
  return { ...merged, ...chartTotals(merged) };
}

export interface ChartMerge {
  chart: DailyMedicationChart;
  /** The merged chart holds rows or doses the local copy did not. */
  localMissing: boolean;
  /** The merged chart holds rows or doses the remote (cloud) copy did not: push it so the cloud heals. */
  remoteMissing: boolean;
}

/**
 * The local copy and a remote one (cloud row, realtime event) merged, with
 * what each lacked. When the remote lacked something the merged chart's
 * updatedAt moves to `now` (past both copies), so the push engine sees it as
 * changed and uploads it.
 */
export function mergeChartCopies(local: DailyMedicationChart, remote: DailyMedicationChart, now: Date = new Date()): ChartMerge {
  const merged = mergeCharts(local, remote);
  const content = chartContent(merged);
  const localMissing = content !== chartContent(local);
  const remoteMissing = content !== chartContent(remote);
  if (!remoteMissing) return { chart: merged, localMissing, remoteMissing };
  const stamp = Math.max(now.getTime(), ms(local.updatedAt) + 1, ms(remote.updatedAt) + 1);
  return { chart: { ...merged, updatedAt: new Date(stamp) }, localMissing, remoteMissing };
}
