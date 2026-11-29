import { describe, it, expect } from 'vitest';
import type { PatientPhoto } from '../records';
import { CONSENT_KINDS } from '../records';
import { buildGallery, dataUrlBytes, filterGallery, fitToCap, groupByDay, photoProblem, PHOTO_MAX_BYTES, type EdgeCompressor } from '../gallery';

const IMG = 'data:image/jpeg;base64,AAAA';
const photo = (id: string, takenAt: Date, extra: Partial<PatientPhoto> = {}): PatientPhoto => ({
  id, patientId: 'P1', takenAt: takenAt.toISOString(), kind: 'clinical', consentForPhotography: true, dataUrl: IMG, thumbDataUrl: `${IMG}T`,
  authorId: 'u', createdAt: takenAt.toISOString(), updatedAt: takenAt.toISOString(), ...extra,
});
const d = (day: number, h = 9) => new Date(2026, 10, day, h, 0);

describe('buildGallery', () => {
  const items = buildGallery({
    photos: [
      photo('p1', d(20), { problemId: 'prob1', bodySite: 'Left leg', view: 'anterior' }),
      photo('p2', d(22, 15), { kind: 'lab_slip', investigationId: 'inv1' }),
      photo('bad', d(22), { dataUrl: '' }),
    ],
    woundAssessments: [
      { id: 'wa1', woundId: 'w1', patientId: 'P1', assessedAt: d(21).toISOString(), photos: [{ id: 'ph', imageData: IMG, caption: 'Day 3' }, { id: 'none' }] },
    ] as never,
    monitoredWounds: [{ id: 'w1', label: 'Sacral ulcer' }],
    graftAssessments: [{ id: 'g1', patientId: 'P1', kind: 'recipient', capturedAt: d(22, 10).toISOString(), postOpDay: 5, photo: { imageData: IMG } }] as never,
  });

  it('shows patient photos and, read-only, wound-monitor and graft photos, newest first', () => {
    expect(items.map(i => i.id)).toEqual(['p2', 'gr:g1', 'wa:wa1:ph', 'p1']);
    expect(items.find(i => i.id === 'p1')).toMatchObject({ source: 'patient', readOnly: false, label: 'Left leg · anterior', problemId: 'prob1', thumb: `${IMG}T` });
    expect(items.find(i => i.id === 'wa:wa1:ph')).toMatchObject({ source: 'wound_monitor', readOnly: true, kind: 'wound', label: 'Wound monitor · Sacral ulcer', caption: 'Day 3' });
    expect(items.find(i => i.id === 'gr:g1')).toMatchObject({ source: 'skin_graft', readOnly: true, label: 'Skin graft · graft · POD 5' });
  });
  it('filters by problem and kind', () => {
    expect(filterGallery(items, { problemId: 'prob1' }).map(i => i.id)).toEqual(['p1']);
    expect(filterGallery(items, { kind: 'wound' }).map(i => i.id)).toEqual(['gr:g1', 'wa:wa1:ph']);
    expect(filterGallery(items, { kind: '' })).toHaveLength(4);
  });
  it('groups by calendar day, newest day first', () => {
    const days = groupByDay(items);
    expect(days.map(x => x.day)).toEqual(['2026-11-22', '2026-11-21', '2026-11-20']);
    expect(days[0].items.map(i => i.id)).toEqual(['p2', 'gr:g1']);
  });
});

describe('size cap', () => {
  it('counts base64 bytes', () => {
    expect(dataUrlBytes('data:image/jpeg;base64,AAAA')).toBe(3);
    expect(dataUrlBytes('data:image/jpeg;base64,AA==')).toBe(1);
  });
  it('steps down the ladder until the photo fits', async () => {
    const calls: Array<[number, number]> = [];
    const big = 'A'.repeat(Math.ceil((PHOTO_MAX_BYTES + 10_000) * 4 / 3));
    const fake: EdgeCompressor = async (_src, edge, q) => {
      calls.push([edge, q]);
      return { dataUrl: `data:image/jpeg;base64,${edge >= 1280 ? big : 'AAAA'}`, width: edge, height: edge / 2 };
    };
    const out = await fitToCap('src', fake);
    expect(calls).toEqual([[1600, 0.8], [1600, 0.7], [1280, 0.7], [1024, 0.65]]);
    expect(out).toMatchObject({ width: 1024, bytes: 3 });
  });
  it('the first step is kept when it already fits', async () => {
    const out = await fitToCap('src', async (_s, edge) => ({ dataUrl: 'data:image/jpeg;base64,AAAA', width: edge, height: 1 }));
    expect(out.width).toBe(1600);
  });
});

describe('photoProblem', () => {
  const ok = photo('x', d(20));
  it('needs an image, a date, and consent for clinical and wound photos', () => {
    expect(photoProblem(ok, CONSENT_KINDS)).toBeNull();
    expect(photoProblem({ ...ok, consentForPhotography: false }, CONSENT_KINDS)).toMatch(/consent/);
    expect(photoProblem({ ...ok, kind: 'wound', consentForPhotography: false }, CONSENT_KINDS)).toMatch(/consent/);
    expect(photoProblem({ ...ok, kind: 'lab_slip', consentForPhotography: false }, CONSENT_KINDS)).toBeNull();
    expect(photoProblem({ ...ok, dataUrl: 'http://x' }, CONSENT_KINDS)).toBe('No image');
    expect(photoProblem({ ...ok, takenAt: 'nope' }, CONSENT_KINDS)).toMatch(/date/);
  });
});

describe('a progress entry may be photos only', () => {
  it('is accepted with photos and nothing else, refused with neither', async () => {
    const { progressEntryProblem } = await import('../../clinical/clerking/problemTracking');
    const base = { patientId: 'P1', at: new Date(2026, 10, 20).toISOString(), kind: 'note' as const };
    expect(progressEntryProblem({ ...base, photoIds: ['ph1'] })).toBeNull();
    expect(progressEntryProblem(base)).toBe('Write the note');
    expect(progressEntryProblem({ ...base, kind: 'review' })).toBe('Nothing to record');
  });
});
