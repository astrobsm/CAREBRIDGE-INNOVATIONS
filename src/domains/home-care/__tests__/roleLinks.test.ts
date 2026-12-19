/**
 * The links for each role (owner's decisions, 19 Dec 2026): the nurse's visit
 * link (formulary products, tissue, each dose given / refused / held, 8
 * photos), the caregivers' own links with the feeding chart, and the lab
 * person's link (samples collected, results straight to the lab page).
 * Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { newEnrolment } from '../model';
import { DEFAULT_SETTINGS } from '../settings';
import type { PatientBasics } from '../documents';
import type { HomeCareEnrolment, TeamMember } from '../types';
import { FAMILY, newCareTask, taskLine, taskSteps } from '../careTasks';
import { ADDABLE_TASK_KINDS, FREQUENCIES_FOR } from '../careTaskProtocol';
import { visitDocument } from '../visits/visitDocument';
import { visitPayloadProblem } from '../visits/visitValidate';
import { completePayload, emptyVisitDraft, loadVisitDraft, saveVisitDraft, tissueOf } from '../visits/public/draft';
import { doseText, tissueText, woundProductNames } from '../visits/visitText';
import { MAX_PHOTOS_PER_VISIT } from '../visits/photoRules';
import type { VisitCompletePayload } from '../visits/visitTypes';
import { familyDocument } from '../family/familyDocument';
import { familyTickProblem, feedingChart } from '../family/familyLogic';
import type { FamilyTick, FamilyTickPayload } from '../family/familyTypes';
import { feedingDetails, newFeedingForm } from '../family/public/FeedingParts';
import { samePerson } from '../family/familyLogic';
import { familyLinkText } from '../family/familyMessages';
import { labLinkDocument, labSnapshotOf } from '../labs/labLinkDocument';
import { labCanEnter, labDueDay, labEntryProblem, labLinkEnteredBy, labStep } from '../labs/labLinkLogic';
import type { LabEntryPayload, LabLinkRequest } from '../labs/labLinkTypes';
import { labLinkText } from '../labs/labLinkMessages';
import { loadLabQueue, saveLabQueue } from '../labs/public/api';
import { homeCareLabLink, homeCareLabTokenFromPath, homeCareVisitTokenFromPath, isHomeCareFamilyPath, isHomeCareLabPath } from '../visits/route';

const ROOT = process.cwd();
const NOW = new Date('2026-12-19T12:00:00Z');
const nurse = { id: 'm1', role: 'wound_care_nurse', source: 'external', name: 'Ada Testnurse' } as TeamMember;
const lab = { id: 'm2', role: 'phlebotomist', source: 'external', name: 'Bayo Testlab', phone: '08035550000' } as TeamMember;
const who: PatientBasics = { firstName: 'Chika', lastName: 'Testpatient', hospitalNumber: 'H9', dateOfBirth: '1950-01-01', gender: 'male' };
const wound = { ...newCareTask('wound', 'm1'), id: 'tw', products: ['wound_clex', 'honey_gauze'] };
const feed = { ...newCareTask('feeding', FAMILY), id: 'tf' };
const turn = { ...newCareTask('reposition', FAMILY), id: 'tt' };
const rx = { ...newCareTask('wound', 'm1'), id: 'tm', kind: 'medicine' as const, frequency: 'twice_daily' as const, rx: { name: 'Paracetamol', dosage: '1 g', route: 'oral', frequency: '12 hourly' } };

function enrolment(): HomeCareEnrolment {
  const e = newEnrolment({ id: 'e1', patientId: 'p1', actor: { id: 'u1', name: 'Coord' }, settings: DEFAULT_SETTINGS, now: NOW });
  return {
    ...e, status: 'active', team: [nurse, lab], coordinatorName: 'Chidi Coord', coordinatorPhone: '08031111111',
    address: { ...e.address, houseAddress: '1 Test Close', lga: 'Enugu North', landmark: 'Blue gate', gps: { lat: 6.45, lng: 7.5, accuracyM: 10 } },
    plan: {
      ...e.plan, careTasks: [wound, feed, turn, rx as never], problems: ['HIV on treatment', 'Sacral ulcer'],
      labSchedule: [{ id: 'l1', test: 'fbc', every: 'weekly', firstDue: '2026-12-20', collectedBy: 'm2' }],
    },
  } as HomeCareEnrolment;
}

// ── 1. Nurse visit link ─────────────────────────────────────────────────────

describe('the nurse visit link: formulary, tissue, every dose, 8 photos', () => {
  const doc = visitDocument(enrolment(), nurse, who, DEFAULT_SETTINGS, NOW);
  const t0 = new Date(NOW.getTime() - 3600e3).toISOString();
  const draft = () => ({
    ...emptyVisitDraft('visit-abcdef12'),
    arrive: { deviceAt: t0, location: { lat: 6.45, lng: 7.5, accuracyM: 10 } },
    leave: { deviceAt: NOW.toISOString(), location: { lat: 6.45, lng: 7.5, accuracyM: 10 } },
    done: [doc.services[0].id], confirmName: 'Test Relative', redFlags: Object.fromEntries(doc.redFlags.map(r => [r.id, false])),
  });

  it('the link carries the whole formulary, the plan\'s products marked', () => {
    expect(doc.woundCare).toBe(true);
    expect(doc.woundProducts?.map(p => p.id)).toEqual(['wound_clex', 'honey_gauze', 'hera_gel', 'coban', 'stopain']);
    expect(doc.woundProducts?.filter(p => p.planned).map(p => p.id)).toEqual(['wound_clex', 'honey_gauze']);
  });

  it('products and tissue go into the payload and pass the check', () => {
    const d = draft();
    d.wound = { ...d.wound, lengthCm: '4', products: ['wound_clex', 'hera_gel'], tissue: { ...d.wound.tissue, granulation: '70', slough: '30' } };
    const p = completePayload(d, doc, NOW) as VisitCompletePayload;
    expect(p.wound).toMatchObject({ lengthCm: 4, products: ['wound_clex', 'hera_gel'], tissue: { granulation: 70, slough: 30 } });
    expect(visitPayloadProblem(p, doc)).toBeNull();
    expect(woundProductNames(p.wound!)).toEqual(['Wound-Clex spray', 'Hera wound gel']);
    expect(tissueText(p.wound!)).toBe('granulation 70%, slough 30%');
  });

  it('tissue over 100%, an unknown product or an unknown wound field is refused', () => {
    const base = completePayload(draft(), doc, NOW) as VisitCompletePayload;
    expect(visitPayloadProblem({ ...base, wound: { tissue: { granulation: 80, slough: 30 } } }, doc)).toBe('wound tissue');
    expect(visitPayloadProblem({ ...base, wound: { products: ['made_up'] } }, doc)).toBe('wound products');
    expect(visitPayloadProblem({ ...base, wound: { products: ['coban', 'coban'] } }, doc)).toBe('wound products');
    expect(visitPayloadProblem({ ...base, wound: { colour: 'red' } as never }, doc)).toBe('wound');
    expect(tissueOf({ granulation: '60', slough: '50', necrotic: '', eschar: '', epithelial: '' }).total).toBe(110);
  });

  it('a link made before 19 Dec has no formulary: free text only, products refused', () => {
    const old = { ...doc, woundProducts: undefined };
    const d = draft();
    d.wound = { ...d.wound, dressing: 'Honey gauze', products: ['wound_clex'] };
    const p = completePayload(d, old, NOW) as VisitCompletePayload;
    expect(p.wound?.products).toBeUndefined();
    expect(p.wound?.dressing).toBe('Honey gauze');
    expect(visitPayloadProblem(p, old)).toBeNull();
  });

  it('each dose is given, refused or held; not given needs the reason; two doses of one medicine', () => {
    const med = doc.medicines[0];
    expect(med.name).toMatch(/Paracetamol/);
    const d = draft();
    d.meds = [
      { key: 'a', id: med.id, name: med.name, time: '08:00', given: true, status: 'given', note: '' },
      { key: 'b', id: med.id, name: med.name, time: '14:00', given: false, status: 'refused', reason: 'Vomiting', note: '' },
    ];
    const p = completePayload(d, doc, NOW) as VisitCompletePayload;
    expect(p.medicines).toEqual([
      { id: med.id, name: med.name, time: '08:00', given: true, status: 'given' },
      { id: med.id, name: med.name, time: '14:00', given: false, status: 'refused', reason: 'Vomiting' },
    ]);
    expect(visitPayloadProblem(p, doc)).toBeNull();
    expect(p.medicines!.map(doseText)).toEqual([`${med.name} given 08:00`, `${med.name} refused 14:00 (Vomiting)`]);
    d.meds[1] = { ...d.meds[1], status: 'held', reason: '' };
    expect(visitPayloadProblem(completePayload(d, doc, NOW) as VisitCompletePayload, doc)).toBe('medicine reason');
    expect(visitPayloadProblem({ ...p, medicines: [{ ...p.medicines![0], status: 'held', reason: 'BP low' }] }, doc)).toBe('medicines');
  });

  it('a dose saved on the phone before the update (given only) still sends', () => {
    const d = draft();
    d.meds = [{ id: doc.medicines[0].id, name: doc.medicines[0].name, time: '09:00', given: true, note: '' }];
    const p = completePayload(d, doc, NOW) as VisitCompletePayload;
    expect(p.medicines![0]).toMatchObject({ given: true, status: 'given' });
    expect(doseText({ name: 'Old', time: '09:00', given: true })).toBe('Old given 09:00');
    expect(doseText({ name: 'Old', time: '09:00', given: false })).toBe('Old not given');
  });

  it('an old draft without products or tissue loads with them empty', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const d = draft();
    const { products: _p, tissue: _t, ...oldWound } = d.wound;
    mem.set('k', JSON.stringify({ ...d, wound: oldWound }));
    const back = loadVisitDraft(store, 'k')!;
    expect(back.wound.products).toEqual([]);
    expect(back.wound.tissue.granulation).toBe('');
    expect(saveVisitDraft(store, 'k', back)).toBe(true);
  });

  it('8 photos a visit, on the phone and on the server', () => {
    expect(MAX_PHOTOS_PER_VISIT).toBe(8);
  });
});

// ── 2. Caregivers: own links, the feeding chart ─────────────────────────────

describe('the feeding chart', () => {
  it('is a family care task with draft steps', () => {
    expect(ADDABLE_TASK_KINDS).toContain('feeding');
    expect(FREQUENCIES_FOR.feeding[0]).toBe('three_daily');
    expect(taskLine(feed)).toMatch(/Feeding chart/);
    expect(taskSteps(feed).join(' ')).toMatch(/how much was eaten/);
    const doc = familyDocument(enrolment(), who, DEFAULT_SETTINGS, NOW);
    expect(doc.tasks.map(t => t.kind)).toEqual(['feeding', 'reposition']);
  });

  const doc = { tasks: [{ id: 'tf', kind: 'feeding' as const, title: 'Feeding', frequencyLabel: '', everyHours: 8, steps: [] }, { id: 'tt', kind: 'reposition' as const, title: 'Turning', frequencyLabel: '', everyHours: 2, steps: [] }] };
  const tick = (details: FamilyTickPayload['details'], over: Partial<FamilyTickPayload> = {}): FamilyTickPayload => ({
    v: 1, kind: 'family_tick', clientTickId: 'c-12345678', taskId: 'tf', doneAt: NOW.toISOString(), deviceSubmittedAt: NOW.toISOString(), doneBy: 'Mama Test', details, ...over,
  });
  it('a meal needs how much was eaten; a tube feed or drink its ml', () => {
    expect(familyTickProblem(tick({ feed: 'meal', offered: 'Pap', eaten: 'half' }), doc)).toBeNull();
    expect(familyTickProblem(tick({ feed: 'tube', ml: 250, flushMl: 30 }), doc)).toBeNull();
    expect(familyTickProblem(tick({ feed: 'drink', offered: 'Water', ml: 200 }), doc)).toBeNull();
    expect(familyTickProblem(tick({ feed: 'meal' }), doc)).toBe('details');
    expect(familyTickProblem(tick({ feed: 'tube' }), doc)).toBe('details');
    expect(familyTickProblem(tick(undefined), doc)).toBe('details');
    expect(familyTickProblem(tick({ feed: 'tube', ml: 100, eaten: 'all' }), doc)).toBe('details');
    expect(familyTickProblem(tick({ feed: 'drink', ml: 100, flushMl: 10 }), doc)).toBe('details');
    expect(familyTickProblem(tick({ feed: 'drink', ml: 100.5 }), doc)).toBe('details');
    expect(familyTickProblem(tick({ feed: 'drink', ml: 3500 }), doc)).toBe('details');
    expect(familyTickProblem(tick({ feed: 'meal', eaten: 'all' }, { taskId: 'tt' }), doc)).toBe('details');
  });
  it('the form gives the details only when complete', () => {
    expect(feedingDetails(newFeedingForm())).toBeNull();
    expect(feedingDetails({ ...newFeedingForm(), eaten: 'quarter', offered: ' Rice ' })).toEqual({ feed: 'meal', eaten: 'quarter', offered: 'Rice' });
    expect(feedingDetails({ ...newFeedingForm(), feed: 'tube', ml: '250', flushMl: '30' })).toEqual({ feed: 'tube', ml: 250, flushMl: 30 });
    expect(feedingDetails({ ...newFeedingForm(), feed: 'tube', ml: '' })).toBeNull();
    expect(feedingDetails({ ...newFeedingForm(), feed: 'drink', ml: '9999' })).toBeNull();
  });
  it('the last 24 hours: totals, and two poor meals in a row flagged', () => {
    const t = (h: number, details: FamilyTick['details']): FamilyTick => ({ id: `f${h}`, task_id: 'tf', task_kind: 'feeding', done_at: new Date(NOW.getTime() - h * 3600e3).toISOString(), done_by_name: 'Mama', details });
    const ticks = [t(30, { feed: 'meal', eaten: 'all' }), t(10, { feed: 'meal', eaten: 'all' }), t(8, { feed: 'tube', ml: 250, flushMl: 30 }), t(6, { feed: 'meal', eaten: 'half' }), t(4, { feed: 'drink', ml: 200 }), t(2, { feed: 'meal', eaten: 'quarter' })];
    const c = feedingChart({ id: 'tf' }, ticks, NOW);
    expect(c.rows.map(r => r.feed)).toEqual(['meal', 'tube', 'meal', 'drink', 'meal']);
    expect(c).toMatchObject({ meals: 3, poorMeals: 2, poorRun: true, mealsEaten: 1.75, tubeMl: 250, flushMl: 30, drinkMl: 200, fluidMl: 480 });
    expect(feedingChart({ id: 'tf' }, ticks.slice(0, 4), NOW).poorRun).toBe(false);
  });
});

describe('each caregiver their own link', () => {
  it('the same person: the same phone (with or without +234), else the same name', () => {
    expect(samePerson({ name: 'Ada', phone: '0803 000 0001' }, { name: 'Ada T.', phone: '+2348030000001' })).toBe(true);
    expect(samePerson({ name: 'Ada', phone: '08030000001' }, { name: 'Ada', phone: '08030000002' })).toBe(false);
    expect(samePerson({ name: ' Nkem ' }, { name: 'nkem', phone: '' })).toBe(true);
    expect(samePerson({ name: 'Nkem' }, { name: 'Obi' })).toBe(false);
    expect(samePerson({ name: 'Nkem', phone: '08030000001' }, { name: 'Nkem' })).toBe(false);
  });
  it('the message says the link is for that person only and mentions feeding', () => {
    const t = familyLinkText('https://x.test/l', { familyName: 'Ada Test', patientName: 'Chika Testpatient', practiceName: 'P', expiresAt: NOW });
    expect(t).toMatch(/for you only/);
    expect(t).toMatch(/feeding/);
  });
  it('the server replaces only the same person and caps open links at 10', () => {
    const sql = readFileSync(join(ROOT, 'supabase/migrations/20261230100000_home_care_role_links.sql'), 'utf8');
    const guard = sql.slice(sql.indexOf('FUNCTION public.app_home_care_family_links_guard('), sql.indexOf('$$;', sql.indexOf('FUNCTION public.app_home_care_family_links_guard(')));
    expect(guard).toMatch(/app_home_care_same_person\(family_phone, family_name, NEW\.family_phone, NEW\.family_name\)/);
    expect(guard).toMatch(/v_open >= 10/);
  });
});

// ── 3. Lab link ─────────────────────────────────────────────────────────────

describe('the lab link', () => {
  it('lives at /home-care-visit/lab/<token>, apart from the visit and family pages', () => {
    const token = 'a'.repeat(43);
    const link = homeCareLabLink('https://x.test/', token);
    expect(link).toBe(`https://x.test/home-care-visit/lab/${token}`);
    const path = new URL(link).pathname;
    expect(homeCareLabTokenFromPath(path)).toBe(token);
    expect(isHomeCareLabPath(path)).toBe(true);
    expect(isHomeCareFamilyPath(path)).toBe(false);
    expect(homeCareVisitTokenFromPath(path)).toBeNull();
  });

  it('the snapshot: name, home, schedule and who to call; no diagnosis, no HIV', () => {
    const doc = labLinkDocument(enrolment(), who, DEFAULT_SETTINGS);
    expect(doc.patient).toMatchObject({ name: 'Chika Testpatient', address: '1 Test Close, Enugu North', landmark: 'Blue gate', home: { lat: 6.45, lng: 7.5 } });
    expect(doc.schedule[0]).toMatch(/Full blood count/);
    expect(doc.schedule[0]).toMatch(/Bayo Testlab/);
    expect(JSON.stringify(doc)).not.toMatch(/HIV|ulcer|H9/i);
    expect(labSnapshotOf(doc, NOW).contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  const req = (over: Partial<LabLinkRequest> = {}): LabLinkRequest => ({
    id: 'hclab-e1-l1-20261220', status: 'pending', requested_at: null, collected_at: null, completed_at: null, updated_at: null,
    tests: [{ id: 't1', name: 'Haemoglobin', unit: 'g/dL' }, { id: 't2', name: 'WBC' }], ...over,
  });
  const entry = (over: Partial<LabEntryPayload> = {}): LabEntryPayload => ({
    v: 1, kind: 'lab_entry', clientEntryId: 'le-12345678', requestId: 'hclab-e1-l1-20261220', action: 'collected',
    doneAt: NOW.toISOString(), deviceSubmittedAt: NOW.toISOString(), doneBy: 'Bayo Testlab', location: { lat: 6.45, lng: 7.5, accuracyM: 15 }, ...over,
  });

  it('what is left on a request, and its due day', () => {
    expect(labDueDay('hclab-e1-l1-20261220')).toBe('2026-12-20');
    expect(labStep(req())).toBe('collect');
    expect(labStep(req({ status: 'collected', collected_at: NOW.toISOString() }))).toBe('results');
    expect(labStep(req({ status: 'processing', tests: [{ id: 't1', name: 'Hb', result: '11' }, { id: 't2', name: 'WBC' }] }))).toBe('results');
    expect(labStep(req({ tests: [{ id: 't1', name: 'Hb', result: '11' }] }))).toBe('done');
  });

  it('the entry check mirrors the server', () => {
    expect(labEntryProblem(entry(), req())).toBeNull();
    expect(labEntryProblem(entry({ location: { error: 'denied' } }), req())).toBeNull();
    expect(labEntryProblem(entry({ location: { lat: 999, lng: 0, accuracyM: 1 } }), req())).toBe('location');
    expect(labEntryProblem(entry({ results: [] }), req())).toBe('results');
    expect(labEntryProblem(entry(), req({ status: 'cancelled' }))).toBe('cancelled');
    expect(labEntryProblem(entry({ requestId: 'other' }), req())).toBe('request');
    expect(labEntryProblem(entry({ doneBy: ' ' }), req())).toBe('doneBy');
    const res = (results: LabEntryPayload['results']) => entry({ action: 'results', location: undefined, results });
    expect(labEntryProblem(res([{ testId: 't1', result: '11.2', isAbnormal: true }]), req())).toBeNull();
    expect(labEntryProblem(res([{ testId: 'nope', result: '1' }]), req())).toBe('test');
    expect(labEntryProblem(res([{ testId: 't1', result: ' ' }]), req())).toBe('result');
    expect(labEntryProblem(res([{ testId: 't1', result: '1' }, { testId: 't1', result: '2' }]), req())).toBe('results');
    expect(labEntryProblem(res([{ testId: 't1', result: '12' }]), req({ tests: [{ id: 't1', name: 'Hb', result: '11' }] }))).toBe('resulted');
    expect(labEntryProblem(res([{ testId: 't1', result: '12' }]), req({ tests: [{ id: 't1', name: 'Hb', result: '11', enteredOnLabLink: true }] }))).toBeNull();
  });

  it('never a result the practice entered; the lab page names who entered on the link', () => {
    expect(labCanEnter({ result: '' })).toBe(true);
    expect(labCanEnter({ result: '11' })).toBe(false);
    expect(labCanEnter({ result: '11', enteredOnLabLink: true })).toBe(true);
    expect(labLinkEnteredBy([{ enteredOnLabLink: true, uploadedByName: 'Bayo Testlab (lab link)' }, { enteredOnLabLink: true, uploadedByName: 'Bayo Testlab (lab link)' }, { result: '3' }])).toBe('Entered on the lab link by Bayo Testlab');
    expect(labLinkEnteredBy([{ result: '3' }])).toBeNull();
  });

  it('the message and the queue (never the PIN)', () => {
    const t = labLinkText('https://x.test/l', { labName: 'Bayo Testlab', patientName: 'Chika Testpatient', practiceName: 'P', expiresAt: NOW });
    expect(t).toMatch(/Dear Bayo/);
    expect(t).toMatch(/C\.T\./);
    expect(t).not.toMatch(/Testpatient/);
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    saveLabQueue(store, 'tok'.repeat(12), [entry()]);
    expect(loadLabQueue(store, 'tok'.repeat(12))).toHaveLength(1);
    expect([...mem.values()].join('')).not.toMatch(/pin/i);
    saveLabQueue(store, 'tok'.repeat(12), []);
    expect(mem.size).toBe(0);
  });

  it('the migration: three anon RPCs, each SECURITY DEFINER; tables never granted to anon; scoping registered twice', () => {
    const sql = readFileSync(join(ROOT, 'supabase/migrations/20261230100000_home_care_role_links.sql'), 'utf8');
    const anon = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anon).toEqual(['app_home_care_lab_entry', 'app_home_care_lab_link_status', 'app_home_care_lab_open', 'app_home_care_visit_photo_add']);
    for (const f of anon) {
      const i = sql.indexOf(`FUNCTION public.${f}(`);
      expect(sql.slice(i, sql.indexOf('$$', i)), f).toMatch(/SECURITY DEFINER/);
    }
    expect(sql).not.toMatch(/GRANT [^;]*ON (TABLE )?public\.home_care_[a-z_]+ TO anon/i);
    expect(sql).toMatch(/UNIQUE \(link_id, client_entry_id\)/);
    expect(sql).toMatch(/enteredOnLabLink/);
    expect(sql).not.toMatch(/'clinical_info'/);
    const scoping = readFileSync(join(ROOT, 'supabase/manual/20261020100000_hospital_scoping.sql'), 'utf8');
    for (const t of ['home_care_lab_links', 'home_care_lab_link_log', 'home_care_lab_entries']) {
      expect(sql).toContain(`('${t}',`);
      expect(scoping).toContain(`('${t}',`);
    }
  });
});
