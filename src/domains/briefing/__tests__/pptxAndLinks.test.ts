import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { readFileSync } from 'node:fs';
import { buildBriefing, withoutHiv, type BriefingData } from '../buildBriefing';
import { contentHash, fromStored, toStored } from '../stored';
import { briefingRows } from '../publish';
import { buildPptx, fitSize, pptxFileName } from '../pptx';
import { fetchLinkBriefing, LINK_BRIEFING_RPC } from '../link/linkBriefingApi';
import type { Patient, Prescription } from '../../../types';
import type { HomeCareEnrolment } from '../../home-care/types';
import type { Slide } from '../types';

// Fictional people and records only.
const NOW = new Date('2026-12-20T10:00:00Z');
const patient = { id: 'p1', hospitalNumber: 'TEST-0002', firstName: 'Bola', lastName: 'Testcase', dateOfBirth: new Date('1980-01-01'), gender: 'male', allergies: [], chronicConditions: ['HIV infection', 'Hypertension'], registeredHospitalId: 'h1' } as unknown as Patient;
const rx: Prescription = {
  id: 'rx1', patientId: 'p1', hospitalId: 'h1', status: 'pending', prescribedBy: 'u', prescribedAt: new Date('2026-12-19'),
  medications: [
    { id: 'm1', name: 'Tenofovir/Lamivudine/Dolutegravir', dosage: '1 tablet', route: 'oral', frequency: 'OD', duration: '30 days', quantity: 30, isDispensed: false, category: 'antiretrovirals' },
    { id: 'm2', name: 'Amlodipine', dosage: '5mg', route: 'oral', frequency: 'OD', duration: '30 days', quantity: 30, isDispensed: false },
  ] as Prescription['medications'],
};
const enrolment = {
  id: 'e1', patientId: 'p1', hospitalId: 'h1', status: 'active', team: [], address: {}, schedule: {}, diet: {}, fees: {}, payments: [], history: [], createdBy: 'u', createdAt: '', updatedAt: '',
  plan: { problems: ['Poor adherence to ART', 'Leg ulcer'], escalation: [{ sign: 'Fever above 38', action: 'Call the coordinator', urgency: 'call_coordinator' }] },
} as unknown as HomeCareEnrolment;
const data: BriefingData = { setting: 'home_care', patient, enrolment, prescriptions: [rx] };
const all = (s: Slide[]) => JSON.stringify(s);

describe('the copy without HIV', () => {
  const full = buildBriefing(data, NOW);
  const redacted = buildBriefing({ ...data, hiv: false }, NOW);

  it('the full copy has the HIV medicine and diagnosis', () => {
    expect(all(full.slides)).toMatch(/Dolutegravir/);
    expect(all(full.slides)).toMatch(/HIV infection/);
  });

  it('leaves out every HIV medicine, diagnosis and problem, keeping the rest', () => {
    expect(all(redacted.slides)).not.toMatch(/HIV|Dolutegravir|Tenofovir|\bART\b/);
    expect(all(redacted.slides)).toMatch(/Amlodipine/);
    expect(all(redacted.slides)).toMatch(/Hypertension/);
    expect(all(redacted.slides)).toMatch(/Leg ulcer/);
  });

  it('counts only the medicines it shows', () => {
    const glance = redacted.slides.find(s => s.id === 'glance')!;
    expect(all([glance])).toContain('"Active medicines","1"');
  });

  it('withoutHiv drops slides left empty but keeps the title', () => {
    const slides: Slide[] = [
      { id: 'title', section: 'title', title: 'T', blocks: [], notes: [] },
      { id: 'x', section: 'problems', title: 'Problems', blocks: [{ kind: 'bullets', items: ['HIV infection'] }], notes: [] },
    ];
    expect(withoutHiv(slides).map(s => s.id)).toEqual(['title']);
  });
});

describe('what is published for the links', () => {
  it('home care: a full copy and one without HIV, ids by place', () => {
    const rows = briefingRows(data, NOW);
    expect(rows.map(r => r.id)).toEqual(['home_care:e1:full', 'home_care:e1:no_hiv']);
    expect(JSON.stringify(rows[1].deck)).not.toMatch(/HIV/);
    expect(rows[0].content_hash).not.toBe(rows[1].content_hash);
  });

  it('ward: one full copy for the admission; nothing without an admission', () => {
    const w = briefingRows({ setting: 'ward', patient, admission: { id: 'a1', hospitalId: 'h1', status: 'active', admissionDate: NOW } as never }, NOW);
    expect(w.map(r => r.id)).toEqual(['ward:a1:full']);
    expect(briefingRows({ setting: 'ward', patient }, NOW)).toEqual([]);
  });

  it('the hash ignores the build time', () => {
    const a = buildBriefing(data, NOW);
    const b = { ...a, builtAt: new Date(NOW.getTime() + 60_000) };
    expect(contentHash(a)).toBe(contentHash(b));
  });

  it('round-trips through the stored form and rejects junk', () => {
    const b = buildBriefing(data, NOW);
    const back = fromStored(JSON.parse(JSON.stringify(toStored(b))))!;
    expect(back.slides).toEqual(JSON.parse(JSON.stringify(b.slides)));
    expect(back.builtAt.toISOString()).toBe(NOW.toISOString());
    expect(fromStored(null)).toBeNull();
    expect(fromStored({ v: 2, slides: [] })).toBeNull();
    const odd = fromStored({ v: 1, slides: [{ section: 'nope', blocks: [{ kind: 'script', x: 1 }, { kind: 'bullets', items: ['ok', 3] }] }] })!;
    expect(odd.slides[0].section).toBe('summary');
    expect(odd.slides[0].blocks).toEqual([{ kind: 'bullets', heading: undefined, items: ['ok'] }]);
  });

  it('the SQL and its staged copy are the same, and pick the copies the code publishes', () => {
    const sql = readFileSync('supabase/migrations/20270101100000_patient_briefings.sql', 'utf8');
    expect(sql).toMatch(/app_patient_briefing_of\('home_care', l\.enrolment_id, 'no_hiv'\)/);
    expect(sql).toMatch(/app_patient_briefing_of\('ward', v_adm, 'full'\)/);
    expect(sql).toMatch(/IN \('doctor', 'nurse', 'wound_care_nurse', 'pharmacist'\)/);
    for (const fn of Object.values(LINK_BRIEFING_RPC)) expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${fn}(`);
  });
});

describe('the PowerPoint file', () => {
  it('has one slide per briefing slide, with the speaker notes', async () => {
    const b = buildBriefing(data, NOW);
    const pptx = await buildPptx(b);
    const buf = (await pptx.write({ outputType: 'arraybuffer' })) as ArrayBuffer;
    const zip = await JSZip.loadAsync(buf);
    const slideFiles = Object.keys(zip.files).filter(f => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    expect(slideFiles.length).toBe(b.slides.length);
    const notes = await Promise.all(Object.keys(zip.files).filter(f => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(f)).map(f => zip.file(f)!.async('string')));
    expect(notes.join(' ')).toContain('Ask everyone to say their name and role');
    const first = await zip.file('ppt/slides/slide1.xml')!.async('string');
    expect(first).toContain('Bola Testcase');
  });

  it('shrinks type only when a slide is full', () => {
    expect(fitSize([{ kind: 'bullets', items: ['short'] }])).toBe(20);
    expect(fitSize([{ kind: 'bullets', items: Array.from({ length: 12 }, () => 'a long line of text '.repeat(6)) }])).toBeLessThan(20);
  });

  it('names the file after the patient and the day', () => {
    expect(pptxFileName(buildBriefing(data, NOW))).toBe('Briefing - Bola Testcase - 2026-12-20.pptx');
  });
});

describe('the link call', () => {
  const cfg = (body: unknown, status = 200, seen: { url?: string; body?: string } = {}) => ({
    url: 'https://x.test', anonKey: 'k',
    fetchImpl: (async (url: string, init: RequestInit) => { seen.url = url; seen.body = String(init.body); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch,
  });

  it('calls the right function with the patient for nurse links', async () => {
    const seen: { url?: string; body?: string } = {};
    const stored = toStored(buildBriefing(data, NOW));
    const r = await fetchLinkBriefing('ward_nurse', 'tok', '1234', 'p1', cfg({ ok: true, briefing: stored, published_at: '2026-12-20T09:00:00Z' }, 200, seen));
    expect(seen.url).toBe('https://x.test/rest/v1/rpc/app_ward_nurse_briefing');
    expect(JSON.parse(seen.body!)).toEqual({ p_token: 'tok', p_pin: '1234', p_patient_id: 'p1' });
    expect(r.ok && r.briefing?.patientName).toBe('Bola Testcase');
  });

  it('family links send no patient; nothing published is not an error', async () => {
    const seen: { url?: string; body?: string } = {};
    const r = await fetchLinkBriefing('family', 'tok', '1234', undefined, cfg({ ok: true, briefing: null, published_at: null }, 200, seen));
    expect(JSON.parse(seen.body!)).toEqual({ p_token: 'tok', p_pin: '1234' });
    expect(r).toEqual({ ok: true, briefing: null, publishedAt: null });
  });

  it('explains refusals and server errors', async () => {
    const locked = await fetchLinkBriefing('home_visit', 't', '1', undefined, cfg({ ok: false, error: 'locked' }));
    expect(locked.ok === false && locked.message).toMatch(/15 minutes/);
    const down = await fetchLinkBriefing('home_visit', 't', '1', undefined, cfg({}, 500));
    expect(down.ok === false && down.error).toBe('server');
  });
});

describe('publishing', () => {
  it('sends a changed deck once, and not again after a reload of the page', async () => {
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
    const { publishBriefings, resetPublishState, SENT_KEY } = await import('../publish');
    const { vi } = await import('vitest');
    const upserts: unknown[][] = [];
    vi.doMock('../../../services/supabaseClient', () => ({ supabase: { from: () => ({ upsert: async (rows: unknown[]) => { upserts.push(rows); return { error: null }; } }) } }));
    resetPublishState();
    const first = await publishBriefings(data, NOW);
    expect(first.sent).toBe(2);
    expect(Object.keys(JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}'))).toEqual(['home_care:e1:full', 'home_care:e1:no_hiv']);
    expect((await publishBriefings(data, NOW)).sent).toBe(0);
    vi.resetModules();
    const again = await import('../publish');
    expect((await again.publishBriefings(data, NOW)).sent).toBe(0);
    const changed = { ...data, enrolment: { ...enrolment, plan: { ...enrolment.plan, goals: ['Walk to the gate'] } } } as BriefingData;
    expect((await again.publishBriefings(changed, NOW)).sent).toBe(2);
    expect(upserts.length).toBe(2);
    vi.doUnmock('../../../services/supabaseClient');
  });
});
