/**
 * The document scanner on the scan queue: where a scan comes back to (with the
 * ward round's context), what Claude read laid onto the pages in their order
 * (multi-page documents), and the merged Scanned documents section's list.
 * Fictional ids only.
 */
import { describe, it, expect } from 'vitest';
import { documentScanContext, documentScanReturnPath, pagesWithRead, scanJobsForSection } from '../utils/documentScan';
import type { ScanJob } from '../../scan-queue/records';

describe('return path and context', () => {
  it('a patient\'s document scan comes back to the patient\'s Scanned documents, carrying the round\'s context', () => {
    const path = documentScanReturnPath({ patientId: 'pt test/1', admissionId: 'adm-1', wardRoundId: 'wr-9' });
    expect(path).toBe('/patients/pt%20test%2F1?tab=documents&admissionId=adm-1&wardRoundId=wr-9&scanJob=:jobId');
    const stored = path.replace(':jobId', 'job-1');
    expect(documentScanContext(stored)).toEqual({ admissionId: 'adm-1', encounterId: undefined, wardRoundId: 'wr-9' });
  });
  it('the scribe\'s encounter travels too', () => {
    expect(documentScanContext(documentScanReturnPath({ patientId: 'p', encounterId: 'enc-2' }))).toMatchObject({ encounterId: 'enc-2' });
  });
  it('no patient: back to the page it was scanned on', () => {
    expect(documentScanReturnPath({}, '/ward-rounds?x=1')).toBe('/ward-rounds?scanJob=:jobId');
  });
  it('a path with no query has no context', () => {
    expect(documentScanContext('/patients/p')).toEqual({ admissionId: undefined, encounterId: undefined, wardRoundId: undefined });
    expect(documentScanContext(null)).toEqual({ admissionId: undefined, encounterId: undefined, wardRoundId: undefined });
  });
});

describe('what Claude read, on the pages', () => {
  const pages = [
    { id: 'ph-1', imageDataUrl: 'data:1', ocrText: '' },
    { id: 'ph-2', imageDataUrl: 'data:2', ocrText: '' },
    { id: 'ph-3', imageDataUrl: 'data:3', ocrText: 'typed by hand' },
  ];
  it('matched by page id; the order on screen is kept; a page read in another batch is untouched', () => {
    const out = pagesWithRead(pages, { pages: [{ id: 'ph-2', text: 'second' }, { id: 'ph-1', text: 'first' }] });
    expect(out.map(p => [p.id, p.ocrText])).toEqual([['ph-1', 'first'], ['ph-2', 'second'], ['ph-3', 'typed by hand']]);
  });
  it('a page Claude could not read stays empty, never filled from another page', () => {
    const out = pagesWithRead(pages, { pages: [{ id: 'ph-1', text: '', error: 'refused' }, { id: 'ph-2', text: 'second' }] });
    expect(out[0].ocrText).toBe('');
  });
  it('nothing read: the pages as they were', () => {
    expect(pagesWithRead(pages, null)).toBe(pages);
  });
});

describe('the merged Scanned documents section', () => {
  const j = (id: string, target: ScanJob['target'], status: ScanJob['status'], pages: string[]) =>
    ({ id, target, status, pageRefs: pages.map(p => ({ id: p, store: 'patientPhotos' as const })) });
  const docs = [{ pages: [{ id: 'ph-doc', imageDataUrl: '', ocrText: '' }] }];
  it('an applied document scan is the saved document: not listed twice', () => {
    const { list } = scanJobsForSection([j('a', 'document', 'applied', ['ph-doc']), j('b', 'document', 'ready', ['ph-new'])], docs, false);
    expect(list.map(x => x.id)).toEqual(['b']);
  });
  it('other scans (lab slip, MDT, transfusion chart) are all listed, applied or not', () => {
    const { list } = scanJobsForSection([j('l', 'lab_slip', 'applied', ['ph-l']), j('t', 'transfusion_chart', 'queued', ['ph-t']), j('m', 'mdt_note', 'failed', ['ph-m'])], docs, false);
    expect(list.map(x => x.id)).toEqual(['l', 't', 'm']);
  });
  it('an applied document scan whose document was deleted is still listed (nothing lost)', () => {
    expect(scanJobsForSection([j('a', 'document', 'applied', ['ph-doc'])], [], false).list).toHaveLength(1);
  });
  it('discarded scans only when asked for, with the count', () => {
    const jobs = [j('d', 'document', 'discarded', ['ph-d']), j('r', 'transfusion_chart', 'ready', ['ph-r'])];
    expect(scanJobsForSection(jobs, docs, false)).toEqual({ list: [jobs[1]], hiddenDiscarded: 1 });
    expect(scanJobsForSection(jobs, docs, true)).toEqual({ list: jobs, hiddenDiscarded: 0 });
  });
});
