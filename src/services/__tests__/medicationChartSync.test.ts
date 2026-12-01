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
  selects: 0,
  /** merge_medication_chart: 'merge' (the SQL has been run), 'missing' (PGRST202), 'missing42883', 'denied' (42501). */
  rpcMode: 'missing' as 'merge' | 'missing' | 'missing42883' | 'denied',
  rpcCalls: [] as { fn: string; p_row: Record<string, unknown> }[],
  serverMerge: null as null | ((p: Record<string, unknown>) => Record<string, unknown>),
  };
});

vi.mock('../../database/db', () => ({ get db() { return h.db; }, suppressAudit: () => undefined, resumeAudit: () => undefined }));
vi.mock('../supabaseClient', () => {
  const builder = () => ({
    select: () => ({
      eq: (_c: string, id: string) => ({ maybeSingle: async () => { h.selects++; return { data: h.cloud.has(id) ? structuredClone(h.cloud.get(id)) : null, error: null }; } }),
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
    supabase: {
      from: () => builder(),
      rpc: async (fn: string, args: { p_row: Record<string, unknown> }) => {
        h.rpcCalls.push({ fn, p_row: structuredClone(args.p_row) });
        if (h.rpcMode === 'missing') return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.merge_medication_chart(p_row) in the schema cache' }, status: 404 };
        if (h.rpcMode === 'missing42883') return { data: null, error: { code: '42883', message: 'function public.merge_medication_chart(jsonb) does not exist' }, status: 404 };
        if (h.rpcMode === 'denied') return { data: null, error: { code: '42501', message: 'chart exists but this user cannot read or change it' }, status: 403 };
        return { data: h.serverMerge!(structuredClone(args.p_row)), error: null, status: 200 };
      },
    },
    isSupabaseConfigured: () => true,
    TABLES: { medicationCharts: 'medication_charts', users: 'users' },
    LOCAL_TO_CLOUD_TABLE: { medicationCharts: 'medication_charts' },
  };
});

import { pushMedicationChart, refreshRecordFromCloud, resetChartMergeRpcState, isMissingFunctionError, pushTableForTests } from '../cloudSyncService';
import { setCloudSession } from '../cloudSession';
import { mergeCharts } from '../../domains/medications/chartMerge';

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
  h.selects = 0;
  h.rpcCalls = [];
  // The tests below this block: before the owner has run the SQL (the function is missing).
  h.rpcMode = 'missing';
  h.serverMerge = serverMerge;
  resetChartMergeRpcState();
  h.serverNow = at(7).getTime();
  vi.stubGlobal('navigator', { onLine: true });
  setCloudSession({ userId: 'n1' } as never);
});

/**
 * Stand-in for merge_medication_chart (the SQL is exercised on PGlite by the
 * harness; this is the same merge, mergeCharts): the stored row and p_row
 * merged, stored with the server's updated_at (the trigger), returned.
 */
const camel = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), v]));
const snake = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`), v]));
function serverMerge(sent: Record<string, unknown>): Record<string, unknown> {
  const p_row = JSON.parse(JSON.stringify(sent)) as Record<string, unknown>;   // as supabase-js sends it
  const id = String(p_row.id);
  const have = h.cloud.get(id);
  const merged = have
    ? JSON.parse(JSON.stringify(snake(mergeCharts(camel(p_row) as unknown as DailyMedicationChart, camel(have) as unknown as DailyMedicationChart) as unknown as Record<string, unknown>)))
    : p_row;
  if (have) { h.serverNow += 1000; merged.updated_at = new Date(h.serverNow).toISOString(); }
  h.cloud.set(id, merged);
  return structuredClone(merged);
}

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

describe('medication charts through merge_medication_chart (the server-side merge)', () => {
  beforeEach(() => { h.rpcMode = 'merge'; });
  const ids = (a: unknown) => ((a ?? []) as { id: string }[]).map(x => x.id).sort();

  it('uploads through the function: cloud column names, camelCase inside the arrays; no read, no upsert', async () => {
    on('A'); await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 5) } as never);
    await pushMedicationChart(ID);
    expect(h.rpcCalls).toHaveLength(1);
    const { fn, p_row } = h.rpcCalls[0];
    expect(fn).toBe('merge_medication_chart');
    expect(p_row.id).toBe(ID);
    expect(p_row.patient_id).toBe('p1');
    expect(p_row.updated_at).toBe(at(8, 5).toISOString());
    expect((p_row.administrations as Record<string, unknown>[])[0].scheduledMedicationId).toBe('s1');
    expect((p_row.scheduled_medications as Record<string, unknown>[])[0].prescriptionId).toBe('r1');
    expect(h.selects).toBe(0);
    expect(h.upserts).toHaveLength(0);
    expect(cloudAdmins()).toEqual(['d1']);
  });

  it('the reported bug: device B uploading its stale chart keeps the dose A recorded, and B stores the merged row', async () => {
    on('A'); await h.db.medicationCharts.put(base() as never); await pushMedicationChart(ID);
    on('B'); await h.db.medicationCharts.put(base() as never);
    on('A');
    await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 5) } as never);
    await pushMedicationChart(ID);
    on('B');
    await h.db.medicationCharts.put({ ...base(), scheduledMedications: [...base().scheduledMedications, row({ id: 's2', prescriptionId: 'r2', medicationId: 'm2', medicationName: 'Paracetamol' })], updatedAt: at(9) } as never);
    await pushMedicationChart(ID);
    expect(cloudAdmins()).toEqual(['d1']);
    expect(ids(h.cloud.get(ID)!.scheduled_medications)).toEqual(['s1', 's2']);
    expect(ids(local('B').administrations)).toEqual(['d1']);
    expect(local('B').totalAdministered).toBe(1);
    expect(h.selects).toBe(0);
    expect(h.upserts).toHaveLength(0);
  });

  it('the merged row the function returns is stored on the device (a dose recorded elsewhere arrives)', async () => {
    h.cloud.set(ID, { id: ID, patient_id: 'p1', chart_date: base().chartDate.toISOString(), scheduled_medications: base().scheduledMedications, administrations: [given('d2', '20:00', at(8, 6))], updated_at: at(8, 6).toISOString() });
    on('A'); await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 7) } as never);
    await pushMedicationChart(ID);
    expect(cloudAdmins()).toEqual(['d1', 'd2']);
    expect(ids(local('A').administrations)).toEqual(['d1', 'd2']);
  });

  it('a returned row that differs only in the server stamp leaves the device copy as it is', async () => {
    on('A'); await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 5) } as never);
    await pushMedicationChart(ID);   // insert
    await pushMedicationChart(ID);   // merge: same content, the server stamps updated_at
    expect(String(h.cloud.get(ID)!.updated_at)).not.toBe(at(8, 5).toISOString());
    expect(new Date(local('A').updatedAt).getTime()).toBe(at(8, 5).getTime());
  });

  it('function missing (PGRST202): the old read-merge-upsert is used, and the function is not asked again for a while', async () => {
    h.rpcMode = 'missing';
    h.cloud.set(ID, { id: ID, patient_id: 'p1', scheduled_medications: base().scheduledMedications, administrations: [given('d2', '20:00', at(8, 6))], updated_at: at(8, 6).toISOString() });
    on('A'); await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 7) } as never);
    await pushMedicationChart(ID);
    expect(h.rpcCalls).toHaveLength(1);
    expect(h.selects).toBe(1);
    expect(cloudAdmins()).toEqual(['d1', 'd2']);
    expect(ids(local('A').administrations)).toEqual(['d1', 'd2']);
    const calls = h.rpcCalls.length;
    await pushMedicationChart(ID);
    expect(h.rpcCalls).toHaveLength(calls);
  });

  it('function missing (42883 from Postgres): also the old path', async () => {
    h.rpcMode = 'missing42883';
    on('A'); await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))] } as never);
    await pushMedicationChart(ID);
    expect(h.rpcCalls).toHaveLength(1);
    expect(cloudAdmins()).toEqual(['d1']);
    expect(h.upserts).toHaveLength(1);
    expect(isMissingFunctionError({ code: 'PGRST202' })).toBe(true);
    expect(isMissingFunctionError({ code: '42883' })).toBe(true);
    expect(isMissingFunctionError({ code: '42501' })).toBe(false);
    expect(isMissingFunctionError(null)).toBe(false);
  });

  it('any other error (RLS refusal): no fallback whole-row upsert, the cloud row is untouched', async () => {
    h.rpcMode = 'denied';
    h.cloud.set(ID, { id: ID, patient_id: 'p1', scheduled_medications: base().scheduledMedications, administrations: [given('d2', '20:00', at(8, 6))], updated_at: at(8, 6).toISOString() });
    on('A'); await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 7) } as never);
    await pushMedicationChart(ID);
    expect(h.rpcCalls).toHaveLength(1);
    expect(h.selects).toBe(0);
    expect(h.upserts).toHaveLength(0);
    expect(cloudAdmins()).toEqual(['d2']);
  });

  it('the push engine (pushTable) sends each dirty chart through the function', async () => {
    localStorage.removeItem('astro_last_push_medicationCharts');
    const ID2 = 'mar-p2-2026-11-30';
    h.cloud.set(ID, { id: ID, patient_id: 'p1', scheduled_medications: base().scheduledMedications, administrations: [given('d2', '20:00', at(8, 6))], updated_at: at(8, 6).toISOString() });
    on('A');
    await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 7) } as never);
    await h.db.medicationCharts.put({ ...base(), id: ID2, patientId: 'p2', updatedAt: at(8, 7) } as never);
    await pushTableForTests('medicationCharts', 'medication_charts');
    expect(h.rpcCalls.map(c => c.p_row.id).sort()).toEqual([ID, ID2]);
    expect(h.upserts).toHaveLength(0);
    expect(cloudAdmins()).toEqual(['d1', 'd2']);
    expect(ids(local('A').administrations)).toEqual(['d1', 'd2']);
    expect(h.cloud.has(ID2)).toBe(true);
    // Watermark advanced: nothing dirty is pushed again.
    h.rpcCalls = [];
    await pushTableForTests('medicationCharts', 'medication_charts');
    expect(h.rpcCalls).toHaveLength(0);
  });

  it('the push engine falls back to the batch upsert only when the function is missing', async () => {
    localStorage.removeItem('astro_last_push_medicationCharts');
    h.rpcMode = 'missing';
    on('A'); await h.db.medicationCharts.put({ ...base(), administrations: [given('d1', '08:00', at(8, 5))], updatedAt: at(8, 7) } as never);
    await pushTableForTests('medicationCharts', 'medication_charts');
    expect(h.rpcCalls).toHaveLength(1);
    expect(h.upserts).toHaveLength(1);
    expect(cloudAdmins()).toEqual(['d1']);

    localStorage.removeItem('astro_last_push_medicationCharts');
    h.upserts = []; h.rpcCalls = [];
    resetChartMergeRpcState();
    h.rpcMode = 'denied';
    await pushTableForTests('medicationCharts', 'medication_charts');
    expect(h.rpcCalls).toHaveLength(1);
    expect(h.upserts).toHaveLength(0);
  });

  it('every chart write path goes through the function, and our own write is marked against the realtime echo', () => {
    const src = readFileSync(join(process.cwd(), 'src/services/cloudSyncService.ts'), 'utf8');
    const helper = src.slice(src.indexOf('async function mergeChartInCloud('), src.indexOf('export async function pushMedicationChart('));
    expect(helper).toMatch(/markRecentlySynced\(id\);[\s\S]{0,200}supabase\.rpc\(CHART_MERGE_RPC, \{ p_row \}\)/);
    expect(helper).toMatch(/applyRemoteChart\(convertFromSupabase\(data as Record<string, unknown>\), false, true\)/);
    const sync = src.slice(src.indexOf('export async function syncRecord('), src.indexOf('export async function deleteRecordFromCloud('));
    expect(sync).toMatch(/localTableName === 'medicationCharts' && \(await mergeChartInCloud\(record\)\) !== 'missing'\) return;/);
    const push = src.slice(src.indexOf('async function pushTable('), src.indexOf('function handleRealtimePayload('));
    expect(push).toMatch(/localTableName === 'medicationCharts'\) \{[\s\S]{0,300}mergeChartInCloud\(/);
  });
});
