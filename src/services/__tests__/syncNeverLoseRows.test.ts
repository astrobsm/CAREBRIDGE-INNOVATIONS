/**
 * The push engine never silently leaves a row out of the cloud.
 *
 *  1. A column the cloud lacks (PGRST204) is dropped from the upload, and
 *     remembered (persisted). A pull meanwhile keeps the device's value. Once
 *     the column exists (checked at most once a day), every local row with a
 *     value in it is sent again — only those rows, only that table.
 *  2. The watermark is taken when a push starts: a row saved during the push
 *     goes up with the next one; a failed push does not move it.
 *  3. Legacy wounds imported into the Monitor while offline still upload, and
 *     keep their clinical dates.
 *  5. A Date (not ISO string) updatedAt on an indexed table is found by the
 *     push (IndexedDB orders numbers < Dates < strings), and the rows the old
 *     engine skipped go up once.
 *  +  Settings -> Re-send all records: every row, the same per-table filters,
 *     batched, upserts by id, nothing deleted, watermarks untouched.
 *
 * A fake IndexedDB-like store (real key ordering, rejects queries on fields
 * without an index, as Dexie does) and a fake Supabase (a schema per table,
 * PGRST204 for an unknown column, updated_at stamped by the "trigger").
 * Fictional data only.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

type Row = Record<string, unknown> & { id: string };

const h = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  if (!g.window) g.window = g;
  const store = new Map<string, string>();
  const ls = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(g, 'localStorage', { value: ls, configurable: true, writable: true });
  const state = {
    online: true,
    tables: new Map<string, unknown>(),
    /** cloud table -> allowed columns (absent: any column). */
    schema: new Map<string, Set<string>>(),
    cloud: new Map<string, Map<string, Record<string, unknown>>>(),
    upserts: [] as { table: string; ids: string[]; rows: Record<string, unknown>[]; onConflict?: string }[],
    probes: [] as { table: string; column: string }[],
    rpcCalls: [] as { fn: string; id: string }[],
    deletes: 0,
    failTables: new Set<string>(),
    /** A request body larger than this is refused with HTTP 413. */
    maxBodyBytes: Infinity,
    onUpsert: null as null | ((table: string) => void | Promise<void>),
    serverNow: Date.parse('2026-12-01T00:00:00.000Z'),
  };
  Object.defineProperty(g, 'navigator', { value: { get onLine() { return state.online; } }, configurable: true, writable: true });
  return state;
});

// ── a fake IndexedDB table ───────────────────────────────────────────────────

const rank = (k: unknown) => (typeof k === 'number' && !Number.isNaN(k) ? 1 : k instanceof Date && !Number.isNaN(k.getTime()) ? 2 : typeof k === 'string' ? 3 : 0);
/** IndexedDB key comparison: type first (number < Date < string), then value. */
const cmpKey = (a: unknown, b: unknown) => {
  const d = rank(a) - rank(b);
  if (d) return d;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
};

function fakeTable(indexes: string[] = []) {
  const rows = new Map<string, Row>();
  const clone = <T>(v: T): T => structuredClone(v);
  const query = (field: string, test: (k: unknown) => boolean) => ({
    toArray: async () => {
      if (!indexes.includes(field)) throw new Error(`KeyPath ${field} is not indexed`);
      return [...rows.values()].filter(r => rank(r[field]) > 0 && test(r[field])).map(clone);
    },
  });
  return {
    rows,
    schema: { indexes: indexes.map(name => ({ name })) },
    async get(id: string) { const r = rows.get(id); return r ? clone(r) : undefined; },
    async put(r: Row) { rows.set(r.id, clone(r)); return r.id; },
    async add(r: Row) { if (rows.has(r.id)) throw new Error('ConstraintError'); rows.set(r.id, clone(r)); return r.id; },
    async update(id: string, patch: Record<string, unknown>) { const r = rows.get(id); if (!r) return 0; rows.set(id, { ...r, ...clone(patch) }); return 1; },
    async toArray() { return [...rows.values()].map(clone); },
    async bulkDelete(ids: string[]) { for (const id of ids) rows.delete(id); },
    where(field: string) {
      return {
        above: (v: unknown) => query(field, k => cmpKey(k, v) > 0),
        between: (lo: unknown, hi: unknown, incLo = true, incHi = false) => query(field, k => {
          const a = cmpKey(k, lo); const b = cmpKey(k, hi);
          return (incLo ? a >= 0 : a > 0) && (incHi ? b <= 0 : b < 0);
        }),
        equals: (v: unknown) => query(field, k => cmpKey(k, v) === 0),
      };
    },
  };
}
type FakeTable = ReturnType<typeof fakeTable>;

/** Indexed on updatedAt exactly as in db.ts (keloidCarePlans, monitoredWounds, woundAssessments); the rest are not. */
const INDEXED = new Set(['keloidCarePlans', 'monitoredWounds', 'woundAssessments', 'ownerSignoffAnswers', 'homeCareSettings', 'foods']);
const table = (name: string): FakeTable => {
  if (!h.tables.has(name)) h.tables.set(name, fakeTable(INDEXED.has(name) ? ['updatedAt', 'createdAt'] : []));
  return h.tables.get(name) as FakeTable;
};

const dbProxy = new Proxy({} as Record<string, unknown>, {
  get(_t, name) {
    if (name === 'transaction') return async (...args: unknown[]) => (args[args.length - 1] as () => Promise<unknown>)();
    if (name === 'then') return undefined;
    return typeof name === 'string' ? table(name) : undefined;
  },
});

vi.mock('../../database/db', () => ({ get db() { return dbProxy; }, suppressAudit: () => undefined, resumeAudit: () => undefined }));
vi.mock('../../database', () => ({ get db() { return dbProxy; }, suppressAudit: () => undefined, resumeAudit: () => undefined }));
vi.mock('../auditService', () => ({ logAuditEvent: async () => undefined }));

// ── a fake Supabase ──────────────────────────────────────────────────────────

function snake(s: string) { return s.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`); }
function cloudTable(t: string) { if (!h.cloud.has(t)) h.cloud.set(t, new Map()); return h.cloud.get(t)!; }

vi.mock('../supabaseClient', () => {
  const builder = (t: string) => ({
    upsert: async (input: Record<string, unknown> | Record<string, unknown>[], opts?: { onConflict?: string }) => {
      const rows = Array.isArray(input) ? input : [input];
      if (h.onUpsert) await h.onUpsert(t);
      if (h.failTables.has(t)) return { error: { code: 'XX000', message: 'simulated server error' }, status: 500 };
      const cols = h.schema.get(t);
      if (cols) {
        for (const r of rows) for (const k of Object.keys(r)) {
          if (!cols.has(k)) return { error: { code: 'PGRST204', message: `Could not find the '${k}' column of '${t}' in the schema cache` }, status: 400 };
        }
      }
      if (JSON.stringify(input).length > h.maxBodyBytes) return { error: { message: 'Payload Too Large' }, status: 413 };
      h.upserts.push({ table: t, ids: rows.map(r => String(r.id)), rows: structuredClone(rows), onConflict: opts?.onConflict });
      for (const r of rows) {
        h.serverNow += 1000;
        const prev = cloudTable(t).get(String(r.id)) ?? {};
        cloudTable(t).set(String(r.id), { ...prev, ...structuredClone(r), updated_at: new Date(h.serverNow).toISOString() });
      }
      return { error: null, status: 201 };
    },
    select: (column: string) => ({
      limit: async () => {
        h.probes.push({ table: t, column });
        const cols = h.schema.get(t);
        if (cols && !cols.has(column)) return { data: null, error: { code: '42703', message: `column ${t}.${column} does not exist` }, status: 400 };
        return { data: [], error: null, status: 200 };
      },
      order: async () => ({ data: [...cloudTable(t).values()].map(r => structuredClone(r)), error: null, status: 200 }),
      eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: cloudTable(t).has(id) ? structuredClone(cloudTable(t).get(id)) : null, error: null }) }),
    }),
    delete: () => ({ eq: async () => { h.deletes++; return { error: null }; } }),
  });
  return {
    supabase: {
      from: (t: string) => builder(t),
      rpc: async (fn: string, args: { p_row?: Record<string, unknown> }) => {
        if (fn === 'merge_medication_chart') {
          h.rpcCalls.push({ fn, id: String(args.p_row?.id) });
          cloudTable('medication_charts').set(String(args.p_row?.id), structuredClone(args.p_row!));
          return { data: null, error: null, status: 200 };
        }
        return { data: null, error: { code: 'PGRST202', message: 'no such function' }, status: 404 };
      },
      removeChannel: () => undefined,
    },
    isSupabaseConfigured: () => true,
    TABLES: new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? snake(k) : undefined) }),
    LOCAL_TO_CLOUD_TABLE: {
      users: 'users', patients: 'patients', keloidCarePlans: 'keloid_care_plans',
      monitoredWounds: 'monitored_wounds', woundAssessments: 'wound_assessments', wounds: 'wounds',
      medicationCharts: 'medication_charts', ownerSignoffAnswers: 'owner_signoff_answers', homeCareSettings: 'home_care_settings',
    },
  };
});

import {
  pushTableForTests, recheckExcludedColumns, reloadExcludedColumnsForTests, refreshRecordFromCloud,
  resendAllRecords, getAwaitingColumns, getOversizedRows, resetChartMergeRpcState, type ResendProgress,
} from '../cloudSyncService';
import { setCloudSession } from '../cloudSession';
import { importLegacyWounds } from '../../domains/wounds/services/woundMonitorService';
import { EXCLUDED_COLUMNS_KEY, WATERMARK_SAFETY_MS } from '../syncRepair';

const T0 = Date.parse('2026-12-01T08:00:00.000Z');
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const at = (ms: number) => vi.setSystemTime(new Date(ms));
const ADMIN = { appUserId: 'u-admin', authUserId: 'auth-admin', isAdmin: true };
const NURSE = { appUserId: 'u-nurse', authUserId: 'auth-nurse', isAdmin: false };
const watermark = (t: string) => localStorage.getItem(`astro_last_push_${t}`);
const setWatermark = (t: string, ms: number) => localStorage.setItem(`astro_last_push_${t}`, iso(ms));
const catchUpDone = (t: string) => localStorage.setItem(`astro_sync_datekey_catchup_v1_${t}`, 'x');
const upsertIds = (t: string) => h.upserts.filter(u => u.table === t).flatMap(u => u.ids);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(T0);
  localStorage.clear();
  h.tables.clear();
  h.schema.clear();
  h.cloud.clear();
  h.upserts = [];
  h.probes = [];
  h.rpcCalls = [];
  h.deletes = 0;
  h.failTables.clear();
  h.maxBodyBytes = Infinity;
  h.onUpsert = null;
  h.online = true;
  reloadExcludedColumnsForTests();
  resetChartMergeRpcState();
  setCloudSession(ADMIN);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

// ─────────────────────────────────────────────────────────────────────────────

describe('1. a column the cloud lacks is re-sent once it exists', () => {
  const PATIENT_COLS = ['id', 'first_name', 'hospital_number', 'updated_at'];
  const seed = async () => {
    h.schema.set('patients', new Set(PATIENT_COLS));
    await table('patients').put({ id: 'p1', firstName: 'Ada', hospitalNumber: 'H-001', bloodGroup: 'O+', updatedAt: iso(T0 - 1000) });
    await table('patients').put({ id: 'p2', firstName: 'Bayo', hospitalNumber: 'H-002', updatedAt: iso(T0 - 1000) });
    await table('patients').put({ id: 'p3', firstName: 'Chi', hospitalNumber: 'H-003', bloodGroup: '', updatedAt: iso(T0 - 1000) });
    await table('keloidCarePlans').put({ id: 'k1', patientId: 'p1', updatedAt: new Date(T0 - 1000) });
  };

  it('drops it, keeps the value through a pull, then re-sends only the rows with a value; the probe is throttled', async () => {
    await seed();
    const first = await pushTableForTests('patients', 'patients');
    expect(first).toMatchObject({ selected: 3, pushed: 3, failed: 0 });
    expect(cloudTable('patients').get('p1')).not.toHaveProperty('blood_group');
    // Remembered across a restart, with when.
    expect(JSON.parse(localStorage.getItem(EXCLUDED_COLUMNS_KEY)!)).toEqual({ patients: { columns: { blood_group: iso(T0) } } });
    reloadExcludedColumnsForTests();
    expect(getAwaitingColumns()).toEqual([{ table: 'patients', columns: ['blood_group'], since: iso(T0) }]);

    // After the restart it is stripped straight away (no failed request first).
    at(T0 + 60_000);
    await table('patients').put({ id: 'p1', firstName: 'Ada A.', hospitalNumber: 'H-001', bloodGroup: 'O+', updatedAt: iso(T0 + 60_000) });
    h.upserts = [];
    await pushTableForTests('patients', 'patients');
    expect(h.upserts).toHaveLength(1);
    expect(h.upserts[0].rows[0]).not.toHaveProperty('blood_group');

    await pushTableForTests('keloidCarePlans', 'keloid_care_plans');

    // The owner runs the SQL: the column exists, empty for the rows already up.
    h.schema.set('patients', new Set([...PATIENT_COLS, 'blood_group']));
    for (const r of cloudTable('patients').values()) { r.blood_group = null; r.updated_at = iso(T0 + 2 * HOUR); }

    // A refresh from the cloud must not wipe the device's value meanwhile.
    const refreshed = await refreshRecordFromCloud('patients', 'p1');
    expect(refreshed?.bloodGroup).toBe('O+');
    expect((await table('patients').get('p1'))?.bloodGroup).toBe('O+');

    // Within a day of the drop: not asked.
    at(T0 + 3 * HOUR);
    await recheckExcludedColumns();
    expect(h.probes).toHaveLength(0);

    // A day later: asked once; only p1 (the one row with a value) is re-sent, only to patients.
    at(T0 + 25 * HOUR);
    h.upserts = [];
    const r = await recheckExcludedColumns();
    expect(h.probes).toEqual([{ table: 'patients', column: 'blood_group' }]);
    expect(r.restored).toEqual([{ table: 'patients', columns: ['blood_group'], resent: 1, failed: 0 }]);
    expect(h.upserts.map(u => [u.table, u.ids])).toEqual([['patients', ['p1']]]);
    expect(h.upserts[0].onConflict).toBe('id');
    expect(cloudTable('patients').get('p1')?.blood_group).toBe('O+');
    expect(cloudTable('patients').get('p1')?.first_name).toBe('Ada A.');
    // Forgotten, and no longer stripped.
    expect(getAwaitingColumns()).toEqual([]);
    expect(JSON.parse(localStorage.getItem(EXCLUDED_COLUMNS_KEY)!)).toEqual({});
    h.probes = [];
    await recheckExcludedColumns({ force: true });
    expect(h.probes).toHaveLength(0);
  });

  it('while still missing: asked at most once a day, nothing re-sent', async () => {
    await seed();
    await pushTableForTests('patients', 'patients');
    h.upserts = [];
    at(T0 + 25 * HOUR);
    const r = await recheckExcludedColumns();
    expect(r.stillMissing).toEqual([{ table: 'patients', columns: ['blood_group'] }]);
    expect(h.probes).toHaveLength(1);
    at(T0 + 30 * HOUR);
    await recheckExcludedColumns();
    expect(h.probes).toHaveLength(1);
    at(T0 + 50 * HOUR);
    await recheckExcludedColumns();
    expect(h.probes).toHaveLength(2);
    expect(h.upserts).toHaveLength(0);
    expect(getAwaitingColumns()).toHaveLength(1);
  });

  it('a re-send that fails keeps the column awaited (and the device value protected), retried within the hour', async () => {
    await seed();
    await pushTableForTests('patients', 'patients');
    h.schema.set('patients', new Set([...PATIENT_COLS, 'blood_group']));
    h.failTables.add('patients');
    at(T0 + 25 * HOUR);
    const r = await recheckExcludedColumns();
    expect(r.restored[0]).toMatchObject({ resent: 0, failed: 1 });
    expect(getAwaitingColumns()).toHaveLength(1);
    h.failTables.clear();
    at(T0 + 25 * HOUR + 30 * 60_000);
    await recheckExcludedColumns();
    expect(h.probes).toHaveLength(1);
    at(T0 + 26 * HOUR + 60_000);
    await recheckExcludedColumns();
    expect(cloudTable('patients').get('p1')?.blood_group).toBe('O+');
    expect(getAwaitingColumns()).toEqual([]);
  });

  it('the permanent scanned-document exclusion is never probed or persisted', async () => {
    await table('scannedDocuments').put({ id: 'd1', pages: ['data:image/jpeg;base64,AAAA'], ocrText: 'x', updatedAt: iso(T0 - 1) });
    await pushTableForTests('scannedDocuments', 'scanned_documents');
    expect(h.upserts[0].rows[0]).not.toHaveProperty('pages');
    expect(localStorage.getItem(EXCLUDED_COLUMNS_KEY)).toBeNull();
    at(T0 + 100 * HOUR);
    await recheckExcludedColumns({ force: true });
    expect(h.probes).toHaveLength(0);
  });
});

describe('2 + 5. the watermark', () => {
  it('IndexedDB never puts a Date inside a range of ISO strings (why Date-stamped rows were skipped)', async () => {
    await table('keloidCarePlans').put({ id: 'k1', updatedAt: new Date(T0 + 5000) });
    expect(await table('keloidCarePlans').where('updatedAt').above(iso(T0)).toArray()).toEqual([]);
  });

  it('is taken when the push starts: a row saved during the push goes up next time; a failure does not move it', async () => {
    const kc = table('keloidCarePlans');
    catchUpDone('keloidCarePlans');
    setWatermark('keloidCarePlans', T0);
    await kc.put({ id: 'k1', patientId: 'p1', updatedAt: new Date(T0 + 1234) }); // a Date, with milliseconds

    const start = T0 + HOUR;
    at(start);
    h.onUpsert = async () => {
      h.onUpsert = null;
      // The nurse saves another plan while the upload is in flight.
      at(start + 20_000);
      await kc.put({ id: 'k2', patientId: 'p2', updatedAt: new Date(start + 20_000) });
    };
    const first = await pushTableForTests('keloidCarePlans', 'keloid_care_plans');
    expect(first.pushed).toBe(1);
    expect(upsertIds('keloid_care_plans')).toEqual(['k1']);
    expect(watermark('keloidCarePlans')).toBe(iso(start - WATERMARK_SAFETY_MS));

    at(start + 60_000);
    h.upserts = [];
    await pushTableForTests('keloidCarePlans', 'keloid_care_plans');
    expect(upsertIds('keloid_care_plans')).toEqual(['k2']);
    const afterSecond = watermark('keloidCarePlans');
    expect(afterSecond).toBe(iso(start + 60_000 - WATERMARK_SAFETY_MS));

    // A failed push leaves the watermark where it was, and the row goes up later.
    at(start + 120_000);
    await kc.put({ id: 'k3', patientId: 'p3', updatedAt: new Date(start + 120_000) });
    h.failTables.add('keloid_care_plans');
    h.upserts = [];
    const failed = await pushTableForTests('keloidCarePlans', 'keloid_care_plans');
    expect(failed.failed).toBe(1);
    expect(watermark('keloidCarePlans')).toBe(afterSecond);
    h.failTables.clear();
    at(start + 180_000);
    await pushTableForTests('keloidCarePlans', 'keloid_care_plans');
    expect(upsertIds('keloid_care_plans')).toEqual(['k3']);
  });

  it('a partial failure in a batch does not move the watermark past the rows that failed', async () => {
    h.schema.set('patients', new Set(['id', 'first_name', 'updated_at']));
    setWatermark('patients', T0 - HOUR);
    await table('patients').put({ id: 'ok1', firstName: 'A', updatedAt: iso(T0 - 10) });
    await table('patients').put({ id: 'bad', firstName: 'B', updatedAt: iso(T0 - 10), notAColumnEither: { x: 1 } });
    // 'bad' carries a column the server keeps refusing even after the retries: give it too many.
    const r = await table('patients').get('bad');
    for (let i = 0; i < 8; i++) (r as Record<string, unknown>)[`extra${i}`] = i;
    await table('patients').put(r as Row);
    const out = await pushTableForTests('patients', 'patients');
    expect(out.failed).toBe(1);
    expect(watermark('patients')).toBe(iso(T0 - HOUR));
  });

  it('catch-up: Date-stamped rows older than the watermark, which the old engine skipped, go up once', async () => {
    const kc = table('keloidCarePlans');
    setWatermark('keloidCarePlans', T0 + 24 * HOUR);
    await kc.put({ id: 'old-offline', patientId: 'p9', updatedAt: new Date(T0) });
    await kc.put({ id: 'old-iso', patientId: 'p8', updatedAt: iso(T0) }); // an ISO string older than the watermark was pushed before: not resent
    at(T0 + 48 * HOUR);
    await pushTableForTests('keloidCarePlans', 'keloid_care_plans');
    expect(upsertIds('keloid_care_plans')).toEqual(['old-offline']);
    h.upserts = [];
    at(T0 + 49 * HOUR);
    await pushTableForTests('keloidCarePlans', 'keloid_care_plans');
    expect(h.upserts).toHaveLength(0);
  });

  it('the hospital-scope purge treats every row as unsynced until a table has had its catch-up push', () => {
    const src = readFileSync(join(process.cwd(), 'src/services/cloudSyncService.ts'), 'utf8');
    expect(src).toMatch(/planScopePurge\(rows, visible, catchUpDone\(local\) \? getLastPushTime\(local\) : EPOCH_ISO, protect\)/);
  });
});

describe('3. legacy wounds imported into the Monitor', () => {
  it('imported offline, uploaded by the next push, with their clinical dates kept', async () => {
    await table('wounds').put({
      id: 'legacy-w1', patientId: 'pt-1', location: 'left shin', type: 'venous ulcer',
      length: 3, width: 2, createdAt: '2025-03-01T09:00:00.000Z', updatedAt: '2025-03-15T09:00:00.000Z',
    });
    setWatermark('monitoredWounds', T0 - HOUR);
    setWatermark('woundAssessments', T0 - HOUR);
    catchUpDone('monitoredWounds');
    catchUpDone('woundAssessments');

    h.online = false;
    at(T0);
    expect(await importLegacyWounds()).toBe(1);
    expect(h.upserts).toHaveLength(0);
    const [wound] = await table('monitoredWounds').toArray();
    const [assessment] = await table('woundAssessments').toArray();
    expect(wound).toMatchObject({ sourceWoundId: 'legacy-w1', createdAt: '2025-03-01T09:00:00.000Z', dateFirstSeen: '2025-03-01T09:00:00.000Z', updatedAt: iso(T0) });
    expect(assessment).toMatchObject({ assessedAt: '2025-03-15T09:00:00.000Z', createdAt: '2025-03-01T09:00:00.000Z', updatedAt: iso(T0), areaCm2: 6 });

    h.online = true;
    at(T0 + 60_000);
    await pushTableForTests('monitoredWounds', 'monitored_wounds');
    await pushTableForTests('woundAssessments', 'wound_assessments');
    expect(upsertIds('monitored_wounds')).toEqual([wound.id]);
    expect(upsertIds('wound_assessments')).toEqual([assessment.id]);
    expect(cloudTable('wound_assessments').get(assessment.id as string)?.assessed_at).toBe('2025-03-15T09:00:00.000Z');
  });
});

describe('4. a row too large for the server', () => {
  it('is reported and remembered, not retried every 30 s; the rest of the table goes up and the watermark moves', async () => {
    setWatermark('patients', T0 - HOUR);
    h.maxBodyBytes = 5000;
    await table('patients').put({ id: 'small', firstName: 'A', updatedAt: iso(T0 - 10) });
    await table('patients').put({ id: 'huge', firstName: 'B', photo: 'x'.repeat(20_000), updatedAt: iso(T0 - 10) });
    const out = await pushTableForTests('patients', 'patients');
    expect(out).toMatchObject({ pushed: 1, failed: 0, tooLarge: 1 });
    expect(upsertIds('patients')).toEqual(['small']);
    expect(getOversizedRows()).toEqual([expect.objectContaining({ table: 'patients', id: 'huge' })]);
    expect(watermark('patients')).toBe(iso(T0 - WATERMARK_SAFETY_MS));
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('was NOT uploaded: the server refused it as too large'));
  });

  it('batches stay under ~2 MB as well as 100 rows', async () => {
    setWatermark('patients', T0 - HOUR);
    for (let i = 0; i < 30; i++) await table('patients').put({ id: `p${i}`, note: 'y'.repeat(300_000), updatedAt: iso(T0 - 10) });
    await pushTableForTests('patients', 'patients');
    expect(h.upserts.length).toBeGreaterThanOrEqual(5);
    for (const u of h.upserts) expect(JSON.stringify(u.rows).length).toBeLessThanOrEqual(2 * 1024 * 1024 + 400_000);
    expect(new Set(upsertIds('patients')).size).toBe(30);
  });
});

describe('Settings -> Re-send all records on this device', () => {
  const seedAll = async () => {
    await table('users').put({ id: 'u-admin', email: 'admin@example.test', role: 'super_admin', updatedAt: iso(T0 - 5 * HOUR) });
    await table('users').put({ id: 'u-other', email: 'nurse@example.test', role: 'nurse', updatedAt: iso(T0 - 5 * HOUR) });
    for (let i = 0; i < 250; i++) await table('patients').put({ id: `pt-${i}`, firstName: `Test${i}`, updatedAt: iso(T0 - 5 * HOUR) });
    await table('ownerSignoffAnswers').put({ id: 'a-mine', itemId: 'i1', answeredBy: 'u-admin', updatedAt: iso(T0 - HOUR) });
    await table('ownerSignoffAnswers').put({ id: 'a-pulled', itemId: 'i2', answeredBy: 'u-someone', updatedAt: iso(T0 - HOUR) });
    await table('homeCareSettings').put({ id: 'hcs-1', hospitalId: 'h1', updatedBy: 'u-someone', updatedAt: iso(T0 - HOUR) });
    await table('medicationCharts').put({ id: 'mar-pt-1-2026-12-01', patientId: 'pt-1', administrations: [], updatedAt: iso(T0 - HOUR) });
    // Reference data seeded with the app (no updatedAt) is never pushed; a dietitian's edit is.
    await table('foods').put({ id: 'food-seeded', name: 'Seeded yam' });
    await table('foods').put({ id: 'food-edited', name: 'Edited yam', updatedAt: iso(T0 - HOUR) });
    for (const t of ['users', 'patients', 'ownerSignoffAnswers', 'homeCareSettings', 'medicationCharts']) setWatermark(t, T0);
  };

  it('sends every row through the same per-table rules, in batches, by id; deletes nothing; leaves the watermarks', async () => {
    await seedAll();
    const phases: ResendProgress['phase'][] = [];
    let last: ResendProgress | null = null;
    const summary = await resendAllRecords(p => { if (phases[phases.length - 1] !== p.phase) phases.push(p.phase); last = p; });

    expect(summary.ok).toBe(true);
    expect(phases).toEqual(['counting', 'pull', 'columns', 'push', 'done']);
    expect(last!.tablesDone).toBe(last!.tablesTotal);
    expect(last!.tablesTotal).toBeGreaterThan(100);
    expect(last!.recordsTotal).toBe(2 + 250 + 1 + 1 + 1);

    expect(upsertIds('users').sort()).toEqual(['u-admin', 'u-other']);           // an administrator may push every account
    expect(upsertIds('owner_signoff_answers')).toEqual(['a-mine']);            // only answers this user wrote
    expect(upsertIds('home_care_settings')).toEqual([]);                       // a pulled copy is never sent back
    expect(h.rpcCalls.map(c => c.id)).toEqual(['mar-pt-1-2026-12-01']);        // charts merged on the server
    expect(upsertIds('medication_charts')).toEqual([]);
    expect(upsertIds('foods')).toEqual(['food-edited']);
    const patientBatches = h.upserts.filter(u => u.table === 'patients').map(u => u.ids.length);
    expect(patientBatches).toEqual([100, 100, 50]);
    expect(h.upserts.every(u => u.onConflict === 'id')).toBe(true);
    expect(summary).toMatchObject({ selected: 255, pushed: 255, failed: 0 });
    expect(h.deletes).toBe(0);
    for (const t of ['users', 'patients', 'ownerSignoffAnswers', 'homeCareSettings', 'medicationCharts']) expect(watermark(t)).toBe(iso(T0));
    expect((await table('patients').toArray()).length).toBe(250);
  });

  it('is refused for a non-administrator and offline, sending nothing', async () => {
    await seedAll();
    setCloudSession(NURSE);
    expect((await resendAllRecords()).ok).toBe(false);
    setCloudSession(ADMIN);
    h.online = false;
    const off = await resendAllRecords();
    expect(off).toMatchObject({ ok: false });
    expect(off.message).toMatch(/offline/i);
    expect(h.upserts).toHaveLength(0);
    expect(h.rpcCalls).toHaveLength(0);
  });

  it('reports failures without stopping, and can simply be run again', async () => {
    await seedAll();
    h.failTables.add('patients');
    const bad = await resendAllRecords();
    expect(bad.ok).toBe(false);
    expect(bad.failedTables).toContain('patients');
    expect(upsertIds('users').length).toBe(2);
    h.failTables.clear();
    h.upserts = [];
    const good = await resendAllRecords();
    expect(good.ok).toBe(true);
    expect(upsertIds('patients').length).toBe(250);
  });
});
