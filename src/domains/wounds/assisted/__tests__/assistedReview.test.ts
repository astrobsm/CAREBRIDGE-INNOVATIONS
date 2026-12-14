import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';

// An in-memory stand-in for the woundReviews table.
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
  WOUND_REVIEW_SYSTEM_PROMPT, approveReview, assistedReviewFailure, buildReviewContext, canApproveWoundReview,
  canRequestWoundReview, currentReviewOf, discardReview, draftToText, editReview, parseReviewReply, reviewToPlainText,
  type WoundReview,
} from '../core';
import { requestWoundReview, saveReviewEdits, approveWoundReview } from '../service';
import { ageInYears, gallerySourceOf, woundMonitorTarget } from '../targets';

// Fictional data only.
const REPLY = JSON.stringify({
  characteristics: 'Sacral wound about 4 x 3 cm with 60% slough and 40% granulation; moderate serous exudate; periwound darker and indurated.',
  differentials: [
    { diagnosis: 'Category 3 pressure injury', likelihood: 'most likely', reasoning: 'Sacral site, immobile older adult.' },
    { diagnosis: 'Marjolin ulcer', likelihood: 'must exclude', reasoning: 'Only if non-healing for months; biopsy the edge.' },
    { diagnosis: 'Infected ulcer', likelihood: 'possible', reasoning: 'Induration and odour.' },
  ],
  investigations: ['Full blood count', 'Random blood glucose'],
  plan: { localCare: ['Sharp debridement of slough', 'Honey dressing daily'], nutrition: ['Protein 1.2-1.5 g/kg/day'], followUp: ['Review in 1 week'] },
  redFlags: ['Spreading redness or fever'],
  limitations: 'No scale in the photo.',
  confidence: 0.62,
});
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const nurse = { id: 'u-n', name: 'Nurse Test', role: 'nurse' };
const doctor = { id: 'u-d', name: 'Dr Test', role: 'consultant' };

const draft = () => { const p = parseReviewReply(REPLY); if (!p.ok) throw new Error(p.error); return p.value; };
const review = (o: Partial<WoundReview> = {}): WoundReview => {
  const d = draft();
  return {
    id: 'r1', patientId: 'p1', source: 'wound_monitor', sourceId: 'wa1', photoRefs: [{ id: 'ph1' }], status: 'draft',
    draft: d, review: draftToText(d), context: {}, requestedBy: 'u-n', requestedAt: '2026-12-14T10:00:00Z',
    createdAt: '2026-12-14T10:00:00Z', updatedAt: '2026-12-14T10:00:00Z', ...o,
  };
};

describe('roles', () => {
  it('doctors approve; nurses request and edit but do not approve (owner, 14 Dec 2026)', () => {
    for (const r of ['super_admin', 'consultant', 'surgeon', 'plastic_surgeon', 'senior_registrar', 'registrar', 'resident', 'medical_officer', 'doctor']) {
      expect(canApproveWoundReview(r)).toBe(true);
      expect(canRequestWoundReview(r)).toBe(true);
    }
    for (const r of ['nurse', 'house_officer', 'hospital_admin']) {
      expect(canApproveWoundReview(r)).toBe(false);
      expect(canRequestWoundReview(r)).toBe(true);
    }
    for (const r of ['accountant', 'driver', 'pharmacist', null, undefined]) {
      expect(canApproveWoundReview(r)).toBe(false);
      expect(canRequestWoundReview(r)).toBe(false);
    }
  });

  it('the SQL approver list is the app list', () => {
    const sql = readFileSync(resolve(__dirname, '../../../../../supabase/migrations/20261223100000_wound_reviews.sql'), 'utf8');
    const m = sql.match(/AND u\.role::text IN \(([^)]+)\)/);
    const list = m![1].match(/'([a-z_]+)'/g)!.map(x => x.slice(1, -1)).sort();
    expect(list).toEqual(['super_admin', 'consultant', 'surgeon', 'plastic_surgeon', 'senior_registrar', 'registrar', 'resident', 'medical_officer', 'doctor'].sort());
  });
});

describe('the question', () => {
  it('asks for characteristics, differentials (with malignancy to exclude) and a holistic plan, conservatively', () => {
    for (const s of ['CHARACTERISTICS', 'DIFFERENTIAL DIAGNOSIS', 'HOLISTIC TREATMENT PLAN', 'RED FLAGS', "Marjolin", 'Buruli', 'sickle cell', 'Fitzpatrick V–VI', 'never invent numbers', 'Be conservative']) {
      expect(WOUND_REVIEW_SYSTEM_PROMPT).toContain(s);
    }
  });

  it('the context carries clinical facts, never a name or hospital number', () => {
    const t = woundMonitorTarget(
      { id: 'p1', dateOfBirth: new Date('1950-06-01'), gender: 'male', chronicConditions: ['Diabetes mellitus'], allergies: ['Penicillin'],
        // extra fields a real patient carries must not leak
        ...({ firstName: 'Ada', lastName: 'Testperson', hospitalNumber: 'TST 0001' } as object) } as never,
      { id: 'w1', patientId: 'p1', woundType: 'Pressure injury', anatomicalLocation: 'Sacrum', createdAt: '', updatedAt: '' } as never,
      [
        { id: 'a2', woundId: 'w1', patientId: 'p1', assessedAt: '2026-12-14T09:00:00Z', areaCm2: 12, photos: [{ id: 'f2', imageData: PNG }], createdAt: '', updatedAt: '' },
        { id: 'a1', woundId: 'w1', patientId: 'p1', assessedAt: '2026-12-01T09:00:00Z', areaCm2: 15, photos: [{ id: 'f1', imageData: PNG }], createdAt: '', updatedAt: '' },
        { id: 'a0', woundId: 'w1', patientId: 'p1', assessedAt: '2026-11-20T09:00:00Z', photos: [], createdAt: '', updatedAt: '' },
      ],
      { id: 'a2', woundId: 'w1', patientId: 'p1', assessedAt: '2026-12-14T09:00:00Z', areaCm2: 12, photos: [{ id: 'f2', imageData: PNG }], createdAt: '', updatedAt: '' },
      { status: 'improving', percentAreaReduction: 20, velocityCm2PerWeek: -1.5, assessmentCount: 2 },
    )!;
    expect(t.photos.map(p => p.id)).toEqual(['f2', 'f1']);
    expect(t.sourceId).toBe('a2');
    const json = JSON.stringify(t.context);
    expect(json).not.toMatch(/Ada|Testperson|TST 0001/);
    expect(t.context).toMatchObject({ sex: 'male', conditions: ['Diabetes mellitus'], allergies: ['Penicillin'], wound: { type: 'Pressure injury', site: 'Sacrum' }, assessment: { areaCm2: 12 }, trend: { status: 'improving' } });
    expect(buildReviewContext({ wound: { type: '', site: undefined } })).toEqual({});
  });

  it('age in whole years; gallery photos map to their own record', () => {
    expect(ageInYears('1950-12-15', new Date('2026-12-14'))).toBe(75);
    expect(ageInYears('1950-12-14', new Date('2026-12-14'))).toBe(76);
    expect(ageInYears(null)).toBeNull();
    expect(gallerySourceOf({ id: 'wa:a2:f2', source: 'wound_monitor' })).toEqual({ source: 'wound_monitor', sourceId: 'a2' });
    expect(gallerySourceOf({ id: 'gr:g1', source: 'skin_graft' })).toEqual({ source: 'skin_graft', sourceId: 'g1' });
    expect(gallerySourceOf({ id: 'ph9', source: 'patient' })).toEqual({ source: 'patient_photo', sourceId: 'ph9' });
  });
});

describe('the reply', () => {
  it('is validated, bounded and turned into editable text', () => {
    const d = draft();
    expect(d.confidence).toBe(0.62);
    const t = draftToText(d);
    expect(t.differentials.split('\n')[0]).toMatch(/^1\. Category 3 pressure injury \(most likely\)/);
    expect(t.differentials).toMatch(/must exclude/);
    expect(t.plan).toMatch(/Local wound care:\n• Sharp debridement/);
    expect(t.plan).toMatch(/Nutrition:\n• Protein/);
    expect(t.plan).not.toMatch(/Referral:/);
    expect(t.characteristics).toMatch(/Limitations: No scale/);
    expect(t.clinicianNote).toBe('');
  });

  it('a fenced or chatty reply still parses; an incomplete one is refused', () => {
    expect(parseReviewReply('```json\n' + REPLY + '\n```').ok).toBe(true);
    expect(parseReviewReply('Here you are: ' + REPLY).ok).toBe(true);
    expect(parseReviewReply('{"characteristics":"x"}').ok).toBe(false);
    expect(parseReviewReply('not json').ok).toBe(false);
    const bad = parseReviewReply(JSON.stringify({ ...JSON.parse(REPLY), confidence: 7, differentials: [{ diagnosis: 'X', likelihood: 'certain' }] }));
    expect(bad.ok && bad.value.confidence).toBe(1);
    expect(bad.ok && bad.value.differentials[0].likelihood).toBe('possible');
  });

  it('the failure text never names the provider', () => {
    expect(assistedReviewFailure('Claude is not configured (ANTHROPIC_API_KEY missing)')).not.toMatch(/Claude|Anthropic|ANTHROPIC/);
  });
});

describe('draft → edit → approve', () => {
  const now = '2026-12-14T11:00:00Z';
  it('only a doctor approves, under their own name and role', () => {
    expect(() => approveReview(review(), nurse, now)).toThrow(/Only a doctor/);
    const a = approveReview(review(), doctor, now);
    expect(a).toMatchObject({ status: 'approved', approvedBy: 'u-d', approvedByName: 'Dr Test', approvedRole: 'consultant', approvedAt: now });
  });

  it('editing an approved review sends it back to draft and clears the approval', () => {
    const a = approveReview(review(), doctor, now);
    const e = editReview(a, { ...a.review, plan: a.review.plan + '\n• Offload with 2-hourly turns' }, nurse, '2026-12-14T12:00:00Z');
    expect(e).toMatchObject({ status: 'draft', approvedBy: undefined, approvedAt: undefined, editedBy: 'u-n' });
    expect(e.draft).toEqual(a.draft);
    expect(editReview(a, { ...a.review }, nurse, now)).toBe(a); // no change, no edit
  });

  it('a discarded draft is never current; approved beats a newer draft', () => {
    const d1 = discardReview(review({ id: 'x1' }), nurse, now);
    expect(() => discardReview(approveReview(review(), doctor, now), nurse, now)).toThrow();
    const ap = approveReview(review({ id: 'x2' }), doctor, '2026-12-14T09:00:00Z');
    const newer = review({ id: 'x3', updatedAt: '2026-12-14T13:00:00Z' });
    expect(currentReviewOf([d1], 'wa1')).toBeNull();
    expect(currentReviewOf([d1, newer, ap], 'wa1')?.id).toBe('x2');
    expect(reviewToPlainText(ap)).toMatch(/^Wound characteristics\n/);
  });
});

describe('service (Dexie, fake transport)', () => {
  beforeEach(async () => { await db.woundReviews.clear(); });
  const input = {
    patientId: 'p1', source: 'wound_monitor' as const, sourceId: 'wa1', woundId: 'w1',
    photos: [{ id: 'f2', recordId: 'wa1', src: PNG }, { id: 'f1', recordId: 'wa0', src: PNG }], context: { sex: 'male' }, by: nurse,
  };

  it('saves a private draft with photo references only (no image data)', async () => {
    const seen: { images: string[]; system: string; user: string }[] = [];
    const r = await requestWoundReview(input, { transport: async (images, system, user) => { seen.push({ images, system, user }); return REPLY; } });
    expect(seen[0].images).toHaveLength(2);
    expect(seen[0].system).toBe(WOUND_REVIEW_SYSTEM_PROMPT);
    expect(seen[0].user).toMatch(/2 photographs of the same wound, newest first/);
    const stored = await db.woundReviews.get(r.id);
    expect(stored?.status).toBe('draft');
    expect(JSON.stringify(stored)).not.toContain('base64');
    expect(stored?.photoRefs).toEqual([{ id: 'f2', recordId: 'wa1' }, { id: 'f1', recordId: 'wa0' }]);
    const edited = await saveReviewEdits(stored!, { ...stored!.review, clinicianNote: 'Seen with the family.' }, nurse);
    const approved = await approveWoundReview(edited, doctor);
    expect((await db.woundReviews.get(r.id))).toMatchObject({ status: 'approved', approvedBy: 'u-d', review: { clinicianNote: 'Seen with the family.' } });
    expect(approved.status).toBe('approved');
  });

  it('a photo held only as a link, a server without a key, or a bad reply: a plain message, nothing saved', async () => {
    await expect(requestWoundReview({ ...input, photos: [{ id: 'x', src: 'https://example.test/a.jpg' }] }, { transport: async () => REPLY }))
      .rejects.toThrow(/not stored on this device/);
    await expect(requestWoundReview(input, { transport: async () => { throw new Error('AI is not configured on the server (ANTHROPIC_API_KEY is not set).'); } }))
      .rejects.toThrow(/^Assisted review is not set up on the server yet\.$/);
    await expect(requestWoundReview(input, { transport: async () => { throw new Error('Claude timed out'); } }))
      .rejects.toThrow(/could not be completed: the assisted review timed out/);
    await expect(requestWoundReview(input, { transport: async () => '{"characteristics":"only"}' })).rejects.toThrow(/incomplete/);
    expect(await db.woundReviews.count()).toBe(0);
  });
});

describe('wiring', () => {
  const root = resolve(__dirname, '../../../../..');
  const src = (p: string) => readFileSync(join(root, p), 'utf8');

  it('the table is in Dexie, the sync (both directions) and the scoping registry', () => {
    expect(src('src/database/db.ts')).toMatch(/this\.version\(112\)\.stores\(\{\s*woundReviews: 'id, patientId, sourceId, woundId, status, updatedAt',/);
    expect((src('src/services/supabaseClient.ts').match(/woundReviews: 'wound_reviews'/g) ?? []).length).toBe(2);
    expect(src('src/services/cloudSyncService.ts')).toMatch(/pullTable\(TABLES\.woundReviews, 'woundReviews'\)/);
    expect(src('src/services/cloudSyncService.ts')).toMatch(/pushTable\('woundReviews', TABLES\.woundReviews\)/);
    expect(src('supabase/manual/20261020100000_hospital_scoping.sql')).toMatch(/\('wound_reviews',\s+'patient',\s+'patient_id', 'hospital_id', NULL,\s+NULL\)/);
  });

  it('the migration: no anon access, no deletes, the approval guard, staged copy identical', () => {
    const sql = src('supabase/migrations/20261223100000_wound_reviews.sql');
    expect(sql).toMatch(/REVOKE ALL ON public\.wound_reviews FROM PUBLIC, anon, authenticated;/);
    expect(sql).toMatch(/GRANT SELECT, INSERT, UPDATE ON public\.wound_reviews TO authenticated;/);
    expect(sql).not.toMatch(/GRANT[^;]*DELETE[^;]*authenticated/);
    expect(sql).not.toMatch(/TO anon/);
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE ON public\.wound_reviews/);
    expect(sql).toMatch(/an edited review must be approved again/);
    expect(sql).toMatch(/IF NEW\.updated_at < OLD\.updated_at THEN\s+RETURN OLD;/);
    let staged: string | null = null;
    try { staged = readFileSync(join(root, '..', 'stage5-inputs', 'run-in-supabase-wound-reviews.sql'), 'utf8'); } catch { /* not on CI */ }
    if (staged !== null) expect(staged.replace(/\r\n/g, '\n')).toBe(sql.replace(/\r\n/g, '\n'));
  });

  it('the screens say "Assisted review", never the provider', () => {
    for (const f of ['src/domains/wounds/assisted/AssistedReviewSheet.tsx']) {
      const text = src(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text).not.toMatch(/Claude|Anthropic|\bAI\b/);
    }
    expect(src('src/domains/wounds/pages/WoundProgressMonitorPage.tsx')).toMatch(/Assisted review<\/button>|<Sparkles className="w-3\.5 h-3\.5" \/> Assisted review/);
    expect(src('src/domains/photos/components/PhotoGallery.tsx')).toMatch(/<Sparkles size=\{15\} \/> Assisted review/);
  });

  it('the public wound tool never reaches the assisted review', () => {
    const dir = join(root, 'src/domains/wounds/public-tool');
    const walk = (d: string): string[] => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
    for (const f of walk(dir).filter(f => /\.(ts|tsx)$/.test(f) && !/__tests__/.test(f))) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/assisted\//);
    }
  });

  it('only an APPROVED review reaches the assessment PDF', () => {
    const page = src('src/domains/wounds/pages/WoundProgressMonitorPage.tsx');
    expect(page).toMatch(/if \(!r \|\| r\.status !== 'approved' \|\| !r\.approvedAt\) return undefined;/);
    expect(page).toMatch(/assistedReview: approvedReviewForPdf\(reviewOf\.get\(latest\.id\)\)/);
  });
});
