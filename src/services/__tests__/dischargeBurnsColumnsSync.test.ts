/**
 * The new columns through cloud sync (migration 20261213100000):
 *   discharge_summaries.investigations / investigations_note
 *   burn_assessments.weight_kg / weight_source / weight_at
 * After the SQL: each field goes to its snake_case column and comes back
 * camelCase. Before it: PostgREST refuses the unknown columns (PGRST204, one
 * per error); the sync drops them and the rest of the row is still stored.
 * Fictional data only.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeDb } from '../../domains/medications/__tests__/fakeDb';

const h = vi.hoisted(() => {
  // cloudSyncService touches window / localStorage when it loads.
  const g = globalThis as Record<string, unknown>;
  if (!g.window) g.window = g;
  if (!g.localStorage) { const m = new Map<string, string>(); g.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; }
  return {
    db: null as unknown as ReturnType<typeof import('../../domains/medications/__tests__/fakeDb').fakeDb>,
    /** The columns each cloud table has; an upsert naming any other is refused as PostgREST does. */
    columns: {} as Record<string, Set<string>>,
    cloud: new Map<string, Record<string, unknown>>(),
    attempts: 0,
  };
});

vi.mock('../../database/db', () => ({ get db() { return h.db; }, suppressAudit: () => undefined, resumeAudit: () => undefined }));
vi.mock('../supabaseClient', () => {
  const builder = (table: string) => ({
    select: () => ({
      eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: h.cloud.has(id) ? structuredClone(h.cloud.get(id)) : null, error: null }) }),
    }),
    upsert: async (rows: Record<string, unknown> | Record<string, unknown>[]) => {
      h.attempts++;
      const list = Array.isArray(rows) ? rows : [rows];
      for (const r of list) {
        const unknown = Object.keys(r).find(k => !h.columns[table].has(k));
        if (unknown) return { error: { code: 'PGRST204', message: `Could not find the '${unknown}' column of '${table}' in the schema cache` }, status: 400 };
      }
      for (const r of list) h.cloud.set(String(r.id), JSON.parse(JSON.stringify(r)));
      return { error: null, status: 201 };
    },
  });
  return {
    supabase: { from: (t: string) => builder(t) },
    isSupabaseConfigured: () => true,
    TABLES: { users: 'users', dischargeSummaries: 'discharge_summaries', burnAssessments: 'burn_assessments' },
    LOCAL_TO_CLOUD_TABLE: { dischargeSummaries: 'discharge_summaries', burnAssessments: 'burn_assessments' },
  };
});

import { syncRecord, refreshRecordFromCloud } from '../cloudSyncService';
import { setCloudSession } from '../cloudSession';

const DISCHARGE_BASE = ['id', 'patient_id', 'encounter_id', 'hospital_course', 'status', 'created_at', 'updated_at'];
const BURN_BASE = ['id', 'patient_id', 'burn_type', 'mechanism', 'tbsa_percentage', 'created_at', 'updated_at'];
const NEW_DISCHARGE = ['investigations', 'investigations_note'];
const NEW_BURN = ['weight_kg', 'weight_source', 'weight_at'];

const discharge = () => ({
  id: 'ds-test-1', patientId: 'p-test', encounterId: 'e-test', status: 'completed',
  hospitalCourse: 'Grafted on day 3.\n\nInvestigations during this admission:\n- 2 Dec 2026 – Full blood count: Haemoglobin 8.1 g/dL (L)',
  investigations: [{ test: 'Full blood count', name: 'Haemoglobin', value: '8.1', unit: 'g/dL', flag: 'low', at: '2026-12-02T09:00:00.000Z', source: 'results', investigationId: 'fbc' }],
  investigationsNote: 'Chest X-ray 3 Dec: clear',
  createdAt: '2026-12-06T10:00:00.000Z', updatedAt: '2026-12-06T10:00:00.000Z',
});
const burn = () => ({
  id: 'burn-test-1', patientId: 'p-test', burnType: 'thermal', mechanism: 'Scald', tbsaPercentage: 18,
  weightKg: 58.5, weightSource: 'Vital signs', weightAt: '2026-12-03T08:00:00.000Z',
  createdAt: '2026-12-06T10:00:00.000Z', updatedAt: '2026-12-06T10:00:00.000Z',
});

beforeEach(() => {
  h.db = fakeDb(['dischargeSummaries', 'burnAssessments']) as never;
  h.cloud.clear();
  h.attempts = 0;
  vi.stubGlobal('navigator', { onLine: true });
  setCloudSession({ userId: 'u-test' } as never);
});

// Runs first: the module remembers columns it has learnt are missing.
describe('after the SQL has been run', () => {
  beforeEach(() => {
    h.columns = { discharge_summaries: new Set([...DISCHARGE_BASE, ...NEW_DISCHARGE]), burn_assessments: new Set([...BURN_BASE, ...NEW_BURN]) };
  });

  it('the discharge investigations go to their own columns, structured', async () => {
    await syncRecord('dischargeSummaries', discharge());
    const row = h.cloud.get('ds-test-1')!;
    expect(row.investigations).toEqual(discharge().investigations);
    expect(row.investigations_note).toBe('Chest X-ray 3 Dec: clear');
    expect(row.hospital_course).toMatch(/Investigations during this admission:/);
    expect(h.attempts).toBe(1);
  });

  it('the burns weight goes to weight_kg / weight_source / weight_at', async () => {
    await syncRecord('burnAssessments', burn());
    expect(h.cloud.get('burn-test-1')).toMatchObject({ weight_kg: 58.5, weight_source: 'Vital signs', weight_at: '2026-12-03T08:00:00.000Z' });
    expect(h.attempts).toBe(1);
  });

  it('read back from the cloud as the app fields', async () => {
    await syncRecord('dischargeSummaries', discharge());
    await syncRecord('burnAssessments', burn());
    const ds = await refreshRecordFromCloud('dischargeSummaries', 'ds-test-1');
    expect(ds).toMatchObject({ investigations: discharge().investigations, investigationsNote: 'Chest X-ray 3 Dec: clear' });
    const b = await refreshRecordFromCloud('burnAssessments', 'burn-test-1');
    expect(b).toMatchObject({ weightKg: 58.5, weightSource: 'Vital signs', weightAt: '2026-12-03T08:00:00.000Z' });
  });
});

describe('before the SQL has been run (columns missing)', () => {
  beforeEach(() => {
    // One more column the app sends is also missing on each table: burns then has
    // four unknown columns, one more than the old limit of 3 retries allowed.
    h.columns = { discharge_summaries: new Set(DISCHARGE_BASE.filter(c => c !== 'status')), burn_assessments: new Set(BURN_BASE.filter(c => c !== 'mechanism')) };
  });

  it('the burns row is still stored, without the three weight columns', async () => {
    await syncRecord('burnAssessments', burn());
    const row = h.cloud.get('burn-test-1');
    expect(row).toBeDefined();
    expect(row).toMatchObject({ id: 'burn-test-1', tbsa_percentage: 18 });
    for (const c of NEW_BURN) expect(row).not.toHaveProperty(c);
  });

  it('the discharge row is still stored; the investigations stay readable in hospital_course', async () => {
    await syncRecord('dischargeSummaries', discharge());
    const row = h.cloud.get('ds-test-1');
    expect(row).toBeDefined();
    for (const c of NEW_DISCHARGE) expect(row).not.toHaveProperty(c);
    expect(row!.hospital_course).toMatch(/Full blood count: Haemoglobin 8\.1/);
  });

  it('once learnt, the missing columns are left out of the next upload straight away', async () => {
    await syncRecord('burnAssessments', burn());
    h.attempts = 0;
    await syncRecord('burnAssessments', { ...burn(), id: 'burn-test-2' });
    expect(h.attempts).toBe(1);
    expect(h.cloud.has('burn-test-2')).toBe(true);
  });
});
