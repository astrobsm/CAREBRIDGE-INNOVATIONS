import { describe, it, expect } from 'vitest';
import type { Admission, Surgery, WardRound } from '../../../../types';
import { admissionHeader, buildWardRoundPayload, chooseWardRound, lastRoundAt, mergeWardRoundPatient, wardRoundNoteText } from '../wardRoundPlan';

const d = (day: number, h = 9) => new Date(2026, 10, day, h, 0);
const NOW = d(29, 10);
const any = <T,>(x: unknown) => x as T;

describe('admissionHeader', () => {
  const adm = any<Admission>({ id: 'a1', hospitalId: 'H1', wardName: 'Ward 3', bedNumber: '12', admissionDiagnosis: 'Burns 20% TBSA', admissionDate: d(25, 22), status: 'active' });
  it('counts the day of admission from 1 and the post-op day from 0', () => {
    const h = admissionHeader(adm, any<Surgery[]>([
      { id: 's0', status: 'completed', scheduledDate: d(10), procedureName: 'Old op' },
      { id: 's1', status: 'completed', scheduledDate: d(27, 8), actualStartTime: d(27, 11), procedureName: 'Debridement and STSG' },
      { id: 's2', status: 'scheduled', scheduledDate: d(30), procedureName: 'Future op' },
      { id: 's3', status: 'cancelled', actualStartTime: d(28), procedureName: 'Cancelled op' },
    ]), NOW);
    expect(h).toMatchObject({ hospitalId: 'H1', ward: 'Ward 3', bed: '12', dayOfAdmission: 5, postOpDay: 2, procedure: 'Debridement and STSG' });
  });
  it('has no post-op day without an operation in this admission', () => {
    expect(admissionHeader(adm, [], NOW).postOpDay).toBeNull();
    expect(admissionHeader(any<Admission>({ ...adm, admissionDate: 'garbage' }), [], NOW).dayOfAdmission).toBeNull();
  });
});

describe('buildWardRoundPayload', () => {
  const problems = [{ id: 'p1', label: 'Burn wound', hospitalId: 'H1' }, { id: 'p2', label: 'Anaemia', hospitalId: 'H1' }];
  const base = { patientId: 'P1', hospitalId: 'H1', at: NOW.toISOString(), roundId: 'R1' };

  it('one review per problem reviewed, one general note with plan, tasks and photos, all on one round', () => {
    const { entries, errors } = buildWardRoundPayload({
      ...base,
      problems: [
        { problemId: 'p1', response: 'improved', note: 'Granulating well' },
        { problemId: 'p2', status: 'worsening' },
        { problemId: 'p9', note: 'not this patient' },
      ],
      plan: 'Dressing change; mobilise', tasks: ['Repeat FBC', ' '], photoIds: ['ph1'],
    }, problems);
    expect(errors).toEqual([]);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({ kind: 'review', problemId: 'p1', response: 'improved', status: 'improving', note: 'Granulating well', roundId: 'R1' });
    expect(entries[1]).toMatchObject({ kind: 'review', problemId: 'p2', status: 'worsening', roundId: 'R1' });
    expect(entries[2]).toMatchObject({ kind: 'note', note: "Today's plan: Dressing change; mobilise\nTasks: Repeat FBC", tasks: ['Repeat FBC'], photoIds: ['ph1'], roundId: 'R1' });
    expect(entries[2].problemId).toBeUndefined();
    expect(new Set(entries.map(e => e.at)).size).toBe(1);
  });
  it('skips problems with nothing recorded; with nothing at all it still records the patient was seen', () => {
    const { entries } = buildWardRoundPayload({ ...base, problems: [{ problemId: 'p1', response: '', status: '', note: ' ' }] }, problems);
    expect(entries).toEqual([expect.objectContaining({ kind: 'note', note: 'Seen on the ward round.', roundId: 'R1' })]);
  });
  it('no general note when problems were reviewed and there is no plan', () => {
    const { entries } = buildWardRoundPayload({ ...base, problems: [{ problemId: 'p1', note: 'ok' }] }, problems);
    expect(entries.map(e => e.kind)).toEqual(['review']);
  });
  it('the ward round record gets a readable summary', () => {
    const { entries } = buildWardRoundPayload({ ...base, problems: [{ problemId: 'p1', response: 'worse', note: 'slough' }], plan: 'Debride' }, problems);
    expect(wardRoundNoteText(entries, problems)).toBe("Burn wound: worse, → worsening, slough\nToday's plan: Debride");
  });
});

describe('the wardRounds record', () => {
  const round = (id: string, extra: Partial<WardRound> = {}) => any<WardRound>({
    id, hospitalId: 'H1', wardName: 'Ward 3', roundDate: d(29, 7), status: 'in_progress', patients: [], createdAt: d(29), updatedAt: d(29), ...extra,
  });
  it("chooses today's round at the patient's hospital: the one listing them, else their ward, else the only one", () => {
    const listing = round('r2', { wardName: 'Ward 5', patients: [any({ patientId: 'P1' })] });
    expect(chooseWardRound([round('r1'), listing], { hospitalId: 'H1', wardName: 'Ward 3', patientId: 'P1', now: NOW })?.id).toBe('r2');
    expect(chooseWardRound([round('r1'), round('r5', { wardName: 'Ward 5' })], { hospitalId: 'H1', wardName: 'ward 3 ', patientId: 'P1', now: NOW })?.id).toBe('r1');
    expect(chooseWardRound([round('r1', { wardName: 'Ward 9' })], { hospitalId: 'H1', wardName: 'Ward 3', patientId: 'P1', now: NOW })?.id).toBe('r1');
    expect(chooseWardRound([round('r1', { wardName: 'Ward 8' }), round('r5', { wardName: 'Ward 9' })], { hospitalId: 'H1', wardName: 'Ward 3', patientId: 'P1', now: NOW })).toBeNull();
    expect(chooseWardRound([round('r1', { roundDate: d(28) })], { hospitalId: 'H1', patientId: 'P1', now: NOW })).toBeNull();
    expect(chooseWardRound([round('r1', { status: 'cancelled' })], { hospitalId: 'H1', patientId: 'P1', now: NOW })).toBeNull();
    expect(chooseWardRound([round('r1', { hospitalId: 'H2' })], { hospitalId: 'H1', patientId: 'P1', now: NOW })).toBeNull();
  });
  it("adds the patient, or updates their line: notes replaced, orders merged, marked reviewed", () => {
    const note = { patientId: 'P1', patientName: 'A B', hospitalNumber: 'H/1', bedNumber: '12', note: 'Improving', orders: ['Repeat FBC'], by: 'Dr X', at: NOW };
    const added = mergeWardRoundPatient(round('r1', { patients: [any({ patientId: 'P2', status: 'pending' })] }), note);
    expect(added.patients).toHaveLength(2);
    expect(added.patients[1]).toMatchObject({ patientId: 'P1', status: 'reviewed', notes: 'Improving', orders: ['Repeat FBC'], reviewedBy: 'Dr X', bedNumber: '12' });
    const again = mergeWardRoundPatient(added, { ...note, note: 'Better', orders: ['Repeat FBC', 'Mobilise'] });
    expect(again.patients).toHaveLength(2);
    expect(again.patients[1]).toMatchObject({ notes: 'Better', orders: ['Repeat FBC', 'Mobilise'] });
    expect(again.patients[0]).toMatchObject({ patientId: 'P2', status: 'pending' });
  });
  it('the last round time comes from progress entries carrying a roundId', () => {
    expect(lastRoundAt([{ at: d(27).toISOString(), roundId: 'a' }, { at: d(28).toISOString() }, { at: d(26).toISOString(), roundId: 'b' }])).toBe(d(27).getTime());
    expect(lastRoundAt([{ at: d(28).toISOString() }])).toBeNull();
  });
});
