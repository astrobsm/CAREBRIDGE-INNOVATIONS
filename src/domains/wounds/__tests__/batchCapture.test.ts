/**
 * "Measure several wounds": the queue, the draft kept on the device, and what
 * must be filled in before an item is saved. Pure — no database or browser.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  addItemForPhoto, addPhoto, backToList, canStartMeasuring, captureProblems, createDraft,
  defaultTarget, guessSiteFromLabel, hasUnfinishedWork, isBatchComplete, markSaved, measureItem,
  nextToMeasure, prunePhotos, queuePosition, removeItem, restoreDraft, saveProblems, savedTimeLabel,
  skipItem, startMeasuring, summariseDraft, updateItem,
  type BatchDraft, type BatchPhoto,
} from '../services/batchCapture';
import { newWoundProblem, newWoundRecord, blankNewWound } from '../services/woundRegistration';
import { assessmentFieldValues, measurementFromTraces } from '../services/assessmentForm';
import type { Trace } from '../../../services/planimetry';

const T = '2026-12-04T10:00:00.000Z';
const photo = (id: string): BatchPhoto => ({
  id, dataUrl: `data:image/jpeg;base64,${id}`, width: 1600, height: 1200, takenAt: T, detected: null,
});

/** Three photos, named and assigned: items i1 (existing w1), i2 (new), i3 (existing w1). */
function batchOfThree(): BatchDraft {
  let d = createDraft('p1', T);
  d = addPhoto(d, photo('ph1'), 'i1', T);
  d = addPhoto(d, photo('ph2'), 'i2', T);
  d = addPhoto(d, photo('ph3'), 'i3', T);
  d = updateItem(d, 'i1', { label: 'Left heel – medial', target: { kind: 'existing', woundId: 'w1' } }, T);
  d = updateItem(d, 'i2', { label: 'Wound B', target: { kind: 'new', wound: blankNewWound('2026-12-04') } }, T);
  d = updateItem(d, 'i3', { label: 'Wound C', target: { kind: 'existing', woundId: 'w1' } }, T);
  return d;
}
const W = new Set(['w1']);
const saved = (woundId = 'w1') => ({ woundId, woundLabel: 'Heel', assessmentId: 'a', areaCm2: 4.2, savedAt: T });

describe('the capture stage', () => {
  it('adds an item for every photo, unnamed, in order', () => {
    let d = createDraft('p1', T);
    d = addPhoto(d, photo('ph1'), 'i1', T);
    d = addPhoto(d, photo('ph2'), 'i2', T);
    expect(d.photos.map(p => p.id)).toEqual(['ph1', 'ph2']);
    expect(d.items.map(i => [i.id, i.photoId, i.label, i.status])).toEqual([
      ['i1', 'ph1', '', 'pending'], ['i2', 'ph2', '', 'pending'],
    ]);
  });

  it('defaults to "New wound" only when the patient has no wounds', () => {
    expect(defaultTarget(0)).toEqual({ kind: 'new', wound: {} });
    expect(defaultTarget(2)).toBeNull();
  });

  it('a name and a wound choice are required before measuring', () => {
    let d = createDraft('p1', T);
    d = addPhoto(d, photo('ph1'), 'i1', T);
    expect(captureProblems(d.items[0], W)).toEqual(['Give it a name', 'Say which wound it is']);
    expect(canStartMeasuring(d, W)).toBe(false);
    d = updateItem(d, 'i1', { label: 'Wound A', target: { kind: 'existing', woundId: 'gone' } }, T);
    expect(captureProblems(d.items[0], W)).toEqual(['The chosen wound is no longer on this patient']);
    d = updateItem(d, 'i1', { target: { kind: 'existing', woundId: 'w1' } }, T);
    expect(canStartMeasuring(d, W)).toBe(true);
    // A new wound's registration may wait for the measure step.
    d = updateItem(d, 'i1', { target: { kind: 'new', wound: {} } }, T);
    expect(canStartMeasuring(d, W)).toBe(true);
  });

  it('one photo can serve several wounds, each its own item placed after its siblings', () => {
    let d = batchOfThree();
    d = addItemForPhoto(d, 'ph1', 'i1b', T);
    expect(d.items.map(i => i.id)).toEqual(['i1', 'i1b', 'i2', 'i3']);
    expect(d.items[1].photoId).toBe('ph1');
    expect(d.photos).toHaveLength(3);
    expect(addItemForPhoto(d, 'nope', 'x', T)).toBe(d);
  });

  it('removing an item drops its photo only when no other item uses it', () => {
    let d = addItemForPhoto(batchOfThree(), 'ph1', 'i1b', T);
    d = removeItem(d, 'i1', T);
    expect(d.photos.map(p => p.id)).toEqual(['ph1', 'ph2', 'ph3']);
    d = removeItem(d, 'i1b', T);
    expect(d.photos.map(p => p.id)).toEqual(['ph2', 'ph3']);
  });

  it('a saved item cannot be removed or changed', () => {
    let d = markSaved(batchOfThree(), 'i1', saved(), T);
    expect(removeItem(d, 'i1', T).items).toHaveLength(3);
    expect(skipItem(d, 'i1', T).items[0].status).toBe('saved');
    expect(measureItem(d, 'i1', T)).toBe(d);
  });
});

describe('the measure stage', () => {
  it('walks the queue in order', () => {
    let d = startMeasuring(batchOfThree(), T);
    expect(d.stage).toBe('measure');
    expect(d.currentItemId).toBe('i1');
    expect(queuePosition(d, 'i2')).toEqual({ index: 2, total: 3 });
    d = markSaved(d, 'i1', saved(), T);
    expect(d.currentItemId).toBe('i2');
    expect(d.items[0]).toMatchObject({ status: 'saved', createdWoundId: 'w1', fields: undefined, trace: undefined });
  });

  it('a skipped item comes back once the rest are done', () => {
    let d = startMeasuring(batchOfThree(), T);
    d = skipItem(d, 'i1', T);
    expect(d.currentItemId).toBe('i2');
    d = markSaved(d, 'i2', saved(), T);
    expect(d.currentItemId).toBe('i3');
    d = markSaved(d, 'i3', saved(), T);
    expect(d.currentItemId).toBe('i1');
    expect(isBatchComplete(d)).toBe(false);
    d = markSaved(d, 'i1', saved(), T);
    expect(d.currentItemId).toBeNull();
    expect(isBatchComplete(d)).toBe(true);
  });

  it('skipping among only skipped items moves on to the next one', () => {
    let d = startMeasuring(batchOfThree(), T);
    d = skipItem(d, 'i1', T);
    d = skipItem(d, 'i2', T);
    d = skipItem(d, 'i3', T);
    expect(d.currentItemId).toBe('i1');
    d = skipItem(d, 'i1', T);
    expect(d.currentItemId).toBe('i2');
    expect(nextToMeasure(d, 'i3')?.id).toBe('i1');
  });

  it('going back to the list and returning resumes the same item', () => {
    let d = startMeasuring(batchOfThree(), T);
    d = markSaved(d, 'i1', saved(), T);
    d = backToList(d, T);
    expect(d.stage).toBe('capture');
    d = startMeasuring(d, T);
    expect(d.currentItemId).toBe('i2');
    d = measureItem(d, 'i3', T);
    expect(d).toMatchObject({ stage: 'measure', currentItemId: 'i3' });
  });

  it('saving needs an area and, for a new wound, its registration', () => {
    const d = batchOfThree();
    const [existing, fresh] = d.items;
    expect(saveProblems(existing, {})).toHaveLength(1);
    expect(saveProblems(existing, { areaCm2: 0 })[0]).toMatch(/area is required/);
    expect(saveProblems(existing, { areaCm2: 3.4 })).toEqual([]);
    expect(saveProblems(fresh, { areaCm2: 3.4 })).toEqual(['Choose whether the wound is acute or chronic.']);
    const registered = { ...fresh, target: { kind: 'new' as const, wound: { woundChronicity: 'chronic' as const, woundType: 'Venous leg ulcer', anatomicalLocation: 'Calf' } } };
    expect(saveProblems(registered, { areaCm2: 3.4 })).toEqual([]);
    // Once its wound was created, a retried save does not ask again.
    expect(saveProblems({ ...fresh, createdWoundId: 'w9' }, { areaCm2: 3.4 })).toEqual([]);
  });
});

describe('the draft kept on the device', () => {
  it('survives a round trip, work in progress included', () => {
    let d = startMeasuring(batchOfThree(), T);
    const traces: Trace[] = [{ id: 't', role: 'total', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }];
    d = updateItem(d, 'i1', {
      fields: { areaCm2: 2.5, exudateAmount: 'light' },
      trace: { traces, pxPerCm: 40, calibrationMethod: 'two_point', scaleReliable: true, scaleLine: { a: { x: 0, y: 0 }, b: { x: 80, y: 0 }, cm: 2 } },
    }, T);
    const back = restoreDraft(JSON.parse(JSON.stringify(d)));
    expect(back).toMatchObject({ stage: 'measure', currentItemId: 'i1', patientId: 'p1' });
    expect(back!.items[0].fields).toEqual({ areaCm2: 2.5, exudateAmount: 'light' });
    expect(back!.items[0].trace).toMatchObject({ traces, pxPerCm: 40, scaleReliable: true, calibrationMethod: 'two_point' });
    expect(back!.items[1].target).toEqual({ kind: 'new', wound: blankNewWound('2026-12-04') });
    expect(back!.photos).toHaveLength(3);
  });

  it('drops what is malformed instead of breaking', () => {
    expect(restoreDraft(null)).toBeNull();
    expect(restoreDraft({ version: 99, patientId: 'p1', items: [] })).toBeNull();
    const d = batchOfThree();
    const raw = JSON.parse(JSON.stringify(d));
    raw.photos[1].dataUrl = 'not an image';
    raw.items.push({ nonsense: true });
    raw.currentItemId = 'missing';
    const back = restoreDraft(raw)!;
    // i2 lost its photo, so it cannot be measured; the junk item is gone.
    expect(back.items.map(i => i.id)).toEqual(['i1', 'i3']);
    expect(back.currentItemId).toBeNull();
  });

  it('saved items need no photo, and finished batches are not offered back', () => {
    let d = markSaved(batchOfThree(), 'i1', saved(), T);
    d = prunePhotos(d);
    expect(d.photos.map(p => p.id)).toEqual(['ph2', 'ph3']);
    const back = restoreDraft(JSON.parse(JSON.stringify(d)))!;
    expect(back.items[0]).toMatchObject({ id: 'i1', status: 'saved', saved: { woundId: 'w1' } });
    expect(hasUnfinishedWork(back)).toBe(true);
    let all = markSaved(markSaved(back, 'i2', saved('w2'), T), 'i3', saved(), T);
    all = prunePhotos(all);
    expect(hasUnfinishedWork(all)).toBe(false);
    expect(restoreDraft(JSON.parse(JSON.stringify(all)))).not.toBeNull();
  });

  it('summarises for "Continue the unfinished batch"', () => {
    const d = markSaved(batchOfThree(), 'i1', saved(), '2026-12-04T13:05:00.000Z');
    expect(summariseDraft(d)).toEqual({
      patientId: 'p1', photos: 3, items: 3, saved: 1, remaining: 2, updatedAt: '2026-12-04T13:05:00.000Z',
    });
    const local = new Date(2026, 11, 4, 14, 5);
    expect(savedTimeLabel(local.toISOString(), new Date(2026, 11, 4, 18, 0))).toBe('14:05');
    expect(savedTimeLabel(local.toISOString(), new Date(2026, 11, 5, 9, 0))).toBe('4 Dec, 14:05');
    expect(savedTimeLabel('nonsense')).toBe('');
  });
});

describe('a new wound named in the batch', () => {
  it('takes its site and side from the name when they can be read', () => {
    expect(guessSiteFromLabel('Left heel – medial')).toEqual({ anatomicalLocation: 'Heel', bodySide: 'Left' });
    expect(guessSiteFromLabel('Rt lateral malleolus')).toEqual({ anatomicalLocation: 'Lateral malleolus', bodySide: 'Right' });
    expect(guessSiteFromLabel('Sacrum')).toEqual({ anatomicalLocation: 'Sacrum' });
    expect(guessSiteFromLabel('Wound A')).toEqual({});
    expect(guessSiteFromLabel('')).toEqual({});
  });

  it('is checked and recorded as "Register wound" does, named as the photo was', () => {
    expect(newWoundProblem({})).toBe('Choose whether the wound is acute or chronic.');
    expect(newWoundProblem({ woundChronicity: 'acute' })).toBe('Choose the acute wound type, or pick "Other" and describe it.');
    expect(newWoundProblem({ woundChronicity: 'acute', woundType: 'Laceration' })).toBe('Anatomical location is required.');
    const form = { woundChronicity: 'acute' as const, woundType: ' Laceration ', anatomicalLocation: 'Heel', bodySide: 'Left', cause: '  ' };
    expect(newWoundProblem(form)).toBeNull();
    const patient = { id: 'p1', registeredHospitalId: 'h1', hospitalNumber: 'UN-1' };
    expect(newWoundRecord(patient, form, { createdBy: 'u1' })).toMatchObject({
      patientId: 'p1', hospitalId: 'h1', hospitalNumber: 'UN-1', label: 'Heel Laceration',
      woundType: 'Laceration', etiology: 'Laceration', woundChronicity: 'acute', cause: undefined, createdBy: 'u1',
    });
    expect(newWoundRecord(patient, form, { label: 'Wound A' }).label).toBe('Wound A');
  });
});

describe('the shared assessment form helpers', () => {
  it('a tracing fills area, dimensions and contour from the scale', () => {
    const square: Trace[] = [{ id: 't', role: 'total', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] }];
    const r = measurementFromTraces(square, undefined, 50)!;
    const out = r.apply({ exudateAmount: 'light' });
    expect(out.areaCm2).toBeCloseTo(4, 1);
    expect(out.lengthCm).toBeGreaterThan(0);
    expect(out.exudateAmount).toBe('light');
    expect(out.contourCm).toHaveLength(4);
    // No tissue traced: earlier percentages stand.
    expect(r.apply({ granulationPct: 60 }).granulationPct).toBe(60);
    expect(measurementFromTraces([], undefined, 50)).toBeNull();
  });

  it('the saved values are the same set either way', () => {
    const v = assessmentFieldValues({ lengthCm: '2' as any, painLevel: 3, odor: true }, { areaCm2: 4, calibrationType: '', scaleReliable: false });
    expect(v).toMatchObject({ lengthCm: 2, widthCm: null, areaCm2: 4, painLevel: 3, odor: true, calibrationType: undefined, scaleReliable: false });
  });
});

describe('the batch flow reuses the single assessment', () => {
  const flow = readFileSync(join(process.cwd(), 'src/domains/wounds/components/BatchMeasureFlow.tsx'), 'utf8');
  const store = readFileSync(join(process.cwd(), 'src/domains/wounds/services/batchDraftStore.ts'), 'utf8');
  const reader = readFileSync(join(process.cwd(), 'src/domains/wounds/services/readWoundPhoto.ts'), 'utf8');
  const clinicStore = readFileSync(join(process.cwd(), 'src/domains/wounds/services/clinicPhotoStore.ts'), 'utf8');

  it('saves the same photo structure, form and wound registration', () => {
    expect(flow).toMatch(/buildTracedPhoto\(\{/);
    expect(flow).toMatch(/<AssessmentFieldsForm /);
    expect(flow).toMatch(/<NewWoundFields/);
    expect(flow).toMatch(/newWoundRecord\(patient, target\.wound/);
    expect(flow).toMatch(/onProgress=\{onTraceProgress\}/);
    // Photos are read by the shared reader (also used by Clinic photos): the traced frame's size.
    expect(flow).toMatch(/await readWoundPhoto\(file\)/);
    expect(reader).toMatch(/maxPx = TRACE_FRAME_MAX_PX/);
    expect(reader).toMatch(/prepareTraceFrame\(full, maxPx\)/);
  });

  it('keeps clinic photos in their own device-only database, never the synced one', () => {
    expect(clinicStore).toMatch(/super\(CLINIC_PHOTO_DB_NAME\)/);
    expect(clinicStore).toContain("'woundClinicPhotos'");
    expect(clinicStore).not.toMatch(/from '..\/..\/..\/database'/);
    expect(clinicStore).not.toMatch(/cloudSync|syncRecord/);
  });

  it('keeps the draft in its own device-only database, never the synced one', () => {
    expect(store).toMatch(/super\(BATCH_DRAFT_DB_NAME\)/);
    expect(store).toContain("'woundBatchDrafts'");
    expect(store).not.toMatch(/from '..\/..\/..\/database'/);
    expect(store).not.toMatch(/cloudSync|syncRecord/);
  });
});
