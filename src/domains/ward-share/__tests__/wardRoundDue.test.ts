import { describe, it, expect } from 'vitest';
import { isAfterWardRoundCutoff, lagosClock, lagosDayKey, lagosMidnightAfter, lagosMinuteOfDay } from '../lagosTime';
import { reviewedToday, sharedReviewTasks, wardRoundDueTasks, wardRoundHref } from '../wardRoundDue';
import { gatherTasks, groupTasks } from '../../dashboard/todayAgenda';

// Lagos is UTC+1 all year. 29 Nov 2026.
const lagos = (h: number, m = 0, day = 29) => new Date(Date.UTC(2026, 10, day, h - 1, m));
const TODAY = '2026-11-29';

describe('Lagos clock', () => {
  it('reckons the day and the time in Africa/Lagos, whatever the device zone', () => {
    expect(lagosDayKey(lagos(0, 30))).toBe('2026-11-29'); // 23:30 UTC on the 28th
    expect(lagosDayKey(new Date(Date.UTC(2026, 10, 28, 23, 30)))).toBe('2026-11-29');
    expect(lagosDayKey(new Date(Date.UTC(2026, 10, 28, 22, 59)))).toBe('2026-11-28');
    expect(lagosMinuteOfDay(lagos(14, 5))).toBe(14 * 60 + 5);
    expect(lagosClock(lagos(9, 7))).toBe('09:07');
    expect(lagosDayKey('garbage')).toBe('');
  });

  it('a link made today stops at the next Lagos midnight (23:00 UTC)', () => {
    expect(lagosMidnightAfter(lagos(8)).toISOString()).toBe('2026-11-29T23:00:00.000Z');
    expect(lagosMidnightAfter(lagos(23, 59)).toISOString()).toBe('2026-11-29T23:00:00.000Z');
    // 00:10 Lagos on the 30th belongs to the 30th: until the end of that day.
    expect(lagosMidnightAfter(new Date('2026-11-29T23:10:00Z')).toISOString()).toBe('2026-11-30T23:00:00.000Z');
    // Year end.
    expect(lagosMidnightAfter(new Date('2026-12-31T12:00:00Z')).toISOString()).toBe('2026-12-31T23:00:00.000Z');
  });

  it('the cut-off is 2 pm Lagos time', () => {
    expect(isAfterWardRoundCutoff(lagos(13, 59))).toBe(false);
    expect(isAfterWardRoundCutoff(lagos(14, 0))).toBe(true);
    expect(isAfterWardRoundCutoff(lagos(23, 59))).toBe(true);
    expect(isAfterWardRoundCutoff(lagos(0, 1))).toBe(false);
  });
});

const admissions = [
  { id: 'a1', patientId: 'P1', status: 'active', wardName: 'Ward 3', bedNumber: '12', hospitalId: 'H1' },
  { id: 'a2', patientId: 'P2', status: 'active', wardName: 'Ward 4' },
  { id: 'a2b', patientId: 'P2', status: 'active', wardName: 'Duplicate admission' },
  { id: 'a3', patientId: 'P3', status: 'discharged' },
  { id: 'a4', patientId: 'P4', status: 'active' },
];
const sub = (id: string, patient: string, status: string, at: Date) => ({ id, patient_id: patient, status, submitted_at: at.toISOString(), reviewer_name: 'Nurse Ada', reviewer_role: 'nurse' });

describe('wardRoundDueTasks', () => {
  it('one task per currently admitted patient, from the morning, due today, not yet overdue', () => {
    const t = wardRoundDueTasks({ now: lagos(7), today: TODAY, admissions, entries: [], submissions: [] });
    expect(t.map(x => x.patientId)).toEqual(['P1', 'P2', 'P4']);
    expect(t[0]).toMatchObject({
      source: 'ward_round_due', title: 'Ward round due', dueDay: TODAY, overdue: false,
      href: '/patients/P1?tab=ward_round', wardRound: { admissionId: 'a1', hospitalId: 'H1' },
    });
    expect(t[0].why).toContain('Ward 3 · Bed 12');
  });

  it('turns overdue after 2 pm, and groupTasks puts it under Overdue', () => {
    const t = wardRoundDueTasks({ now: lagos(14, 1), today: TODAY, admissions, entries: [], submissions: [] });
    expect(t.every(x => x.overdue && x.title === 'Ward round overdue')).toBe(true);
    const groups = groupTasks(gatherTasks({ today: TODAY, wardRoundTasks: t }), TODAY);
    expect(groups.overdue.map(x => x.patientId)).toEqual(['P1', 'P2', 'P4']);
    expect(groups.today).toEqual([]);
    const morning = groupTasks(gatherTasks({ today: TODAY, wardRoundTasks: wardRoundDueTasks({ now: lagos(9), today: TODAY, admissions, entries: [], submissions: [] }) }), TODAY);
    expect(morning.today).toHaveLength(3);
    expect(morning.overdue).toHaveLength(0);
  });

  it('is satisfied by the owner\'s own save today, or a pending / approved shared review today', () => {
    const entries = [
      { patientId: 'P1', roundId: 'R1', at: lagos(8).toISOString() },
      { patientId: 'P4', at: lagos(8).toISOString() }, // a plain progress note is not a ward round
      { patientId: 'P2', roundId: 'R0', at: lagos(20, 0, 28).toISOString() }, // yesterday's round
    ];
    let t = wardRoundDueTasks({ now: lagos(15), today: TODAY, admissions, entries, submissions: [] });
    expect(t.map(x => x.patientId)).toEqual(['P2', 'P4']);
    t = wardRoundDueTasks({ now: lagos(15), today: TODAY, admissions, entries, submissions: [sub('s1', 'P2', 'pending', lagos(11)), sub('s2', 'P4', 'approved', lagos(12))] });
    expect(t).toEqual([]);
  });

  it('a rejected shared review, or one from yesterday, does not count', () => {
    const seen = reviewedToday(lagos(15), [], [sub('s1', 'P2', 'rejected', lagos(11)), sub('s2', 'P4', 'pending', lagos(23, 0, 28))]);
    expect(seen.size).toBe(0);
    expect(wardRoundDueTasks({ now: lagos(15), today: TODAY, admissions, entries: [], submissions: [sub('s1', 'P2', 'rejected', lagos(11))] }).map(x => x.patientId)).toContain('P2');
  });
});

describe('sharedReviewTasks', () => {
  it('one "review and approve" task per pending submission, naming the reviewer and role', () => {
    const t = sharedReviewTasks([sub('s1', 'P2', 'pending', lagos(11, 20)), sub('s2', 'P4', 'approved', lagos(12))]);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({
      key: 'ward-share:s1', source: 'ward_round_shared', patientId: 'P2', dueDay: TODAY,
      title: 'Shared ward round from Nurse Ada (nurse) — review and approve',
      href: wardRoundHref('P2', 's1'),
    });
    expect(t[0].why).toBe('Submitted 11:20 · nothing is actioned until you approve');
    expect(t[0].href).toBe('/patients/P2?tab=ward_round&wardShare=s1');
  });
});
