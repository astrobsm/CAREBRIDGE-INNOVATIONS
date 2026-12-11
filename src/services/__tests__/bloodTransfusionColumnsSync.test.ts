/**
 * The new blood_transfusions columns through cloud sync (migration
 * 20261219100000): products, hemoglobin_level, platelet_count, inr,
 * crossmatch_type, special_requirements, consent_obtained, consent_date,
 * consent_witness. After the SQL each field goes to exactly that snake_case
 * column and comes back camelCase. Before it, PostgREST refuses the unknown
 * columns (PGRST204) and the sync drops them, so the rest of the request is
 * still stored. Fictional data only.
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
    TABLES: { users: 'users', bloodTransfusions: 'blood_transfusions' },
    LOCAL_TO_CLOUD_TABLE: { bloodTransfusions: 'blood_transfusions' },
  };
});

import { syncRecord, refreshRecordFromCloud } from '../cloudSyncService';
import { setCloudSession } from '../cloudSession';
import { requestToRecord } from '../../domains/clinical/transfusionRecord';

// The columns from supabase-complete-migration.sql (blood_transfusions).
const BASE = [
  'id', 'patient_id', 'encounter_id', 'admission_id', 'surgery_id', 'hospital_id', 'request_date', 'requested_by', 'indication', 'urgency',
  'patient_blood_group', 'patient_rh_factor', 'patient_antibodies', 'product_type', 'unit_number', 'donor_blood_group', 'donor_rh_factor',
  'volume_ml', 'expiry_date', 'crossmatch_result', 'crossmatch_date', 'crossmatch_by', 'transfusion_start', 'transfusion_end',
  'transfusion_rate', 'administered_by', 'witnessed_by', 'pre_vitals', 'monitoring_vitals', 'post_vitals', 'reaction_occurred',
  'reaction_type', 'reaction_time', 'reaction_severity', 'reaction_management', 'outcome', 'notes', 'status', 'created_at', 'updated_at',
];
const NEW = ['products', 'hemoglobin_level', 'platelet_count', 'inr', 'crossmatch_type', 'special_requirements', 'consent_obtained', 'consent_date', 'consent_witness'];

const request = (id = 'bt-sync-1') => requestToRecord({
  id, patientId: 'pt-test', hospitalId: 'hosp-test', requestedBy: 'user-test', urgency: 'routine', indication: 'Test indication',
  hemoglobinLevel: 7.1, plateletCount: 90000, inr: 1.2,
  products: [{ productType: 'packed_red_cells', units: 2 }], crossmatchType: 'full_crossmatch',
}, new Date('2026-12-11T09:00:00.000Z'));

beforeEach(() => {
  h.db = fakeDb(['bloodTransfusions']) as never;
  h.cloud.clear();
  h.attempts = 0;
  vi.stubGlobal('navigator', { onLine: true });
  setCloudSession({ userId: 'u-test' } as never);
});

// Runs first: the module remembers columns it has learnt are missing.
describe('after the SQL has been run', () => {
  beforeEach(() => { h.columns = { blood_transfusions: new Set([...BASE, ...NEW]) }; });

  it('every field the app sends matches a column, with exactly the new names', async () => {
    const consented = { ...request(), consentObtained: true, consentDate: new Date('2026-12-11T09:20:00.000Z'), consentWitness: 'Test witness', specialRequirements: ['irradiated'] };
    await syncRecord('bloodTransfusions', consented as never);
    const row = h.cloud.get('bt-sync-1')!;
    expect(h.attempts).toBe(1);
    expect(row).toMatchObject({
      products: [{ productType: 'packed_red_cells', units: 2 }],
      hemoglobin_level: 7.1, platelet_count: 90000, inr: 1.2,
      crossmatch_type: 'full_crossmatch', special_requirements: ['irradiated'],
      consent_obtained: true, consent_date: '2026-12-11T09:20:00.000Z', consent_witness: 'Test witness',
      product_type: 'packed_red_cells', status: 'requested',
    });
  });

  it('a request leaves consent and the blood group out entirely', async () => {
    await syncRecord('bloodTransfusions', request() as never);
    const row = h.cloud.get('bt-sync-1')!;
    expect(row).not.toHaveProperty('consent_obtained');
    expect(row).not.toHaveProperty('patient_blood_group');
  });

  it('read back from the cloud as the app fields', async () => {
    await syncRecord('bloodTransfusions', request() as never);
    const back = await refreshRecordFromCloud('bloodTransfusions', 'bt-sync-1');
    expect(back).toMatchObject({ hemoglobinLevel: 7.1, plateletCount: 90000, inr: 1.2, crossmatchType: 'full_crossmatch', products: [{ productType: 'packed_red_cells', units: 2 }] });
  });
});

describe('before the SQL has been run (columns missing)', () => {
  beforeEach(() => { h.columns = { blood_transfusions: new Set(BASE) }; });

  it('the request is still stored, without the new columns', async () => {
    await syncRecord('bloodTransfusions', request() as never);
    const row = h.cloud.get('bt-sync-1');
    expect(row).toMatchObject({ id: 'bt-sync-1', status: 'requested', product_type: 'packed_red_cells', indication: 'Test indication' });
    for (const c of NEW) expect(row).not.toHaveProperty(c);
  });
});
