/**
 * The scan job's pure rules: status order (the same as the scan_jobs
 * trigger), merging a pulled copy, transient-error classification, the
 * confidence pitfall and the wording. Fictional data.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  SCAN_STATUSES, bannerLines, confidenceOrNull, isTransientError, mergeScanJob, readToastText, statusMayMove,
  type ScanJob, type ScanStatus,
} from '../records';

const base: ScanJob = {
  id: 'sj-1', status: 'queued', target: 'lab_slip', label: 'Lab slip', documentType: 'lab_slip',
  patientId: 'pt-test-ada', hospitalId: 'h-test', patientName: 'Ada Testpatient', hospitalNumber: 'TEST 0042',
  returnPath: '/patients/pt-test-ada?tab=results', pageRefs: [{ id: 'ph-1', store: 'patientPhotos' }], mime: 'image/jpeg',
  deviceId: 'device-a', createdBy: 'u-test', attempts: 0, lastError: null, fields: null, rawText: null, confidence: null,
  createdAt: '2026-12-11T09:00:00.000Z', updatedAt: '2026-12-11T09:00:00.000Z',
};
const j = (o: Partial<ScanJob>): ScanJob => ({ ...base, ...o });

describe('status order (never backwards)', () => {
  const allowed: Array<[ScanStatus, ScanStatus]> = [
    ['queued', 'reading'], ['reading', 'queued'], ['queued', 'ready'], ['reading', 'ready'], ['reading', 'failed'],
    ['queued', 'failed'], ['failed', 'queued'], ['failed', 'reading'], ['failed', 'ready'], ['ready', 'applied'], ['ready', 'discarded'],
    ['queued', 'discarded'], ['failed', 'discarded'],
  ];
  const refused: Array<[ScanStatus, ScanStatus]> = [
    ['ready', 'queued'], ['ready', 'reading'], ['ready', 'failed'],
    ['applied', 'queued'], ['applied', 'ready'], ['applied', 'discarded'], ['discarded', 'applied'], ['discarded', 'queued'], ['discarded', 'ready'],
  ];
  for (const [a, b] of allowed) it(`${a} -> ${b} allowed`, () => expect(statusMayMove(a, b)).toBe(true));
  for (const [a, b] of refused) it(`${a} -> ${b} refused`, () => expect(statusMayMove(a, b)).toBe(false));
  it('the same status always may stay', () => { for (const s of SCAN_STATUSES) expect(statusMayMove(s, s)).toBe(true); });
});

describe('merging a pulled copy', () => {
  it('a newer status comes in whole', () => {
    const m = mergeScanJob(j({ status: 'queued' }), j({ status: 'ready', fields: { text: 'x' }, rawText: 'x' }));
    expect(m).toMatchObject({ status: 'ready', rawText: 'x' });
  });
  it('a stale copy keeps the stored status, fields, text and error, but other columns come in', () => {
    const stored = j({ status: 'ready', fields: { text: 'Hb 11' }, rawText: 'Hb 11', lastError: null, attempts: 0 });
    const m = mergeScanJob(stored, j({ status: 'queued', fields: null, rawText: null, lastError: 'You are offline', attempts: 2, label: 'Lab slip (renamed)' }));
    expect(m).toMatchObject({ status: 'ready', fields: { text: 'Hb 11' }, rawText: 'Hb 11', lastError: null, attempts: 0, label: 'Lab slip (renamed)' });
  });
  it('applied and discarded are final: the stored row is kept', () => {
    const applied = j({ status: 'applied', appliedBy: 'u-test', appliedAt: '2026-12-11T10:00:00.000Z', rawText: 'Hb 11' });
    expect(mergeScanJob(applied, j({ status: 'ready', rawText: 'other' }))).toBe(applied);
    const discarded = j({ status: 'discarded' });
    expect(mergeScanJob(discarded, j({ status: 'applied' }))).toBe(discarded);
  });
  it('a retry (failed -> queued) comes in', () => {
    expect(mergeScanJob(j({ status: 'failed', attempts: 6 }), j({ status: 'queued', attempts: 0 }))).toMatchObject({ status: 'queued', attempts: 0 });
  });
  it('a first copy is taken as is, repaired (page refs, confidence)', () => {
    const m = mergeScanJob(undefined, j({ pageRefs: null as unknown as ScanJob['pageRefs'], confidence: '' as unknown as number }));
    expect(m.pageRefs).toEqual([]);
    expect(m.confidence).toBeNull();
  });
});

describe('transient errors (wait for the network, never count)', () => {
  const err = (status: number | undefined, message: string, name = 'Error') => Object.assign(new Error(message), { status, name });
  it.each([
    ['offline fetch', new TypeError('Failed to fetch')],
    ['Safari network', new TypeError('Load failed')],
    ['Firefox network', new TypeError('NetworkError when attempting to fetch resource.')],
    ['timeout abort', Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })],
    ['HTTP 500', err(500, 'boom')],
    ['HTTP 502', err(502, 'The server\'s Anthropic key was refused')],
    ['HTTP 504', err(504, 'Function timed out')],
    ['HTTP 408', err(408, 'Request timeout')],
    ['HTTP 429', err(429, 'rate limited')],
    ['service worker offline body', err(503, 'You are offline. This needs an internet connection.')],
    ['status only in the message', new Error('Vision analysis failed (503)')],
    ['offline queue body', { offline: true, queued: true, message: 'Request queued for sync when online.' }],
  ])('%s', (_label, e) => expect(isTransientError(e)).toBe(true));

  it.each([
    ['HTTP 400', err(400, 'Bad image')],
    ['HTTP 401', err(401, 'Please sign in')],
    ['HTTP 413', err(413, 'Too large')],
    ['HTTP 422', err(422, 'Invalid')],
    ['HTTP 501 not configured', err(400, 'AI is not configured')],
    ['malformed reply', new Error('Vision analysis returned malformed JSON')],
    ['missing page', new Error('The scanned page is not on this device')],
    ['nothing', null],
  ])('%s is not transient', (_label, e) => expect(isTransientError(e)).toBe(false));
});

describe('the confidence pitfall', () => {
  it('missing, null and empty are null, not 0', () => {
    expect(Number(null)).toBe(0); // why the helper exists
    expect(confidenceOrNull(null)).toBeNull();
    expect(confidenceOrNull(undefined)).toBeNull();
    expect(confidenceOrNull('')).toBeNull();
    expect(confidenceOrNull('  ')).toBeNull();
    expect(confidenceOrNull('abc')).toBeNull();
    expect(confidenceOrNull(0)).toBe(0);
    expect(confidenceOrNull('0.85')).toBe(0.85);
  });
});

describe('wording', () => {
  it('the background toast names what was read and whose it is', () => {
    expect(readToastText(j({}))).toBe('Scan read: Lab slip — Ada Testpatient (TEST 0042). Confirm it in the form');
    expect(readToastText(j({ patientName: null, hospitalNumber: null, label: 'Scanned text' }))).toBe('Scan read: Scanned text. Confirm it in the form');
  });
  it('the section banner', () => {
    expect(bannerLines([j({ status: 'ready' }), j({ status: 'ready' }), j({ status: 'queued' })])).toEqual({
      ready: '2 scans read and ready to confirm', waiting: '1 saved, waiting for the network', failed: null,
    });
    expect(bannerLines([j({ status: 'applied' })])).toEqual({ ready: null, waiting: null, failed: null });
  });
});

describe('the cloud table and the sync wiring', () => {
  const root = resolve(__dirname, '../../../..');
  const read = (p: string) => readFileSync(resolve(root, p), 'utf8');
  const sql = read('supabase/migrations/20261218100000_scan_jobs.sql');
  it('the migration creates scan_jobs, hospital-scoped, with the order trigger and no deletes', () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.scan_jobs/);
    expect(sql).toMatch(/BEFORE UPDATE ON public\.scan_jobs/);
    expect(sql).toMatch(/'scan_jobs', 'patient', 'patient_id', 'hospital_id'/);
    expect(sql).toMatch(/app_scan_jobs_no_delete/);
    expect(sql).toMatch(/\(patient_id, created_at DESC\)/);
    expect(sql).toMatch(/\(lower\(hospital_number\), created_at DESC\)/);
    expect(sql).not.toMatch(/ALTER TABLE public\.(?!scan_jobs)/);
  });
  it('every column the device sends exists in the table', () => {
    const cols = new Set([...sql.matchAll(/^\s{2}([a-z_]+)\s+(TEXT|JSONB|INTEGER|NUMERIC|TIMESTAMPTZ)/gm)].map(m => m[1]));
    const snake = (k: string) => k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
    for (const k of Object.keys({ ...base, appliedBy: null, appliedByName: null, appliedAt: null, createdByName: null })) expect(cols.has(snake(k)), snake(k)).toBe(true);
  });
  it('the sync engine pulls scan jobs through the never-backwards merge, and keeps patient-less scans on the device', () => {
    const sync = read('src/services/cloudSyncService.ts');
    expect(sync).toMatch(/pullTable\(TABLES\.scanJobs, 'scanJobs'\)/);
    expect(sync).toMatch(/pushTable\('scanJobs', TABLES\.scanJobs\)/);
    expect(sync).toMatch(/localTableName === 'scanJobs'\) \{[\s\S]{0,200}mergeScanJob/);
    expect(sync).toMatch(/localTableName === 'scanJobs' && !record\?\.patientId\) return/);
  });
  it('the hospital-scope purge never removes a scan with no patient (it is never sent, so never "visible")', () => {
    const sync = read('src/services/cloudSyncService.ts');
    expect(sync).toMatch(/const protect = local === 'scanJobs'\s*\?\s*new Set\(\[\.\.\.protectAlways, \.\.\.rows\.filter\(\(r: any\) => !r\?\.patientId\)/);
  });
});
