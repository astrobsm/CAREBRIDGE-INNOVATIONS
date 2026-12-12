/**
 * Stage C: a wound-monitor photo on the scan queue. The photo and its job are
 * saved on the device before any network call; Claude's reading (the
 * monitor's prompt, unchanged) waits for the network on a transient failure,
 * with no on-device stand-in; the job's return path carries the wound context;
 * an applied or discarded wound scan leaves the patient's photos. In-memory
 * stand-in for the device database (as Stage A); the proxy mocked; fictional
 * patients and staff.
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
  const proxyVisionJson = vi.fn();
  return { stores, db, events, proxyVisionJson };
});

vi.mock('../../../database', () => ({ db: h.db }));
vi.mock('../../../services/cloudSyncService', () => ({
  syncRecord: vi.fn(async (table: string, row: any) => { h.events.push(`sync:${table}:${h.stores.scanJobs.has(row.id) || h.stores.patientPhotos.has(row.id) ? 'stored' : 'NOT-STORED'}`); }),
}));
vi.mock('../../../services/aiProxy', () => ({
  proxyVisionJson: (...a: unknown[]) => { h.events.push(`ai:${h.stores.patientPhotos.size ? 'photo-stored' : 'NO-PHOTO'}`); return h.proxyVisionJson(...a); },
  aiFailureReason: (e: unknown) => `reason: ${e instanceof Error ? e.message : String(e)}`,
}));
vi.mock('../../photos/photoService', () => ({
  // The real consent rule (CONSENT_KINDS): a wound photo needs consent recorded, with no override.
  photoRows: (captured: any[], details: any, user: any, ...rest: unknown[]) => captured.map(c => {
    if (rest.length) throw new Error('photoRows takes no override');
    if (['clinical', 'wound'].includes(details.kind) && !details.consentForPhotography) throw new Error('Record consent for clinical photography first');
    return { ...details, id: c.id, dataUrl: c.dataUrl, thumbDataUrl: c.thumbDataUrl, authorId: user.id, createdAt: details.takenAt, updatedAt: details.takenAt };
  }),
  syncPhotos: vi.fn(async (rows: any[]) => { for (const r of rows) h.events.push(`syncPhoto:${h.stores.patientPhotos.has(r.id) ? 'stored' : 'NOT-STORED'}`); }),
}));

import {
  configureScanQueue, discardScanJob, enqueueScan, markScanJobApplied, onScanJobRead, resetScanQueueForTests,
  runScanJob, runScanQueue, setScanJobReturnPath,
} from '../queue';
import { SCAN_READERS } from '../readers';
import type { ScanJob } from '../records';
import { discardedPageIds } from '../hiddenPages';
import { parseWoundScanPath, withWoundScanContext, woundScanReturnPath } from '../../wounds/services/woundPhotoScan';

const USER = { id: 'u-test', firstName: 'Test', lastName: 'Clinician', role: 'consultant', hospitalId: 'h-test', email: 't@example.test', isActive: true } as any;
const PATIENT = { id: 'pt-test-ada', firstName: 'Ada', lastName: 'Testpatient', hospitalNumber: 'TEST 0042', hospitalId: 'h-test', registeredHospitalId: 'h-test' };
const READING = { healing_stage: 'proliferative', wound_bed: { granulation_pct: 70, slough_pct: 30 }, exudate: 'scant', confidence: 0.6 };
let n = 0;
const page = () => ({ id: `wp-${++n}`, dataUrl: 'data:image/jpeg;base64,AAAA', thumbDataUrl: 'data:image/jpeg;base64,AA', width: 1600, height: 1200, bytes: 3 });
const job = (id: string) => h.stores.scanJobs.get(id) as ScanJob;
const enqueueWound = (o: Partial<Parameters<typeof enqueueScan>[0]> = {}) => enqueueScan({
  target: 'wound_photo', label: 'Wound photo: left heel', documentType: 'wound_photo', patient: PATIENT,
  returnPath: woundScanReturnPath({ woundId: 'w-test-1' }), pages: [page()], user: USER, photoKind: 'wound', consentForPhotography: true, ...o,
});
const abortError = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });

let online = true;
const announced: Array<{ job: ScanJob; watched: boolean }> = [];

beforeEach(() => {
  for (const s of Object.values(h.stores)) s.clear();
  h.events.length = 0;
  h.proxyVisionJson.mockReset();
  announced.length = 0;
  resetScanQueueForTests();
  online = true;
  // The real reader (SCAN_READERS.wound_photo) with the proxy mocked.
  configureScanQueue({ isOnline: () => online, deviceId: () => 'device-a', now: () => new Date('2026-12-11T09:00:00.000Z'), readTimeoutMs: 200 });
  onScanJobRead((j, info) => announced.push({ job: j, watched: info.watched }));
});
afterEach(() => { online = false; });

describe('saving a wound photo', () => {
  it('stores the photo (a wound patient photo) and a queued job before any network call', async () => {
    const j = await enqueueWound();
    expect(h.proxyVisionJson).not.toHaveBeenCalled();
    expect(job(j.id)).toMatchObject({ status: 'queued', target: 'wound_photo', patientId: 'pt-test-ada' });
    expect(parseWoundScanPath(job(j.id).returnPath)).toMatchObject({ woundId: 'w-test-1', jobId: j.id });
    // Kind 'wound', with the consent the monitor confirmed (so it is remembered through patient_photos).
    expect(h.stores.patientPhotos.get(j.pageRefs[0].id)).toMatchObject({ kind: 'wound', consentForPhotography: true, patientId: 'pt-test-ada' });
    await Promise.resolve();
    expect(h.events.every(e => e.endsWith(':stored'))).toBe(true);
  });

  it('a wound photo without consent is refused and nothing is stored (the usual rule, no special case)', async () => {
    await expect(enqueueWound({ consentForPhotography: undefined })).rejects.toThrow(/consent/);
    await expect(enqueueWound({ consentForPhotography: false })).rejects.toThrow(/consent/);
    expect(h.stores.patientPhotos.size).toBe(0);
    expect(h.stores.scanJobs.size).toBe(0);
    expect(h.events).toEqual([]);
    // A document page still needs none, and its consent is not invented.
    const d = await enqueueWound({ target: 'scan_to_text', photoKind: 'document', consentForPhotography: undefined });
    expect(h.stores.patientPhotos.get(d.pageRefs[0].id)).toMatchObject({ kind: 'document', consentForPhotography: false });
  });
});

describe('reading it', () => {
  it('a timeout leaves it saved and queued (no on-device stand-in), then reads and announces it when the network allows', async () => {
    const j = await enqueueWound();
    h.proxyVisionJson.mockImplementationOnce(() => Promise.reject(abortError()));
    const deferred = await runScanJob(j.id);
    expect(deferred).toMatchObject({ status: 'queued', attempts: 0, fields: null });
    expect(deferred?.lastError).toMatch(/took too long/);
    expect(announced).toHaveLength(0);

    h.proxyVisionJson.mockResolvedValueOnce(READING);
    expect(await runScanQueue()).toBe(1);
    expect(job(j.id)).toMatchObject({ status: 'ready', confidence: 0.6, fields: { healing_stage: 'proliferative' } });
    expect(job(j.id).rawText).toMatch(/Healing stage: proliferative/);
    expect(announced).toEqual([{ job: expect.objectContaining({ id: j.id }), watched: false }]);
    // The AI call came after the photo was stored.
    expect(h.events.filter(e => e.startsWith('ai:'))).toEqual(['ai:photo-stored', 'ai:photo-stored']);
  });

  it('nothing is read offline', async () => {
    const j = await enqueueWound();
    online = false;
    expect(await runScanQueue()).toBe(0);
    expect(h.proxyVisionJson).not.toHaveBeenCalled();
    expect(job(j.id).status).toBe('queued');
  });

  it('a reply that is not an assessment is a counted failure, not an empty reading', async () => {
    const j = await enqueueWound();
    h.proxyVisionJson.mockResolvedValueOnce('not json object');
    const after = await runScanJob(j.id);
    expect(after).toMatchObject({ status: 'queued', attempts: 1 });
    expect(after?.lastError).toMatch(/wound assessment/);
  });
});

describe('the wound reader', () => {
  const signal = new AbortController().signal;
  const pages = [{ id: 'p1', dataUrl: 'data:image/jpeg;base64,AA' }];

  it('sends the monitor prompt unchanged, with the calibration the job carries', async () => {
    h.proxyVisionJson.mockResolvedValue(READING);
    const returnPath = withWoundScanContext(woundScanReturnPath({ woundId: 'w', jobId: 'j' }), { calibration: 'green_marker' });
    await SCAN_READERS.wound_photo(pages, signal, { id: 'j', returnPath });
    const [img, system, userText, opts] = h.proxyVisionJson.mock.calls[0];
    expect(img).toBe('data:image/jpeg;base64,AA');
    expect(system).toMatch(/^You are an expert wound assessment AI for a plastic surgery department\./);
    expect(system).toMatch(/\n\nCALIBRATION INFO: A green_marker is visible in the image\. Use it as reference \(calibrated on-device\)\.$/);
    expect(userText).toBe('Analyze this wound image and provide the structured assessment.');
    expect(opts).toEqual({ signal });
  });

  it('without a reliable calibration the prompt has no calibration line', async () => {
    h.proxyVisionJson.mockResolvedValue(READING);
    await SCAN_READERS.wound_photo(pages, signal, { id: 'j', returnPath: woundScanReturnPath({ woundId: 'w', jobId: 'j' }) });
    expect(h.proxyVisionJson.mock.calls[0][1]).not.toMatch(/CALIBRATION INFO/);
  });

  it('a transient failure is thrown as is (the job waits)', async () => {
    h.proxyVisionJson.mockRejectedValue(Object.assign(new Error('Vision analysis failed (503)'), { status: 503 }));
    await expect(SCAN_READERS.wound_photo(pages, signal)).rejects.toMatchObject({ status: 503 });
  });

  it('a missing confidence is null, never 0', async () => {
    h.proxyVisionJson.mockResolvedValue({ healing_stage: 'inflammatory' });
    const r = await SCAN_READERS.wound_photo(pages, signal);
    expect(r.confidence).toBeNull();
  });
});

describe('linking and closing', () => {
  it('the assessment saved before the reading is linked in the return path; not once final', async () => {
    const j = await enqueueWound();
    const linked = withWoundScanContext(job(j.id).returnPath, { assessmentId: 'a-test-1' });
    await setScanJobReturnPath(j.id, linked);
    expect(parseWoundScanPath(job(j.id).returnPath)).toMatchObject({ assessmentId: 'a-test-1', jobId: j.id, woundId: 'w-test-1' });
    await markScanJobApplied(j.id, USER);
    await setScanJobReturnPath(j.id, '/elsewhere');
    expect(job(j.id).returnPath).toBe(linked);
    expect(job(j.id).status).toBe('applied');
  });

  it('an applied or discarded wound scan leaves the patient photos; other applied scans stay', async () => {
    const applied = await enqueueWound();
    const discarded = await enqueueWound();
    const waiting = await enqueueWound();
    const lab = await enqueueWound({ target: 'lab_slip', photoKind: 'lab_slip' });
    await markScanJobApplied(applied.id, USER);
    await discardScanJob(discarded.id);
    await markScanJobApplied(lab.id, USER);
    const hidden = discardedPageIds([...h.stores.scanJobs.values()]);
    expect(hidden.has(applied.pageRefs[0].id)).toBe(true);
    expect(hidden.has(discarded.pageRefs[0].id)).toBe(true);
    expect(hidden.has(waiting.pageRefs[0].id)).toBe(false);
    expect(hidden.has(lab.pageRefs[0].id)).toBe(false);
    // Hidden, never deleted.
    expect(h.stores.patientPhotos.has(applied.pageRefs[0].id)).toBe(true);
  });
});
