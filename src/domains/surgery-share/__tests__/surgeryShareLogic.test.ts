import { describe, it, expect } from 'vitest';
import { badVitals, draftToPayload, emptyDraft, emptyVitals, loadDraft, problemInWords, saveDraft } from '../public/draft';
import { payloadProblem, cleanPayload } from '../validate';
import { anaesthetistApplication, derivedId, mergeResults, nurseSummary, vitalRows, vitalsConcerns, vitalsOutsideWindow } from '../apply';
import { buildSurgerySnapshot, ageYears } from '../snapshot';
import { linkExpiry, surgeryShareWhatsApp, initialsOf } from '../whatsapp';
import { surgeryShareState } from '../surgeryShareService';
import type { AnaesthetistPayload, NursePayload } from '../types';
import type { VitalSigns } from '../../../types';

const reviewer = { name: 'Nurse Ada Obi', phone: '0803 123 4567' };

describe('the anaesthetist form', () => {
  it('starts from the review in step 8 and becomes a valid payload', () => {
    const d = emptyDraft({ currentReview: { asaClass: 2, mallampati: 1, airwayNotes: 'Good mouth opening', notes: '', fitness: 'fit' } });
    expect(d.review.asaClass).toBe('2');
    expect(d.review.fitness).toBe('');
    d.reviewer = { name: 'Dr Obi Eze', phone: '08031234567' };
    d.review.fitness = 'optimize';
    d.review.plannedAnaesthesia = 'spinal';
    d.review.conditions = 'Control BP';
    const p = draftToPayload('anaesthetist', d, 'Android (mobile)') as AnaesthetistPayload;
    expect(p.review).toEqual({ asaClass: 2, mallampati: 1, fitness: 'optimize', airwayNotes: 'Good mouth opening', plannedAnaesthesia: 'spinal', conditions: 'Control BP' });
    expect(payloadProblem('anaesthetist', p)).toBeNull();
  });
  it('refuses a review without fitness, or sent to the wrong link', () => {
    const d = emptyDraft({ currentReview: null });
    d.reviewer = reviewer; d.review.asaClass = '3'; d.review.mallampati = '2';
    const p = draftToPayload('anaesthetist', d, '');
    expect(payloadProblem('anaesthetist', p)).toBe('fitness');
    expect(problemInWords('fitness')).toMatch(/fit for anaesthesia/);
    expect(payloadProblem('nurse', p)).toBe('wrong kind for this link');
  });
  it('accepting builds the step-8 review with who reviewed it', () => {
    const p: AnaesthetistPayload = { v: 1, kind: 'anaesthetist', reviewer: { name: 'Dr Obi', phone: '0803' + '1234567' }, review: { asaClass: 3, asaEmergency: true, mallampati: 2, fitness: 'defer', plannedAnaesthesia: 'general', planNotes: 'RSI', notes: 'Recent MI' } };
    const a = anaesthetistApplication(p, new Date('2026-12-06T09:30:00Z'));
    expect(a).toMatchObject({ asaClass: 3, mallampati: 2, fitness: 'defer', airwayNotes: '' });
    expect(a.notes.split('\n')).toEqual([
      'Recent MI', 'Planned anaesthesia: General anaesthesia', 'Plan: RSI', 'ASA: emergency (E)',
      'Reviewed by Dr Obi (08031234567) through the anaesthetist link, 6 Dec 2026, 10:30.',
    ]);
  });
});

describe('the nurse form', () => {
  const now = new Date('2026-12-06T10:00:00Z');
  it('sends results, vitals, ticks and a note; blank boxes are dropped', () => {
    const d = emptyDraft({ currentReview: null });
    d.reviewer = reviewer;
    d.results = { haemoglobin: ' 11.2 ', pcv: '', bloodGroup: 'O+', fbcDate: '2026-12-05' };
    const v = emptyVitals(new Date('2026-12-06T08:00:00Z'));
    v.values.pulse = '88'; v.values.systolic = '130'; v.values.diastolic = '85';
    d.vitals = [v, emptyVitals(now)];
    d.prepared = ['c1', 'c1'];
    d.note = ' fasting from midnight ';
    const p = draftToPayload('nurse', d, '') as NursePayload;
    expect(p.results).toEqual({ haemoglobin: '11.2', fbcDate: '2026-12-05', bloodGroup: 'O+' });
    expect(p.vitals).toHaveLength(1);
    expect(p.vitals![0]).toMatchObject({ pulse: 88, systolic: 130, diastolic: 85 });
    expect(p.prepared).toEqual(['c1']);
    expect(p.note).toBe('fasting from midnight');
    expect('photos' in p).toBe(false);
    expect(payloadProblem('nurse', p, ['c1', 'c2'])).toBeNull();
    expect(payloadProblem('nurse', p, ['c2'])).toBe('prepared item');
  });
  it('flags vitals that are not numbers or out of range before sending', () => {
    const d = emptyDraft({ currentReview: null });
    const v = emptyVitals(now);
    v.values.spo2 = '120'; v.values.pulse = 'abc'; v.values.temperature = '37.5';
    d.vitals = [v];
    expect(badVitals(d)).toEqual(['set 1: Pulse (20–250)', 'set 1: SpO₂ % (50–100)']);
  });
  it('a unit or a date alone is not an entry', () => {
    const p = cleanPayload({ v: 1, kind: 'nurse', reviewer, results: { glucoseUnit: 'mmol/L', glucoseDate: '2026-12-05' } } as NursePayload);
    expect(payloadProblem('nurse', p)).toBe('nothing entered');
  });
  it('refuses an option that is not on the list, and a fake photo', () => {
    expect(payloadProblem('nurse', { v: 1, kind: 'nurse', reviewer, results: { hiv: 'maybe' } })).toBe('result hiv');
    expect(payloadProblem('nurse', { v: 1, kind: 'nurse', reviewer, photos: [{ mime: 'image/svg+xml', data: 'PHN2Zz4=' }] })).toBe('photo type');
  });
  it('the draft survives a reload but never keeps the PIN', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } } as unknown as Storage;
    const d = emptyDraft({ currentReview: null });
    d.reviewer = reviewer; d.note = 'x';
    saveDraft(store, 'k', d);
    expect(loadDraft(store, 'k', { currentReview: null })).toMatchObject({ reviewer, note: 'x' });
    expect([...mem.values()].join()).not.toMatch(/pin/i);
  });
});

describe('accepting a nurse submission', () => {
  it('lists changed results separately and never counts units as changes', () => {
    const { next, added, changed } = mergeResults({ haemoglobin: '10', glucoseUnit: 'mg/dL', pcv: '' }, { haemoglobin: '11.5', glucoseUnit: 'mmol/L', pcv: '33', unknown: '1' });
    expect(next).toEqual({ haemoglobin: '11.5', glucoseUnit: 'mmol/L', pcv: '33' });
    expect(changed.map(c => [c.key, c.from, c.to])).toEqual([['haemoglobin', '10', '11.5']]);
    expect(added.map(c => c.key).sort()).toEqual(['glucoseUnit', 'pcv']);
  });
  it('vital rows have ids derived from the submission, so accepting twice never doubles them', () => {
    const rows = vitalRows('sub-1', 'pt-1', [{ at: '2026-12-06T08:00:00Z', pulse: 80, note: 'after walk' }], 'u1', 'Nurse Ada');
    expect(rows[0]).toMatchObject({ id: derivedId('sub-1', 'vitals', 0), patientId: 'pt-1', pulse: 80, heartRate: 80, temperature: 0, recordedBy: 'u1' });
    expect(rows[0].notes).toBe('Entered by Nurse Ada (nurse) through the surgery link — after walk');
    expect(vitalRows('sub-1', 'pt-1', [{ at: '2026-12-06T08:00:00Z', pulse: 80 }], 'u1', 'x')[0].id).toBe(rows[0].id);
  });
  it('flags out-of-window and worrying vitals', () => {
    const at = new Date('2026-12-06T10:00:00Z');
    expect(vitalsOutsideWindow([{ at: '2026-12-03T10:00:00Z', pulse: 80 }, { at: '2026-12-05T10:00:00Z', pulse: 80 }], at)).toHaveLength(1);
    expect(vitalsConcerns({ at: '', systolic: 190, spo2: 91, temperature: 37 })).toEqual(['systolic 190', 'SpO₂ 91%']);
    expect(nurseSummary({ v: 1, kind: 'nurse', reviewer, results: { haemoglobin: '1', fbcDate: '2026-01-01' }, prepared: ['a'] })).toEqual(['1 result', '1 consumable prepared']);
  });
});

describe('the snapshot', () => {
  const vitals = [
    { id: 'a', patientId: 'p', temperature: 36.8, pulse: 80, respiratoryRate: 16, bloodPressureSystolic: 120, bloodPressureDiastolic: 80, oxygenSaturation: 98, weight: 72, recordedBy: 'u', recordedAt: new Date('2026-12-06T06:00:00Z') },
    { id: 'b', patientId: 'p', temperature: 0, pulse: 0, respiratoryRate: 0, bloodPressureSystolic: 0, bloodPressureDiastolic: 0, oxygenSaturation: 0, recordedBy: 'u', recordedAt: new Date('2026-12-01T06:00:00Z') },
  ] as VitalSigns[];
  const base = {
    patient: { name: 'Ada Obi', dateOfBirth: '1980-12-07', gender: 'female', allergies: ['Penicillin'] },
    surgery: { procedure: 'Abdominoplasty', date: '2026-12-08' },
    conditions: ['Hypertension'], results: { haemoglobin: '11', pcv: '', notAResult: 'x' }, requested: ['FBC'], vitals,
    consumables: [{ id: 'c1', name: 'Gauze', quantity: 10 }], currentReview: { asaClass: 2, mallampati: 1, airwayNotes: '', notes: '', fitness: 'fit' },
    sharedBy: 'Dr Owner', now: new Date('2026-12-06T10:00:00Z'),
  };
  it('the nurses see the consumables, not the anaesthetic review; only the last 48 h of vitals', () => {
    const s = buildSurgerySnapshot({ ...base, kind: 'nurse' });
    expect(s.consumables).toHaveLength(1);
    expect(s.currentReview).toBeNull();
    expect(s.results).toEqual({ haemoglobin: '11' });
    expect(s.recentVitals).toHaveLength(1);
    expect(s.recentVitals[0]).toMatchObject({ pulse: 80, systolic: 120 });
    expect(s.patient).toMatchObject({ ageYears: 45, weightKg: 72 });
  });
  it('the anaesthetist sees the review, not the consumables', () => {
    const s = buildSurgerySnapshot({ ...base, kind: 'anaesthetist' });
    expect(s.consumables).toEqual([]);
    expect(s.currentReview).toMatchObject({ asaClass: 2 });
    expect(ageYears(null, new Date())).toBeNull();
  });
});

describe('the link', () => {
  it('lasts until the end of the day after the operation in Lagos', () => {
    const now = new Date('2026-12-06T10:00:00Z');
    expect(linkExpiry(new Date('2026-12-08T00:00:00Z'), now).toISOString()).toBe('2026-12-09T23:00:00.000Z');
    expect(linkExpiry(null, now).toISOString()).toBe('2026-12-13T10:00:00.000Z');
    // An operation already past: at least a day from now.
    expect(linkExpiry(new Date('2026-11-01T00:00:00Z'), now).toISOString()).toBe('2026-12-07T10:00:00.000Z');
  });
  it('the WhatsApp text carries the link and initials, never the PIN or the name', () => {
    const url = surgeryShareWhatsApp('https://x.test/surgery-link/T', 'nurse', { sharedBy: 'Dr Owner', patientInitials: initialsOf('Ada Obi'), procedure: 'Abdominoplasty', expiresAt: new Date('2026-12-09T23:00:00Z'), phoneDigits: '2348031234567' });
    const text = decodeURIComponent(url.split('?text=')[1]);
    expect(url.startsWith('https://wa.me/2348031234567?')).toBe(true);
    expect(text).toContain('A.O.');
    expect(text).not.toContain('Ada');
    expect(text).toMatch(/PIN separately/);
  });
  it('states', () => {
    const now = new Date('2026-12-06T10:00:00Z');
    const live = { revoked_at: null, revoked_reason: null, expires_at: '2026-12-07T00:00:00Z', locked_until: null };
    expect(surgeryShareState(live, now)).toBe('active');
    expect(surgeryShareState({ ...live, locked_until: '2026-12-06T10:10:00Z' }, now)).toBe('locked');
    expect(surgeryShareState({ ...live, revoked_at: 'x', revoked_reason: 'replaced' }, now)).toBe('replaced');
    expect(surgeryShareState({ ...live, expires_at: '2026-12-06T09:00:00Z' }, now)).toBe('expired');
  });
});
