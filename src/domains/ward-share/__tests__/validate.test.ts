import { describe, it, expect } from 'vitest';
import { cleanPayload, payloadProblem, problemInWords, reviewerProblem } from '../validate';
import { LIMITS, type WardReviewPayload } from '../types';
import { badNumbers, describeDevice, draftKey, draftToPayload, emptyDraft, loadDraft, parseNum, saveDraft } from '../public/draft';
import { fitPhoto, LADDER } from '../public/compress';

const reviewer = { name: 'Dr Chidi Okeke', role: 'doctor' as const, phone: '0803 123 4567', device: 'Android · 412×915' };
const base = (extra: Partial<WardReviewPayload> = {}): WardReviewPayload => ({ v: 1, reviewer, ...extra });
const b64 = (n: number) => 'A'.repeat(n);

describe('reviewerProblem', () => {
  it('needs a full name, a role and a phone', () => {
    expect(reviewerProblem(reviewer)).toBeNull();
    expect(reviewerProblem({ ...reviewer, name: 'A' })).toMatch(/name/);
    expect(reviewerProblem({ ...reviewer, role: undefined })).toMatch(/role/);
    expect(reviewerProblem({ ...reviewer, phone: '12' })).toMatch(/phone/);
    expect(reviewerProblem({ ...reviewer, phone: 'call me maybe' })).toMatch(/phone/);
    expect(reviewerProblem({ ...reviewer, phone: '+234 (803) 123-4567' })).toBeNull();
  });
});

describe('payloadProblem (mirrors the server)', () => {
  it('accepts a full review', () => {
    expect(payloadProblem(base({
      seenAt: '2026-11-29T09:00:00.000Z',
      vitals: { temperature: 37.4, pulse: 92, systolic: 120, diastolic: 80, respiratoryRate: 18, spo2: 97, pain: 3, urineOutputMl: 1200, urinePeriodHours: 24, note: 'Comfortable' },
      problems: [{ problemId: 'p1', status: 'improving', note: 'Less pain' }],
      wounds: [{ woundId: 'w1', lengthCm: 4, widthCm: 3, woundBed: ['granulation'], exudateAmount: 'light', infectionSigns: [], note: 'Clean' }],
      results: [{ name: 'Hb', value: 9.8, unit: 'g/dL', flag: 'low' }],
      planSuggestions: ['Repeat FBC tomorrow'],
      generalNote: 'Seen at 9',
      photoConsent: true,
      photos: [{ mime: 'image/jpeg', data: b64(1000), woundId: 'w1', width: 800, height: 600 }],
    }))).toBeNull();
  });

  it('refuses a review with nothing entered', () => {
    expect(payloadProblem(base())).toBe('nothing entered');
    expect(payloadProblem(base({ generalNote: '   ', vitals: { note: ' ' } }))).toBe('nothing entered');
    expect(problemInWords('nothing entered')).toMatch(/Nothing has been entered/);
  });

  it('checks who is reviewing', () => {
    expect(payloadProblem({ v: 1, generalNote: 'x' })).toBe('reviewer missing');
    expect(payloadProblem(base({ reviewer: { ...reviewer, role: 'porter' as never }, generalNote: 'x' }))).toBe('reviewer role');
    expect(payloadProblem(base({ reviewer: { ...reviewer, phone: '123' }, generalNote: 'x' }))).toBe('reviewer phone');
  });

  it('refuses unknown fields and out-of-range vitals', () => {
    expect(payloadProblem({ ...base({ generalNote: 'x' }), approve: true })).toBe('unknown field approve');
    expect(payloadProblem(base({ vitals: { temperature: 50 } }))).toBe('vitals temperature out of range');
    expect(payloadProblem(base({ vitals: { pulse: '90' as never } }))).toBe('vitals pulse');
    expect(payloadProblem(base({ vitals: { glucose: 5 } as never }))).toBe('vitals field glucose');
  });

  it('checks problems, wounds, results and plan', () => {
    expect(payloadProblem(base({ problems: [{ problemId: 'p1', status: 'better' as never }] }))).toBe('problem status');
    expect(payloadProblem(base({ wounds: [{ woundId: 'w1', lengthCm: 500 }] }))).toBe('wound lengthCm');
    expect(payloadProblem(base({ wounds: [{ woundId: 'w1', exudateAmount: 'lots' as never }] }))).toBe('wound exudate');
    expect(payloadProblem(base({ results: [{ name: 'Hb', value: '' }] }))).toBe('result value');
    expect(payloadProblem(base({ planSuggestions: ['x'.repeat(LIMITS.planMax + 1)] }))).toBe('plan suggestion');
    expect(payloadProblem(base({ planSuggestions: Array(LIMITS.planSuggestions + 1).fill('x') }))).toBe('plan suggestions');
  });

  it('photos: at most 4, each and all within the size cap, raster only, and only with consent', () => {
    const ph = (n = 100) => ({ mime: 'image/jpeg' as const, data: b64(n) });
    expect(payloadProblem(base({ photos: [ph()] }))).toBe('photo consent');
    expect(payloadProblem(base({ photoConsent: true, photos: Array(5).fill(ph()) }))).toBe('photos');
    expect(payloadProblem(base({ photoConsent: true, photos: [ph(LIMITS.photoChars + 4)] }))).toBe('photo data');
    expect(payloadProblem(base({ photoConsent: true, photos: [ph(600_000), ph(600_000), ph(600_000), ph(600_000)] }))).toBe('photos too large');
    expect(payloadProblem(base({ photoConsent: true, photos: [{ mime: 'image/svg+xml' as never, data: 'PHN2Zz4=' }] }))).toBe('photo type');
    expect(payloadProblem(base({ photoConsent: true, photos: [{ mime: 'image/jpeg', data: 'abc"><script>' }] }))).toBe('photo data');
    expect(payloadProblem(base({ photoConsent: true, photos: [ph()] }))).toBeNull();
  });

  it('refuses a payload over the size limit (photos excluded)', () => {
    expect(payloadProblem(base({
      problems: Array.from({ length: 50 }, (_, i) => ({ problemId: `p${i}`, status: 'same' as const, note: 'x'.repeat(1000) })),
      wounds: Array.from({ length: 10 }, () => ({ woundId: null, note: 'x'.repeat(1000) })),
      planSuggestions: Array(20).fill('x'.repeat(500)),
      generalNote: 'x'.repeat(2000),
    }))).toBe('too large');
    // Photos do not count towards it (they have their own caps).
    expect(payloadProblem(base({ generalNote: 'x', photoConsent: true, photos: [{ mime: 'image/jpeg', data: b64(600_000) }] }))).toBeNull();
  });
});

describe('cleanPayload and the reviewer form', () => {
  it('drops blank entries and keeps numbers', () => {
    const p = cleanPayload(base({
      vitals: { temperature: 37, note: '  ' }, problems: [{ problemId: 'p1', status: '' as never }, { problemId: 'p2', status: 'worse', note: ' ' }],
      wounds: [{ woundId: 'w1', label: 'Leg' }, { woundId: 'w2', lengthCm: 3 }], results: [{ name: ' ', value: '1' }], planSuggestions: ['  ', 'Dress daily'],
    }));
    expect(p.vitals).toEqual({ temperature: 37 });
    expect(p.problems).toEqual([{ problemId: 'p2', status: 'worse' }]);
    expect(p.wounds).toEqual([{ woundId: 'w2', lengthCm: 3 }]);
    expect(p.results).toBeUndefined();
    expect(p.planSuggestions).toEqual(['Dress daily']);
    expect(payloadProblem(p)).toBeNull();
  });

  it('turns the typed form into a valid payload; bad numbers are caught', () => {
    const d = emptyDraft({ wounds: [{ id: 'w1', label: 'Left leg' }] });
    d.reviewer = { name: 'Nurse Ada Obi', role: 'nurse', phone: '08031234567' };
    d.vitals.temperature = '37,8';
    d.vitals.pulse = 'fast';
    expect(badNumbers(d)).toEqual(['pulse']);
    d.vitals.pulse = '104';
    d.problems = { p1: { status: 'same', note: '' } };
    d.wounds[0].lengthCm = '5';
    d.plans = ['Review by surgeon'];
    const p = draftToPayload(d, 'Android', new Date('2026-11-29T09:00:00Z'));
    expect(p).toMatchObject({ v: 1, seenAt: '2026-11-29T09:00:00.000Z', vitals: { temperature: 37.8, pulse: 104 }, problems: [{ problemId: 'p1', status: 'same' }], wounds: [{ woundId: 'w1', label: 'Left leg', lengthCm: 5 }], planSuggestions: ['Review by surgeon'] });
    expect(payloadProblem(p)).toBeNull();
    expect(parseNum('')).toBeUndefined();
  });

  it('keeps the draft in session storage, without the photos when they do not fit', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { if (v.length > 5000) throw new Error('quota'); mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
    const d = emptyDraft({ wounds: [] });
    d.reviewer.name = 'Dr X Y';
    d.photos = [{ mime: 'image/jpeg', data: b64(6000) }];
    expect(saveDraft(store, draftKey('t'.repeat(43)), d)).toBe('saved_without_photos');
    const back = loadDraft(store, draftKey('t'.repeat(43)), { wounds: [] });
    expect(back.reviewer.name).toBe('Dr X Y');
    expect(back.photos).toEqual([]);
    expect(back.wounds).toHaveLength(1); // no wounds in the record: one free wound entry
    expect(JSON.stringify([...mem.values()])).not.toMatch(/pin/i);
  });

  it('describes the device without the user agent string', () => {
    expect(describeDevice({ platform: 'Linux armv8l', language: 'en-NG', userAgentData: { platform: 'Android', mobile: true } }, { width: 412, height: 915 })).toBe('Android · mobile · 412×915 · en-NG');
  });
});

describe('fitPhoto', () => {
  it('steps down the ladder until the photo fits the per-photo limit', async () => {
    const calls: number[] = [];
    const draw = async (_: string, edge: number) => { calls.push(edge); return { dataUrl: `data:image/jpeg;base64,${b64(edge >= 1024 ? 900_000 : 400_000)}`, width: edge, height: edge }; };
    const out = await fitPhoto('data:image/png;base64,AAAA', draw);
    expect(out.data.length).toBe(400_000);
    expect(calls).toEqual([1280, 1280, 1024, 800]);
  });
  it('gives up after the last step', async () => {
    const draw = async () => ({ dataUrl: `data:image/jpeg;base64,${b64(LIMITS.photoChars + 10)}`, width: 1, height: 1 });
    await expect(fitPhoto('x', draw)).rejects.toThrow(/too large/);
    expect(LADDER.length).toBeGreaterThan(3);
  });
});
