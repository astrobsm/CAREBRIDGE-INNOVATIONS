/**
 * Assisted review, stage 2: scar, burn and NPWT photos (fictional data only).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';

const rows = new Map<string, unknown>();
vi.mock('../../../../database', () => ({
  db: {
    woundReviews: {
      put: async (r: { id: string }) => { rows.set(r.id, structuredClone(r)); return r.id; },
      get: async (id: string) => rows.get(id),
      count: async () => rows.size,
      clear: async () => { rows.clear(); },
    },
  },
}));
vi.mock('../../../../services/cloudSyncService', () => ({ syncRecord: vi.fn(async () => undefined) }));

import { db } from '../../../../database';
import {
  BURN_REVIEW_SYSTEM_PROMPT, NPWT_REVIEW_SYSTEM_PROMPT, REVIEW_SECTIONS, SCAR_REVIEW_SYSTEM_PROMPT, WOUND_REVIEW_SYSTEM_PROMPT,
  approvedReviewPrint, buildReviewUserText, draftToText, focusOf, parseReviewReply, planHeadings, reviewSections,
  reviewSystemPrompt, reviewToPlainText, type WoundReview,
} from '../core';
import { requestWoundReview } from '../service';
import { galleryTarget, npwtTarget, scarTarget } from '../targets';
import type { ScarAssessment, ScarCase, ScarTreatment } from '../../../scar/types';
import type { NPWTSession } from '../../../npwt/types';
import type { GalleryItem } from '../../../photos/gallery';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

const patient = {
  id: 'p1', dateOfBirth: new Date('1990-03-01'), gender: 'female', chronicConditions: ['Sickle cell disease'], allergies: [],
  hospitalId: 'h1', firstName: 'Ada', lastName: 'Testperson', hospitalNumber: 'TST 0001',
} as never;

const REPLY = JSON.stringify({
  characteristics: 'Raised firm keloid beyond the original piercing margin.',
  differentials: [{ diagnosis: 'Keloid', likelihood: 'most likely', reasoning: 'Extends beyond the wound.' }],
  investigations: [],
  plan: { localCare: ['Silicone sheet nightly'], surgicalOptions: ['Excision with adjuvant steroid'] },
  redFlags: ['Ulceration'], limitations: '', confidence: 0.5,
});

describe('the questions', () => {
  it('the wound question is the owner-confirmed prompt (16 Dec 2026: eschar and foreign body added)', () => {
    expect(reviewSystemPrompt('wound')).toBe(WOUND_REVIEW_SYSTEM_PROMPT);
    expect(WOUND_REVIEW_SYSTEM_PROMPT).toMatch(/necrosis, eschar, epithelium, exposed bone, tendon or hardware\), any foreign body/);
    expect(WOUND_REVIEW_SYSTEM_PROMPT).toMatch(/escalate now, including a retained foreign body that needs removing\./);
  });

  it('every prompt is the text the owner confirmed: a change needs the owner first', () => {
    const sha = (focus: Parameters<typeof reviewSystemPrompt>[0]) => createHash('sha256').update(reviewSystemPrompt(focus)).digest('hex');
    expect({ wound: sha('wound'), scar: sha('scar'), burn: sha('burn'), npwt: sha('npwt'), graft: sha('graft'), donor: sha('donor') }).toEqual({
      wound: 'b4e8cac20e6d65348abd989f203bdcf2b5eb0d3f3a30b9d481f3501b9fad660a',
      scar: 'c217721e571e41a4b92d0aa804aa5162cca790fee15111d6d8968eeec86e7380',
      burn: 'ade39bcf34218c9c6a1a614423e79c33069280c890cf4616a6d906e51972dbfb',
      npwt: 'c54e32661d198207df5f1c507366bdd5f7b0f8d1d60097cc9baa8864284bf50d',
      graft: 'c4a4c3e8b577d3762b3d142f1371924bea08372d33e760a6bf80fc0987a37973',
      donor: '658076baa4aaae89217dbe34d27455b28d42a750dbb2b8352519eb91c17fe2e0',
    });
  });

  it('scar, burn and NPWT each have their own question, same reply shape, no provider named', () => {
    expect(reviewSystemPrompt('scar')).toBe(SCAR_REVIEW_SYSTEM_PROMPT);
    expect(reviewSystemPrompt('burn')).toBe(BURN_REVIEW_SYSTEM_PROMPT);
    expect(reviewSystemPrompt('npwt')).toBe(NPWT_REVIEW_SYSTEM_PROMPT);
    for (const p of [SCAR_REVIEW_SYSTEM_PROMPT, BURN_REVIEW_SYSTEM_PROMPT, NPWT_REVIEW_SYSTEM_PROMPT]) {
      expect(p).toMatch(/Return ONLY valid JSON, exactly this shape/);
      expect(p).toMatch(/"localCare": \["string"\]/);
      expect(p).toMatch(/never invent|Do not invent/);
      expect(p).toMatch(/Enugu/);
      expect(p).not.toMatch(/Claude|Anthropic/);
    }
    expect(SCAR_REVIEW_SYSTEM_PROMPT).toMatch(/keloid against hypertrophic/);
    expect(SCAR_REVIEW_SYSTEM_PROMPT).toMatch(/Marjolin/);
    expect(BURN_REVIEW_SYSTEM_PROMPT).toMatch(/Never estimate the total body surface area from a photograph/);
    expect(BURN_REVIEW_SYSTEM_PROMPT).toMatch(/non-accidental injury/);
    expect(NPWT_REVIEW_SYSTEM_PROMPT).toMatch(/continue, adjust or stop NPWT/);
  });

  it('focus: absent is a wound (every stage-1 review); the user text names the subject', () => {
    expect(focusOf({ sex: 'male' })).toBe('wound');
    expect(focusOf({ context: { focus: 'scar' } })).toBe('scar');
    expect(focusOf({ focus: 'nonsense' })).toBe('wound');
    expect(buildReviewUserText({ focus: 'burn' }, 2)).toMatch(/^2 photographs of the same burn, newest first\./);
    expect(buildReviewUserText({}, 1)).toMatch(/^1 photograph of the same wound/);
  });

  it('sections: only the first label and the local-care heading change; the wound keeps its own', () => {
    expect(reviewSections('wound')).toBe(REVIEW_SECTIONS);
    expect(reviewSections('scar')[0].label).toBe('Scar characteristics');
    expect(reviewSections('burn').slice(1)).toEqual(REVIEW_SECTIONS.slice(1));
    expect(planHeadings('npwt')[0]).toEqual(['localCare', 'NPWT and local care']);
    const parsed = parseReviewReply(REPLY);
    if (!parsed.ok) throw new Error('reply');
    expect(draftToText(parsed.value, 'scar').plan).toMatch(/^Scar care and non-surgical treatment:\n• Silicone sheet nightly/);
    expect(draftToText(parsed.value).plan).toMatch(/^Local wound care:/);
  });
});

describe('scar target', () => {
  const scar = {
    id: 's1', patientId: 'p1', hospitalId: 'h1', label: 'Left earlobe keloid', anatomicalSite: 'Earlobe', laterality: 'left',
    classification: { suggested: 'hypertrophic', clinician: 'keloid' }, causeOfScar: 'Ear piercing', status: 'active', createdAt: '', updatedAt: '',
  } as unknown as ScarCase;
  const img = (id: string, view: string, at: string, dataUrl = JPG) => ({ id, view, dataUrl, capturedAt: at });
  const ass = (id: string, at: string, images: unknown[], over: Partial<ScarAssessment> = {}) => ({
    id, scarId: 's1', patientId: 'p1', assessedAt: at, isBaseline: false, images, regions: [], quality: 'good', qualityReasons: [], completenessPercent: 80,
    status: 'finalized', createdAt: at, updatedAt: at, ...over,
  }) as unknown as ScarAssessment;
  const a1 = ass('a1', '2026-09-01T10:00:00Z', [img('i1', 'primary', '2026-09-01T10:00:00Z')]);
  const a2 = ass('a2', '2026-10-01T10:00:00Z', [img('i2c', 'close_up', '2026-10-01T10:00:00Z'), img('i2', 'primary', '2026-10-01T10:00:00Z')]);
  const a3 = ass('a3', '2026-11-01T10:00:00Z', [img('i3', 'primary', '2026-11-01T10:00:00Z')]);
  const a4 = ass('a4', '2026-12-01T10:00:00Z', [img('i4', 'primary', '2026-12-01T10:00:00Z')], {
    morphometry: { areaCm2: 2.4, maxLengthCm: 2.1, maxWidthCm: 1.5, limitations: ['No marker'] } as never,
    exam: { pliability: 'very_firm', itchSeverity: 'moderate', examinedBy: 'u-secret', clinicianImpression: 'Tender' },
    patientReported: { itch: 7, pain: 3, freeText: 'My name is Ada' },
  });
  const tx = [{ id: 't1', scarId: 's1', patientId: 'p1', kind: 'intralesional_steroid', dose: '20 mg', administeredAt: '2026-11-02T10:00:00Z', createdAt: '', updatedAt: '' }] as ScarTreatment[];

  it('the primary photo plus up to two earlier ones, newest first; the scar context without identity', () => {
    const t = scarTarget(patient, scar, [a1, a2, a3, a4], a4, tx)!;
    expect(t.source).toBe('scar_assessment');
    expect(t.sourceId).toBe('a4');
    expect(t.woundId).toBe('s1');
    expect(t.photos.map(p => p.id)).toEqual(['i4', 'i3', 'i2']);
    expect(t.photos[2].recordId).toBe('a2');
    expect(t.context.focus).toBe('scar');
    const scarCtx = t.context.scar as Record<string, any>;
    expect(scarCtx.classification).toBe('keloid');
    expect(scarCtx.assessment.areaCm2).toBe(2.4);
    expect(scarCtx.treatments[0]).toMatchObject({ kind: 'intralesional_steroid', dose: '20 mg' });
    const sent = JSON.stringify(t.context);
    expect(sent).not.toMatch(/Ada|Testperson|TST 0001|u-secret|My name/);
    expect(sent).not.toMatch(/base64/);
    expect(t.bodySite).toBe('Earlobe, left');
  });

  it('no photo, no review', () => {
    expect(scarTarget(patient, scar, [], ass('a0', '2026-12-01T10:00:00Z', []))).toBeNull();
  });
});

describe('NPWT target', () => {
  const session = (id: string, date: string, over: Partial<NPWTSession> = {}) => ({
    id, patientId: 'p1', hospitalId: 'h1', woundType: 'diabetic_ulcer', woundClass: 'clean_contaminated', woundLocation: 'Left foot',
    dimensions: { length: 6, width: 4, depth: 1 }, machineCode: 'M1', timerCode: 'T1', cycleType: '4_day', cycleNumber: 2, pressureSetting: 125,
    therapyMode: 'continuous', sessionDate: new Date(date), nextChangeDate: new Date(date), notificationSent: false,
    agentsUsed: { heraGel: true, honeycareGauze: false, sofratule: false, other: 'Silver foam' },
    cleaningAgents: { saline: true, woundClex: false, hydrogenPeroxide: false, povidoneIodine: false },
    materials: {}, imageBase64: JPG, woundCondition: 'improving', exudateAmount: 'moderate', exudateType: 'serous', granulationPercent: 60,
    performedBy: 'u1', performedByName: 'Nurse Test', createdAt: new Date(date), updatedAt: new Date(date), syncStatus: 'synced', ...over,
  }) as unknown as NPWTSession;
  const s1 = session('n1', '2026-11-20T10:00:00Z');
  const s2 = session('n2', '2026-11-24T10:00:00Z');
  const s3 = session('n3', '2026-11-28T10:00:00Z', { cycleNumber: 3 });
  const other = session('n4', '2026-11-26T10:00:00Z', { woundLocation: 'Sacrum' });
  const otherPatient = session('n5', '2026-11-27T10:00:00Z', { patientId: 'p2' });

  it('this photo plus earlier ones of the same site and patient; settings in the context; agents as names', () => {
    const t = npwtTarget(patient, [s1, s2, s3, other, otherPatient], s3)!;
    expect(t.source).toBe('npwt_session');
    expect(t.sourceId).toBe('n3');
    expect(t.photos.map(p => p.recordId)).toEqual(['n3', 'n2', 'n1']);
    expect(t.context.focus).toBe('npwt');
    const n = t.context.npwt as Record<string, unknown>;
    expect(n).toMatchObject({ pressureMmHg: 125, mode: 'continuous', cycle: '4_day', cycleNumber: 3, lengthCm: 6, granulationPct: 60, sessionDate: '2026-11-28T10:00:00.000Z' });
    expect(n.agentsUsed).toEqual(['heraGel', 'Silver foam']);
    expect(n.cleaningAgents).toEqual(['saline']);
    expect(JSON.stringify(t.context)).not.toMatch(/Ada|Testperson|TST 0001|Nurse Test|base64/);
  });

  it('a session without a photo has no review', () => {
    expect(npwtTarget(patient, [s1], { ...s1, imageBase64: undefined })).toBeNull();
  });
});

describe('gallery: burns are reviewed from the patient photos', () => {
  const item = { id: 'ph1', source: 'patient', takenAt: '2026-12-10T10:00:00Z', kind: 'clinical', src: PNG, thumb: PNG } as unknown as GalleryItem;
  it('a patient photo offers wound, burn or scar; a burn adds the focus', () => {
    expect(galleryTarget(patient, item)!.focusChoices).toEqual(['wound', 'burn', 'scar']);
    expect(galleryTarget(patient, item)!.context.focus).toBeUndefined();
    expect(galleryTarget(patient, item, { focus: 'burn' })!.context.focus).toBe('burn');
  });
  it('a wound-monitor or graft photo stays a wound review (no choice)', () => {
    const wm = { ...item, id: 'wa:a1:f1', source: 'wound_monitor' } as unknown as GalleryItem;
    expect(galleryTarget(patient, wm)!.focusChoices).toBeUndefined();
  });
});

describe('service: the focus decides the question and the headings', () => {
  beforeEach(async () => { await db.woundReviews.clear(); });
  const nurse = { id: 'u-n', name: 'Nurse Test', role: 'nurse' };

  it('a scar review asks the scar question and saves scar headings', async () => {
    let system = '';
    const r = await requestWoundReview({
      patientId: 'p1', source: 'scar_assessment', sourceId: 'a4', photos: [{ id: 'i4', recordId: 'a4', src: JPG }], context: { focus: 'scar' }, by: nurse,
    }, { transport: async (_i, s) => { system = s; return REPLY; } });
    expect(system).toBe(SCAR_REVIEW_SYSTEM_PROMPT);
    expect(r.review.plan).toMatch(/^Scar care and non-surgical treatment:/);
    expect(r.context.focus).toBe('scar');
  });

  it('a stage-1 wound review still asks the wound question', async () => {
    let system = '';
    await requestWoundReview({
      patientId: 'p1', source: 'wound_monitor', sourceId: 'wa1', photos: [{ id: 'f1', src: PNG }], context: { sex: 'male' }, by: nurse,
    }, { transport: async (_i, s) => { system = s; return REPLY; } });
    expect(system).toBe(WOUND_REVIEW_SYSTEM_PROMPT);
  });

  it('only an approved review prints, with the scar section names', () => {
    const base = {
      id: 'r1', patientId: 'p1', source: 'scar_assessment', sourceId: 'a4', photoRefs: [], status: 'draft', draft: {} as never,
      review: { characteristics: 'Raised keloid', differentials: '1. Keloid', investigations: '', plan: 'Silicone', redFlags: '', clinicianNote: '' },
      context: { focus: 'scar' }, requestedBy: 'u-n', requestedAt: '', createdAt: '', updatedAt: '',
    } as WoundReview;
    expect(approvedReviewPrint(base)).toBeUndefined();
    const ok = approvedReviewPrint({ ...base, status: 'approved', approvedBy: 'u-d', approvedByName: 'Dr Test', approvedRole: 'consultant', approvedAt: '2026-12-15T10:00:00Z' })!;
    expect(ok.sections.map(s => s.label)).toEqual(['Scar characteristics', 'Differential diagnosis', 'Treatment plan (holistic)']);
    expect(reviewToPlainText(base)).toMatch(/^Scar characteristics\nRaised keloid/);
  });
});

describe('wiring', () => {
  const root = resolve(__dirname, '../../../../..');
  const src = (p: string) => readFileSync(join(root, p), 'utf8');

  it('the buttons are on the Scar Monitor and the NPWT sessions; the scar PDF gets only an approved review', () => {
    const scar = src('src/domains/scar/pages/ScarMonitorPage.tsx');
    expect(scar).toMatch(/data-testid=\{`scar-assisted-review-\$\{a\.id\}`\}/);
    expect(scar).toMatch(/assistedReview: reviewed \?/);
    expect(scar).toMatch(/approvedReviewPrint\(reviewOf\.get\(a\.id\)\)/);
    expect(src('src/domains/npwt/pages/NPWTPage.tsx')).toMatch(/data-testid=\{`npwt-assisted-review-\$\{session\.id\}`\}/);
  });

  it('the stage-2 migration widens only the source check; staged copy identical', () => {
    const sql = src('supabase/migrations/20261226100000_wound_reviews_scar_npwt.sql');
    expect(sql).toMatch(/CHECK \(source IN \('wound_monitor', 'patient_photo', 'skin_graft', 'scar_assessment', 'npwt_session'\)\)/);
    expect(sql.replace(/--.*$/gm, '')).not.toMatch(/TRIGGER|POLICY|GRANT|DROP TABLE|DELETE/i);
    let staged: string | null = null;
    try { staged = readFileSync(join(root, '..', 'stage5-inputs', 'run-in-supabase-wound-reviews-scar-npwt.sql'), 'utf8'); } catch { /* not on CI */ }
    if (staged !== null) expect(staged.replace(/\r\n/g, '\n')).toBe(sql.replace(/\r\n/g, '\n'));
  });

  it('the screens never name the provider', () => {
    for (const f of ['src/domains/scar/pages/ScarMonitorPage.tsx', 'src/domains/npwt/pages/NPWTPage.tsx', 'src/domains/wounds/assisted/AssistedReviewSheet.tsx']) {
      const text = src(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text).not.toMatch(/Claude|Anthropic/);
    }
  });
});
