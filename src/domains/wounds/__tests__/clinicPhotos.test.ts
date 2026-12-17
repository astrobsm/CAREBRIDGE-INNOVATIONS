import { describe, expect, it } from 'vitest';
import {
  addClinicPhoto, assignProblems, createSet, idPhotoOf, isEmptySet, markIdPhoto, mergeSetIntoDraft,
  removeClinicPhoto, restoreSet, setPhotoNote, splitSetAt, takenTimeLabel, woundPhotosOf,
} from '../services/clinicPhotos';
import { addPhoto, createDraft, markSaved, type BatchPhoto } from '../services/batchCapture';

const T0 = '2026-12-17T09:00:00.000Z';
const T1 = '2026-12-17T09:05:00.000Z';

const photo = (id: string, takenAt = T0): BatchPhoto => ({
  id, dataUrl: `data:image/jpeg;base64,${id}`, width: 400, height: 300, takenAt, detected: null,
});

let seq = 0;
const nextId = () => `item-${++seq}`;

/** A set of: folder photo, then wounds w1, w2 (notes as given). */
function sampleSet(notes: [string, string] = ['', '']) {
  let s = createSet('set-1', T0);
  s = addClinicPhoto(s, photo('w1'), false, T0);
  s = addClinicPhoto(s, photo('w2', T1), false, T1);
  s = addClinicPhoto(s, photo('id1'), true, T1);
  s = setPhotoNote(s, 'w1', notes[0], T1);
  s = setPhotoNote(s, 'w2', notes[1], T1);
  return s;
}

describe('clinic photo sets', () => {
  it('keeps the folder photo first, and only one', () => {
    let s = sampleSet();
    expect(s.photos.map(p => p.id)).toEqual(['id1', 'w1', 'w2']);
    s = addClinicPhoto(s, photo('id2'), true, T1);
    expect(s.photos.map(p => p.id)).toEqual(['id2', 'w1', 'w2']);
    expect(idPhotoOf(s)?.id).toBe('id2');
    expect(woundPhotosOf(s).map(p => p.id)).toEqual(['w1', 'w2']);
  });

  it('marks a wound photo as the folder photo (and back)', () => {
    let s = sampleSet();
    s = markIdPhoto(s, 'w2', true, T1);
    expect(s.photos.map(p => [p.id, p.isIdPhoto])).toEqual([['w2', true], ['id1', false], ['w1', false]]);
    s = markIdPhoto(s, 'w2', false, T1);
    expect(idPhotoOf(s)).toBeUndefined();
  });

  it('splits a set when "Next patient" was forgotten', () => {
    const s = sampleSet();
    expect(splitSetAt(s, 'id1', 'set-2', T1)).toBeNull();
    const [a, b] = splitSetAt(s, 'w2', 'set-2', T1)!;
    expect(a.photos.map(p => p.id)).toEqual(['id1', 'w1']);
    expect(b.id).toBe('set-2');
    expect(b.photos.map(p => p.id)).toEqual(['w2']);
    expect(b.createdAt).toBe(T1);
  });

  it('cannot be assigned without a wound photo', () => {
    let s = createSet('s', T0);
    expect(isEmptySet(s)).toBe(true);
    s = addClinicPhoto(s, photo('id1'), true, T0);
    expect(assignProblems(s)).toHaveLength(1);
    s = addClinicPhoto(s, photo('w1'), false, T0);
    expect(assignProblems(s)).toEqual([]);
    s = removeClinicPhoto(s, 'w1', T0);
    expect(assignProblems(s)).toHaveLength(1);
  });

  it('labels when the photos were taken', () => {
    const today = new Date(T0);
    const one = addClinicPhoto(createSet('s', T0), photo('a', T0), false, T0);
    expect(takenTimeLabel(one, today)).toMatch(/^\d\d:\d\d$/);
    expect(takenTimeLabel(sampleSet(), today)).toMatch(/^\d\d:\d\d–\d\d:\d\d$/);
    expect(takenTimeLabel(sampleSet(), new Date('2026-12-20T09:00:00Z'))).toMatch(/^17 Dec, /);
  });
});

describe('moving a set into the patient batch', () => {
  it('adds the wound photos only, named from their notes', () => {
    const d = mergeSetIntoDraft(null, sampleSet(['Left heel', '']), 'pat-1', 2, T1, nextId);
    expect(d.patientId).toBe('pat-1');
    expect(d.stage).toBe('capture');
    expect(d.photos.map(p => p.id)).toEqual(['w1', 'w2']);
    expect(d.photos[0]).not.toHaveProperty('isIdPhoto');
    expect(d.photos[0]).not.toHaveProperty('note');
    expect(d.items.map(i => i.label)).toEqual(['Left heel', '']);
    // The patient has wounds already: which one is chosen when naming.
    expect(d.items.every(i => i.target === null)).toBe(true);
  });

  it('starts "New wound" with the site read from the note when the patient has none', () => {
    const d = mergeSetIntoDraft(null, sampleSet(['Left heel', '']), 'pat-1', 0, T1, nextId);
    expect(d.items[0].target).toMatchObject({ kind: 'new', wound: { bodySide: 'Left' } });
    expect(d.items[1].target).toEqual({ kind: 'new', wound: {} });
  });

  it('joins an unfinished batch, and never adds a photo twice', () => {
    let existing = createDraft('pat-1', T0);
    existing = addPhoto(existing, photo('old'), 'old-item', T0, null);
    existing = { ...existing, stage: 'measure' };
    const once = mergeSetIntoDraft(existing, sampleSet(), 'pat-1', 1, T1, nextId);
    expect(once.photos.map(p => p.id)).toEqual(['old', 'w1', 'w2']);
    expect(once.stage).toBe('capture');
    const twice = mergeSetIntoDraft(once, sampleSet(), 'pat-1', 1, T1, nextId);
    expect(twice.items).toHaveLength(3);
  });

  it('keeps saved items of the batch as they are', () => {
    let existing = createDraft('pat-1', T0);
    existing = addPhoto(existing, photo('old'), 'old-item', T0, null);
    existing = markSaved(existing, 'old-item', { woundId: 'w', woundLabel: 'W', assessmentId: 'a', areaCm2: 2, savedAt: T0 }, T0);
    const d = mergeSetIntoDraft(existing, sampleSet(), 'pat-1', 1, T1, nextId);
    expect(d.items[0].status).toBe('saved');
    expect(d.items.slice(1).every(i => i.status === 'pending')).toBe(true);
  });

  it("refuses another patient's batch", () => {
    const other = createDraft('pat-2', T0);
    expect(() => mergeSetIntoDraft(other, sampleSet(), 'pat-1', 0, T1, nextId)).toThrow();
  });
});

describe('the stored set', () => {
  it('round-trips', () => {
    const s = sampleSet(['a', 'b']);
    expect(restoreSet(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('drops what is malformed', () => {
    expect(restoreSet(null)).toBeNull();
    expect(restoreSet({ version: 99, id: 'x', photos: [] })).toBeNull();
    const raw = JSON.parse(JSON.stringify(sampleSet()));
    raw.photos.push({ id: 'bad', dataUrl: 'javascript:alert(1)', width: 1, height: 1 });
    raw.photos.push({ id: 'bad2', dataUrl: 'data:image/png;base64,x', width: 0, height: 1 });
    expect(restoreSet(raw)!.photos.map(p => p.id)).toEqual(['id1', 'w1', 'w2']);
    expect(restoreSet({ ...raw, photos: [raw.photos[3]] })).toBeNull();
  });

  it('keeps one folder photo, first', () => {
    const raw = JSON.parse(JSON.stringify(sampleSet()));
    raw.photos = [raw.photos[1], { ...raw.photos[2], isIdPhoto: true }, raw.photos[0]];
    const s = restoreSet(raw)!;
    expect(s.photos.map(p => [p.id, p.isIdPhoto])).toEqual([['w2', true], ['w1', false], ['id1', false]]);
  });
});
