/**
 * The scan queue against an in-memory stand-in for the device database (the
 * repo has no fake-indexeddb; the stand-in implements the Dexie calls the
 * queue makes), with the cloud reader mocked. Fictional patients and staff.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => {
  const stores: Record<string, Map<string, any>> = { scanJobs: new Map(), scanPages: new Map(), patientPhotos: new Map() };
  const clone = <T,>(x: T): T => (x === undefined ? x : structuredClone(x));
  const table = (name: string) => ({
    name,
    get: async (id: string) => clone(stores[name].get(id)),
    put: async (r: any) => { stores[name].set(r.id, clone(r)); return r.id; },
    bulkPut: async (rs: any[]) => { for (const r of rs) stores[name].set(r.id, clone(r)); },
    toArray: async () => [...stores[name].values()].map(clone),
    where: (field: string) => ({ equals: (v: unknown) => ({ toArray: async () => [...stores[name].values()].filter(r => r[field] === v).map(clone) }) }),
  });
  const db = {
    scanJobs: table('scanJobs'), scanPages: table('scanPages'), patientPhotos: table('patientPhotos'),
    transaction: async (...args: any[]) => (args[args.length - 1] as () => Promise<unknown>)(),
  };
  const events: string[] = [];
  return { stores, db, events };
});

vi.mock('../../../database', () => ({ db: h.db }));
vi.mock('../../../services/cloudSyncService', () => ({
  syncRecord: vi.fn(async (table: string, row: any) => { h.events.push(`sync:${table}:${row.status ?? row.kind}:${h.stores.scanJobs.has(row.id) || h.stores.patientPhotos.has(row.id) ? 'stored' : 'NOT-STORED'}`); }),
}));
vi.mock('../../../services/aiProxy', () => ({
  aiFailureReason: (e: unknown) => `reason: ${e instanceof Error ? e.message : String(e)}`,
}));
vi.mock('../../photos/photoService', () => ({
  photoRows: (captured: any[], details: any, user: any) => captured.map(c => ({ ...details, id: c.id, dataUrl: c.dataUrl, thumbDataUrl: c.thumbDataUrl, width: c.width, height: c.height, bytes: c.bytes, authorId: user.id, createdAt: details.takenAt, updatedAt: details.takenAt })),
  syncPhotos: vi.fn(async (rows: any[]) => { for (const r of rows) h.events.push(`syncPhoto:${h.stores.patientPhotos.has(r.id) ? 'stored' : 'NOT-STORED'}`); }),
}));

import {
  configureScanQueue, discardScanJob, enqueueScan, markScanJobApplied, onScanJobRead, resetScanQueueForTests,
  retryScanJob, runScanJob, runScanQueue, watchScanJob, readScanJobNow,
} from '../queue';
import { MAX_ATTEMPTS, isOpen, mergeScanJob, type ScanJob } from '../records';
import type { ReadResult } from '../readers';
import { withoutDiscardedScanPages } from '../hiddenPages';

const USER = { id: 'u-test', firstName: 'Test', lastName: 'Clinician', role: 'consultant', hospitalId: 'h-test', email: 't@example.test', isActive: true } as any;
const PATIENT = { id: 'pt-test-ada', firstName: 'Ada', lastName: 'Testpatient', hospitalNumber: 'TEST 0042', hospitalId: 'h-test', registeredHospitalId: 'h-test' };
let n = 0;
const page = () => ({ id: `pg-${++n}`, dataUrl: 'data:image/jpeg;base64,AAAA', thumbDataUrl: 'data:image/jpeg;base64,AA', width: 100, height: 140, bytes: 3 });

let online = true;
let clock = new Date('2026-12-11T09:00:00.000Z');
const read = vi.fn<[string, Array<{ id: string; dataUrl: string }>, AbortSignal], Promise<ReadResult>>();
const announced: Array<{ job: ScanJob; watched: boolean }> = [];
const ok: ReadResult = { fields: { text: 'Hb 11.2 g/dL' }, rawText: 'Hb 11.2 g/dL', confidence: null };
const failedToFetch = () => new TypeError('Failed to fetch');
const http = (status: number, message: string) => Object.assign(new Error(message), { status, name: 'AiHttpError' });

const job = (id: string) => h.stores.scanJobs.get(id) as ScanJob;
const enqueue = (o: Partial<Parameters<typeof enqueueScan>[0]> = {}) => enqueueScan({
  target: 'lab_slip', label: 'Lab slip', documentType: 'lab_slip', patient: PATIENT,
  returnPath: '/patients/pt-test-ada?tab=results&scanJob=:jobId', pages: [page()], user: USER, photoKind: 'lab_slip', ...o,
});

beforeEach(() => {
  for (const s of Object.values(h.stores)) s.clear();
  h.events.length = 0;
  announced.length = 0;
  read.mockReset();
  resetScanQueueForTests();
  online = true;
  clock = new Date('2026-12-11T09:00:00.000Z');
  configureScanQueue({ isOnline: () => online, deviceId: () => 'device-a', now: () => clock, read: read as never, readTimeoutMs: 200 });
  onScanJobRead((j, info) => announced.push({ job: j, watched: info.watched }));
});
afterEach(() => { online = false; });

describe('enqueue', () => {
  it('stores the job and its page on the device, without reading, before any network call', async () => {
    const j = await enqueue();
    expect(read).not.toHaveBeenCalled();
    expect(job(j.id)).toMatchObject({ status: 'queued', target: 'lab_slip', patientId: 'pt-test-ada', hospitalId: 'h-test', patientName: 'Ada Testpatient', hospitalNumber: 'TEST 0042', attempts: 0, deviceId: 'device-a', createdBy: 'u-test', confidence: null });
    expect(job(j.id).returnPath).toBe(`/patients/pt-test-ada?tab=results&scanJob=${j.id}`);
    // The page is a patient photo (synced like every photo), linked by reference.
    expect(j.pageRefs).toEqual([{ id: expect.stringMatching(/^pg-/), store: 'patientPhotos' }]);
    expect(h.stores.patientPhotos.get(j.pageRefs[0].id)).toMatchObject({ kind: 'lab_slip', patientId: 'pt-test-ada', consentForPhotography: false });
    // Every network call came after the scan was stored.
    await Promise.resolve();
    expect(h.events.length).toBeGreaterThan(0);
    expect(h.events.every(e => e.endsWith(':stored'))).toBe(true);
  });

  it('a scan with no patient keeps its page on this device only', async () => {
    const j = await enqueue({ target: 'scan_to_text', patient: null, returnPath: '/calculators' });
    expect(j.pageRefs[0].store).toBe('scanPages');
    expect(h.stores.scanPages.get(j.pageRefs[0].id)).toMatchObject({ jobId: j.id });
    expect(h.stores.patientPhotos.size).toBe(0);
  });

  it('refuses a scan with no page', async () => {
    await expect(enqueue({ pages: [] })).rejects.toThrow(/at least one page/);
  });
});

describe('a long, multi-page scan is not cut off (the 12 Dec stuck 7-page slip)', () => {
  // readTimeoutMs is 200 here: one page may take up to 200 ms.
  const slow = (msPerPage: number) => async (_t: string, pages: Array<{ id: string }>, signal: AbortSignal) => {
    for (let i = 0; i < pages.length; i++) {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, msPerPage);
        signal.addEventListener('abort', () => { clearTimeout(t); reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
      });
    }
    return ok;
  };

  it('a lab slip read page by page gets the timeout once per page', async () => {
    read.mockImplementation(slow(120) as never);
    const j = await enqueue({ pages: [page(), page(), page()] }); // 3 × 120 ms > one 200 ms timer
    const after = await runScanJob(j.id);
    expect(after?.status).toBe('ready');
  });

  it('a reader that sends all pages in one call keeps one timeout', async () => {
    read.mockImplementation(slow(120) as never);
    const j = await enqueue({ target: 'mdt_note', documentType: 'mdt_note', pages: [page(), page(), page()] });
    const after = await runScanJob(j.id);
    expect(after?.status).toBe('queued');
    expect(after?.lastError).toMatch(/took too long/);
  });

  it('a long read in progress is not mistaken for an interrupted one', async () => {
    const pages = Array.from({ length: 7 }, page);
    const j = await enqueue({ pages });
    // Another tab sees it 'reading' for 6 minutes: 7 pages may take 7 × 65 s.
    h.stores.scanJobs.set(j.id, { ...job(j.id), status: 'reading', updatedAt: new Date(clock.getTime() - 6 * 60_000).toISOString() });
    read.mockResolvedValue(ok);
    await runScanQueue();
    expect(job(j.id).status).toBe('reading');
    // Past 7 × 65 s + 1 min it is queued again and read.
    h.stores.scanJobs.set(j.id, { ...job(j.id), status: 'reading', updatedAt: new Date(clock.getTime() - 10 * 60_000).toISOString() });
    await runScanQueue();
    expect(job(j.id).status).toBe('ready');
  });
});

describe('reading', () => {
  it('reads nothing while offline', async () => {
    const j = await enqueue();
    online = false;
    expect(await runScanQueue()).toBe(0);
    expect((await runScanJob(j.id))?.status).toBe('queued');
    expect(read).not.toHaveBeenCalled();
    expect(job(j.id).status).toBe('queued');
  });

  it('a deferred (transient) error leaves the job queued with the reason; a later run makes it ready and announces it', async () => {
    const j = await enqueue();
    read.mockRejectedValueOnce(failedToFetch());
    await runScanQueue();
    expect(job(j.id)).toMatchObject({ status: 'queued', attempts: 0 });
    expect(job(j.id).lastError).toMatch(/Failed to fetch/);
    expect(announced).toHaveLength(0);

    read.mockResolvedValueOnce(ok);
    expect(await runScanQueue()).toBe(1);
    expect(job(j.id)).toMatchObject({ status: 'ready', rawText: 'Hb 11.2 g/dL', fields: { text: 'Hb 11.2 g/dL' }, confidence: null, lastError: null });
    expect(announced).toHaveLength(1);
    expect(announced[0]).toMatchObject({ watched: false, job: { id: j.id, status: 'ready' } });
  });

  it('a read that takes too long is aborted and waits, without counting an attempt', async () => {
    const j = await enqueue();
    read.mockImplementationOnce((_t, _p, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' })))));
    await runScanJob(j.id);
    expect(job(j.id)).toMatchObject({ status: 'queued', attempts: 0 });
    expect(job(j.id).lastError).toMatch(/too long/);
  });

  it('HTTP 503 (the service worker\'s "You are offline"), 429 and 408 wait; they never count', async () => {
    const j = await enqueue();
    for (const e of [http(503, 'You are offline. This needs an internet connection.'), http(429, 'busy'), http(408, 'timeout'), http(500, 'boom')]) {
      read.mockRejectedValueOnce(e);
      await runScanJob(j.id);
      expect(job(j.id)).toMatchObject({ status: 'queued', attempts: 0 });
    }
  });

  it('repeated hard failures end in failed; Retry resets the attempts', async () => {
    const j = await enqueue();
    read.mockRejectedValue(http(400, 'The image could not be read'));
    for (let i = 1; i <= MAX_ATTEMPTS; i++) {
      await runScanQueue();
      expect(job(j.id).attempts).toBe(i);
      expect(job(j.id).status).toBe(i < MAX_ATTEMPTS ? 'queued' : 'failed');
    }
    expect(job(j.id).lastError).toMatch(/could not be read/);
    await runScanQueue(); // a failed job is not read again by itself
    expect(read).toHaveBeenCalledTimes(MAX_ATTEMPTS);

    online = false; // the retry would start a background read: keep it in this test
    const after = await retryScanJob(j.id);
    expect(after).toMatchObject({ status: 'queued', attempts: 0, lastError: null });
    expect(read).toHaveBeenCalledTimes(MAX_ATTEMPTS);
  });

  it('two runs at once read the job once', async () => {
    const j = await enqueue();
    let release!: (r: ReadResult) => void;
    read.mockImplementationOnce(() => new Promise(r => { release = r; }));
    const a = runScanQueue();
    const b = runScanQueue();
    const c = runScanJob(j.id);
    await new Promise(r => setTimeout(r, 10));
    release(ok);
    await Promise.all([a, b, c]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(job(j.id).status).toBe('ready');
    expect(announced).toHaveLength(1);
  });

  it('reads the oldest first and only this device\'s jobs', async () => {
    const order: string[] = [];
    read.mockImplementation(async (_t, pages) => { order.push(pages[0].id); return ok; });
    online = false;
    clock = new Date('2026-12-11T09:05:00.000Z');
    const newer = await enqueue();
    clock = new Date('2026-12-11T09:01:00.000Z');
    const older = await enqueue();
    h.stores.scanJobs.set('other', { ...job(older.id), id: 'other', deviceId: 'device-b' });
    online = true;
    await runScanQueue();
    expect(order).toEqual([older.pageRefs[0].id, newer.pageRefs[0].id]);
    expect(job('other').status).toBe('queued');
  });

  it('a job left reading for over 5 minutes (tab closed mid-read) is queued again and read', async () => {
    const j = await enqueue();
    h.stores.scanJobs.set(j.id, { ...job(j.id), status: 'reading', updatedAt: '2026-12-11T08:50:00.000Z' });
    read.mockResolvedValueOnce(ok);
    await runScanQueue();
    expect(job(j.id).status).toBe('ready');
    // A recent 'reading' is left alone.
    const k = await enqueue();
    h.stores.scanJobs.set(k.id, { ...job(k.id), status: 'reading', updatedAt: '2026-12-11T08:58:00.000Z' });
    await runScanQueue();
    expect(job(k.id).status).toBe('reading');
  });

  it('a scanner that watches its job gets no toast; once it stops watching, the toast is due', async () => {
    const j = await enqueue();
    const stop = watchScanJob(j.id);
    read.mockResolvedValueOnce(ok);
    await runScanJob(j.id);
    expect(announced[0]).toMatchObject({ watched: true });
    stop();
    const k = await enqueue();
    read.mockResolvedValueOnce(ok);
    await runScanJob(k.id);
    expect(announced[1]).toMatchObject({ watched: false });
  });

  it('a result that arrives after the job was discarded is dropped', async () => {
    const j = await enqueue();
    let release!: (r: ReadResult) => void;
    read.mockImplementationOnce(() => new Promise(r => { release = r; }));
    const p = runScanJob(j.id);
    await new Promise(r => setTimeout(r, 5));
    await discardScanJob(j.id);
    release(ok);
    await p;
    expect(job(j.id).status).toBe('discarded');
    expect(announced).toHaveLength(0);
  });

  it('a missing page is a hard failure, not a silent success', async () => {
    const j = await enqueue();
    h.stores.patientPhotos.clear();
    await runScanJob(j.id);
    expect(read).not.toHaveBeenCalled();
    expect(job(j.id)).toMatchObject({ status: 'queued', attempts: 1 });
  });

  it('confidence is stored as null when the reader gives none (Number(null) is 0)', async () => {
    const j = await enqueue();
    read.mockResolvedValueOnce({ fields: {}, rawText: '', confidence: null });
    await runScanJob(j.id);
    expect(job(j.id).confidence).toBeNull();
    const k = await enqueue();
    read.mockResolvedValueOnce({ fields: {}, rawText: '', confidence: '' as unknown as number });
    await runScanJob(k.id);
    expect(job(k.id).confidence).toBeNull();
  });
});

describe('confirming', () => {
  it('applied and discarded jobs leave the waiting lists and are never read', async () => {
    online = false;
    const a = await enqueue();
    const b = await enqueue();
    const c = await enqueue();
    h.stores.scanJobs.set(a.id, { ...job(a.id), status: 'ready' });
    await markScanJobApplied(a.id, USER);
    await discardScanJob(b.id);
    expect(job(a.id)).toMatchObject({ status: 'applied', appliedBy: 'u-test', appliedByName: 'Test Clinician' });
    expect(job(a.id).appliedAt).toBeTruthy();
    expect(job(b.id).status).toBe('discarded');
    const open = [...h.stores.scanJobs.values()].filter(isOpen).map(j => j.id);
    expect(open).toEqual([c.id]);
    online = true;
    read.mockResolvedValue(ok);
    await runScanQueue();
    expect(read).toHaveBeenCalledTimes(1); // only c
    expect(job(a.id).status).toBe('applied');
    expect(job(b.id).status).toBe('discarded');
  });

  it('applied and discarded are final on this device too', async () => {
    online = false;
    const a = await enqueue();
    await markScanJobApplied(a.id, USER);
    await discardScanJob(a.id);
    expect(job(a.id).status).toBe('applied');
    await retryScanJob(a.id);
    expect(job(a.id).status).toBe('applied');
  });

  it('"Read now" on a failed job retries it', async () => {
    const j = await enqueue();
    h.stores.scanJobs.set(j.id, { ...job(j.id), status: 'failed', attempts: MAX_ATTEMPTS });
    read.mockResolvedValueOnce(ok);
    await readScanJobNow(j.id);
    await new Promise(r => setTimeout(r, 5));
    expect(job(j.id)).toMatchObject({ status: 'ready', attempts: 0 });
  });

  it('a late copy pulled from the cloud never undoes an apply', async () => {
    online = false;
    const a = await enqueue();
    await markScanJobApplied(a.id, USER);
    const stale = { ...job(a.id), status: 'queued' as const, appliedBy: null, appliedAt: null, updatedAt: '2026-12-11T10:00:00.000Z' };
    expect(mergeScanJob(job(a.id), stale).status).toBe('applied');
  });
});

describe('Stage B scanners on the queue: transfusion chart and document', () => {
  it('a transfusion chart is saved first (pages = the patient\'s document photos, in order), then read, then waits as ready', async () => {
    online = false;
    const pages = [page(), page()];
    const j = await enqueue({ target: 'transfusion_chart', label: 'Transfusion chart, 2 pages', documentType: 'document', photoKind: 'document',
      returnPath: '/blood-transfusion?tab=charts&scanJob=:jobId', pages });
    expect(job(j.id)).toMatchObject({ status: 'queued', target: 'transfusion_chart', returnPath: `/blood-transfusion?tab=charts&scanJob=${j.id}` });
    expect(job(j.id).pageRefs).toEqual(pages.map(p => ({ id: p.id, store: 'patientPhotos' })));
    expect(pages.every(p => h.stores.patientPhotos.get(p.id)?.kind === 'document')).toBe(true);
    expect(read).not.toHaveBeenCalled(); // offline: nothing sent
    online = true;
    read.mockResolvedValueOnce({ fields: { readings: [] }, rawText: '', confidence: null });
    await runScanJob(j.id);
    expect(read.mock.calls[0][0]).toBe('transfusion_chart');
    expect(read.mock.calls[0][1].map(p => p.id)).toEqual(pages.map(p => p.id)); // page order kept
    expect(job(j.id).status).toBe('ready');
  });

  it('a multi-page document keeps its page order on the job', async () => {
    online = false;
    const pages = [page(), page(), page()];
    const j = await enqueue({ target: 'document', label: 'Document, 3 pages', documentType: 'document', photoKind: 'document', returnPath: '/patients/pt-test-ada?tab=documents&scanJob=:jobId', pages });
    expect(job(j.id).pageRefs.map(r => r.id)).toEqual(pages.map(p => p.id));
  });

  it('discarding a scan hides its pages from the patient\'s photos, and keeps them stored', async () => {
    online = false;
    const kept = await enqueue({ target: 'document', documentType: 'document', photoKind: 'document', label: 'Document' });
    const thrown = await enqueue({ target: 'transfusion_chart', documentType: 'document', photoKind: 'document', label: 'Transfusion chart' });
    await discardScanJob(thrown.id);
    expect(job(thrown.id).status).toBe('discarded');
    const photos = [...h.stores.patientPhotos.values()];
    const shown = withoutDiscardedScanPages(photos, [...h.stores.scanJobs.values()]);
    expect(shown.map(p => p.id)).toEqual(kept.pageRefs.map(r => r.id));
    expect(h.stores.patientPhotos.has(thrown.pageRefs[0].id)).toBe(true); // never deleted
    // the discard is mirrored (the cloud row carries it to other devices)
    expect(h.events).toContain('sync:scanJobs:discarded:stored');
  });
});
