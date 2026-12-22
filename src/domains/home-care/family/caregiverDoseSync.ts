/**
 * Copies the caregiver's medicine entries onto the patient's medication chart
 * (the rules: caregiverDoses.ts). Since 20270106100000_home_care_family_doses_to_chart.sql
 * the server puts each dose on the chart when the caregiver saves it (same id,
 * same reading); this copy stays as the fallback (before that SQL is run, or
 * if the server's copy failed: 'dose_chart_failed' in the link log). Run on a staff device when the family's
 * entries are read (the enrolment's Family tasks panel) and when the patient's
 * Medications tab opens; each entry is copied once (its id), so running it
 * again, or on several devices, adds nothing.
 *
 * The chart of the entry's day is made when the patient has none (as for a
 * dose given in the clinic), then the doses are added to the chart as it is
 * on the device at that moment and uploaded merged with the cloud's copy.
 */
import { db } from '../../../database';
import { pushMedicationChart } from '../../../services/cloudSyncService';
import type { User } from '../../../types';
import { isDamagedChart, pickDayChart } from '../../medications/chart';
import { syncDayChart } from '../../medications/service';
import { familyLinkTasks } from '../careTasks';
import type { HomeCareEnrolment } from '../types';
import { caregiverMedicineTicks, daysOf, withCaregiverDoses } from './caregiverDoses';
import { fetchFamilyTicks } from './familyService';
import type { FamilyTick } from './familyTypes';

type ChartUser = Pick<User, 'id' | 'firstName' | 'lastName' | 'hospitalId'> | null;

/** Entries older than this are left (the caregiver link takes none older than 48 hours). */
export const CAREGIVER_DOSE_DAYS = 3;

const running = new Map<string, Promise<number>>();

/** Copies the enrolment's caregiver doses in `ticks`; returns how many were added. One run per patient at a time. */
export function copyCaregiverDoses(e: Pick<HomeCareEnrolment, 'id' | 'patientId' | 'plan'>, ticks: readonly FamilyTick[], user: ChartUser, now = new Date()): Promise<number> {
  const prev = running.get(e.patientId) ?? Promise.resolve(0);
  const run = prev.catch(() => 0).then(() => copy(e, ticks, user, now));
  running.set(e.patientId, run);
  void run.finally(() => { if (running.get(e.patientId) === run) running.delete(e.patientId); }).catch(() => undefined);
  return run;
}

async function copy(e: Pick<HomeCareEnrolment, 'id' | 'patientId' | 'plan'>, ticks: readonly FamilyTick[], user: ChartUser, now: Date): Promise<number> {
  const from = now.getTime() - CAREGIVER_DOSE_DAYS * 86_400_000;
  const entries = caregiverMedicineTicks(ticks.filter(t => Date.parse(t.done_at) >= from && Date.parse(t.done_at) <= now.getTime() + 5 * 60_000), familyLinkTasks(e));
  if (!entries.length || !e.patientId) return 0;
  let added = 0;
  for (const { key, day } of daysOf(entries)) {
    const onDay = entries.filter(x => daysOf([x])[0].key === key);
    // Nothing new for this day on the device's chart: no chart made, nothing written.
    const local = pickDayChart(await db.medicationCharts.where('patientId').equals(e.patientId).toArray(), e.patientId, day);
    if (local && !isDamagedChart(local) && withCaregiverDoses(local, onDay, now).added === 0) continue;
    const chart = await syncDayChart(e.patientId, user, { day, now, create: true });
    if (!chart) continue;
    const n = await db.transaction('rw', db.medicationCharts, async () => {
      const fresh = await db.medicationCharts.get(chart.id);
      if (!fresh || isDamagedChart(fresh)) return 0;
      const r = withCaregiverDoses(fresh, onDay, now);
      if (r.added) await db.medicationCharts.put(r.chart);
      return r.added;
    });
    if (n) { added += n; await pushMedicationChart(chart.id); }
  }
  return added;
}

/** The patient's caregiver doses of the last days, read from the server and copied (online only; nothing when there is no home care). */
export async function copyCaregiverDosesForPatient(patientId: string, user: ChartUser, now = new Date()): Promise<number> {
  const enrolments = (await db.homeCareEnrolments.where('patientId').equals(patientId).toArray())
    .filter(e => familyLinkTasks(e).some(t => t.kind === 'medicine' && t.rx));
  let added = 0;
  for (const e of enrolments) {
    const ticks = await fetchFamilyTicks(e.id, new Date(now.getTime() - CAREGIVER_DOSE_DAYS * 86_400_000).toISOString());
    added += await copyCaregiverDoses(e, ticks, user, now);
  }
  return added;
}
