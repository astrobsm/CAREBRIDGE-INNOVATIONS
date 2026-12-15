/**
 * Assisted review, stage 3: skin graft and donor site photos (fictional data only).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';

const rows = new Map<string, unknown>();
vi.mock('../../../../database', () => ({
  db: {
    woundReviews: {
      put: async (r: { id: string }) => { rows.set(r.id, structuredClone(r)); return r.id; },
      clear: async () => { rows.clear(); },
    },
  },
}));
vi.mock('../../../../services/cloudSyncService', () => ({ syncRecord: vi.fn(async () => undefined) }));

import { db } from '../../../../database';
import {
  DONOR_REVIEW_SYSTEM_PROMPT, GRAFT_REVIEW_SYSTEM_PROMPT, REVIEW_FOCUS_LABEL,
  approvedReviewPrint, buildReviewUserText, focusOf, planHeadings, reviewSections, reviewSystemPrompt, type WoundReview,
} from '../core';
import { requestWoundReview } from '../service';
import { GRAFT_TRACING_COLOURS, galleryTarget, graftTarget } from '../targets';
import type { GraftPhotoAssessment, GraftSite, SkinGraftEpisode } from '../../../skin-graft/types';
import type { GalleryItem } from '../../../photos/gallery';
import { buildGallery } from '../../../photos/gallery';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const patient = {
  id: 'p1', dateOfBirth: new Date('1985-06-01'), gender: 'male', chronicConditions: ['Type 2 diabetes'], allergies: ['Penicillin'],
  hospitalId: 'h1', firstName: 'Obi', lastName: 'Testperson', hospitalNumber: 'TST 0002',
} as never;

const REPLY = JSON.stringify({
  characteristics: 'Meshed graft adherent over most of the bed; a dusky raised patch distally.',
  differentials: [{ diagnosis: 'Haematoma under the graft', likelihood: 'most likely', reasoning: 'Raised dark patch on POD 5.' }],
  investigations: ['Haemoglobin'],
  plan: { localCare: ['Nick and roll the collection'], surgicalOptions: ['Regraft any residual loss once granulating'] },
  redFlags: ['Spreading cellulitis'], limitations: '', confidence: 0.5,
});

const episode: SkinGraftEpisode = {
  id: 'e1', patientId: 'p1', hospitalId: 'h1', label: 'Leg graft', graftType: 'stsg', meshRatio: 1.5, graftThicknessMm: 0.3,
  graftedAt: '2026-12-01T09:00:00Z', status: 'monitoring', createdAt: '', updatedAt: '',
};
const recipient: GraftSite = {
  id: 's1', episodeId: 'e1', patientId: 'p1', kind: 'recipient', anatomicalLocation: 'Left leg', bodySide: 'anterior',
  baselineAreaCm2: 40, status: 'active', createdAt: '', updatedAt: '',
};
const donorSite: GraftSite = { ...recipient, id: 's2', kind: 'donor', anatomicalLocation: 'Right thigh', baselineAreaCm2: 60 };

const assess = (id: string, at: string, pod: number, extra: Partial<GraftPhotoAssessment> = {}): GraftPhotoAssessment => ({
  id, episodeId: 'e1', siteId: 's1', patientId: 'p1', kind: 'recipient', capturedAt: at, postOpDay: pod, status: 'analysed',
  imageQuality: { score: 82 } as never, photo: { imageData: PNG, hasContourOverlay: true },
  measurement: { areaCm2: 39, perimeterCm: null, lengthCm: 9, widthCm: 5, pixelsPerCm: 100, calibrationLabel: 'two-point line, 2 cm' },
  graft: {
    viableAreaCm2: 34, nonviableAreaCm2: 2, takePercent: 85, suspiciousPercent: 6, lostPercent: 9, openAreaCm2: 4,
    healedPercent: 91, confidence: 'moderate',
  },
  provenance: {} as never, createdAt: at, updatedAt: at, ...extra,
});

describe('the graft and donor questions', () => {
  it('each focus has its own question, same reply shape, no provider named', () => {
    expect(reviewSystemPrompt('graft')).toBe(GRAFT_REVIEW_SYSTEM_PROMPT);
    expect(reviewSystemPrompt('donor')).toBe(DONOR_REVIEW_SYSTEM_PROMPT);
    for (const p of [GRAFT_REVIEW_SYSTEM_PROMPT, DONOR_REVIEW_SYSTEM_PROMPT]) {
      expect(p).toMatch(/Return ONLY valid JSON, exactly this shape/);
      expect(p).toMatch(/never invent numbers/);
      expect(p).toMatch(/tracingColours/);
      expect(p).toMatch(/Enugu/);
      expect(p).not.toMatch(/Claude|Anthropic|\bAI\b/);
    }
  });

  it("the graft question states the owner's confirmed rules (15 Dec 2026)", () => {
    expect(GRAFT_REVIEW_SYSTEM_PROMPT).toMatch(/counted neither as take nor as lost/);
    expect(GRAFT_REVIEW_SYSTEM_PROMPT).toMatch(/a granulating bed where graft has gone counts as lost graft/);
    expect(GRAFT_REVIEW_SYSTEM_PROMPT).toMatch(/not the same as take/);
    expect(GRAFT_REVIEW_SYSTEM_PROMPT).toMatch(/Marjolin/);
    expect(DONOR_REVIEW_SYSTEM_PROMPT).toMatch(/"debulked" means the outer layers are off and the inner layer is still on/);
    expect(DONOR_REVIEW_SYSTEM_PROMPT).toMatch(/"bulky" means the outer dressing is still on and the donor site cannot be seen/);
  });

  it('focus, labels and headings', () => {
    expect(focusOf({ focus: 'graft' })).toBe('graft');
    expect(focusOf({ context: { focus: 'donor' } })).toBe('donor');
    expect(REVIEW_FOCUS_LABEL.donor).toBe('Skin graft donor site');
    expect(reviewSections('graft')[0].label).toBe('Skin graft characteristics');
    expect(reviewSections('donor')[0].label).toBe('Donor site characteristics');
    expect(planHeadings('graft')[0]).toEqual(['localCare', 'Graft care']);
    expect(planHeadings('donor')[0]).toEqual(['localCare', 'Donor site care']);
    expect(buildReviewUserText({ focus: 'donor' }, 1)).toMatch(/^1 photograph of the same skin graft donor site/);
  });
});

describe('graft target', () => {
  const a1 = assess('a1', '2026-12-04T10:00:00Z', 3);
  const a2 = assess('a2', '2026-12-06T10:00:00Z', 5);
  const a3 = assess('a3', '2026-12-09T10:00:00Z', 8);
  const a0 = assess('a0', '2026-12-02T10:00:00Z', 1);
  const other = { ...assess('x1', '2026-12-05T10:00:00Z', 4), siteId: 's9' };

  it('the photo plus up to two earlier ones of the same site, newest first; ids match the gallery', () => {
    const t = graftTarget(patient, episode, recipient, [a0, a1, a2, a3, other], a3)!;
    expect(t.source).toBe('skin_graft');
    expect(t.sourceId).toBe('a3');
    expect(t.woundId).toBe('s1');
    expect(t.photos.map(p => p.recordId)).toEqual(['a3', 'a2', 'a1']);
    expect(t.photos[0].id).toBe('gr:a3');
    expect(t.title).toMatch(/^Skin graft, Left leg, POD 8/);
  });

  it('sends the figures, the series, the rate and the colour legend, never the identity', () => {
    const t = graftTarget(patient, episode, recipient, [a1, a2, a3], a3, {
      fromPod: 3, toPod: 8, percentPerDay: 1.2, areaCm2PerDay: 0.4, recentPercentPerDay: 0.8,
    })!;
    const c = t.context as Record<string, any>;
    expect(c.focus).toBe('graft');
    expect(c.graft.graftType).toBe('split-thickness skin graft');
    expect(c.graft.meshRatio).toBe('1:1.5');
    expect(c.graft.baselineAreaCm2).toBe(40);
    expect(c.graft.assessment).toMatchObject({ postOpDay: 8, takePercent: 85, suspiciousPercent: 6, lostPercent: 9, closedPercent: 91, scale: 'two-point line, 2 cm' });
    expect(c.graft.series.map((p: { postOpDay: number }) => p.postOpDay)).toEqual([3, 5, 8]);
    expect(c.graft.healingRate.percentPerDay).toBe(1.2);
    expect(c.graft.tracingColours).toEqual(GRAFT_TRACING_COLOURS.recipient);
    const json = JSON.stringify(c);
    expect(json).not.toMatch(/Obi|Testperson|TST 0002|data:image/);
    expect(c.allergies).toEqual(['Penicillin']);
  });

  it('a donor site sends its dressing stage and the donor colours', () => {
    const d = assess('d1', '2026-12-08T10:00:00Z', 7, {
      siteId: 's2', kind: 'donor', graft: undefined,
      donor: { epithelializedAreaCm2: 30, openAreaCm2: 28, epithelializedPercent: 52, rawPercent: 48, dressingStage: 'debulked', confidence: 'low' },
    });
    const t = graftTarget(patient, episode, donorSite, [d], d)!;
    const c = t.context as Record<string, any>;
    expect(c.focus).toBe('donor');
    expect(c.graft.assessment).toMatchObject({ dressingStage: 'debulked', epithelialisedPercent: 52, rawPercent: 48 });
    expect(c.graft.assessment.takePercent).toBeUndefined();
    expect(c.graft.tracingColours).toEqual(GRAFT_TRACING_COLOURS.donor);
    expect(c.graft.series).toBeUndefined();
    expect(t.title).toMatch(/^Donor site, Right thigh, POD 7/);
  });

  it('no colour legend for an untraced frame; no review without a photo', () => {
    const bulky = assess('b1', '2026-12-03T10:00:00Z', 2, { photo: { imageData: PNG, hasContourOverlay: false } });
    expect((graftTarget(patient, episode, recipient, [bulky], bulky)!.context as any).graft.tracingColours).toBeUndefined();
    expect(graftTarget(patient, episode, recipient, [a1], { ...a1, photo: undefined })).toBeNull();
  });

  it("the colour legend matches the tracer's own colours", () => {
    const tracer = readFileSync(resolve(__dirname, '../../../../components/clinical/WoundTracer.tsx'), 'utf8');
    for (const side of Object.values(GRAFT_TRACING_COLOURS)) {
      for (const v of Object.values(side)) expect(tracer).toContain(`stroke: '${v.split(' ').pop()}'`);
    }
  });
});

describe('gallery: a graft photo is reviewed as a graft or a donor site', () => {
  it('the gallery item knows its site, and the review asks the right question', () => {
    const donorA = assess('d2', '2026-12-08T10:00:00Z', 7, { kind: 'donor' });
    const items = buildGallery({ photos: [], graftAssessments: [assess('a5', '2026-12-08T10:00:00Z', 7), donorA] } as never);
    const g = items.find(i => i.id === 'gr:a5')!;
    const d = items.find(i => i.id === 'gr:d2')!;
    expect(g.graftSite).toBe('recipient');
    expect(galleryTarget(patient, g)!.context.focus).toBe('graft');
    expect(galleryTarget(patient, d)!.context.focus).toBe('donor');
    expect(galleryTarget(patient, d)!.focusChoices).toBeUndefined();
    expect(galleryTarget(patient, d)!.sourceId).toBe('d2');
  });

  it('a patient photo still offers only wound, burn or scar', () => {
    const item = { id: 'ph1', source: 'patient', takenAt: '2026-12-10T10:00:00Z', kind: 'clinical', src: PNG, thumb: PNG } as unknown as GalleryItem;
    expect(galleryTarget(patient, item, { focus: 'graft' as never })!.context.focus).toBeUndefined();
  });
});

describe('service and print', () => {
  beforeEach(async () => { await db.woundReviews.clear(); });

  it('a graft review asks the graft question and saves graft headings', async () => {
    let system = '';
    const t = graftTarget(patient, episode, recipient, [assess('a3', '2026-12-09T10:00:00Z', 8)], assess('a3', '2026-12-09T10:00:00Z', 8))!;
    const r = await requestWoundReview({ ...t, by: { id: 'u-n', name: 'Nurse Test', role: 'nurse' } },
      { transport: async (_i, s) => { system = s; return REPLY; } });
    expect(system).toBe(GRAFT_REVIEW_SYSTEM_PROMPT);
    expect(r.review.plan).toMatch(/^Graft care:\n• Nick and roll the collection/);
    expect(r.status).toBe('draft');
  });

  it('only an approved review prints, with the donor section names', () => {
    const base = {
      id: 'r1', patientId: 'p1', source: 'skin_graft', sourceId: 'd1', photoRefs: [], status: 'draft', draft: {} as never,
      review: { characteristics: 'Half epithelialised', differentials: '1. Expected healing', investigations: '', plan: 'Leave the inner layer', redFlags: '', clinicianNote: '' },
      context: { focus: 'donor' }, requestedBy: 'u-n', requestedAt: '', createdAt: '', updatedAt: '',
    } as WoundReview;
    expect(approvedReviewPrint(base)).toBeUndefined();
    const ok = approvedReviewPrint({ ...base, status: 'approved', approvedBy: 'u-d', approvedByName: 'Dr Test', approvedRole: 'consultant', approvedAt: '2026-12-15T10:00:00Z' })!;
    expect(ok.sections[0].label).toBe('Donor site characteristics');
  });
});

describe('wiring', () => {
  it('the button is on each Skin Graft Monitor assessment and opens the review sheet', () => {
    const root = resolve(__dirname, '../../../../..');
    const page = readFileSync(join(root, 'src/domains/skin-graft/pages/SkinGraftMonitorPage.tsx'), 'utf8');
    expect(page).toMatch(/data-testid=\{`graft-assisted-review-\$\{a\.id\}`\}/);
    expect(page).toMatch(/graftTarget\(reviewPatient, episode, summary\.site, summary\.assessments, a, summary\.rate\)/);
    expect(page).toMatch(/<AssistedReviewSheet target=\{assistTarget\}/);
  });
});
