/**
 * Medication charts through cloud sync: a dose is never lost to a copy of the
 * chart from elsewhere. Two devices share one fake cloud (whole-row upserts,
 * updated_at set by the server as the trigger does); each has its own device
 * store.
 *
 * Before: the cloud copy was PUT over the device's (pull when the cloud's
 * updated_at was newer, every realtime event, refresh from the cloud), and an
 * upload was a whole-row overwrite of whatever the device had. A device that
 * had not seen a dose yet (or a stale upload arriving last) wiped it in the
 * cloud, and the next pull / realtime event wiped it on the device that gave
 * it: "administered", then minutes later "overdue" again.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { fakeDb } from '../../domains/medications/__tests__/fakeDb';
import { chart, row, at } from '../../domains/medications/__tests__/fixtures';
import type { DailyMedicationChart, MedicationAdministration } from '../../domains/medication-chart/types';

const h = vi.hoisted(() => {
  // cloudSyncService touches window / localStorage when it loads.
  const g = globalThis as Record<string, unknown>;
  if (!g.window) g.window = g;
  if (!g.localStorage) { const m = new Map<string, string>(); g.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; }
  return {
  db: null as unknown as ReturnType<typeof import('../../domains/medications/__tests__/fakeDb').fakeDb>,
  cloud: new Map<string, Record<string, unknown>>(),
  upserts: [] as Record<string, unknown>[],
  serverNow: 0,
  };
});

vi.mock('../../database/db', () => ({ get db() { return h.db; }, suppressAudit: () => undefined, resumeAudit: () => undefined }));
vi.mock('../supabaseClient', () => {
  const builder = () => ({
    select: () => ({
      eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: h.cloud.has(id) ? structuredClone(h.cloud.get(id)) : null, error: null }) }),
      order: async () => ({ data: [...h.cloud.values()].map(r => structuredClone(r)), error: null, status: 200 }),
    }),
    upsert: async (rows: Record<string, unknown> | Record<string, unknown>[]) => {
      for (const r of Array.isArray(rows) ? rows : [rows]) {
        // Whole-row overwrite; the trigger stamps updated_at with the server clock.
        h.serverNow += 1000;
        const stored = { ...structuredClone(r), updated_at: new Date(h.serverNow).toISOString() };
        h.cloud.set(String(r.id), stored);
        h.upserts.push(stored);
      }
      return { error: null, status: 201 };
    },
  });
  return {
    supabase: { from: () => builder() },
    isSupabaseConfigured: () => true,
    TABLES: { medicationCharts: 'medication_charts', users: 'users' },
    LOCAL_TO_CLOUD_TABLE: { medicationCharts: 'medication_charts' },
  };
});

import { pushMedicationChart, refreshRecordFromCloud } from '../cloudSyncService';
import { setCloudSession } from '../cloudSession';

const ID = 'mar-p1-2026-11-30';
const base = () => chart([row({ id: 's1', prescriptionId: 'r1', medicationId: 'm1', medicationName: 'Apixaban' })], { id: ID, updatedAt: at(7) });
const given = (id: string, time: string, createdAt: Date): MedicationAdministration => ({
  id, chartId: ID, scheduledMedicationId: 's1', medicationName: 'Apixaban', dosage: '1g', route: 'oral',
  scheduledTime: time, actualTime: time, status: 'given', administeredBy: 'n1', administeredByName: 'Nurse', createdAt,
} as MedicationAdministration);

/** Two devices with their own stores; `on(dev)` makes it the current one. */
const devices = { A: fakeDb(['medicationCharts']), B: fakeDb(['medicationCharts']) };
const on = (d: keyof typeof devices) => { h.db = devices[d]; };
const local = (d: keyof typeof devices) => devices[d].medicationCharts.rows.get(ID) as unknown as DailyMedicationChart;
const cloudAdmins = () => ((h.cloud.get(ID)?.administrations ?? []) as MedicationAdministration[]).map(a => a.id).sort();

beforeEach(() => {
  devices.A = fakeDb(['medicationCharts']);
  devices.B = fakeDb(['medicationCharts']);
  h.cloud.clear();
  h.upserts = [];
  h.serverNow = at(7).getTime();
  vi.stubGlobal('navigator', { onLine: true });
  setCloudSession({ userId: 'n1' } as never);
});

describe('medication charts through cloud sync', () => {
  it('device B uploading its stale chart does not remove the dose device A recorded (the reported bug)', async () => {
    // Both devices have the morning chart; it is in the cloud.
    on('A'); await h.db.medicationCharts.put(base() as never); await pushMedicationChart(ID);
    on('B'); await h.db.medicationCharts.put(base() as never);
    // A records the 08:00 dose and uploads it.
    on('A');
    await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 5) } as never);
    await pushMedicationChart(ID);
    expect(cloudAdmins()).toEqual(['d1']);
    // B (had not seen it) reconciles and uploads a chart with a new row: merged with the cloud first.
    on('B');
    await h.db.medicationCharts.put({ ...base(), scheduledMedications: [...base().scheduledMedications, row({ id: 's2', prescriptionId: 'r2', medicationId: 'm2', medicationName: 'Paracetamol' })], updatedAt: at(9) } as never);
    await pushMedicationChart(ID);
    expect(cloudAdmins()).toEqual(['d1']);
    expect(local('B').administrations.map(a => a.id)).toEqual(['d1']);
    expect(((h.cloud.get(ID)!.scheduled_medications) as unknown[]).length).toBe(2);
  });

  it('a newer cloud copy without the dose (stale upload landed last) does not remove it on the device, and the cloud is healed', async () => {
    on('A');
    await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 5) } as never);
    // The cloud has a copy written later (server clock) with administrations = [] (not null).
    h.serverNow = at(9).getTime();
    h.cloud.set(ID, { id: ID, patient_id: 'p1', chart_date: base().chartDate.toISOString(), scheduled_medications: base().scheduledMedications, administrations: [], updated_at: at(9).toISOString() });
    // Pull, realtime and refresh all store through the same merge (applyRemoteChart).
    await refreshRecordFromCloud('medicationCharts', ID);
    expect(local('A').administrations.map(a => a.id)).toEqual(['d1']);
    expect(local('A').totalAdministered).toBe(1);
    // ...and the merged chart was pushed back.
    await new Promise(r => setTimeout(r, 20));
    expect(cloudAdmins()).toEqual(['d1']);
  });

  it('doses recorded on two devices are both kept on both', async () => {
    on('A'); await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 5) } as never);
    on('B'); await h.db.medicationCharts.put({ ...base(), administrations: [given('d2', '20:00', at(8, 6))], updatedAt: at(8, 6) } as never);
    on('A'); await pushMedicationChart(ID);
    on('B'); await pushMedicationChart(ID);
    expect(cloudAdmins()).toEqual(['d1', 'd2']);
    on('A'); await refreshRecordFromCloud('medicationCharts', ID);
    expect(local('A').administrations.map(a => a.id).sort()).toEqual(['d1', 'd2']);
  });

  it('a damaged device copy (rows / doses lost) takes the cloud copy', async () => {
    on('A');
    h.cloud.set(ID, { id: ID, patient_id: 'p1', scheduled_medications: base().scheduledMedications, administrations: [given('d1', '08:00', at(8, 5))], updated_at: at(8, 10).toISOString() });
    await h.db.medicationCharts.put({ ...base(), scheduledMedications: null, administrations: null, updatedAt: at(8, 7) } as never);
    await refreshRecordFromCloud('medicationCharts', ID);
    expect(local('A').scheduledMedications).toHaveLength(1);
    expect(local('A').administrations.map(a => a.id)).toEqual(['d1']);
  });

  it('with no cloud row yet, the device copy is uploaded as it is', async () => {
    on('A'); await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))] } as never);
    await pushMedicationChart(ID);
    expect(cloudAdmins()).toEqual(['d1']);
  });

  it('pull and realtime store medication charts through the merge, never a plain put', () => {
    const src = readFileSync(join(process.cwd(), 'src/services/cloudSyncService.ts'), 'utf8');
    const pull = src.slice(src.indexOf('async function pullTable('), src.indexOf('function isDuplicateHospitalNumberRejection'));
    expect(pull).toMatch(/localTableName === 'medicationCharts'[\s\S]{0,200}applyRemoteChart\(/);
    const rt = src.slice(src.indexOf('function handleRealtimePayload('), src.indexOf('function subscribeBatch('));
    expect(rt).toMatch(/local === 'medicationCharts'\) await applyRemoteChart\(/);
    const refresh = src.slice(src.indexOf('export async function refreshRecordFromCloud('), src.indexOf('async function applyRemoteChart('));
    expect(refresh).toMatch(/localTableName === 'medicationCharts'\) return \(await applyRemoteChart\(/);
  });
});
