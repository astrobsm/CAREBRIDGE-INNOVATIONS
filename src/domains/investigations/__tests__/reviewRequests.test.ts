/**
 * Creating real investigation requests from the tests requested during a
 * review: ONE request per review through the existing request service (each
 * test keeps its own urgency, printed URGENT beside it), never
 * a test still open for the patient, and found again by the review's source
 * key. Against an in-memory stand-in for the device database. Fictional data.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const stores: Record<string, Map<string, any>> = { investigations: new Map(), investigationRequestBundles: new Map() };
  const table = (name: string) => ({
    get: async (id: string) => stores[name].get(id),
    put: async (r: any) => { stores[name].set(r.id, structuredClone(r)); return r.id; },
    delete: async (id: string) => { stores[name].delete(id); },
    toArray: async () => [...stores[name].values()],
    where: (field: string) => ({ equals: (v: unknown) => ({ toArray: async () => [...stores[name].values()].filter(r => r[field] === v) }) }),
  });
  const db = { investigations: table('investigations'), table: (name: string) => table(name) };
  const synced: string[] = [];
  return { stores, db, synced };
});

vi.mock('../../../database', () => ({ db: h.db }));
// The request service imports the database module directly.
vi.mock('../../../database/db', () => ({ db: h.db }));
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn(async (t: string) => { h.synced.push(t); }) }));

import { bundlesForSource, createRequestsFromReview, itemFor, openRequestsFor } from '../reviewRequests';
import type { User } from '../../../types';

const user = { id: 'u1', firstName: 'Ngozi', lastName: 'Test', email: 'dr@example.test', role: 'doctor', hospitalId: 'h1' } as unknown as User;
const base = { patientId: 'p1', hospitalId: 'h1', encounterId: 'e1', sourceKey: 'review:e1', context: 'Requested during: Wound review' };

beforeEach(() => { h.stores.investigations.clear(); h.stores.investigationRequestBundles.clear(); h.synced.length = 0; });

describe('createRequestsFromReview', () => {
  it('creates ONE request for mixed urgencies, each test keeping its own, with real investigation rows', async () => {
    const res = await createRequestsFromReview({
      ...base,
      lines: [
        { code: 'hb', priority: 'routine' },
        { code: 'albumin', priority: 'routine', note: 'fasting not needed' },
        { code: 'duplex_ven', priority: 'urgent', fieldIds: ['sickle_cell_ulcer_review.duplex'] },
      ],
    }, user);
    expect(res.bundles).toHaveLength(1);
    const b = res.bundles[0];
    // The request is urgent because one test is; urgent tests come first.
    expect(b.priority).toBe('urgent');
    expect(b.items.map(i => [i.code, i.priority])).toEqual([['duplex_ven', 'urgent'], ['hb', 'routine'], ['albumin', 'routine']]);
    expect(res.skipped).toEqual([]);
    expect(b.items[2].modifiers).toEqual({ note: 'fasting not needed' });
    expect(b.sourceAssessmentId).toBe('review:e1');
    expect(b.encounterId).toBe('e1');
    expect(b.clinicalNotes).toBe('Requested during: Wound review');
    expect(b.status).toBe('requested');
    expect(h.stores.investigations.size).toBe(3);
    // Each investigation row carries its own test's urgency (the Investigations page reads it).
    const rows = [...h.stores.investigations.values()];
    for (const inv of rows) expect(inv.status).toBe('requested');
    expect(rows.filter(r => r.priority === 'urgent').map(r => r.name)).toEqual([b.items[0].name]);
    expect(rows.filter(r => r.priority === 'routine')).toHaveLength(2);
    expect(h.synced.filter(t => t === 'investigations')).toHaveLength(3);
    expect(h.synced.filter(t => t === 'investigationRequestBundles')).toHaveLength(1);
  });

  it('pressed twice: nothing is requested again, and each test reports when it was', async () => {
    const lines = [{ code: 'hb', priority: 'routine' as const }, { code: 'crp', priority: 'routine' as const }];
    await createRequestsFromReview({ ...base, lines }, user);
    const again = await createRequestsFromReview({ ...base, lines }, user);
    expect(again.bundles).toEqual([]);
    expect(again.skipped.map(s => s.code).sort()).toEqual(['crp', 'hb']);
    expect(h.stores.investigations.size).toBe(2);
    expect(await bundlesForSource('p1', 'review:e1')).toHaveLength(1);
  });

  it('skips a test already open from elsewhere (e.g. a treatment plan), but not a completed one', async () => {
    const now = new Date('2026-12-20T10:00:00Z');
    h.stores.investigations.set('i-open', { id: 'i-open', patientId: 'p1', name: 'Serum Albumin', status: 'requested', requestedAt: now });
    h.stores.investigations.set('i-done', { id: 'i-done', patientId: 'p1', name: 'C-Reactive Protein (CRP)', status: 'completed', requestedAt: now });
    const open = await openRequestsFor('p1', ['albumin', 'crp']);
    expect([...open.keys()]).toEqual(['albumin']);
    expect(open.get('albumin')!.at.toISOString()).toBe(now.toISOString());
    const res = await createRequestsFromReview({ ...base, lines: [{ code: 'albumin', priority: 'routine' }, { code: 'crp', priority: 'routine' }] }, user);
    expect(res.skipped.map(s => s.code)).toEqual(['albumin']);
    expect(res.bundles[0].items.map(i => i.code)).toEqual(['crp']);
  });

  it('a completed request does not block a new one', async () => {
    const first = await createRequestsFromReview({ ...base, lines: [{ code: 'hb', priority: 'routine' }] }, user);
    const invId = first.bundles[0].items[0].investigationId!;
    h.stores.investigations.set(invId, { ...h.stores.investigations.get(invId), status: 'completed' });
    const second = await createRequestsFromReview({ ...base, sourceKey: 'review:e2', encounterId: 'e2', lines: [{ code: 'hb', priority: 'routine' }] }, user);
    expect(second.bundles).toHaveLength(1);
  });

  it('never guesses a code the catalogue does not know', async () => {
    const res = await createRequestsFromReview({ ...base, lines: [{ code: 'not_a_test', priority: 'routine' }] }, user);
    expect(res.bundles).toEqual([]);
    expect(res.unknown).toEqual(['not_a_test']);
  });

  it('a scan requested by field id carries its site onto the request', () => {
    const item = itemFor({ code: 'ct_no_contrast', priority: 'routine', fieldIds: ['scalp_tumour_excision.ct'] })!;
    expect(item.modifiers).toEqual({ site: 'Head (bone windows)' });
    expect(item.name).toBe('CT without Contrast');
    expect(item.category).toBe('advanced_imaging');
  });

  it('a calculator request has no encounter; limb salvage keeps its own source module', async () => {
    const calc = await createRequestsFromReview({ patientId: 'p1', sourceKey: 'calc:sodium:s1', context: 'Requested from the Sodium calculator',
      lines: [{ code: 'electrolytes', priority: 'urgent' }] }, user);
    expect(calc.bundles[0].encounterId).toBeUndefined();
    expect(calc.bundles[0].sourceModule).toBe('general');
    expect((await bundlesForSource('p1', 'calc:sodium:s1')).map(b => b.id)).toEqual([calc.bundles[0].id]);
    const limb = await createRequestsFromReview({ patientId: 'p1', sourceKey: 'limb:a1', sourceModule: 'limb_salvage', context: 'Requested during: Limb salvage',
      lines: [{ code: 'hba1c', priority: 'routine' }, { code: 'xr_foot_ap', priority: 'routine', fieldIds: ['limb_salvage.xray'] }] }, user);
    expect(limb.bundles).toHaveLength(1);
    expect(limb.bundles[0].sourceModule).toBe('limb_salvage');
    expect(limb.bundles[0].items.map(i => i.code)).toEqual(['hba1c', 'xr_foot_ap']);
  });
});
