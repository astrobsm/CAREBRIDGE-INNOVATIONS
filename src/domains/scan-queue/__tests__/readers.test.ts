/**
 * The readers behind the queued scanners: a transient failure is thrown (the
 * job waits), never replaced by an on-device read; a lab slip page that
 * cannot be read is noted while the others are kept. Readers mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ scanLabSlip: vi.fn(), scanMdtNote: vi.fn(), proxyVision: vi.fn(), proxyVisionJsonText: vi.fn() }));
vi.mock('../../results/resultsService', () => ({ scanLabSlip: m.scanLabSlip }));
vi.mock('../../mdt/service', () => ({ scanMdtNote: m.scanMdtNote }));
vi.mock('../../../services/aiProxy', () => ({
  proxyVision: m.proxyVision,
  proxyVisionJsonText: m.proxyVisionJsonText,
  aiFailureReason: (e: unknown) => `reason: ${e instanceof Error ? e.message : String(e)}`,
}));
vi.mock('../../../services/ocrService', () => { throw new Error('on-device OCR must never be loaded by the queue readers'); });

import { SCAN_READERS, readerFor, type DocumentFields, type LabSlipFields, type TransfusionChartFields } from '../readers';
import { SCAN_TARGETS } from '../records';

const pages = [{ id: 'p1', dataUrl: 'data:image/jpeg;base64,AA' }, { id: 'p2', dataUrl: 'data:image/jpeg;base64,BB' }];
const signal = new AbortController().signal;
const scan = (name: string) => ({ testName: 'Electrolytes', rows: [{ id: 'r', name, value: '4.1', unit: 'mmol/L', readable: true }], unreadable: [] });
const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

beforeEach(() => { m.scanLabSlip.mockReset(); m.scanMdtNote.mockReset(); m.proxyVision.mockReset(); m.proxyVisionJsonText.mockReset(); });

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

describe('a text field\'s own target (text:<form>:<field>)', () => {
  it('is read as plain text by Claude, like scan_to_text', async () => {
    expect(readerFor('text:discharge:hospitalcourse')).toBe(SCAN_READERS.scan_to_text);
    expect(readerFor('scan_to_text')).toBe(SCAN_READERS.scan_to_text);
    m.proxyVision.mockResolvedValueOnce('Afebrile, tolerating diet');
    const r = await readerFor('text:ward-round-review:plan')(pages.slice(0, 1), signal);
    expect(r.fields).toEqual({ text: 'Afebrile, tolerating diet' });
  });
  it('other targets keep their own reader; an unknown one is refused', () => {
    expect(readerFor('lab_slip')).toBe(SCAN_READERS.lab_slip);
    expect(() => readerFor('nonsense')).toThrow(/No reader/);
  });
});

describe('transfusion chart reader (Stage B)', () => {
  const chart = {
    chart_date: '2026-12-10', start_time: '10:00', end_time: '12:00',
    readings: [
      { row_label: 'Pre-transfusion', temperature: '36.8', pulse: '84', bp: '118/76' },
      { row_label: '15 min after start', temperature: '37.0', pulse: null },
      { row_label: '1 hr post-transfusion', pulse: '82' },
    ],
    unreadable: [],
  };
  it('reads the pages together with Claude, the transfusion prompt and the abort signal', async () => {
    m.proxyVisionJsonText.mockResolvedValueOnce(JSON.stringify(chart));
    const r = await SCAN_READERS.transfusion_chart(pages, signal);
    const [urls, system, userText, maxTokens, sig] = m.proxyVisionJsonText.mock.calls[0];
    expect(urls).toEqual(['data:image/jpeg;base64,AA', 'data:image/jpeg;base64,BB']);
    expect(system).toMatch(/transfusion monitoring chart/);
    expect(userText).toMatch(/a blank cell is null/);
    expect(maxTokens).toBeGreaterThan(0);
    expect(sig).toBe(signal);
    const f = r.fields as TransfusionChartFields;
    expect(f.readings.map(x => x.phase)).toEqual(['pre', 'during', 'post']);
    expect(f.readings[1].pulse).toBeNull(); // blank stays blank
    expect(r.rawText).toMatch(/Pre-transfusion/);
    expect(r.confidence).toBeNull();
    expect(m.proxyVision).not.toHaveBeenCalled();
  });
  it('a transient failure is thrown (the job waits); nothing is read on the device', async () => {
    m.proxyVisionJsonText.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(SCAN_READERS.transfusion_chart(pages, signal)).rejects.toThrow(/Failed to fetch/);
  });
});

describe('document reader (Stage B)', () => {
  it('reads every page with Claude, keeps page order, classifies the text', async () => {
    m.proxyVision.mockResolvedValueOnce('REFERRAL LETTER\nDear Doctor, kindly see this test patient.').mockResolvedValueOnce('  Page two text  ');
    const r = await SCAN_READERS.document(pages, signal);
    const f = r.fields as DocumentFields;
    expect(f.pages).toEqual([{ id: 'p1', text: 'REFERRAL LETTER\nDear Doctor, kindly see this test patient.' }, { id: 'p2', text: 'Page two text' }]);
    expect(f.text).toBe('REFERRAL LETTER\nDear Doctor, kindly see this test patient.\n\nPage two text');
    expect(f.documentType).toBe('referral_letter');
    expect(Array.isArray(f.extractedFields)).toBe(true);
    expect(r.confidence).toBeNull();
    expect(m.proxyVision).toHaveBeenCalledWith('data:image/jpeg;base64,BB', true, signal);
  });
  it('a page Claude refuses keeps its place with the reason; all refused is a hard failure', async () => {
    m.proxyVision.mockRejectedValueOnce(http(400)).mockResolvedValueOnce('Second page');
    const f = (await SCAN_READERS.document(pages, signal)).fields as DocumentFields;
    expect(f.pages[0]).toMatchObject({ id: 'p1', text: '', error: 'reason: HTTP 400' });
    expect(f.pages[1]).toEqual({ id: 'p2', text: 'Second page' });
    m.proxyVision.mockRejectedValue(http(400));
    await expect(SCAN_READERS.document(pages, signal)).rejects.toMatchObject({ status: 400 });
  });
  it('a transient failure on any page is thrown: the whole job waits', async () => {
    m.proxyVision.mockResolvedValueOnce('one').mockRejectedValueOnce(http(503));
    await expect(SCAN_READERS.document(pages, signal)).rejects.toMatchObject({ status: 503 });
  });
});

describe('every target has a reader', () => {
  it('lab slip, MDT, scan to text, transfusion chart, document', () => {
    expect(Object.keys(SCAN_READERS).sort()).toEqual([...SCAN_TARGETS].sort());
  });
});
