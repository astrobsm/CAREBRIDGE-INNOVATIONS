/**
 * The medication module against the database: keep the day's chart in step
 * with the prescriptions, prescribe, withdraw, and record a dose. The rules
 * are the pure modules beside this one; this file reads, writes (Dexie
 * first, then the existing sync path) and audits.
 *
 * Shared by the patient's Medications tab and the MAR page (/medication-chart).
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { pushMedicationChart, refreshRecordFromCloud, syncRecord } from '../../services/cloudSyncService';
import { logAuditEvent } from '../../services/auditService';
import { recordMedicationEntryEarning } from '../../services/staffEarningsService';
import type { Prescription, User } from '../../types';
import type { DailyMedicationChart } from '../medication-chart/types';
import { actorOf } from '../clinical/services/clerkingService';
import { recordAdverseEvent } from '../riskScores/service';
import { patientLines } from './lines';
import { chartIdFor, isDamagedChart, pickDayChart, reconcileChart, rowLiveAt, startOfLocalDay } from './chart';
import { buildDose, isSevere, AdministrationError, canAdminister, type DoseInput } from './administer';
import { buildPrescription, continueThroughResult, replacedReason, setLineReview, type BuildInput } from './prescribe';
import type { SafetyFlag } from '../mdt/records';
import { WithdrawalError, completeLine, findLine, holdLine, resumeLine, withdrawLine, withholdLines, type WithholdPick } from './withdrawal';

const asRecord = (r: unknown) => r as Record<string, unknown>;
const nameOfUser = (u: Pick<User, 'firstName' | 'lastName'>) => `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Unknown';

async function prescriberNames(): Promise<(id: string) => string | undefined> {
  const users = await db.users.toArray();
  const map = new Map(users.map(u => [u.id, nameOfUser(u)]));
  return id => map.get(id);
}

export interface SyncChartOpts {
  /** The chart's day (default today). */
  day?: Date;
  now?: Date;
  /** Make a chart even when the patient is not admitted (a dose given in the clinic). */
  create?: boolean;
}

/**
 * The patient's chart for the day, reconciled with the prescriptions and
 * written when anything changed. Admitted patients always get one for today;
 * others only when `create` (a dose recorded in the clinic) or when one exists.
 * Returns null when there is none to show.
 */
export async function syncDayChart(patientId: string, user: ChartUser, opts: SyncChartOpts = {}): Promise<DailyMedicationChart | null> {
  // One reconciliation per patient at a time (the tab, the admitted-patients
  // keeper and a save can ask together): the second reads what the first wrote,
  // so a new chart is not made twice with different row ids.
  const prev = chartLocks.get(patientId) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(() => reconcileDayChart(patientId, user, opts));
  const tail = run.then(r => r.pushed, () => undefined);
  chartLocks.set(patientId, tail);
  void tail.finally(() => { if (chartLocks.get(patientId) === tail) chartLocks.delete(patientId); });
  const { chart, pushed } = await run;
  // The chart as it is on the device NOW (a dose may have been recorded since),
  // merged with the cloud's copy before the upload: never a stale whole-row overwrite.
  if (pushed) await pushMedicationChart(pushed.id);
  return chart;
}

type ChartUser = Pick<User, 'id' | 'firstName' | 'lastName' | 'hospitalId'> | null;
const chartLocks = new Map<string, Promise<unknown>>();

async function reconcileDayChart(patientId: string, user: ChartUser, opts: SyncChartOpts): Promise<{ chart: DailyMedicationChart | null; pushed?: DailyMedicationChart }> {
  const now = opts.now ?? new Date();
  const day = opts.day ?? now;
  // A future day is not charted ahead.
  if (startOfLocalDay(day).getTime() > startOfLocalDay(now).getTime()) return { chart: null };
  const [prescriptions, charts, admissions, nameOf] = await Promise.all([
    db.prescriptions.where('patientId').equals(patientId).toArray(),
    db.medicationCharts.where('patientId').equals(patientId).toArray(),
    db.admissions.where('patientId').equals(patientId).toArray(),
    prescriberNames(),
  ]);
  const admission = admissions.find(a => a.status === 'active');
  const existing = pickDayChart(charts, patientId, day);
  if (!existing && !admission && !opts.create) return { chart: null };
  // A chart whose rows or doses were lost on this device (an incomplete realtime
  // event), or no chart here yet for the day (another device may have made it
  // and recorded doses on it): the cloud's copy first, merged with the device's,
  // so a new chart is not built over doses already given.
  if (!existing || isDamagedChart(existing)) await refreshRecordFromCloud('medicationCharts', existing?.id ?? chartIdFor(patientId, day));
  // A past day is reconciled as it stood at the end of that day.
  const endOfDay = new Date(startOfLocalDay(day).getTime() + 86_400_000 - 1);
  const asOf = endOfDay.getTime() < now.getTime() ? endOfDay : now;
  const lines = patientLines(prescriptions, asOf).all;
  // Read, reconcile and write in one transaction on the freshest copy: a dose
  // recorded (or a cloud copy merged in) while this ran is never overwritten by
  // the chart as it was read earlier.
  return db.transaction('rw', db.medicationCharts, async () => {
    const fresh = pickDayChart(await db.medicationCharts.where('patientId').equals(patientId).toArray(), patientId, day);
    if (!fresh && !admission && !opts.create) return { chart: null };
    const { chart, changed } = reconcileChart(fresh, lines, {
      patientId, day, now: asOf, newId: uuidv4, nameOf,
      hospitalId: admission?.hospitalId || user?.hospitalId || '', admissionId: admission?.id || '',
      nurse: user ? { id: user.id, name: nameOfUser(user) } : undefined,
    });
    if (!changed) return { chart };
    await db.medicationCharts.put(chart);
    return { chart, pushed: chart };
  });
}

/**
 * Today's chart for every admitted patient whose prescriptions or chart
 * changed (the signature given): run by the app-wide keeper, so a medicine
 * prescribed anywhere (Medications tab, MDT, clerking plan, pharmacy, another
 * device) and a patient just admitted are charted without opening the tab.
 */
export async function keepAdmittedCharts(patientIds: string[], user: ChartUser, now = new Date()): Promise<void> {
  for (const id of patientIds) {
    try { await syncDayChart(id, user, { now }); }
    catch (e) { console.error('Medication chart reconciliation failed for an admitted patient:', e); }
  }
}

// ── Prescribe ──────────────────────────────────────────────────────────────

export async function savePrescription(input: Omit<BuildInput, 'prescriber' | 'now' | 'newId'>, user: User): Promise<Prescription> {
  const now = new Date();
  const prescription = buildPrescription({ ...input, prescriber: actorOf(user), now, newId: uuidv4 });
  // A dose change / switch: the old line is withdrawn together with this save (checked first, so a
  // line that can no longer be withdrawn stops the save instead of leaving both running).
  const r = input.replaces;
  let replaced: Prescription | null = null;
  if (r?.prescriptionId && r.lineRef) {
    const old = await db.prescriptions.get(r.prescriptionId);
    if (!old) throw new Error('The medicine being changed was not found');
    if (old.patientId !== prescription.patientId) throw new Error('The medicine being changed belongs to another patient');
    replaced = withdrawLine({ prescription: old, lineRef: r.lineRef, reason: replacedReason(r, prescription.medications), by: actorOf(user), now });
  }
  await db.prescriptions.put(prescription);
  await syncRecord('prescriptions', asRecord(prescription));
  if (replaced && r?.lineRef) {
    await db.prescriptions.put(replaced);
    await syncRecord('prescriptions', asRecord(replaced));
    const line = findLine(replaced, r.lineRef);
    void logAuditEvent(user.id, 'update', 'prescriptions', replaced.id, {
      newValue: { withdrawn: line ? `${line.name} ${line.dosage}` : r.lineRef, reason: line?.withdrawnReason, replacedBy: prescription.id, status: replaced.status },
    });
  }
  void logAuditEvent(user.id, 'create', 'prescriptions', prescription.id, {
    newValue: { medicines: prescription.medications.map(m => `${m.name} ${m.dosage} ${m.frequency}`) },
  });
  // Every warning prescribed through: its own audit entry, with the reason and the prescriber.
  for (const m of prescription.medications) for (const o of m.safetyOverrides ?? []) {
    void logAuditEvent(user.id, 'override', 'prescriptions', prescription.id, { newValue: { medicine: m.name, flag: o.flagId, kind: o.kind, severity: o.severity, message: o.message, reason: o.reason, byName: o.byName, byRole: o.byRole } });
  }
  // An admitted patient's chart shows the new medicine now (not tomorrow).
  await syncDayChart(prescription.patientId, user, { now });
  return prescription;
}

// ── Withdraw ───────────────────────────────────────────────────────────────

export async function withdrawMedication(prescriptionId: string, lineRef: string, reason: string, user: User): Promise<Prescription> {
  const p = await db.prescriptions.get(prescriptionId);
  if (!p) throw new Error('Prescription not found');
  const now = new Date();
  const next = withdrawLine({ prescription: p, lineRef, reason, by: actorOf(user), now });
  await db.prescriptions.put(next);
  await syncRecord('prescriptions', asRecord(next));
  const line = next.medications.find(m => (m.id || `name:${(m.name || '').trim().toLowerCase()}`) === lineRef);
  void logAuditEvent(user.id, 'update', 'prescriptions', p.id, {
    oldValue: { status: p.status },
    newValue: { withdrawn: line ? `${line.name} ${line.dosage}` : lineRef, reason: reason.trim(), status: next.status },
  });
  // Today's chart stops showing it as due.
  await syncDayChart(p.patientId, user, { now });
  return next;
}

/** A doctor continues a running medicine despite a result warning, with the typed reason (kept on the line). */
export async function continueDespiteResult(prescriptionId: string, lineRef: string, flag: SafetyFlag, reason: string, user: User): Promise<Prescription> {
  const p = await db.prescriptions.get(prescriptionId);
  if (!p) throw new Error('Prescription not found');
  const next = continueThroughResult(p, lineRef, flag, reason, actorOf(user), new Date());
  await db.prescriptions.put(next);
  await syncRecord('prescriptions', asRecord(next));
  void logAuditEvent(user.id, 'update', 'prescriptions', p.id, { newValue: { continuedDespiteResult: flag.message, reason: reason.trim() } });
  return next;
}

/** A doctor records an antibiotic's indication and stop / review date (kept on the line). */
export async function setAntibioticReview(prescriptionId: string, lineRef: string, review: { indication: string; reviewAt: string }, user: User): Promise<Prescription> {
  const p = await db.prescriptions.get(prescriptionId);
  if (!p) throw new Error('Prescription not found');
  const next = setLineReview(p, lineRef, review, actorOf(user), new Date());
  await db.prescriptions.put(next);
  await syncRecord('prescriptions', asRecord(next));
  void logAuditEvent(user.id, 'update', 'prescriptions', p.id, { newValue: { antibioticReview: review.reviewAt, indication: review.indication } });
  return next;
}

/** A doctor marks the course completed now (no further doses due). */
export async function completeMedication(prescriptionId: string, lineRef: string, note: string, user: User): Promise<Prescription> {
  const p = await db.prescriptions.get(prescriptionId);
  if (!p) throw new Error('Prescription not found');
  const now = new Date();
  const next = completeLine({ prescription: p, lineRef, note, by: actorOf(user), now });
  await db.prescriptions.put(next);
  await syncRecord('prescriptions', asRecord(next));
  const line = findLine(next, lineRef);
  void logAuditEvent(user.id, 'update', 'prescriptions', p.id, { newValue: { completed: line ? `${line.name} ${line.dosage}` : lineRef, note: note.trim() || undefined } });
  await syncDayChart(p.patientId, user, { now });
  return next;
}

// ── Record a dose ──────────────────────────────────────────────────────────

export interface RecordDoseResult {
  chart: DailyMedicationChart;
  /** The dose was recorded but the reaction could not be (record it again from the adverse events panel). */
  reactionFailed?: boolean;
  /** A severe or life-threatening reaction was recorded: tell the doctor now. */
  severeReaction?: boolean;
  /** What happened to the medicine after the dose (the screen's decision). */
  lineAction?: 'held' | 'withdrawn';
  /** The hold or withdrawal failed (the dose itself was recorded). */
  lineActionFailed?: string;
}

/** After the dose: hold the line for senior review, or withdraw it (a doctor's Stop now). */
export interface AfterDose {
  action: 'hold' | 'withdraw';
  reason: string;
  kind?: 'review' | 'stop_requested';
  urgent?: boolean;
  /** Remedies / alternatives suggested at the screen, for the reviewing doctor. */
  advice?: string;
}

const lineRefOf = (r: { medicationId?: string; medicationName: string }) => r.medicationId || `name:${(r.medicationName || '').trim().toLowerCase()}`;

/**
 * Record a dose on the chart (given, or why not), the reaction seen with it in
 * the adverse events log (linked to the chart, the administration and the
 * prescription), and the staff earning for a dose given.
 */
export async function recordDose(chartId: string, input: DoseInput, user: User, after?: AfterDose): Promise<RecordDoseResult> {
  if (!canAdminister(user)) throw new AdministrationError('Only nurses and doctors record doses.');
  const first = await db.medicationCharts.get(chartId);
  if (!first) throw new AdministrationError('The medication chart was not found: open it again.');
  // Rows or doses lost on this device: repair the chart (cloud copy first) before recording on it.
  if (isDamagedChart(first)) {
    const repaired = await syncDayChart(first.patientId, user, { day: new Date(first.chartDate as unknown as string) });
    if (!repaired || repaired.id !== first.id || isDamagedChart(repaired)) throw new AdministrationError('The medication chart was being updated: open it again.');
  }
  const userName = nameOfUser(user);
  // The dose is added to the chart as it is on the device at the moment of
  // writing (read inside the transaction): never to a copy read earlier, and
  // never overwritten by a reconciliation running at the same time.
  const { administration, chart, next, row } = await db.transaction('rw', db.medicationCharts, async () => {
    const chart = await db.medicationCharts.get(chartId);
    if (!chart || isDamagedChart(chart)) throw new AdministrationError('The medication chart was being updated: open it again.');
    // The row the form was opened on; after a repair (new row ids) the row of the same prescription line.
    const row = chart.scheduledMedications.find(r => r.id === input.row.id)
      ?? chart.scheduledMedications.find(r => r.prescriptionId === input.row.prescriptionId && rowLiveAt(r, new Date())
        && (input.row.medicationId ? r.medicationId === input.row.medicationId : r.medicationName === input.row.medicationName))
      ?? input.row;
    const built = buildDose(chart, { ...input, row }, { id: user.id, name: userName, role: user.role }, uuidv4, new Date());
    await db.medicationCharts.put(built.chart);
    return { ...built, chart, next: built.chart, row };
  });
  if (administration.safetyOverride) {
    void logAuditEvent(user.id, 'override', 'medication_charts', chart.id, { newValue: { administrationId: administration.id, medicine: row.medicationName, ...administration.safetyOverride } });
  }
  // Uploaded now, merged with the cloud's copy (doses recorded on other devices kept).
  await pushMedicationChart(chart.id);

  const result: RecordDoseResult = { chart: next };
  if (input.reaction) {
    try {
      await recordAdverseEvent({
        patientId: chart.patientId, hospitalId: chart.hospitalId, admissionId: chart.admissionId || undefined,
        kind: 'medication', drug: row.genericName || row.medicationName, dose: row.dosage, route: row.route,
        chartId: chart.id, administrationId: administration.id, scheduledMedicationId: row.id, prescriptionId: row.prescriptionId,
        effects: input.reaction.effects, description: input.reaction.description, severity: input.reaction.severity,
        action: input.reaction.action, treatment: input.reaction.treatment, onsetAt: new Date(input.reaction.onsetLocal).toISOString(),
      }, user);
      result.severeReaction = isSevere(input.reaction.severity);
    } catch (e) {
      console.error('Error recording the reaction:', e);
      result.reactionFailed = true;
    }
  }

  // Held for senior review, or stopped (withdrawn by a doctor).
  if (after) {
    try {
      const p = await db.prescriptions.get(row.prescriptionId);
      if (!p) throw new Error('The prescription was not found');
      const now = new Date();
      const nextRx = after.action === 'withdraw'
        ? withdrawLine({ prescription: p, lineRef: lineRefOf(row), reason: after.reason, by: actorOf(user), now })
        : holdLine({ prescription: p, lineRef: lineRefOf(row), kind: after.kind ?? 'review', reason: after.reason, urgent: !!after.urgent, advice: after.advice, by: actorOf(user), now });
      await db.prescriptions.put(nextRx);
      await syncRecord('prescriptions', asRecord(nextRx));
      void logAuditEvent(user.id, 'update', 'prescriptions', p.id, { newValue: { [after.action === 'withdraw' ? 'withdrawn' : 'held']: row.medicationName, reason: after.reason, urgent: !!after.urgent } });
      result.lineAction = after.action === 'withdraw' ? 'withdrawn' : 'held';
      const synced = await syncDayChart(chart.patientId, user, { now, day: new Date(chart.chartDate) });
      if (synced) result.chart = synced;
    } catch (e) {
      console.error('Error holding / withdrawing after the dose:', e);
      result.lineActionFailed = e instanceof Error ? e.message : 'failed';
    }
  }

  // The medication entry earning for the staff member who gave it.
  if (input.status === 'given') {
    try {
      await recordMedicationEntryEarning(administration.id, chart.patientId, user.id, userName, user.role, user.hospitalId || '', row.medicationName);
    } catch (e) {
      console.error('Error recording medication earnings:', e);
    }
  }
  return result;
}

// ── Hold / resume ──────────────────────────────────────────────────────────

/** Withhold several of the patient's medicines with one reason (doctors and nurses); today's chart stops showing their doses as due. */
export async function withholdMedications(patientId: string, picks: WithholdPick[], reason: string, user: User): Promise<string[]> {
  if (!canAdminister(user)) throw new WithdrawalError('Only nurses and doctors withhold medicines.');
  const ids = [...new Set(picks.map(x => x.prescriptionId))];
  const prescriptions = (await Promise.all(ids.map(id => db.prescriptions.get(id)))).filter((p): p is Prescription => !!p && p.patientId === patientId);
  const now = new Date();
  const { changed, names } = withholdLines(prescriptions, picks, reason, actorOf(user), now);
  for (const p of changed) {
    await db.prescriptions.put(p);
    await syncRecord('prescriptions', asRecord(p));
    void logAuditEvent(user.id, 'update', 'prescriptions', p.id, { newValue: { withheld: names, reason: reason.trim() } });
  }
  if (changed.length) await syncDayChart(patientId, user, { now });
  return names;
}

/** A doctor lifts a hold (doses are due again). */
export async function resumeMedication(prescriptionId: string, lineRef: string, user: User): Promise<Prescription> {
  const p = await db.prescriptions.get(prescriptionId);
  if (!p) throw new Error('Prescription not found');
  const now = new Date();
  const next = resumeLine({ prescription: p, lineRef, by: actorOf(user), now });
  await db.prescriptions.put(next);
  await syncRecord('prescriptions', asRecord(next));
  void logAuditEvent(user.id, 'update', 'prescriptions', p.id, { newValue: { resumed: lineRef } });
  await syncDayChart(p.patientId, user, { now });
  return next;
}
