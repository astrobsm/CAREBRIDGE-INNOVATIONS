/**
 * The readers behind the queued scanners: a transient failure is thrown (the
 * job waits), never replaced by an on-device read; a lab slip page that
 * cannot be read is noted while the others are kept. Readers mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ scanLabSlip: vi.fn(), scanMdtNote: vi.fn(), proxyVision: vi.fn() }));
vi.mock('../../results/resultsService', () => ({ scanLabSlip: m.scanLabSlip }));
vi.mock('../../mdt/service', () => ({ scanMdtNote: m.scanMdtNote }));
vi.mock('../../../services/aiProxy', () => ({
  proxyVision: m.proxyVision,
  aiFailureReason: (e: unknown) => `reason: ${e instanceof Error ? e.message : String(e)}`,
}));
vi.mock('../../../services/ocrService', () => { throw new Error('on-device OCR must never be loaded by the queue readers'); });

import { SCAN_READERS, type LabSlipFields } from '../readers';

const pages = [{ id: 'p1', dataUrl: 'data:image/jpeg;base64,AA' }, { id: 'p2', dataUrl: 'data:image/jpeg;base64,BB' }];
const signal = new AbortController().signal;
const scan = (name: string) => ({ testName: 'Electrolytes', rows: [{ id: 'r', name, value: '4.1', unit: 'mmol/L', readable: true }], unreadable: [] });
const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

beforeEach(() => { m.scanLabSlip.mockReset(); m.scanMdtNote.mockReset(); m.proxyVision.mockReset(); });

describe('lab slip reader', () => {
  it('reads every page, passing the abort signal', async () => {
    m.scanLabSlip.mockResolvedValueOnce(scan('Potassium')).mockResolvedValueOnce(scan('Sodium'));
    const r = await SCAN_READERS.lab_slip(pages, signal);
    expect(m.scanLabSlip).toHaveBeenCalledWith('data:image/jpeg;base64,AA', signal);
    expect((r.fields as LabSlipFields).reads.map(x => x.slipId)).toEqual(['p1', 'p2']);
    expect(r.rawText).toMatch(/Potassium: 4\.1 mmol\/L/);
    expect(r.confidence).toBeNull();
  });
  it('a transient failure on any page is thrown: the whole job waits', async () => {
    m.scanLabSlip.mockResolvedValueOnce(scan('Potassium')).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(SCAN_READERS.lab_slip(pages, signal)).rejects.toThrow(/Failed to fetch/);
  });
  it('a page Claude refuses is noted; the others are kept', async () => {
    m.scanLabSlip.mockRejectedValueOnce(http(400)).mockResolvedValueOnce(scan('Sodium'));
    const r = await SCAN_READERS.lab_slip(pages, signal);
    const reads = (r.fields as LabSlipFields).reads;
    expect(reads[0].error).toMatch(/HTTP 400/);
    expect(reads[1].scan?.rows[0].name).toBe('Sodium');
  });
  it('every page refused: a hard failure (counted)', async () => {
    m.scanLabSlip.mockRejectedValue(http(400));
    await expect(SCAN_READERS.lab_slip(pages, signal)).rejects.toMatchObject({ status: 400 });
  });
});

describe('MDT note and scanned text readers', () => {
  it('MDT: the pages read together; the normalised scan is the fields', async () => {
    m.scanMdtNote.mockResolvedValueOnce({ specialty: 'Cardiology', diagnoses: [], recommendations: [{ id: 'a', text: 'Echo' }], investigations: [], prescriptions: [], unreadable: [] });
    const r = await SCAN_READERS.mdt_note(pages, signal);
    expect(m.scanMdtNote).toHaveBeenCalledWith(['data:image/jpeg;base64,AA', 'data:image/jpeg;base64,BB'], signal);
    expect(r.fields).toMatchObject({ specialty: 'Cardiology' });
    expect(r.rawText).toMatch(/Recommendations: Echo/);
  });
  it('scanned text: Claude only; a transient failure is thrown, not read on the device', async () => {
    m.proxyVision.mockRejectedValueOnce(Object.assign(new Error('You are offline. This needs an internet connection.'), { status: 503 }));
    await expect(SCAN_READERS.scan_to_text(pages.slice(0, 1), signal)).rejects.toMatchObject({ status: 503 });
    m.proxyVision.mockResolvedValueOnce('  Wound clean and dry  ');
    const r = await SCAN_READERS.scan_to_text(pages.slice(0, 1), signal);
    expect(r).toEqual({ fields: { text: 'Wound clean and dry' }, rawText: 'Wound clean and dry', confidence: null });
    expect(m.proxyVision).toHaveBeenLastCalledWith('data:image/jpeg;base64,AA', true, signal);
  });
});
