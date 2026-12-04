/**
 * Editing a recorded wound assessment, and never losing its photograph.
 *
 * The owner's report: a traced assessment was saved with its figures but no
 * image (the photo was only kept on the tracer's Done), and a recorded
 * assessment could not be adjusted. These cover the pure decisions behind the
 * fix and the service that stores an edit.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { store, synced, audits } = vi.hoisted(() => ({
  store: { woundAssessments: new Map<string, any>(), monitoredWounds: new Map<string, any>() },
  synced: [] as Array<[string, any]>,
  audits: [] as any[][],
}));

vi.mock('../../../database', () => {
  const table = (m: Map<string, any>) => ({
    get: async (id: string) => (m.has(id) ? structuredClone(m.get(id)) : undefined),
    put: async (r: any) => { m.set(r.id, structuredClone(r)); return r.id; },
    add: async (r: any) => { m.set(r.id, structuredClone(r)); return r.id; },
    update: async (id: string, patch: any) => { if (!m.has(id)) return 0; m.set(id, { ...m.get(id), ...patch }); return 1; },
    toArray: async () => [...m.values()].map(v => structuredClone(v)),
    where: (key: string) => ({ equals: (v: string) => ({ toArray: async () => [...m.values()].filter(x => x[key] === v).map(x => structuredClone(x)) }) }),
  });
  return { db: { woundAssessments: table(store.woundAssessments), monitoredWounds: table(store.monitoredWounds) } };
});
vi.mock('../../../services/cloudSyncService', () => ({
  syncRecord: vi.fn((t: string, r: any) => { synced.push([t, structuredClone(r)]); }),
}));
vi.mock('../../../services/auditService', () => ({
  logAuditEvent: vi.fn(async (...args: any[]) => { audits.push(args); }),
}));

import { updateAssessment, getWoundTimeline, computeHealingAnalytics } from '../services/woundMonitorService';
import {
  buildRawFramePhoto, buildTracedPhoto, decideTracePhoto, describeChange, diffAssessment,
  lastRevision, latestAssessment, photoRecordIndex, primaryPhoto, summarisePhotos, tracingKey,
  woundStatusAfterEdit,
} from '../services/assessmentEdit';
import type { Trace } from '../../../services/planimetry';
import type { WoundAssessment, WoundAssessmentPhoto } from '../monitorTypes';

const T1 = '2026-11-01T09:00:00.000Z';
const T2 = '2026-11-15T09:00:00.000Z';

const outline: Trace = { id: 't1', role: 'total', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] };
const slough: Trace = { id: 't2', role: 'slough', points: [{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 3 }] };

function assessment(over: Partial<WoundAssessment> = {}): WoundAssessment {
  return {
    id: 'a1', woundId: 'w1', patientId: 'p1', assessedBy: 'u0', assessedAt: T1,
    lengthCm: 0.5, widthCm: 0.4, areaCm2: 0.2, granulationPct: 80,
    exudateAmount: 'light', tissueTypes: ['granulation'],
    createdAt: T1, updatedAt: T1,
    ...over,
  };
}

beforeEach(() => {
  store.woundAssessments.clear();
  store.monitoredWounds.clear();
  synced.length = 0;
  audits.length = 0;
  store.monitoredWounds.set('w1', { id: 'w1', patientId: 'p1', status: 'active', createdAt: T1, updatedAt: T1 });
});

// ── The revision diff ──────────────────────────────────────────────────────

describe('diffAssessment', () => {
  it('records only the fields that changed, with before and after', () => {
    const changes = diffAssessment(assessment(), {
      areaCm2: 0.3, lengthCm: 0.5, widthCm: 0.4, exudateAmount: 'moderate', granulationPct: 80,
    });
    expect(changes).toEqual([
      { field: 'areaCm2', from: 0.2, to: 0.3 },
      { field: 'exudateAmount', from: 'light', to: 'moderate' },
    ]);
  });

  it('treats undefined, null, empty text and empty lists as the same', () => {
    const before = assessment({ clinicalDescription: undefined, infectionSigns: undefined, painLevel: undefined });
    expect(diffAssessment(before, { clinicalDescription: '', infectionSigns: [], painLevel: null })).toEqual([]);
  });

  it('compares numbers by value (the cloud returns NUMERIC as text) and times by instant', () => {
    const before = assessment({ areaCm2: '0.2' as unknown as number, assessedAt: '2026-11-01T09:00:00Z' });
    expect(diffAssessment(before, { areaCm2: 0.2, assessedAt: T1 })).toEqual([]);
  });

  it('ignores the order of tissue types and infection signs', () => {
    const before = assessment({ tissueTypes: ['granulation', 'slough'] });
    expect(diffAssessment(before, { tissueTypes: ['slough', 'granulation'] })).toEqual([]);
  });

  it('summarises photographs instead of copying the image into the history', () => {
    const photo: WoundAssessmentPhoto = { id: 'abcdef123456', imageData: 'data:image/jpeg;base64,AAAA', traces: [outline] };
    const [c] = diffAssessment(assessment(), { photos: [photo] });
    expect(c.field).toBe('photos');
    expect(c.from).toBeNull();
    expect(c.to).toBe('1 photo (abcdef12 traced)');
    expect(JSON.stringify(c)).not.toContain('base64');
    expect(summarisePhotos([])).toBeNull();
  });

  it('describes a change in plain words for the history list', () => {
    expect(describeChange({ field: 'areaCm2', from: 0.2, to: 0.3 })).toEqual({ label: 'Area (cm²)', from: '0.2', to: '0.3' });
    expect(describeChange({ field: 'odor', from: null, to: true })).toEqual({ label: 'Malodour', from: '—', to: 'Yes' });
    expect(describeChange({ field: 'painLevel', from: 2, to: 5 }).to).toBe('5/10');
  });
});

// ── Auto-heal after an edit ─────────────────────────────────────────────────

describe('woundStatusAfterEdit', () => {
  it('heals the wound when the latest assessment is corrected to an area of 0', () => {
    expect(woundStatusAfterEdit({ woundStatus: 'active', beforeArea: 0.2, afterArea: 0, isLatest: true })).toBe('healed');
  });

  it('reopens a wound that this assessment had auto-healed, when its area is corrected upwards', () => {
    expect(woundStatusAfterEdit({ woundStatus: 'healed', beforeArea: 0, afterArea: 0.4, isLatest: true })).toBe('active');
  });

  it('leaves the status alone for an older visit, an archived wound, or no change in healing', () => {
    expect(woundStatusAfterEdit({ woundStatus: 'active', beforeArea: 0.2, afterArea: 0, isLatest: false })).toBeNull();
    expect(woundStatusAfterEdit({ woundStatus: 'archived', beforeArea: 0.2, afterArea: 0, isLatest: true })).toBeNull();
    expect(woundStatusAfterEdit({ woundStatus: 'active', beforeArea: 0.2, afterArea: 0.3, isLatest: true })).toBeNull();
    // Healed by hand with an open area on record: an edit does not undo the clinician's decision.
    expect(woundStatusAfterEdit({ woundStatus: 'healed', beforeArea: 0.2, afterArea: 0.3, isLatest: true })).toBeNull();
    // No area is not an area of 0.
    expect(woundStatusAfterEdit({ woundStatus: 'active', beforeArea: 0.2, afterArea: null, isLatest: true })).toBeNull();
  });
});

// ── updateAssessment ────────────────────────────────────────────────────────

describe('updateAssessment', () => {
  it('stores the change, records a revision of the changed fields only, and syncs both records', async () => {
    store.woundAssessments.set('a1', assessment());
    const { assessment: saved, changes } = await updateAssessment(
      'a1',
      { areaCm2: 0.3, lengthCm: 0.5, exudateAmount: 'moderate' },
      { by: 'u1', byName: 'Kene Eze', reason: 'Outline re-traced' },
    );

    expect(changes.map(c => c.field)).toEqual(['areaCm2', 'exudateAmount']);
    expect(saved.areaCm2).toBe(0.3);
    expect(saved.updatedAt).not.toBe(T1);
    expect(saved.revisions).toHaveLength(1);
    expect(saved.revisions![0]).toMatchObject({ by: 'u1', byName: 'Kene Eze', reason: 'Outline re-traced', changes });
    // Identity and the original assessor never change.
    expect(saved).toMatchObject({ id: 'a1', woundId: 'w1', patientId: 'p1', assessedBy: 'u0', createdAt: T1 });

    expect(store.woundAssessments.get('a1').areaCm2).toBe(0.3);
    expect(synced.map(([t]) => t)).toEqual(['woundAssessments', 'monitoredWounds']);
    expect(synced[0][1].revisions).toHaveLength(1);
    expect(store.monitoredWounds.get('w1').updatedAt).toBe(saved.updatedAt);
    expect(audits[0]).toEqual(['u1', 'update', 'wound_assessment', 'a1', {
      oldValue: { areaCm2: 0.2, exudateAmount: 'light' },
      newValue: { areaCm2: 0.3, exudateAmount: 'moderate', reason: 'Outline re-traced' },
    }]);
  });

  it('appends to the history on a second edit', async () => {
    store.woundAssessments.set('a1', assessment());
    await updateAssessment('a1', { areaCm2: 0.3 }, { by: 'u1' });
    const { assessment: saved } = await updateAssessment('a1', { painLevel: 4 }, { by: 'u2' });
    expect(saved.revisions!.map(r => r.by)).toEqual(['u1', 'u2']);
    expect(lastRevision(saved)!.changes).toEqual([{ field: 'painLevel', from: null, to: 4 }]);
  });

  it('writes nothing when nothing changed', async () => {
    store.woundAssessments.set('a1', assessment());
    const { changes } = await updateAssessment('a1', { areaCm2: 0.2, exudateAmount: 'light' }, { by: 'u1', reason: 'checked' });
    expect(changes).toEqual([]);
    expect(synced).toEqual([]);
    expect(audits).toEqual([]);
    expect(store.woundAssessments.get('a1').revisions).toBeUndefined();
  });

  it('never takes identity, timestamps or history from the patch', async () => {
    store.woundAssessments.set('a1', assessment());
    const { assessment: saved } = await updateAssessment('a1', {
      areaCm2: 0.3, woundId: 'other', patientId: 'other', createdAt: 'x', revisions: [],
    } as any, {});
    expect(saved).toMatchObject({ woundId: 'w1', patientId: 'p1', createdAt: T1 });
    expect(saved.revisions).toHaveLength(1);
  });

  it('auto-heals when the latest assessment is corrected to 0, and reopens when corrected back', async () => {
    store.woundAssessments.set('a0', assessment({ id: 'a0', assessedAt: T1, areaCm2: 1 }));
    store.woundAssessments.set('a1', assessment({ id: 'a1', assessedAt: T2, areaCm2: 0.2 }));

    await updateAssessment('a1', { areaCm2: 0 }, { by: 'u1' });
    expect(store.monitoredWounds.get('w1').status).toBe('healed');

    await updateAssessment('a1', { areaCm2: 0.2 }, { by: 'u1' });
    expect(store.monitoredWounds.get('w1').status).toBe('active');

    // An older visit corrected to 0 does not heal the wound today.
    await updateAssessment('a0', { areaCm2: 0 }, { by: 'u1' });
    expect(store.monitoredWounds.get('w1').status).toBe('active');
  });

  it('the healing analytics read the corrected figures', async () => {
    store.woundAssessments.set('a0', assessment({ id: 'a0', assessedAt: T1, areaCm2: 4 }));
    store.woundAssessments.set('a1', assessment({ id: 'a1', assessedAt: T2, areaCm2: 2 }));
    expect(computeHealingAnalytics(await getWoundTimeline('w1')).percentAreaReduction).toBeCloseTo(50);
    await updateAssessment('a1', { areaCm2: 1 }, { by: 'u1' });
    expect(computeHealingAnalytics(await getWoundTimeline('w1')).percentAreaReduction).toBeCloseTo(75);
  });

  it('refuses an assessment that does not exist', async () => {
    await expect(updateAssessment('missing', { areaCm2: 1 }, {})).rejects.toThrow(/not found/);
  });

  it('loads and edits an old assessment with no photos and no history', async () => {
    const old = assessment();
    delete (old as any).photos;
    delete (old as any).revisions;
    store.woundAssessments.set('a1', old);
    const [loaded] = await getWoundTimeline('w1');
    expect(primaryPhoto(loaded)).toBeNull();
    expect(lastRevision(loaded)).toBeNull();
    const photo: WoundAssessmentPhoto = { id: 'p1', imageData: 'data:image/jpeg;base64,AAAA' };
    const { assessment: saved } = await updateAssessment('a1', { photos: [photo] }, { by: 'u1' });
    expect(saved.photos).toEqual([photo]);
    expect(saved.revisions![0].changes[0]).toMatchObject({ field: 'photos', from: null });
  });
});

// ── Never losing the traced image ───────────────────────────────────────────

describe('decideTracePhoto: leaving "Trace the margin" without Done', () => {
  const live = { traces: [outline, slough], remainder: 'granulation' as const, pxPerCm: 40 };

  it('applies a traced outline that no photo shows yet', () => {
    expect(decideTracePhoto({ live, appliedKey: null, hasFrame: true, hasPhoto: false })).toBe('apply-trace');
    // An earlier photo (e.g. from Auto measure) does not stand for a new tracing.
    expect(decideTracePhoto({ live, appliedKey: null, hasFrame: true, hasPhoto: true })).toBe('apply-trace');
  });

  it('keeps the photo when it already shows this exact tracing (Done, or reopened unchanged)', () => {
    expect(decideTracePhoto({ live, appliedKey: tracingKey(live), hasFrame: true, hasPhoto: true })).toBe('keep');
  });

  it('re-applies when the tracing, the remainder or the scale changed after Done', () => {
    const appliedKey = tracingKey(live);
    expect(decideTracePhoto({ live: { ...live, traces: [outline] }, appliedKey, hasFrame: true, hasPhoto: true })).toBe('apply-trace');
    expect(decideTracePhoto({ live: { ...live, remainder: 'slough' }, appliedKey, hasFrame: true, hasPhoto: true })).toBe('apply-trace');
    expect(decideTracePhoto({ live: { ...live, pxPerCm: 41 }, appliedKey, hasFrame: true, hasPhoto: true })).toBe('apply-trace');
  });

  it('with no outline, keeps the captured frame rather than nothing', () => {
    const none = { traces: [slough], pxPerCm: 40 };
    expect(decideTracePhoto({ live: none, appliedKey: null, hasFrame: true, hasPhoto: false })).toBe('raw-frame');
    expect(decideTracePhoto({ live: null, appliedKey: null, hasFrame: true, hasPhoto: false })).toBe('raw-frame');
    expect(decideTracePhoto({ live: none, appliedKey: null, hasFrame: true, hasPhoto: true })).toBe('keep');
    expect(decideTracePhoto({ live: null, appliedKey: null, hasFrame: false, hasPhoto: false })).toBe('keep');
  });
});

describe('the stored traced photo', () => {
  const base = {
    id: 'ph1', takenAt: T1, traces: [outline, slough], remainder: 'granulation' as const,
    sourceImageData: 'data:image/jpeg;base64,SRC', widthPx: 1600, heightPx: 1200,
    pixelsPerCm: 40, calibrationMethod: 'two_point', scaleReliable: true,
    scaleLine: { a: { x: 0, y: 0 }, b: { x: 80, y: 0 }, cm: 2 },
  };

  it('keeps the annotated frame, the plain frame, the traces, scale and scale line', () => {
    const p = buildTracedPhoto({ ...base, annotatedDataUrl: 'data:image/jpeg;base64,ANN' });
    expect(p).toMatchObject({
      id: 'ph1', imageData: 'data:image/jpeg;base64,ANN', sourceImageData: 'data:image/jpeg;base64,SRC',
      hasContourOverlay: true, contourPointCount: 3, traces: [outline, slough], tissueRemainder: 'granulation',
      pixelsPerCm: 40, widthPx: 1600, heightPx: 1200, scaleLine: base.scaleLine, scaleReliable: true,
    });
  });

  it('falls back to the plain frame, flagged as carrying no outline, when no snapshot could be taken', () => {
    const p = buildTracedPhoto({ ...base, annotatedDataUrl: null });
    expect(p.imageData).toBe(base.sourceImageData);
    expect(p.hasContourOverlay).toBe(false);
    expect(p.traces).toEqual([outline, slough]);
  });

  it('keeps a frame with nothing traced as a raw photo', () => {
    const p = buildRawFramePhoto({ ...base });
    expect(p).toMatchObject({ imageData: base.sourceImageData, sourceImageData: base.sourceImageData, hasContourOverlay: false });
    expect(p.traces).toBeUndefined();
  });
});

// ── Choosing the photo shown ────────────────────────────────────────────────

describe('photo selection for the latest panel and the timeline', () => {
  it('shows the first photo with an image, or none', () => {
    const empty: WoundAssessmentPhoto = { id: 'e' };
    const real: WoundAssessmentPhoto = { id: 'r', url: 'https://x/y.jpg' };
    expect(primaryPhoto(assessment({ photos: [empty, real] }))).toBe(real);
    expect(primaryPhoto(assessment({ photos: [] }))).toBeNull();
    expect(primaryPhoto(assessment())).toBeNull();
    expect(primaryPhoto(null)).toBeNull();
  });

  it('the latest panel shows the newest dated assessment', () => {
    const list = [assessment({ id: 'x', assessedAt: undefined }), assessment({ id: 'y', assessedAt: T2 })];
    expect(latestAssessment(list)!.id).toBe('y');
    expect(latestAssessment([])).toBeUndefined();
  });

  it('opens the viewer at that assessment\'s photo', () => {
    const records = [
      { photo: { id: 'p0' }, assessment: { id: 'a0' } },
      { photo: { id: 'p1' }, assessment: { id: 'a1' } },
    ];
    expect(photoRecordIndex(records, 'a1', 'p1')).toBe(1);
    expect(photoRecordIndex(records, 'a1', 'p0')).toBe(-1);
  });
});
