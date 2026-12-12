/**
 * Multi-report scanning through the scan queue: a PDF with a text layer is
 * read on the device and never queued; a photograph (or a PDF page with no
 * text layer) is saved as one 'report_text' job per file for this patient and
 * parsed once read; offline it waits with no values invented; a mixed PDF is
 * put back in page order; the identity check runs on text added later.
 * In-memory stand-in for the device database, cloud reader and pdf.js mocked,
 * fictional data only.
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
  return { stores, db, readPdf: vi.fn(), proxyVision: vi.fn() };
});

vi.mock('../../../database', () => ({ db: h.db }));
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn(async () => {}) }));
vi.mock('../../../services/aiProxy', () => ({
  proxyVision: h.proxyVision,
  proxyVisionJsonText: vi.fn(),
  aiFailureReason: (e: unknown) => `reason: ${e instanceof Error ? e.message : String(e)}`,
}));
vi.mock('../../../services/ocrService', () => { throw new Error('on-device OCR must never be loaded by the report scanner'); });
vi.mock('../../photos/photoService', () => ({
  photoRows: (captured: any[], details: any, user: any) => captured.map(c => ({ ...details, id: c.id, dataUrl: c.dataUrl, thumbDataUrl: c.thumbDataUrl, authorId: user.id, createdAt: details.takenAt, updatedAt: details.takenAt })),
  syncPhotos: vi.fn(async () => {}),
}));
// No canvas in the test runner: a page image is kept as given.
vi.mock('../../scan-queue/capture', () => {
  let n = 0;
  return { captureDataUrl: async (src: string) => ({ id: `pg-${++n}`, dataUrl: src, thumbDataUrl: src, width: 100, height: 140, bytes: src.length }) };
});
vi.mock('../services/pdfReader', () => ({ readPdf: h.readPdf }));

import { configureScanQueue, resetScanQueueForTests, runScanQueue } from '../../scan-queue/queue';
import { SCAN_READERS, orderReportPages, readerFor, type ReportTextFields } from '../../scan-queue/readers';
import type { ScanJob } from '../../scan-queue/records';
import {
  addQueuedReports, identityWarnings, scanReports, WAITING_TEXT, type ScanResult,
} from '../services/scanPipeline';
import { emptyPatient, type PatientContext } from '../services/engine/types';

// FileReader is a browser API: enough of it for a photograph to become a data URL.
class TestFileReader {
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsDataURL(file: Blob) {
    void file.arrayBuffer().then(buf => {
      this.result = `data:${file.type || 'image/jpeg'};base64,${Buffer.from(buf).toString('base64')}`;
      this.onload?.();
    });
  }
}
(globalThis as any).FileReader = TestFileReader;

const USER = { id: 'u-test', firstName: 'Test', lastName: 'Clinician', role: 'consultant', hospitalId: 'h-test', email: 't@example.test', isActive: true } as any;
const ADA = { id: 'pt-test-ada', firstName: 'Ada', lastName: 'Testpatient', hospitalNumber: 'TEST0042', hospitalId: 'h-test', registeredHospitalId: 'h-test' };
const PARSER_PATIENT: PatientContext = { ...emptyPatient(), name: 'Ada Testpatient', hospitalNumber: 'TEST0042' } as PatientContext;
const QUEUE = { patient: ADA as any, user: USER, returnPath: '/clinician-assistant?patient=pt-test-ada' };

const LAB_TEXT = 'Haemoglobin 9.2 g/dL\nPotassium 5.9 mmol/L';
const OTHER_PATIENT_TEXT = 'Patient Name: Zed Otherperson\nHospital No: OTHER9999\nSodium 131 mmol/L';
const photo = (name = 'fbc.jpg') => new File([new Uint8Array([1, 2, 3])], name, { type: 'image/jpeg' });
const pdf = (name = 'report.pdf') => new File([new Uint8Array([37, 80, 68, 70])], name, { type: 'application/pdf' });
const canvas = (tag: string) => ({ toDataURL: () => `data:image/jpeg;base64,${tag}` });

let online = true;
const jobs = () => [...h.stores.scanJobs.values()] as ScanJob[];

beforeEach(() => {
  for (const s of Object.values(h.stores)) s.clear();
  h.readPdf.mockReset();
  h.proxyVision.mockReset();
  resetScanQueueForTests();
  online = true;
  // The real readers, through the queue (proxyVision is the mocked network).
  configureScanQueue({
    isOnline: () => online, deviceId: () => 'device-a', now: () => new Date('2026-12-12T09:00:00.000Z'), readTimeoutMs: 500,
    read: ((target: string, pages: any, signal: AbortSignal, job: any) => readerFor(target)(pages, signal, job)) as never,
  });
});

describe('a photographed report', () => {
  it('is queued as text for this patient and parsed when read', async () => {
    h.proxyVision.mockResolvedValueOnce(LAB_TEXT);
    const r = await scanReports([photo()], PARSER_PATIENT, undefined, QUEUE);
    const [job] = jobs();
    expect(jobs()).toHaveLength(1);
    expect(job.target).toBe('report_text');
    expect(job.patientId).toBe(ADA.id);
    expect(job.pageRefs).toHaveLength(1);
    expect(job.status).toBe('ready');
    expect(r.files[0].status).toBe('done');
    // Claude reports no confidence, so none is recorded (no made-up percentage).
    expect(r.files[0].confidence).toBeNull();
    expect(r.documents[0].meanConfidence).toBeNull();
    expect(r.files[0].jobId).toBe(job.id);
    expect(r.jobIds).toEqual([job.id]);
    expect(r.extraction.analytes.map(a => a.key)).toEqual(expect.arrayContaining(['hb', 'k']));
    expect(h.proxyVision).toHaveBeenCalledTimes(1);
  });

  it('offline: saved and waiting, with no text and no values', async () => {
    online = false;
    const r = await scanReports([photo()], PARSER_PATIENT, undefined, QUEUE);
    const [job] = jobs();
    expect(job.status).toBe('queued');
    expect(r.files[0].status).toBe('waiting');
    expect(r.files[0].text).toBeUndefined();
    expect(r.files[0].valueCount).toBe(0);
    expect(r.extraction.analytes).toEqual([]);
    expect(r.documents).toEqual([]);
    expect(r.jobIds).toEqual([]);
    expect(WAITING_TEXT).toBe('Saved — waiting for the network');
    expect(h.proxyVision).not.toHaveBeenCalled();

    // The network returns: read, then offered back and parsed like a fresh scan.
    online = true;
    h.proxyVision.mockResolvedValueOnce(LAB_TEXT);
    await runScanQueue();
    const ready = jobs()[0];
    expect(ready.status).toBe('ready');
    const added = addQueuedReports(r, [ready], PARSER_PATIENT);
    expect(added.files).toHaveLength(1); // the waiting row is replaced, not duplicated
    expect(added.files[0].status).toBe('done');
    expect(added.extraction.analytes.map(a => a.key)).toEqual(expect.arrayContaining(['hb', 'k']));
    expect(added.jobIds).toEqual([ready.id]);
    expect(addQueuedReports(added, [ready], PARSER_PATIENT).extraction.analytes).toHaveLength(added.extraction.analytes.length); // not twice
  });

  it('a timeout leaves it waiting too (never an on-device read)', async () => {
    h.proxyVision.mockRejectedValueOnce(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
    const r = await scanReports([photo()], PARSER_PATIENT, undefined, QUEUE);
    expect(r.files[0].status).toBe('waiting');
    expect(r.extraction.analytes).toEqual([]);
    expect(jobs()[0].status).toBe('queued');
  });

  it('with no one signed in it is not read on the device either', async () => {
    const r = await scanReports([photo()], PARSER_PATIENT, undefined, null);
    expect(r.files[0].status).toBe('failed');
    expect(jobs()).toEqual([]);
    expect(h.proxyVision).not.toHaveBeenCalled();
  });
});

describe('PDFs', () => {
  it('every page with a text layer: read on the device, nothing queued or sent', async () => {
    h.readPdf.mockResolvedValueOnce({ pages: [{ pageNumber: 1, text: LAB_TEXT }, { pageNumber: 2, text: 'Sodium 131 mmol/L' }], hasTextLayer: true });
    const r = await scanReports([pdf()], PARSER_PATIENT, undefined, QUEUE);
    expect(jobs()).toEqual([]);
    expect(h.proxyVision).not.toHaveBeenCalled();
    expect(r.files[0].readMethod).toBe('text-layer');
    expect(r.files[0].confidence).toBe(1);
    expect(r.files[0].status).toBe('done');
    expect(r.extraction.analytes.map(a => a.key)).toEqual(expect.arrayContaining(['hb', 'k', 'na']));
  });

  it('a mixed PDF: only the image pages are queued, and the text comes back in page order', async () => {
    h.readPdf.mockResolvedValueOnce({
      pages: [
        { pageNumber: 1, text: 'PAGE ONE text layer\nHaemoglobin 9.2 g/dL' },
        { pageNumber: 2, text: '', canvas: canvas('P2') },
        { pageNumber: 3, text: 'PAGE THREE text layer\nSodium 131 mmol/L' },
        { pageNumber: 4, text: '', canvas: canvas('P4') },
      ],
      hasTextLayer: true,
    });
    h.proxyVision.mockImplementation(async (dataUrl: string) => (dataUrl.endsWith('P2') ? 'PAGE TWO read\nPotassium 5.9 mmol/L' : 'PAGE FOUR read'));
    const r = await scanReports([pdf('mixed.pdf')], PARSER_PATIENT, undefined, QUEUE);
    const [job] = jobs();
    expect(job.pageRefs).toHaveLength(2); // pages 2 and 4 only
    const f = job.fields as ReportTextFields;
    expect(f.pages.map(p => p.source)).toEqual(['text-layer', 'image', 'text-layer', 'image']);
    expect(f.text.indexOf('PAGE ONE')).toBeLessThan(f.text.indexOf('PAGE TWO'));
    expect(f.text.indexOf('PAGE TWO')).toBeLessThan(f.text.indexOf('PAGE THREE'));
    expect(f.text.indexOf('PAGE THREE')).toBeLessThan(f.text.indexOf('PAGE FOUR'));
    expect(r.files[0].readMethod).toBe('mixed');
    expect(r.extraction.analytes.map(a => a.key)).toEqual(expect.arrayContaining(['hb', 'k', 'na']));
  });

  it('the plan travels with the job, so a mixed PDF read later keeps its order too', async () => {
    online = false;
    h.readPdf.mockResolvedValueOnce({ pages: [{ pageNumber: 1, text: 'FIRST text layer page' }, { pageNumber: 2, text: '', canvas: canvas('X') }], hasTextLayer: true });
    await scanReports([pdf()], PARSER_PATIENT, undefined, QUEUE);
    expect((jobs()[0].fields as any).pages).toEqual([{ text: 'FIRST text layer page' }, { text: null }]);
    online = true;
    h.proxyVision.mockResolvedValueOnce('SECOND read later');
    await runScanQueue();
    expect((jobs()[0].fields as ReportTextFields).text).toBe('FIRST text layer page\n\nSECOND read later');
  });
});

describe('page order, the pure rule', () => {
  it('fills null pages from the reads in turn; extra reads are kept after; a missing read is marked', () => {
    const plan = { fileName: 'a.pdf', pages: [{ text: 'one' }, { text: null }, { text: 'three' }, { text: null }] };
    expect(orderReportPages(plan, [{ text: 'two' }, { text: 'four' }]).text).toBe('one\n\ntwo\n\nthree\n\nfour');
    expect(orderReportPages(plan, [{ text: 'two' }]).pages[3]).toEqual({ source: 'image', text: '', error: 'This page was not read' });
    expect(orderReportPages(null, [{ text: 'a' }, { text: 'b' }]).text).toBe('a\n\nb');
  });

  it('one unreadable image page keeps its place; all unreadable throws', async () => {
    h.proxyVision.mockRejectedValueOnce(Object.assign(new Error('HTTP 400'), { status: 400 })).mockResolvedValueOnce('fine');
    const r = await SCAN_READERS.report_text([{ id: 'a', dataUrl: 'd' }, { id: 'b', dataUrl: 'e' }], new AbortController().signal,
      { id: 'j', returnPath: '/', fields: { fileName: 'x', pages: [{ text: null }, { text: null }] } });
    const f = r.fields as ReportTextFields;
    expect(f.pages[0].error).toMatch(/reason/);
    expect(f.pages[1].text).toBe('fine');
    h.proxyVision.mockRejectedValueOnce(Object.assign(new Error('HTTP 400'), { status: 400 }));
    await expect(SCAN_READERS.report_text([{ id: 'a', dataUrl: 'd' }], new AbortController().signal)).rejects.toThrow(/400/);
  });
});

describe('the identity check', () => {
  it('runs again on a report added later, alongside the ones already read', async () => {
    h.proxyVision.mockResolvedValueOnce(LAB_TEXT);
    const first: ScanResult = await scanReports([photo()], PARSER_PATIENT, undefined, QUEUE);
    expect(identityWarnings(first, PARSER_PATIENT)).toEqual([]);

    online = false;
    await scanReports([photo('other.jpg')], PARSER_PATIENT, undefined, QUEUE);
    online = true;
    h.proxyVision.mockResolvedValueOnce(OTHER_PATIENT_TEXT);
    await runScanQueue();
    const later = jobs().find(j => j.status === 'ready' && !first.jobIds.includes(j.id))!;
    const added = addQueuedReports(first, [later], PARSER_PATIENT);
    const warnings = identityWarnings(added, PARSER_PATIENT);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/OTHER9999/);
  });
});
