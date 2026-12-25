/**
 * "Photo series" (owner request, 25 Dec 2026): many photos of one patient
 * from the in-app camera, saved small to that patient and listed "to
 * analyse", and readable by every part of the app that reads patient photos.
 * Fictional data only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { User } from '../../../types';
import { SERIES_KINDS, CONSENT_KINDS, type PatientPhoto } from '../records';
import { COMPRESSION_LADDER, PHOTO_MAX_EDGE, SERIES_LADDER, SERIES_MAX_BYTES, SERIES_MAX_EDGE, SERIES_MAX_PHOTOS, buildGallery, fitToCap, type EdgeCompressor } from '../gallery';
import { analysedChange, analysisLinks, compressSeriesShot, seriesCaption, seriesProblem, seriesRoom, seriesRows, toAnalyse, type SeriesShot } from '../series';
import { libraryFrom } from '../../wounds/photoLibrary';

const src = (p: string) => readFileSync(resolve(__dirname, '../../..', p), 'utf8');

const user = { id: 'u-1', role: 'surgeon', firstName: 'Test', lastName: 'Doctor' } as unknown as User;

/** A fake canvas: the "JPEG" size grows with edge² × quality, like a real photo of a busy scene. */
const fakeCompressor = (bytesAt: (edge: number, quality: number) => number): EdgeCompressor & { calls: Array<[number, number]> } => {
  const calls: Array<[number, number]> = [];
  const fn = (async (_src: string, edge: number, quality: number) => {
    calls.push([edge, quality]);
    const bytes = Math.round(bytesAt(edge, quality));
    // base64 of `bytes` bytes is about 4/3 of it; data: prefix not counted by dataUrlBytes.
    return { dataUrl: `data:image/jpeg;base64,${'A'.repeat(Math.ceil((bytes * 4) / 3))}`, width: edge, height: Math.round(edge * 0.75) };
  }) as EdgeCompressor & { calls: Array<[number, number]> };
  fn.calls = calls;
  return fn;
};

const shot = (n: number, at = `2026-12-25T13:0${n}:00Z`): SeriesShot => ({
  id: `shot-${n}`, takenAt: at, dataUrl: 'data:image/jpeg;base64,AAAA', thumbDataUrl: 'data:image/jpeg;base64,AA', width: 1280, height: 960, bytes: 150_000,
});

const details = { patientId: 'pt-fictional-1', hospitalId: 'h-1', kind: 'wound' as const, bodySite: 'left heel', caption: 'before dressing', consentForPhotography: true };

describe('size: the smallest useful photo, for this camera only', () => {
  it('is 1280 px on the long edge and about 200 KB; the rest of the app keeps its own sizes', () => {
    expect(SERIES_MAX_EDGE).toBe(1280);
    expect(SERIES_MAX_BYTES).toBe(200 * 1024);
    expect(Math.max(...SERIES_LADDER.map(s => s.edge))).toBe(1280);
    expect(PHOTO_MAX_EDGE).toBe(1600);
    expect(COMPRESSION_LADDER[0]).toEqual({ edge: 1600, quality: 0.8 });
  });

  it('stays at 1280 px when lowering the quality is enough', async () => {
    const c = fakeCompressor((e, q) => (e * e * 0.75) * q * 0.25); // 1280 @0.72 ≈ 221 KB, @0.62 ≈ 190 KB
    const out = await fitToCap('data:image/jpeg;base64,x', c, SERIES_MAX_BYTES, SERIES_LADDER);
    expect(out.bytes).toBeLessThanOrEqual(SERIES_MAX_BYTES);
    expect(out.width).toBe(1280);
    expect(c.calls).toEqual([[1280, 0.72], [1280, 0.62]]);
  });

  it('only goes below 1280 px when a photo will not fit there', async () => {
    const c = fakeCompressor((e, q) => (e * e * 0.75) * q * 0.5);
    const out = await fitToCap('data:image/jpeg;base64,x', c, SERIES_MAX_BYTES, SERIES_LADDER);
    expect(out.bytes).toBeLessThanOrEqual(SERIES_MAX_BYTES);
    expect(out.width).toBe(1024);
  });

  it('a shot keeps only the compressed copy and a thumbnail, with its own time', async () => {
    const c = fakeCompressor((e, q) => (e * e * 0.75) * q * 0.2);
    const s = await compressSeriesShot('data:image/jpeg;base64,x', c, '2026-12-25T13:02:00Z');
    expect(s.bytes).toBeLessThanOrEqual(SERIES_MAX_BYTES);
    expect(s.takenAt).toBe('2026-12-25T13:02:00Z');
    expect(c.calls.at(-1)).toEqual([320, 0.7]);
  });
});

describe('saving a series to the patient', () => {
  it('every row is this patient’s, marked to analyse, one series id, in the order taken', () => {
    const rows = seriesRows([shot(1), shot(2), shot(3)], details, user, '2026-12-25T13:10:00Z');
    expect(rows.map(r => r.patientId)).toEqual(['pt-fictional-1', 'pt-fictional-1', 'pt-fictional-1']);
    expect(new Set(rows.map(r => r.seriesId)).size).toBe(1);
    expect(rows.every(r => r.analysisStatus === 'to_analyse' && r.kind === 'wound' && r.consentForPhotography && r.hospitalId === 'h-1')).toBe(true);
    expect(rows.map(r => r.id)).toEqual(['shot-1', 'shot-2', 'shot-3']);
    expect(rows[1].caption).toMatch(/^before dressing · Photo series 2 of 3 · 25 Dec 2026/);
    expect(rows[0].authorName).toBe('Test Doctor');
  });

  it('the caption never carries the patient’s name (it travels with team and review links)', () => {
    const rows = seriesRows([shot(1)], { ...details, caption: '' }, user);
    expect(rows[0].caption).toMatch(/^Photo series 1 of 1 · /);
    const s = src('domains/photos/series.ts');
    const captionFn = s.slice(s.indexOf('export function seriesCaption'), s.indexOf('export interface SeriesDetails'));
    expect(captionFn).not.toMatch(/name/i);
    expect(s.slice(s.indexOf('export interface SeriesDetails'), s.indexOf('/** What must be true'))).not.toMatch(/name/i);
  });

  it('refuses without consent, without photos, with too many, or a kind outside clinical/wound', () => {
    expect(seriesProblem([], details)).toMatch(/at least one/);
    expect(seriesProblem([shot(1)], { ...details, consentForPhotography: false })).toMatch(/consent/);
    expect(seriesProblem([shot(1)], { ...details, kind: 'document' })).toMatch(/clinical or wound/);
    expect(seriesProblem(Array.from({ length: SERIES_MAX_PHOTOS + 1 }, (_, i) => shot(i)), details)).toMatch(/at most/);
    expect(() => seriesRows([shot(1)], { ...details, consentForPhotography: false }, user)).toThrow(/consent/);
    expect(SERIES_KINDS.every(k => CONSENT_KINDS.includes(k))).toBe(true);
  });

  it('says when the series is full', () => {
    expect(seriesRoom(0)).toEqual({ left: SERIES_MAX_PHOTOS, full: null });
    expect(seriesRoom(SERIES_MAX_PHOTOS).full).toMatch(/at most 30 photos/);
  });

  it('captions count the photos', () => {
    expect(seriesCaption('2026-12-25T13:02:00Z', 3, 5)).toMatch(/^Photo series 3 of 5 · 25 Dec 2026/);
  });
});

describe('the To analyse list', () => {
  const p = (id: string, status: PatientPhoto['analysisStatus'], at: string) => ({ id, analysisStatus: status, takenAt: at });

  it('lists only photos waiting, newest first', () => {
    const list = toAnalyse([p('a', 'to_analyse', '2026-12-24T10:00:00Z'), p('b', 'analysed', '2026-12-25T10:00:00Z'), p('c', undefined, '2026-12-25T11:00:00Z'), p('d', 'to_analyse', '2026-12-25T09:00:00Z')]);
    expect(list.map(x => x.id)).toEqual(['d', 'a']);
  });

  it('ticking one off records who and when', () => {
    const c = analysedChange(user, '2026-12-25T15:00:00Z');
    expect(c).toEqual({ analysisStatus: 'analysed', analysedAt: '2026-12-25T15:00:00Z', analysedById: 'u-1', analysedByName: 'Test Doctor', updatedAt: '2026-12-25T15:00:00Z',
      analysisLog: [{ action: 'analysed', at: '2026-12-25T15:00:00Z', byId: 'u-1', byName: 'Test Doctor' }] });
  });

  it('opens the wound monitor, scar, skin-graft and burns modules with the patient chosen', () => {
    const links = analysisLinks('pt-fictional-1');
    expect(links.map(l => l.id)).toEqual(['wound-monitor', 'scar', 'skin-graft', 'burns']);
    expect(links.every(l => l.href.endsWith('?patientId=pt-fictional-1'))).toBe(true);
  });

  it('is on the Wounds & photos gallery, with the assisted review', () => {
    const g = src('domains/photos/components/PhotoGallery.tsx');
    expect(g).toMatch(/<ToAnalyseList patientId=\{patientId\} photos=\{photos\}/);
    expect(g).toContain('openAssisted(item)');
  });
});

describe('every part that reads patient photos gets series photos', () => {
  const rows = seriesRows([shot(1), shot(2)], details, user, '2026-12-25T13:10:00Z');

  it('the wound monitor photo picker (and its To analyse badge)', () => {
    const lib = libraryFrom({ photos: rows.map(r => ({ ...r, dataUrl: `${r.dataUrl}${r.id}` })) as unknown as Record<string, unknown>[] });
    expect(lib.map(l => l.key)).toEqual(expect.arrayContaining(['patientPhotos:shot-1', 'patientPhotos:shot-2']));
    expect(lib.every(l => l.toAnalyse && l.source === 'wound')).toBe(true);
    expect(src('domains/wounds/components/PatientPhotoPicker.tsx')).toContain('data-testid="library-to-analyse"');
  });

  it('the Wounds & photos gallery and the pre-surgical conference gallery (buildGallery)', () => {
    const g = buildGallery({ photos: rows, woundAssessments: [], monitoredWounds: [], graftAssessments: [] });
    expect(g.filter(i => i.source === 'patient').map(i => i.id)).toEqual(expect.arrayContaining(['shot-1', 'shot-2']));
  });

  it('the team briefing photo slides take clinical and wound photos, the only kinds a series uses', () => {
    const b = src('domains/briefing/buildBriefing.ts');
    expect(b).toContain("(x.kind === 'clinical' || x.kind === 'wound')");
    expect(src('domains/briefing/load.ts')).toContain("db.patientPhotos.where('patientId').equals(patientId)");
  });
});

describe('where the button is', () => {
  it('in the patient quick actions card and the phone More sheet, opening the camera lazily', () => {
    const page = src('domains/patients/pages/PatientDetailsPage.tsx');
    expect(page).toContain('data-testid="quick-photo-series"');
    expect(page).toContain('data-testid="more-photo-series"');
    expect(page).toContain("lazy(() => import('../../photos/components/PhotoSeriesCamera'))");
    expect(page).toMatch(/<PhotoSeriesCamera\s+patient=\{\{ id: patient\.id, name: patientFullName\(patient\)/);
  });

  it('a camera that ends while the preview starts is reported, not left half-open', () => {
    const cam = src('domains/photos/components/PhotoSeriesCamera.tsx');
    const after = cam.slice(cam.indexOf('video.current.play()'));
    expect(after.indexOf('stream.current !== s) return')).toBeGreaterThan(-1);
    expect(after.indexOf('stream.current !== s) return')).toBeLessThan(after.indexOf('setLive(true)'));
    expect(cam).toContain('The camera stopped.');
  });

  it('the camera releases itself and falls back to the phone camera', () => {
    const cam = src('domains/photos/components/PhotoSeriesCamera.tsx');
    expect(cam).toContain("document.addEventListener('visibilitychange'");
    expect(cam).toContain('getTracks().forEach(t => t.stop())');
    expect(cam).toMatch(/type="file" accept="image\/\*" capture="environment" multiple/);
    expect(cam).not.toMatch(/\bAI\b|Claude/);
  });
});

describe('the SQL', () => {
  const sql = src('../supabase/migrations/20270127100000_patient_photo_analysis.sql');
  it('only adds columns (idempotent), with a check on the status', () => {
    for (const c of ['series_id', 'analysis_status', 'analysed_at', 'analysed_by_id', 'analysed_by_name']) expect(sql).toContain(`ADD COLUMN IF NOT EXISTS ${c}`);
    expect(sql).toContain("analysis_status IN ('to_analyse', 'analysed')");
    expect(sql).not.toMatch(/DROP TABLE|DELETE FROM|UPDATE public\.patient_photos|DROP POLICY|CREATE POLICY/i);
  });
});
