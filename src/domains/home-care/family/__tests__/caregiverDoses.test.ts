/**
 * Caregiver medicine doses onto the medication chart (fictional patient and
 * caregiver): the right row, the right status, once only, and a chart made
 * for a home care patient who has none.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeDb } from '../../../medications/__tests__/fakeDb';
import { med, rx, row, chart, NOW, at } from '../../../medications/__tests__/fixtures';
import type { DailyMedicationChart } from '../../../medication-chart/types';
import type { User } from '../../../../types';
import type { CareTask } from '../../careTasks';
import type { FamilyTick } from '../familyTypes';
import { caregiverMedicineTicks, rowForTask, withCaregiverDoses, caregiverDoseId, CHART_STATUS } from '../caregiverDoses';

const h = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof import('../../../medications/__tests__/fakeDb').fakeDb>, pushed: [] as string[] }));
vi.mock('../../../../database', () => ({ get db() { return h.db; } }));
vi.mock('../../../../services/cloudSyncService', () => ({
  pushMedicationChart: vi.fn(async (id: string) => { h.pushed.push(id); }),
  refreshRecordFromCloud: vi.fn(async () => null),
  syncRecord: vi.fn(async () => undefined),
}));
vi.mock('../../../../services/auditService', () => ({ logAuditEvent: vi.fn(async () => undefined) }));
vi.mock('../../../../services/staffEarningsService', () => ({ recordMedicationEntryEarning: vi.fn(async () => undefined) }));
vi.mock('../../../riskScores/service', () => ({ recordAdverseEvent: vi.fn(async () => undefined) }));
vi.mock('../familyService', () => ({ fetchFamilyTicks: vi.fn(async () => []) }));

import { copyCaregiverDoses } from '../caregiverDoseSync';

const medTask = (id: string, prescriptionId: string, medId: string, name: string): CareTask => ({
  id, kind: 'medicine', doneBy: 'family', frequency: 'twice_daily',
  rx: { key: `${prescriptionId}|${medId}`, prescriptionId, name, dosage: '1g', route: 'oral', frequency: 'bd', startedAt: NOW.toISOString() },
} as CareTask);

const tick = (id: string, taskId: string, doneAt: Date, extra: Partial<FamilyTick> = {}): FamilyTick => ({
  id, task_id: taskId, task_kind: 'medicine', done_at: doneAt.toISOString(), done_by_name: 'Mama Test', details: { med: 'given' }, ...extra,
});

const T1 = medTask('t1', 'r1', 'm1', 'Amoxicillin');
const TX = { id: 'tx', kind: 'medicine', doneBy: 'family', frequency: 'daily' } as CareTask; // typed in, no prescription line
const ROW = row({ id: 's1', prescriptionId: 'r1', medicationId: 'm1', medicationName: 'Amoxicillin' });

describe('caregiver entries onto a chart (pure)', () => {
  it('takes only medicine entries whose task has a prescription line', () => {
    const got = caregiverMedicineTicks([
      tick('k1', 't1', at(8)), tick('k2', 'tx', at(8)), tick('k3', 'gone', at(8)),
      { ...tick('k4', 't1', at(8)), task_kind: 'vitals' },
    ], [T1, TX]);
    expect(got.map(x => x.tick.id)).toEqual(['k1']);
  });

  it('finds the row by the line, and by name for an older row with no line id', () => {
    expect(rowForTask(chart([ROW]), T1, at(8))?.id).toBe('s1');
    const old = row({ id: 's0', prescriptionId: 'r1', medicationName: ' amoxicillin ' });
    expect(rowForTask(chart([old]), T1, at(8))?.id).toBe('s0');
    expect(rowForTask(chart([row({ id: 's9', prescriptionId: 'r2', medicationId: 'm1', medicationName: 'Amoxicillin' })]), T1, at(8))).toBeUndefined();
  });

  it('given, refused and not given read as on the chart, marked caregiver link, outside the schedule', () => {
    const entries = caregiverMedicineTicks([
      tick('k1', 't1', at(8, 5)),
      tick('k2', 't1', at(9), { details: { med: 'refused' }, note: 'spat it out' }),
      tick('k3', 't1', at(9, 30), { details: { med: 'missed' } }),
      tick('k4', 't1', at(7), { details: null }),
    ], [T1]);
    const { chart: c, added } = withCaregiverDoses(chart([ROW], { id: 'mar-p1-2026-11-30' }), entries, NOW);
    expect(added).toBe(4);
    const [a1, a2, a3, a4] = c.administrations;
    expect(a1).toMatchObject({ id: caregiverDoseId('k1'), chartId: 'mar-p1-2026-11-30', scheduledMedicationId: 's1', status: 'given', actualTime: '08:05', scheduledTime: '08:05', unscheduled: true, administeredByName: 'Mama Test (caregiver link)' });
    expect(a1.notes).toBe('Entered on the caregiver link by Mama Test');
    expect(a1.reasonNotGiven).toBeUndefined();
    expect(a2).toMatchObject({ status: 'refused', reasonNotGiven: 'Refused by the patient (caregiver link): spat it out' });
    expect(a3).toMatchObject({ status: 'withheld', reasonNotGiven: 'Not given (caregiver link)' });
    expect(a4.status).toBe('given'); // an entry made before outcomes existed was given
    expect(c.totalAdministered).toBe(2);
    expect(CHART_STATUS).toEqual({ given: 'given', refused: 'refused', missed: 'withheld' });
  });

  it('never adds the same entry twice, and skips a medicine not on that day\'s chart', () => {
    const entries = caregiverMedicineTicks([tick('k1', 't1', at(8))], [T1]);
    const once = withCaregiverDoses(chart([ROW]), entries, NOW).chart;
    const twice = withCaregiverDoses(once, entries, NOW);
    expect(twice.added).toBe(0);
    expect(twice.chart).toBe(once);
    const none = withCaregiverDoses(chart([]), entries, NOW);
    expect(none).toMatchObject({ added: 0, notOnChart: 1 });
  });
});

describe('copyCaregiverDoses (device database)', () => {
  const nurse = { id: 'n1', firstName: 'Ada', lastName: 'Test', role: 'nurse', hospitalId: 'h1' } as unknown as User;
  const enrolment = { id: 'e1', patientId: 'p1', plan: { careTasks: [T1] } } as never;
  beforeEach(async () => {
    h.db = fakeDb(['prescriptions', 'medicationCharts', 'admissions', 'users']);
    h.pushed = [];
    await h.db.users.put({ id: 'dr1', firstName: 'Doc', lastName: 'Test' });
    await h.db.prescriptions.put(rx('r1', new Date(2026, 10, 28, 9), [med({ id: 'm1', name: 'Amoxicillin', frequency: '12 hourly' })]) as never);
  });

  it('makes the day\'s chart for a home care patient (not admitted) and puts the dose on it, once', async () => {
    const ticks = [tick('k1', 't1', at(8, 15)), tick('k0', 't1', at(20, 0, -1), { details: { med: 'refused' } })];
    expect(await copyCaregiverDoses(enrolment, ticks, nurse, NOW)).toBe(2);
    const charts = [...h.db.medicationCharts.rows.values()] as unknown as DailyMedicationChart[];
    expect(charts.map(c => c.id).sort()).toEqual(['mar-p1-2026-11-29', 'mar-p1-2026-11-30']);
    const today = charts.find(c => c.id === 'mar-p1-2026-11-30')!;
    expect(today.administrations).toHaveLength(1);
    expect(today.administrations[0]).toMatchObject({ id: 'hcfam-k1', status: 'given', actualTime: '08:15', administeredByName: 'Mama Test (caregiver link)' });
    expect(today.administrations[0].scheduledMedicationId).toBe(today.scheduledMedications[0].id);
    expect(charts.find(c => c.id === 'mar-p1-2026-11-29')!.administrations[0]).toMatchObject({ id: 'hcfam-k0', status: 'refused' });
    expect(h.pushed).toContain('mar-p1-2026-11-30');
    // Again (the panel refreshed, or another device): nothing more.
    h.pushed = [];
    expect(await copyCaregiverDoses(enrolment, ticks, nurse, NOW)).toBe(0);
    expect(h.pushed).toEqual([]);
    expect((h.db.medicationCharts.rows.get('mar-p1-2026-11-30') as unknown as DailyMedicationChart).administrations).toHaveLength(1);
  });

  it('leaves entries older than three days, and makes no chart when there is nothing to copy', async () => {
    expect(await copyCaregiverDoses(enrolment, [tick('old', 't1', new Date(NOW.getTime() - 4 * 86_400_000))], nurse, NOW)).toBe(0);
    expect(await copyCaregiverDoses(enrolment, [{ ...tick('v', 't1', at(8)), task_kind: 'vitals' }], nurse, NOW)).toBe(0);
    expect(h.db.medicationCharts.rows.size).toBe(0);
  });
});
