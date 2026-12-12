/**
 * Scan buttons on text fields: every field has its own target, a scan read
 * later is offered back only to that field for that patient, and a scan with
 * no patient is kept and read but only in the tray. In-memory stand-in for
 * the device database (as queue.test.ts), cloud reader mocked, fictional data.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const stores: Record<string, Map<string, any>> = { scanJobs: new Map(), scanPages: new Map(), patientPhotos: new Map(), patients: new Map() };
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
    scanJobs: table('scanJobs'), scanPages: table('scanPages'), patientPhotos: table('patientPhotos'), patients: table('patients'),
    transaction: async (...args: any[]) => (args[args.length - 1] as () => Promise<unknown>)(),
  };
  return { stores, db };
});

vi.mock('../../../database', () => ({ db: h.db }));
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn(async () => {}) }));
vi.mock('../../../services/aiProxy', () => ({ aiFailureReason: (e: unknown) => `reason: ${e instanceof Error ? e.message : String(e)}` }));
vi.mock('../../photos/photoService', () => ({
  photoRows: (captured: any[], details: any, user: any) => captured.map(c => ({ ...details, id: c.id, dataUrl: c.dataUrl, thumbDataUrl: c.thumbDataUrl, authorId: user.id, createdAt: details.takenAt, updatedAt: details.takenAt })),
  syncPhotos: vi.fn(async () => {}),
}));
// No canvas in the test runner: a page image is kept as given.
vi.mock('../capture', () => ({ captureDataUrl: async (src: string) => ({ id: `cap-${src.length}-${Math.random()}`, dataUrl: src, thumbDataUrl: src, width: 1, height: 1, bytes: 1 }) }));

import { configureScanQueue, resetScanQueueForTests, runScanQueue } from '../queue';
import { appendScanText, fieldJobs, isOpen, isTextTarget, targetLabel, textFieldTarget, textOfJob, type ScanJob } from '../records';
import { applyTextJob, notOfferedBackText, patientIdOf, resolveScanPatient, savedForLaterText, scanImageAsText, scanTextNow, settleReadNow } from '../textScan';
import type { ReadResult } from '../readers';

const USER = { id: 'u-test', firstName: 'Test', lastName: 'Clinician', role: 'consultant', hospitalId: 'h-test', email: 't@example.test', isActive: true } as any;
const ADA = { id: 'pt-test-ada', firstName: 'Ada', lastName: 'Testpatient', hospitalNumber: 'TEST 0042', hospitalId: 'h-test', registeredHospitalId: 'h-test' };
const BEN = { id: 'pt-test-ben', firstName: 'Ben', lastName: 'Testpatient', hospitalNumber: 'TEST 0043', hospitalId: 'h-test', registeredHospitalId: 'h-test' };
let n = 0;
const page = () => ({ id: `pg-${++n}`, dataUrl: 'data:image/jpeg;base64,AAAA', thumbDataUrl: 'data:image/jpeg;base64,AA', width: 100, height: 140, bytes: 3 });
const textRead = (text: string): ReadResult => ({ fields: { text }, rawText: text, confidence: null });
const timeout = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });

let online = true;
const read = vi.fn<[string, Array<{ id: string; dataUrl: string }>, AbortSignal], Promise<ReadResult>>();
const stored = (id: string) => h.stores.scanJobs.get(id) as ScanJob;
const allJobs = () => [...h.stores.scanJobs.values()] as ScanJob[];

const DISCHARGE_NOTES = textFieldTarget('discharge', 'warningSignsToWatch')!;
const DISCHARGE_DIET = textFieldTarget('discharge', 'dietaryInstructions')!;
const REFERRAL_NOTES = textFieldTarget('referral', 'additionalNotes')!;
const WARD_NOTES = textFieldTarget('ward-round-review', 'notes')!;
const FOLLOW_UP_NOTES = textFieldTarget('follow-up', 'notes')!;

beforeEach(() => {
  for (const s of Object.values(h.stores)) s.clear();
  read.mockReset();
  resetScanQueueForTests();
  online = true;
  configureScanQueue({ isOnline: () => online, deviceId: () => 'device-a', now: () => new Date('2026-12-12T09:00:00.000Z'), read: read as never, readTimeoutMs: 200 });
});

describe('a field\'s own target', () => {
  it('is text:<form>:<field>, made safe, and needs both parts', () => {
    expect(textFieldTarget('discharge', 'warningSignsToWatch')).toBe('text:discharge:warningsignstowatch');
    expect(textFieldTarget('Post-op note', 'specimens.0.site')).toBe('text:post-op-note:specimens.0.site');
    expect(textFieldTarget('a:b', 'c d')).toBe('text:a-b:c-d'); // a colon never splits the target
    expect(textFieldTarget('discharge', '')).toBeNull();
    expect(textFieldTarget(undefined, 'notes')).toBeNull();
    expect(isTextTarget(DISCHARGE_NOTES)).toBe(true);
    expect(isTextTarget('scan_to_text')).toBe(true);
    expect(isTextTarget('lab_slip')).toBe(false);
    expect(targetLabel(DISCHARGE_NOTES)).toBe('Scanned text');
    expect(targetLabel('lab_slip')).toBe('Lab slip');
  });

  it('two fields of one form, and one field name in two forms, are different targets', () => {
    expect(new Set([DISCHARGE_NOTES, DISCHARGE_DIET, REFERRAL_NOTES, WARD_NOTES, FOLLOW_UP_NOTES]).size).toBe(5);
    expect(textFieldTarget('referral', 'notes')).not.toBe(textFieldTarget('follow-up', 'notes'));
  });
});

describe('offering a scan back: that field, that patient, nothing else', () => {
  it('does not leak between fields of one form, between forms, or between patients', async () => {
    online = false; // every scan waits
    const a = await scanTextNow({ target: DISCHARGE_NOTES, patient: ADA, user: USER, page: page(), returnPath: '/patients/pt-test-ada' });
    const b = await scanTextNow({ target: WARD_NOTES, patient: ADA, user: USER, page: page(), returnPath: '/patients/pt-test-ada/ward-round' });
    const c = await scanTextNow({ target: DISCHARGE_NOTES, patient: BEN, user: USER, page: page(), returnPath: '/patients/pt-test-ben' });
    const jobs = allJobs();
    expect(fieldJobs(jobs, DISCHARGE_NOTES, ADA.id).map(j => j.id)).toEqual([a.job.id]);
    expect(fieldJobs(jobs, DISCHARGE_DIET, ADA.id)).toEqual([]); // the neighbouring field
    expect(fieldJobs(jobs, REFERRAL_NOTES, ADA.id)).toEqual([]); // another form
    expect(fieldJobs(jobs, FOLLOW_UP_NOTES, ADA.id)).toEqual([]);
    expect(fieldJobs(jobs, WARD_NOTES, ADA.id).map(j => j.id)).toEqual([b.job.id]);
    expect(fieldJobs(jobs, DISCHARGE_NOTES, BEN.id).map(j => j.id)).toEqual([c.job.id]); // the other patient
    // The generic target is never offered to a field.
    expect(fieldJobs([{ ...stored(a.job.id), target: 'scan_to_text' }], 'scan_to_text', ADA.id)).toEqual([]);
  });

  it('a final scan (applied or discarded) is not offered again', async () => {
    online = false;
    const a = await scanTextNow({ target: DISCHARGE_NOTES, patient: ADA, user: USER, page: page(), returnPath: '/x' });
    const applied = { ...stored(a.job.id), status: 'applied' as const };
    const discarded = { ...stored(a.job.id), status: 'discarded' as const };
    expect(fieldJobs([applied, discarded], DISCHARGE_NOTES, ADA.id)).toEqual([]);
  });
});

describe('scanning into a field', () => {
  it('read now: the text comes back at once, and the scan is applied once it is in the field', async () => {
    read.mockResolvedValueOnce(textRead('Return if the wound discharges'));
    const out = await scanTextNow({ target: DISCHARGE_NOTES, patient: ADA, user: USER, page: page(), returnPath: '/patients/pt-test-ada' });
    expect(out.text).toBe('Return if the wound discharges');
    expect(out.deferred).toBeNull();
    expect(read).toHaveBeenCalledWith(DISCHARGE_NOTES, expect.any(Array), expect.anything(), expect.anything());
    expect(stored(out.job.id)).toMatchObject({ status: 'ready', target: DISCHARGE_NOTES, patientId: ADA.id });
    await settleReadNow(out, USER);
    expect(stored(out.job.id)).toMatchObject({ status: 'applied', appliedBy: USER.id });
    expect(fieldJobs(allJobs(), DISCHARGE_NOTES, ADA.id)).toEqual([]); // no banner afterwards
  });

  it('Claude found no text: nothing is added, the scan is discarded, not left waiting', async () => {
    read.mockResolvedValueOnce(textRead('   '));
    const out = await scanTextNow({ target: DISCHARGE_NOTES, patient: ADA, user: USER, page: page(), returnPath: '/x' });
    expect(out.text).toBe('');
    await settleReadNow(out, USER);
    expect(stored(out.job.id).status).toBe('discarded');
  });

  it('timeout: saved and waiting, offered back later to that field; Review adds it and applies it', async () => {
    read.mockRejectedValueOnce(timeout());
    const out = await scanTextNow({ target: DISCHARGE_NOTES, patient: ADA, user: USER, page: page(), returnPath: '/patients/pt-test-ada' });
    expect(out.text).toBeNull();
    expect(out.deferred).toMatchObject({ failed: false });
    expect(out.offeredBack).toBe(true);
    expect(stored(out.job.id).status).toBe('queued');
    expect(h.stores.patientPhotos.has(out.job.pageRefs[0].id)).toBe(true); // a patient's page is their document photo

    read.mockResolvedValueOnce(textRead('Keep the dressing dry'));
    await runScanQueue(); // the background reader, later
    const ready = fieldJobs(allJobs(), DISCHARGE_NOTES, ADA.id);
    expect(ready.map(j => j.status)).toEqual(['ready']);
    expect(fieldJobs(allJobs(), DISCHARGE_DIET, ADA.id)).toEqual([]);

    let field = 'Diet as tolerated';
    expect(await applyTextJob(ready[0], USER, t => { field = appendScanText(field, t); })).toBe(true);
    expect(field).toBe('Diet as tolerated\nKeep the dressing dry');
    expect(stored(out.job.id).status).toBe('applied');
    // A second Review of the same scan adds nothing.
    expect(await applyTextJob(ready[0], USER, () => { field += 'again'; })).toBe(false);
    expect(field).toBe('Diet as tolerated\nKeep the dressing dry');
  });

  it('no patient: kept on the device and read, in the tray only, never offered to the field', async () => {
    read.mockRejectedValueOnce(timeout());
    const out = await scanTextNow({ target: textFieldTarget('new-patient', 'address')!, patient: null, user: USER, page: page(), returnPath: '/patients/new' });
    expect(out.offeredBack).toBe(false);
    const j = stored(out.job.id);
    expect(j.patientId).toBeNull();
    expect(j.pageRefs[0].store).toBe('scanPages'); // this device only, never synced
    expect(h.stores.scanPages.has(j.pageRefs[0].id)).toBe(true);
    expect(isOpen(j) && j.deviceId === 'device-a').toBe(true); // what the header tray lists
    read.mockResolvedValueOnce(textRead('12 Fictional Close'));
    await runScanQueue();
    expect(stored(out.job.id).status).toBe('ready'); // still read
    expect(textOfJob(stored(out.job.id))).toBe('12 Fictional Close');
    expect(fieldJobs(allJobs(), textFieldTarget('new-patient', 'address'), null)).toEqual([]);
    expect(notOfferedBackText(false)).toMatch(/No patient is selected/);
    expect(notOfferedBackText(false)).toMatch(/scan icon in the header/);
  });

  it('a field with no form scope keeps the generic target: read, but offered to no field', async () => {
    read.mockRejectedValueOnce(timeout());
    const out = await scanTextNow({ target: 'scan_to_text', patient: ADA, user: USER, page: page(), returnPath: '/x' });
    expect(out.offeredBack).toBe(false);
    expect(notOfferedBackText(true)).toMatch(/not linked to a form/);
  });
});

describe('helpers', () => {
  it('appendScanText adds on a new line and never replaces', () => {
    expect(appendScanText('', 'New')).toBe('New');
    expect(appendScanText(undefined, '  New  ')).toBe('New');
    expect(appendScanText('Old\n', 'New')).toBe('Old\nNew');
    expect(appendScanText('Old', '   ')).toBe('Old');
    // A one-line input, and a comma list: the scanned lines are joined the same way.
    expect(appendScanText('Ada', 'Testpatient', ' ')).toBe('Ada Testpatient');
    expect(appendScanText('', 'Walks\n with help ', ' ')).toBe('Walks with help');
    expect(appendScanText('Penicillin', 'Latex\nSulfa', ', ')).toBe('Penicillin, Latex, Sulfa');
  });
  it('textOfJob reads fields.text, else the raw text', () => {
    expect(textOfJob({ fields: { text: ' A ' }, rawText: 'B' })).toBe('A');
    expect(textOfJob({ fields: null, rawText: 'B' })).toBe('B');
    expect(textOfJob({ fields: null, rawText: null })).toBe('');
  });
  it('the patient: a record, an id (looked up on the device) or none', async () => {
    h.stores.patients.set(BEN.id, BEN);
    expect(patientIdOf(ADA)).toBe(ADA.id);
    expect(patientIdOf('pt-x')).toBe('pt-x');
    expect(patientIdOf(null)).toBeNull();
    expect(patientIdOf('')).toBeNull();
    expect(await resolveScanPatient(ADA)).toBe(ADA);
    expect(await resolveScanPatient(BEN.id)).toMatchObject({ firstName: 'Ben' });
    expect(await resolveScanPatient({ id: BEN.id })).toMatchObject({ hospitalNumber: 'TEST 0043' });
    expect(await resolveScanPatient('pt-missing')).toBeNull();
    expect(await resolveScanPatient(null)).toBeNull();
  });
});

describe('a page reader\'s "scan a document" button', () => {
  const SCRIBE = textFieldTarget('encounter', 'scribe')!;
  it('saves the page under the patient (given by id) and offers it back to that button when read later', async () => {
    h.stores.patients.set(ADA.id, ADA);
    online = false;
    const out = await scanImageAsText({ image: 'data:image/jpeg;base64,QUJD', target: SCRIBE, patient: ADA.id, user: USER, returnPath: '/patients/pt-test-ada/encounter' });
    expect(out.text).toBeNull();
    expect(out.offeredBack).toBe(true);
    expect(stored(out.job.id)).toMatchObject({ target: SCRIBE, patientId: ADA.id, status: 'queued' });
    expect(savedForLaterText(out)).toMatch(/offered back here/);
    online = true;
    read.mockResolvedValueOnce(textRead('Presenting complaint: fictional test text'));
    await runScanQueue();
    expect(fieldJobs(allJobs(), SCRIBE, ADA.id).map(j => j.status)).toEqual(['ready']);
  });
  it('with no patient it is kept for the tray only, and says so', async () => {
    online = false;
    const out = await scanImageAsText({ image: 'data:image/jpeg;base64,QUJD', target: SCRIBE, patient: null, user: USER, returnPath: '/x' });
    expect(out.offeredBack).toBe(false);
    expect(stored(out.job.id).pageRefs[0].store).toBe('scanPages');
    expect(savedForLaterText(out)).toMatch(/No patient is selected/);
  });
  it('refuses a PDF (these buttons read photographs)', async () => {
    const pdf = new Blob([new Uint8Array([1])], { type: 'application/pdf' });
    await expect(scanImageAsText({ image: pdf, target: SCRIBE, patient: null, user: USER, returnPath: '/x' })).rejects.toThrow(/not a PDF/);
    expect(allJobs()).toEqual([]);
  });
});
