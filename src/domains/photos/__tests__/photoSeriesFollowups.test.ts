/**
 * Photo series follow-ups (owner request, 25 Dec 2026):
 *   1. "Put back on list" undoes "Mark analysed", and the history says who and when;
 *   2. two or more series side by side, oldest on the left, with a one-page print;
 *   3. series photos also travel on ward share links (with consent only).
 * Fictional data only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { User } from '../../../types';
import type { PatientPhoto } from '../records';
import {
  SERIES_COMPARE_MAX, SERIES_PRINT_ROWS, analysedChange, analysedPhotos, analysisHistory, analysisHistoryLine,
  orderChosen, putBackChange, seriesCompareProblem, seriesGroups, seriesHeading, seriesPhotoLabel, toAnalyse,
} from '../series';
import { buildSeriesComparePdf } from '../seriesComparePdf';
import { buildWardShareSnapshot, wardLinkPhoto } from '../../ward-share/snapshotBuilder';

const src = (p: string) => readFileSync(resolve(__dirname, '../../..', p), 'utf8');
const root = (p: string) => readFileSync(resolve(__dirname, '../../../..', p), 'utf8');

const ada = { id: 'u-ada', role: 'surgeon', firstName: 'Ada', lastName: 'Testcase' } as unknown as User;
const chi = { id: 'u-chi', role: 'nurse', firstName: 'Chi', lastName: 'Sample' } as unknown as User;

// A 1×1 PNG, so jsPDF has a real picture to place.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const photo = (over: Partial<PatientPhoto>): PatientPhoto => ({
  id: 'ph-1', patientId: 'pt-fictional-1', takenAt: '2026-12-24T10:00:00Z', kind: 'wound', consentForPhotography: true,
  dataUrl: PNG, thumbDataUrl: PNG, authorId: 'u-ada', createdAt: '2026-12-24T10:00:00Z', updatedAt: '2026-12-24T10:00:00Z', ...over,
} as PatientPhoto);

describe('1. putting an analysed photo back on the To analyse list', () => {
  it('ticking off adds a step to the history', () => {
    const c = analysedChange(ada, '2026-12-24T15:00:00Z');
    expect(c).toMatchObject({ analysisStatus: 'analysed', analysedAt: '2026-12-24T15:00:00Z', analysedById: 'u-ada', analysedByName: 'Ada Testcase' });
    expect(c.analysisLog).toEqual([{ action: 'analysed', at: '2026-12-24T15:00:00Z', byId: 'u-ada', byName: 'Ada Testcase' }]);
  });

  it('put back: waits again, the last tick-off is cleared (null, so the cloud clears too), and both steps stay in the history', () => {
    const marked = { ...photo({ analysisStatus: 'to_analyse', seriesId: 's-1' }), ...analysedChange(ada, '2026-12-24T15:00:00Z') };
    const back = putBackChange(marked, chi, '2026-12-25T09:30:00Z');
    expect(back).toMatchObject({ analysisStatus: 'to_analyse', analysedAt: null, analysedById: null, analysedByName: null, updatedAt: '2026-12-25T09:30:00Z' });
    expect(back.analysisLog!.map(e => [e.action, e.byId])).toEqual([['analysed', 'u-ada'], ['put_back', 'u-chi']]);
    const after = { ...marked, ...back };
    expect(toAnalyse([after]).map(p => p.id)).toEqual(['ph-1']);
    expect(analysisHistoryLine(after)).toBe('Marked analysed by Ada Testcase, 24 Dec · put back by Chi Sample, 25 Dec');
    // And ticked off again: three steps.
    const again = { ...after, ...analysedChange(ada, '2026-12-26T08:00:00Z', after) };
    expect(again.analysisLog!.map(e => e.action)).toEqual(['analysed', 'put_back', 'analysed']);
  });

  it('a photo ticked off before the history was kept still shows who ticked it off, and keeps it when put back', () => {
    const old = photo({ analysisStatus: 'analysed', analysedAt: '2026-12-25T08:00:00Z', analysedById: 'u-ada', analysedByName: 'Ada Testcase' });
    expect(analysisHistory(old)).toEqual([{ action: 'analysed', at: '2026-12-25T08:00:00Z', byId: 'u-ada', byName: 'Ada Testcase' }]);
    expect(putBackChange(old, chi, '2026-12-25T10:00:00Z').analysisLog!.map(e => e.action)).toEqual(['analysed', 'put_back']);
  });

  it('only an analysed photo can be put back; analysed photos are listed most recent first', () => {
    expect(() => putBackChange(photo({ analysisStatus: 'to_analyse' }), chi)).toThrow(/Only an analysed photo/);
    const list = analysedPhotos([
      photo({ id: 'a', analysisStatus: 'analysed', analysedAt: '2026-12-24T10:00:00Z' }),
      photo({ id: 'b', analysisStatus: 'to_analyse' }),
      photo({ id: 'c', analysisStatus: 'analysed', analysedAt: '2026-12-25T10:00:00Z' }),
    ]);
    expect(list.map(p => p.id)).toEqual(['c', 'a']);
  });

  it('a damaged history entry is ignored rather than shown', () => {
    const odd = photo({ analysisLog: [{ action: 'deleted' as never, at: '2026-12-25T10:00:00Z', byId: 'x' }, { action: 'analysed', at: '2026-12-25T11:00:00Z', byId: 'u-ada' }] });
    expect(analysisHistory(odd).map(e => e.action)).toEqual(['analysed']);
  });

  it('is offered in the To analyse area and the photo viewer, and saved on the row (offline first)', () => {
    const list = src('domains/photos/components/ToAnalyseList.tsx');
    expect(list).toMatch(/Put back on list/);
    expect(list).toMatch(/putBackChange\(photo, user\)/);
    expect(list).toMatch(/Analysed \(\{doneList\.length\}\)/);
    expect(src('domains/photos/components/PhotoGallery.tsx')).toMatch(/<PutBackButton photo=\{own\}/);
    const service = src('domains/photos/photoService.ts');
    expect(service).toMatch(/db\.patientPhotos\.put\(next\)/);
    expect(service).toMatch(/syncRecord\('patientPhotos'/);
  });

  it('the SQL adds analysis_log as a JSON array column, additively, after the analysis columns', () => {
    const sql = root('supabase/migrations/20270129100000_patient_photo_series_followups.sql');
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS analysis_log JSONB/);
    expect(sql).toMatch(/jsonb_typeof\(analysis_log\) = 'array'/);
    expect(sql).toMatch(/20270127100000_patient_photo_analysis\.sql first/);
    expect(sql).not.toMatch(/\bDROP\b|\bDELETE\b|\bUPDATE\s+public/i);
  });
});

describe('2. photo series side by side', () => {
  const rows = [
    photo({ id: 'late-2', seriesId: 'late', takenAt: '2026-12-25T14:05:00Z' }),
    photo({ id: 'early-1', seriesId: 'early', takenAt: '2026-12-20T09:00:00Z', bodySite: 'left heel' }),
    photo({ id: 'late-1', seriesId: 'late', takenAt: '2026-12-25T14:00:00Z' }),
    photo({ id: 'loose', takenAt: '2026-12-22T09:00:00Z' }),
    photo({ id: 'mid-1', seriesId: 'mid', takenAt: '2026-12-22T11:00:00Z' }),
  ];

  it('groups the series, oldest first, photos in the order taken; single photos are not series', () => {
    const g = seriesGroups(rows);
    expect(g.map(x => x.seriesId)).toEqual(['early', 'mid', 'late']);
    expect(g[2].photos.map(p => p.id)).toEqual(['late-1', 'late-2']);
    expect(g[0].bodySite).toBe('left heel');
  });

  it('needs two to four series, and keeps date order whatever order they were ticked in', () => {
    expect(seriesCompareProblem(1)).toMatch(/at least two/);
    expect(seriesCompareProblem(2)).toBeNull();
    expect(seriesCompareProblem(SERIES_COMPARE_MAX + 1)).toMatch(/at most 4/);
    expect(orderChosen(seriesGroups(rows), ['late', 'early']).map(x => x.seriesId)).toEqual(['early', 'late']);
  });

  it('labels each photo with its date and place, and each column with its series', () => {
    expect(seriesPhotoLabel('2026-12-25T14:05:00Z', 2, 5)).toMatch(/25 Dec 2026, \d\d:\d\d · 2 of 5$/);
    expect(seriesHeading(seriesGroups(rows)[0], 1)).toBe('Series 1 · 20 Dec 2026 · left heel · 1 photo');
  });

  it('prints on one page, with the patient named, even when a photo will not decode', () => {
    const groups = seriesGroups([
      ...rows,
      photo({ id: 'broken', seriesId: 'mid', takenAt: '2026-12-22T11:05:00Z', dataUrl: 'data:image/jpeg;base64,AAAA', thumbDataUrl: 'data:image/jpeg;base64,AAAA' }),
      ...[1, 2, 3, 4].map(n => photo({ id: `late-x${n}`, seriesId: 'late', takenAt: `2026-12-25T15:0${n}:00Z` })),
    ]);
    const doc = buildSeriesComparePdf({ patientName: 'Fictional Patient', hospitalNumber: 'TEST-0001', groups, now: new Date('2026-12-25T16:00:00Z') });
    expect(doc.getNumberOfPages()).toBe(1);
    const out = doc.output();
    expect(out).toContain('Fictional Patient');
    expect(out).toContain('TEST-0001');
    expect(out).toContain('Photo could not be printed');
    expect(out).toContain(`first ${SERIES_PRINT_ROWS} of each series`);
  });

  it('is on the Wounds & photos gallery, and the PDF code loads only when printing', () => {
    const gallery = src('domains/photos/components/PhotoGallery.tsx');
    expect(gallery).toMatch(/Compare series/);
    const compare = src('domains/photos/components/SeriesCompare.tsx');
    expect(compare).toMatch(/await import\('\.\.\/seriesComparePdf'\)/);
    expect(compare).not.toMatch(/^import .*seriesComparePdf/m);
    expect(compare).toMatch(/snap-x/);
  });
});

describe('3. series photos on ward share links', () => {
  const patient = { id: 'pt-fictional-1', firstName: 'Fictional', lastName: 'Patient', gender: 'female', dateOfBirth: new Date(1980, 0, 1), hospitalNumber: 'TEST-0001', allergies: [] } as never;

  it('a wound photo, or a series photo with consent; never a plain clinical photo or a series photo without consent', () => {
    expect(wardLinkPhoto({ kind: 'wound' })).toBe(true);
    expect(wardLinkPhoto({ kind: 'clinical', seriesId: 's-1', consentForPhotography: true })).toBe(true);
    expect(wardLinkPhoto({ kind: 'clinical', seriesId: 's-1', consentForPhotography: false })).toBe(false);
    expect(wardLinkPhoto({ kind: 'clinical', seriesId: 's-1' })).toBe(false);
    expect(wardLinkPhoto({ kind: 'clinical', consentForPhotography: true })).toBe(false);
    expect(wardLinkPhoto({ kind: 'lab_slip' })).toBe(false);
  });

  it('the snapshot picks up series photos, newest first, within the usual limit', () => {
    const photos = [
      photo({ id: 'w', kind: 'wound', takenAt: '2026-12-23T10:00:00Z', caption: 'wound' }),
      photo({ id: 's1', kind: 'clinical', seriesId: 's', takenAt: '2026-12-25T10:00:00Z', caption: 'Photo series 1 of 2' }),
      photo({ id: 's2', kind: 'clinical', seriesId: 's', takenAt: '2026-12-25T10:01:00Z', caption: 'Photo series 2 of 2', consentForPhotography: false }),
      photo({ id: 'c', kind: 'clinical', takenAt: '2026-12-25T11:00:00Z', caption: 'plain clinical' }),
    ];
    const { photoSources } = buildWardShareSnapshot({ patient, photos }, new Date('2026-12-25T12:00:00Z'));
    expect(photoSources.map(s => s.caption)).toEqual(['Photo series 1 of 2', 'wound']);
  });

  it('the ward link loader still reads the patient\'s photos through the hidden-scan filter', () => {
    const service = src('domains/ward-share/wardShareService.ts');
    expect(service).toMatch(/photos: await filterHiddenScanPages\(photos, patientId\)/);
  });
});
