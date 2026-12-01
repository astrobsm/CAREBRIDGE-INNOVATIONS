/**
 * "After administering the doses it shows as administered, but after a few
 * minutes it reverses back to not administered."
 *
 * On one device: the chart keeper (or the Medications tab) reconciles today's
 * chart while a nurse records a dose. The reconciliation read the chart, then
 * waited (prescriber names), then wrote back the chart AS IT HAD READ IT and
 * uploaded that copy: the dose was gone from the device and the cloud.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeDb, deferred } from './fakeDb';
import { at, daysAgo, med, NOW, row, rx, chart } from './fixtures';
import type { DailyMedicationChart } from '../../medication-chart/types';
import type { User } from '../../../types';

const h = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof import('./fakeDb').fakeDb>, pushed: [] as string[] }));

vi.mock('../../../database', () => ({ get db() { return h.db; } }));
vi.mock('../../../services/cloudSyncService', () => ({
  pushMedicationChart: vi.fn(async (id: string) => { h.pushed.push(id); }),
  refreshRecordFromCloud: vi.fn(async () => null),
  syncRecord: vi.fn(async () => undefined),
}));
vi.mock('../../../services/auditService', () => ({ logAuditEvent: vi.fn(async () => undefined) }));
vi.mock('../../../services/staffEarningsService', () => ({ recordMedicationEntryEarning: vi.fn(async () => undefined) }));
vi.mock('../../riskScores/service', () => ({ recordAdverseEvent: vi.fn(async () => undefined) }));
vi.mock('../../clinical/services/clerkingService', () => ({ actorOf: (u: User) => ({ id: u.id, name: 'Nurse Ada', role: u.role }) }));

import { recordDose, syncDayChart } from '../service';

const CHART_ID = 'mar-p1-2026-11-30';
const nurse = { id: 'n1', firstName: 'Ada', lastName: 'Eze', role: 'nurse', hospitalId: 'h1' } as unknown as User;

const seed = async (extraRx = true) => {
  h.db = fakeDb(['prescriptions', 'medicationCharts', 'admissions', 'users']);
  h.pushed = [];
  await h.db.admissions.put({ id: 'a1', patientId: 'p1', status: 'active', hospitalId: 'h1' });
  await h.db.users.put({ id: 'dr1', firstName: 'Ngozi', lastName: 'Okafor' });
  await h.db.prescriptions.put(rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Apixaban', frequency: '12 hourly' })]) as never);
  // A medicine prescribed this morning: the keeper has a row to add (it writes).
  if (extraRx) await h.db.prescriptions.put(rx('r2', at(9), [med({ id: 'm2', name: 'Paracetamol', frequency: '8 hourly' })]) as never);
  const c = chart([row({ id: 's1', prescriptionId: 'r1', medicationId: 'm1', medicationName: 'Apixaban', scheduledTimes: ['08:00', '20:00'] })], { id: CHART_ID, chartDate: new Date(2026, 10, 30) });
  await h.db.medicationCharts.put(c as never);
  return c;
};

const dose = (c: DailyMedicationChart) => ({
  row: c.scheduledMedications[0], scheduledTime: '08:00', actualTime: '08:05', status: 'given' as const,
  screen: { askedAt: NOW.toISOString(), positives: [], none: true },
});

const stored = () => h.db.medicationCharts.rows.get(CHART_ID) as unknown as DailyMedicationChart;

describe('a dose recorded while the chart is being reconciled (same device)', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('the reconciliation does not write back the chart it read before the dose', async () => {
    const c = await seed();
    // Hold the keeper after it has started (prescriber names are read from users).
    const hold = deferred();
    h.db.users.holdNextToArray = hold.promise;
    const keeper = syncDayChart('p1', nurse, { now: NOW });
    await new Promise(r => setTimeout(r, 20));
    // The nurse records the 08:00 dose meanwhile.
    await recordDose(CHART_ID, dose(c), nurse);
    expect(stored().administrations).toHaveLength(1);
    hold.resolve();
    await keeper;
    const after = stored();
    // The dose is still there, and the keeper's change (the new medicine) too.
    expect(after.administrations).toHaveLength(1);
    expect(after.administrations[0]).toMatchObject({ scheduledMedicationId: 's1', scheduledTime: '08:00', status: 'given' });
    expect(after.scheduledMedications.map(r => r.medicationName)).toEqual(['Apixaban', 'Paracetamol']);
    expect(after.totalAdministered).toBe(1);
  });

  it('what is uploaded is the chart on the device at upload time (by id), never a copy read earlier', async () => {
    const c = await seed();
    await recordDose(CHART_ID, dose(c), nurse);
    await syncDayChart('p1', nurse, { now: NOW });
    expect(h.pushed).toEqual([CHART_ID, CHART_ID]);
  });

  it('two doses recorded at the same moment are both kept', async () => {
    const c = await seed(false);
    const second = { ...dose(c), scheduledTime: '20:00', actualTime: '08:06' };
    await Promise.all([recordDose(CHART_ID, dose(c), nurse), recordDose(CHART_ID, second, nurse)]);
    expect(stored().administrations.map(a => a.scheduledTime).sort()).toEqual(['08:00', '20:00']);
  });

  it('with no chart on the device for the day, the cloud copy is asked for before one is built', async () => {
    await seed();
    h.db.medicationCharts.rows.clear();
    const { refreshRecordFromCloud } = await import('../../../services/cloudSyncService');
    await syncDayChart('p1', nurse, { now: NOW });
    expect(refreshRecordFromCloud).toHaveBeenCalledWith('medicationCharts', CHART_ID);
  });
});
