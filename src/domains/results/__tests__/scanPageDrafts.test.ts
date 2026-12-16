/**
 * Scanned pages survive a reload (16 Dec 2026): every multi-page scanner keeps
 * the pages it has taken on the device and marks the address, so a reload
 * (Android closing the tab while the camera is open) reopens it with them.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { SCAN_DRAFT_PARAM, usableDraft } from '../slipTrayDraft';
import { documentDraftKey } from '../../document-scanner/utils/documentScan';

const root = resolve(__dirname, '../../../..');
const src = (p: string) => readFileSync(join(root, p), 'utf8');
const PAGE = { id: 'pg1', dataUrl: 'data:image/jpeg;base64,AAAA', thumbDataUrl: 'data:image/jpeg;base64,AA', width: 10, height: 10, bytes: 4 };

describe('page drafts', () => {
  it('keys: one document draft per patient, else per page (no query string)', () => {
    expect(documentDraftKey('p1', '/patients/p1?tab=documents')).toBe('document:p1');
    expect(documentDraftKey(undefined, '/ward-rounds?x=1#y')).toBe('document:/ward-rounds');
    expect(SCAN_DRAFT_PARAM).toBe('scanDraft');
  });

  it('a stored draft is offered back only while fresh and only with real images', () => {
    const now = Date.UTC(2026, 11, 16, 9);
    expect(usableDraft({ patientId: 'document:p1', slips: [PAGE], at: now - 3_600_000, meta: { patientId: 'p1' } }, now)).toHaveLength(1);
    expect(usableDraft({ patientId: 'document:p1', slips: [PAGE], at: now - 4 * 86_400_000 }, now)).toEqual([]);
    expect(usableDraft({ patientId: 'k', slips: [{ ...PAGE, dataUrl: 'https://x/y.jpg' }], at: now }, now)).toEqual([]);
  });
});

describe('wiring: each multi-page scanner keeps its pages and reopens after a reload', () => {
  it('document scanner: compresses on capture, saves the draft, marks the address, asks before closing with pages', () => {
    const s = src('src/domains/document-scanner/components/DocumentScanner.tsx');
    expect(s).toMatch(/const c = await captureDataUrl\(dataUrl\);/);
    expect(s).toMatch(/void savePageDraft\(draftKey, kept\);/);
    expect(s).toMatch(/next\.set\(SCAN_DRAFT_PARAM, want\)/);
    expect(s).toMatch(/item\.captured \?\? await captureDataUrl\(item\.dataUrl\)/); // never compressed twice
    expect(s).toMatch(/hasUnsavedInput=\{pages\.length > 0 \|\| queue\.length > 0 \? true : undefined\}/);
    expect(s).toMatch(/<Sheet onClose=\{closeScanner\}/);
    expect(s.match(/onClick=\{\(\) => askThenClose\(close\)\}/g)?.length).toBe(2); // header X and Cancel ask first
  });

  it('the hosts reopen the scanner from ?scanDraft=', () => {
    expect(src('src/domains/document-scanner/components/ScannedDocumentsPanel.tsx')).toMatch(/scanDraftParam === patientId\) setScanner/);
    expect(src('src/domains/ward-rounds/components/StartWardRoundTab.tsx')).toMatch(/patientMap\.get\(scanDraftParam\)/);
    expect(src('src/domains/clinical/pages/BloodTransfusionPage.tsx')).toMatch(/useState\(!!scanJobParam \|\| !!scanDraftParam\)/);
    expect(src('src/domains/results/components/ResultsInsights.tsx')).toMatch(/scanDraftParam === patient\.id\) setEntry/);
  });

  it('transfusion chart and lab slips keep their pages too', () => {
    const t = src('src/domains/clinical/components/TransfusionChartScanSheet.tsx');
    expect(t).toMatch(/void savePageDraft\(draftKey, keep, \{ patientId: patient\?\.id \}\)/);
    expect(t).toMatch(/if \(photos\.length && !job && !window\.confirm\(`Discard the/);
    expect(t).toMatch(/return;\s*void clearPageDraft\(draftKey\);/);
    expect(src('src/domains/results/components/ResultsEntrySheet.tsx')).toMatch(/const want = jobId \|\| !slips\.length \? null : patient\.id;/);
  });
});
