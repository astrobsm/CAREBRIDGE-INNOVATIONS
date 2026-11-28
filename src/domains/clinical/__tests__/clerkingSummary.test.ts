import { describe, it, expect } from 'vitest';
import { emptyClerking, emptyFollowUp, formatDuration, generateNarrative } from '../clerking/engine';
import {
  ageDescriptor, appSummary, clerkingFacts, followUpFacts, noteWithSummary, patientPhrase, summariseClerking, summariseFollowUp,
} from '../clerking/summary';
import type { Suggestion } from '../clerking/types';

const accepted = (id: string, kind: Suggestion['kind'], text: string, reasons: string[] = []): Suggestion =>
  ({ id, kind, text, reasons, source: 'rules', decision: 'accepted' });

function burnCase() {
  const d = emptyClerking();
  d.source = { informant: 'Relative', reliability: 'Reliable' };
  d.complaints = [
    { uid: '1', complaintId: 'burn', label: 'Burn', duration: { value: 1, unit: 'days' }, answers: { onset: 'Sudden (seconds–minutes)' } },
    { uid: '2', complaintId: 'other', label: 'Fever', duration: { value: 3, unit: 'days' }, answers: {} },
    { uid: '3', complaintId: 'other', label: 'Itching', duration: { value: null, unit: 'days' }, answers: {} },
  ];
  d.allergyStatus = 'nkda';
  d.medicationStatus = 'none';
  d.vitals = { temperature: 38.4, pulse: 132 };
  d.exam = { local_burn: { tbsa_percent: 12 } };
  d.impression = 'Scald, 12% TBSA, febrile';
  return d;
}

describe('durations', () => {
  it('agree with the number: 1 day, 3 days, 1 week', () => {
    expect(formatDuration({ value: 1, unit: 'days' })).toBe('1 day');
    expect(formatDuration({ value: 3, unit: 'days' })).toBe('3 days');
    expect(formatDuration({ value: 1, unit: 'weeks' })).toBe('1 week');
    expect(formatDuration({ value: 2, unit: 'month' })).toBe('2 months');
    expect(formatDuration({ value: null, unit: 'days' })).toBeNull();
  });
  it('the generated clerking note no longer says "1 days"', () => {
    const note = generateNarrative({ ctx: {}, data: burnCase() });
    expect(note).toContain('Burn — 1 day');
    expect(note).not.toMatch(/\b1 days\b/);
  });
});

describe('who', () => {
  it('describes age with units and sex, or says they were not recorded', () => {
    expect(ageDescriptor({ ageYears: 2, ageMonths: 27 })).toBe('2-year-old');
    expect(ageDescriptor({ ageYears: 0, ageMonths: 8 })).toBe('8-month-old');
    expect(ageDescriptor({ ageYears: 1, ageMonths: 18 })).toBe('18-month-old');
    expect(patientPhrase({ ageYears: 2, ageMonths: 27, sex: 'Male' })).toBe('A 2-year-old male');
    expect(patientPhrase({ ageYears: 8, sex: 'Female' })).toBe('An 8-year-old female');
    expect(patientPhrase({ ageYears: 40 })).toBe('A 40-year-old patient (sex not recorded)');
    expect(patientPhrase({})).toBe('A patient of unrecorded age (sex not recorded)');
  });
});

describe('summariseClerking', () => {
  const text = summariseClerking({
    ctx: { ageYears: 2, ageMonths: 27, sex: 'Male' },
    data: burnCase(),
    suggestions: [
      accepted('dx1', 'differential', 'Partial-thickness scald'),
      accepted('inv1', 'investigation', 'Full blood count'),
      accepted('tx1', 'treatment', 'Analgesia per local guideline'),
      { ...accepted('tx2', 'treatment', 'Rejected thing'), decision: 'rejected' },
    ],
    planLines: [{ section: 'follow_up', text: 'Dressing clinic in 2 days' }],
  });

  it('writes plain prose from the documented data', () => {
    expect(text).toContain('A 2-year-old male presented with burn for 1 day, fever for 3 days and itching (duration not recorded).');
    expect(text).toContain('The history was obtained from a relative and was considered reliable.');
    expect(text).toContain('No known drug allergies.');
    expect(text).toContain('No regular medicines.');
    expect(text).toMatch(/vital signs were temperature 38\.4 °C and pulse 132\/min/);
    expect(text).toContain('Impression: Scald, 12% TBSA, febrile.');
    expect(text).toContain('Problem list: (1) Partial-thickness scald.');
    expect(text).toContain('Key investigations: Full blood count.');
    expect(text).toContain('Treatment: Analgesia per local guideline.');
    expect(text).toContain('Follow-up: Dressing clinic in 2 days.');
    expect(text).not.toContain('Rejected thing');
    expect(text).not.toMatch(/\b1 days\b/);
    expect(text.split('\n\n').length).toBeGreaterThanOrEqual(3);
  });

  it('invents nothing when the sections are empty', () => {
    const empty = summariseClerking({ ctx: {}, data: emptyClerking() });
    expect(empty).toContain('A patient of unrecorded age (sex not recorded) was clerked; no presenting complaint was documented.');
    // The only background line: an unrecorded allergy status is said to be unrecorded.
    expect(empty).toContain('Allergy status was not recorded.');
    expect(empty).not.toMatch(/normal|unremarkable|no abnormality|NAD|denied|no history of|on examination|plan|impression|problem list/i);
    expect(empty.split('\n\n')).toHaveLength(2);
  });

  it('never calls an undocumented examination normal and skips unexamined systems', () => {
    const d = burnCase();
    d.exam = { cvs: {}, local_burn: { tbsa_percent: 12 } };
    const t = summariseClerking({ ctx: {}, data: d });
    expect(t).not.toMatch(/Cardiovascular/);
    expect(t).not.toMatch(/normal/i);
  });

  it('carries no name or hospital number in the facts sent to Claude', () => {
    const facts = clerkingFacts({ ctx: { ageYears: 30, sex: 'Female' }, data: burnCase() });
    const json = JSON.stringify(facts);
    expect(json).not.toMatch(/patientLabel|hospitalNumber|phone/i);
    expect(facts.patient).toEqual({ age: '30-year-old', sex: 'female', description: 'A 30-year-old female' });
  });
});

describe('summariseFollowUp', () => {
  const fu = emptyFollowUp();
  fu.symptoms = 'Less pain, sleeping well';
  fu.problems = [
    { problemId: 'p1', label: 'Partial-thickness scald', status: 'improved', note: 'granulating, 4×3 cm' },
    { problemId: 'p2', label: 'Wound infection', status: 'resolved' },
    { problemId: 'p3', label: 'Anaemia', status: 'not_reviewed' },
  ];
  fu.plan = [
    { itemId: 'i1', text: 'Full blood count', kind: 'investigation', status: 'done', note: 'Hb 10.2 g/dL' },
    { itemId: 'i2', text: 'Oral iron', kind: 'treatment', status: 'not_reviewed' },
  ];
  fu.newComplaints = [{ uid: 'n', complaintId: 'other', label: 'Cough', duration: { value: 1, unit: 'weeks' }, answers: {} }];

  it('summarises interval history, per-problem response and plan changes', () => {
    const t = summariseFollowUp({ ctx: { ageYears: 2, sex: 'Male' }, data: fu, suggestions: [accepted('dx', 'differential', 'Upper respiratory tract infection')] });
    expect(t).toContain('Follow-up review of a 2-year-old male.');
    expect(t).toContain('Interval history: Less pain, sleeping well.');
    expect(t).toContain('New since the last review: cough for 1 week.');
    expect(t).toContain('Partial-thickness scald has improved (granulating, 4×3 cm).');
    expect(t).toContain('Wound infection has resolved.');
    expect(t).toContain('Not reviewed at this visit: Anaemia.');
    expect(t).toContain('Plan progress: Full blood count — completed (Hb 10.2 g/dL).');
    expect(t).not.toContain('Oral iron');
    expect(t).toContain('New problems: Upper respiratory tract infection.');
  });

  it('says only "Follow-up review." when nothing was documented', () => {
    expect(summariseFollowUp({ data: emptyFollowUp() })).toBe('Follow-up review.');
    expect(followUpFacts({ data: emptyFollowUp() }).patient).toBeNull();
  });
});

describe('storing and printing', () => {
  it('appSummary is the app summary of either kind, marked unedited', () => {
    const s = appSummary({ kind: 'initial', data: burnCase(), suggestions: [] }, { ageYears: 2, sex: 'Male' }, 'Dr A', '2026-11-28T10:00:00.000Z');
    expect(s).toMatchObject({ source: 'app', edited: false, by: 'Dr A', at: '2026-11-28T10:00:00.000Z' });
    expect(s.text).toMatch(/^A 2-year-old male presented with burn for 1 day/);
    expect(appSummary({ kind: 'follow_up', data: emptyFollowUp(), suggestions: [] }, {}, undefined, 'x').text).toBe('Follow-up review.');
  });
  it('puts the summary at the top of the copied / printed note', () => {
    expect(noteWithSummary('NOTE', { text: 'Short prose.' })).toBe('SUMMARY\nShort prose.\n\nNOTE');
    expect(noteWithSummary('NOTE', null)).toBe('NOTE');
    expect(noteWithSummary('NOTE', { text: '   ' })).toBe('NOTE');
  });
});
