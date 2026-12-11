/**
 * Owner decision: a discarded scan's page photo is HIDDEN from the patient's
 * photographs (gallery, comparison, pickers), never deleted. The rule is read
 * from the scan jobs, so a discard made on another device (pulled from the
 * cloud scan_jobs row: status 'discarded', page_refs = photo ids) hides the
 * page here too. In-memory stand-in for the device database; fictional data.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const stores: Record<string, Map<string, any>> = { scanJobs: new Map(), patientPhotos: new Map() };
  const rows = (name: string) => [...stores[name].values()].map(r => structuredClone(r));
  const table = (name: string) => ({
    where: (field: string) => ({
      equals: (v: unknown) => ({ toArray: async () => rows(name).filter(r => r[field] === v) }),
      anyOf: (vs: unknown[]) => ({ toArray: async () => rows(name).filter(r => vs.includes(r[field])) }),
    }),
  });
  return { stores, db: { scanJobs: table('scanJobs'), patientPhotos: table('patientPhotos') } as Record<string, unknown> };
});
vi.mock('../../../database', () => ({ db: h.db }));

import { discardedPageIds, filterHiddenScanPages, hiddenScanPageIds, visiblePatientPhotos, withoutDiscardedScanPages } from '../hiddenPages';
import { jobFromCloudRow } from '../cloud';
import type { ScanJob } from '../records';

vi.mock('../../../services/supabaseClient', () => ({ supabase: null }));
vi.mock('../../../services/cloudSession', () => ({ hasCloudSession: () => false }));

const P = 'pt-test-ada';
const photo = (id: string, extra: Record<string, unknown> = {}) => ({ id, patientId: P, kind: 'document', takenAt: '2026-12-11T09:00:00Z', ...extra });
const job = (id: string, status: ScanJob['status'], pages: string[], store: 'patientPhotos' | 'scanPages' = 'patientPhotos') =>
  ({ id, status, patientId: P, target: 'transfusion_chart', pageRefs: pages.map(p => ({ id: p, store })) }) as unknown as ScanJob;

beforeEach(() => { for (const s of Object.values(h.stores)) s.clear(); });

describe('which pages are hidden (pure)', () => {
  it('the pages of a discarded scan are hidden; others are not', () => {
    const jobs = [job('j1', 'discarded', ['ph-1', 'ph-2']), job('j2', 'applied', ['ph-3']), job('j3', 'ready', ['ph-4'])];
    expect([...discardedPageIds(jobs)].sort()).toEqual(['ph-1', 'ph-2']);
    const photos = ['ph-0', 'ph-1', 'ph-2', 'ph-3', 'ph-4'].map(id => photo(id));
    expect(withoutDiscardedScanPages(photos, jobs).map(p => p.id)).toEqual(['ph-0', 'ph-3', 'ph-4']);
  });
  it('a page also used by a scan that was not discarded stays visible', () => {
    const jobs = [job('j1', 'discarded', ['ph-1', 'ph-2']), job('j2', 'ready', ['ph-2'])];
    expect([...discardedPageIds(jobs)]).toEqual(['ph-1']);
  });
  it('pages kept only on the device (scanPages) are not patient photos and are ignored', () => {
    expect(discardedPageIds([job('j1', 'discarded', ['pg-1'], 'scanPages')]).size).toBe(0);
  });
  it('waiting, failed, ready and applied scans hide nothing', () => {
    for (const s of ['queued', 'reading', 'failed', 'ready', 'applied'] as const) expect(discardedPageIds([job('j', s, ['ph-1'])]).size).toBe(0);
  });
  it('tolerates rows from an older device (no page refs, nulls)', () => {
    expect(discardedPageIds([null, undefined, { status: 'discarded', pageRefs: undefined } as unknown as ScanJob]).size).toBe(0);
  });
  it('nothing discarded: the same list comes back, in its order', () => {
    const photos = [photo('b'), photo('a')];
    expect(withoutDiscardedScanPages(photos, [])).toBe(photos);
  });
});

describe('the patient\'s photographs, from the device database', () => {
  it('the gallery list leaves out the discarded scan\'s page; the photo itself is still stored', async () => {
    for (const id of ['ph-wound', 'ph-chart', 'ph-slip']) h.stores.patientPhotos.set(id, photo(id));
    h.stores.scanJobs.set('j-chart', job('j-chart', 'discarded', ['ph-chart']));
    h.stores.scanJobs.set('j-slip', job('j-slip', 'applied', ['ph-slip']));
    expect((await visiblePatientPhotos(P)).map(p => p.id).sort()).toEqual(['ph-slip', 'ph-wound']);
    expect(h.stores.patientPhotos.has('ph-chart')).toBe(true); // hidden, never deleted
  });
  it('a discard made on another device (the cloud scan_jobs row, pulled) hides the page here', async () => {
    h.stores.patientPhotos.set('ph-remote', photo('ph-remote'));
    expect((await visiblePatientPhotos(P)).map(p => p.id)).toEqual(['ph-remote']);
    const pulled = jobFromCloudRow({
      id: 'j-remote', status: 'discarded', target: 'document', label: 'Document', patient_id: P, device_id: 'device-other',
      page_refs: [{ id: 'ph-remote', store: 'patientPhotos' }], attempts: 0, created_at: '2026-12-11T08:00:00Z', updated_at: '2026-12-11T08:05:00Z',
    });
    h.stores.scanJobs.set(pulled.id, pulled);
    expect(await visiblePatientPhotos(P)).toEqual([]);
    expect(h.stores.patientPhotos.has('ph-remote')).toBe(true);
  });
  it('only that patient\'s scans count', async () => {
    h.stores.scanJobs.set('j-other', { ...job('j-other', 'discarded', ['ph-x']), patientId: 'pt-test-other' });
    expect((await hiddenScanPageIds(P)).size).toBe(0);
    expect([...(await hiddenScanPageIds(['pt-test-other', P]))]).toEqual(['ph-x']);
  });
  it('filterHiddenScanPages keeps the order and returns empty input as is', async () => {
    h.stores.scanJobs.set('j', job('j', 'discarded', ['ph-2']));
    expect((await filterHiddenScanPages([photo('ph-3'), photo('ph-2'), photo('ph-1')], P)).map(p => p.id)).toEqual(['ph-3', 'ph-1']);
    const none: Array<{ id: string }> = [];
    expect(await filterHiddenScanPages(none, P)).toBe(none);
  });
  it('never throws: if the scan jobs cannot be read, nothing is hidden', async () => {
    const saved = h.db.scanJobs;
    h.db.scanJobs = { where: () => { throw new Error('store missing'); } };
    try {
      expect((await hiddenScanPageIds(P)).size).toBe(0);
      delete h.db.scanJobs;
      expect((await hiddenScanPageIds(P)).size).toBe(0);
    } finally {
      h.db.scanJobs = saved;
    }
  });
});
