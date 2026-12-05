/**
 * Home-care visits and weekly reports: GPS / time flags, duty derivation in
 * Lagos time, matching and statuses, chase / commend messages (initials,
 * never HIV), the report draft and the de-identified assisted payload.
 */
import { describe, expect, it } from 'vitest';
import { newEnrolment } from '../model';
import { DEFAULT_SETTINGS } from '../settings';
import type { HomeCareEnrolment, TeamMember } from '../types';
import { checkPoint, clockFlag, clockSkewSeconds, distanceM, visitFlags } from '../visits/geo';
import { addDays, carePeriod, countDuties, dutyBoard, expectedDuties, lagosDate, readPattern, weekStartOf, weekday } from '../visits/schedule';
import { bulkChaseText, chaseText, commendText } from '../visits/dutyMessages';
import type { HomeCareVisit } from '../visits/visitTypes';
import { visitPayloadProblem } from '../visits/visitValidate';
import { emptyVisitDraft, loadVisitDraft, saveVisitDraft } from '../visits/public/draft';
import { buildWeeklyDraft, BILLING_NOTE, reportText, type WeekData } from '../reports/weeklyDraft';
import { buildReportPrompt, mergeAssisted, parseReportAssisted, reidentifyReport, ageBand } from '../reports/assisted';
import { weekDataFrom } from '../reports/weekData';
import { nextPeriod, reportDue } from '../reports/reportDue';
import type { HomeCareReport } from '../reports/reportTypes';

const HOME = { lat: 6.4413, lng: 7.4988 }; // Enugu
const north = (m: number) => ({ lat: HOME.lat + m / 111_320, lng: HOME.lng });

function member(over: Partial<TeamMember> = {}): TeamMember {
  return { id: 'm1', role: 'nurse', source: 'external', name: 'Ada Okafor', phone: '08030000000', visitMinutes: 60, visitPattern: 'Mon, Wed, Fri morning', ...over } as TeamMember;
}

function enrolment(over: Partial<HomeCareEnrolment> = {}): HomeCareEnrolment {
  const e = newEnrolment({ id: 'e1', patientId: 'p1', actor: { id: 'u1', name: 'Coord' }, settings: DEFAULT_SETTINGS, now: new Date('2026-11-30T08:00:00Z') });
  return {
    ...e, status: 'active', activatedAt: '2026-12-06T23:30:00Z' /* 00:30 Mon 7 Dec in Lagos */, team: [member()],
    schedule: { startDate: '2026-12-07', durationWeeks: 4 }, coordinatorName: 'Chidi Eze', coordinatorPhone: '08031111111', ...over,
  };
}

function visit(over: Partial<HomeCareVisit> = {}): HomeCareVisit {
  return {
    id: 'v1', clientVisitId: 'c1', linkId: 'l1', enrolmentId: 'e1', patientId: 'p1', memberKey: 'm1', memberName: 'Ada Okafor', memberRole: 'Nurse',
    status: 'submitted', arrive: { deviceAt: '2026-12-07T08:05:00Z', serverAt: '2026-12-07T08:05:00Z', ...north(20), accuracyM: 15 },
    leave: { deviceAt: '2026-12-07T09:00:00Z', serverAt: '2026-12-07T09:00:00Z' }, durationMinutes: 55, plannedMinutes: 60,
    services: { items: [{ id: 's1', text: 'Wound dressing', done: true }, { id: 's2', text: 'Check vital signs', done: true }] },
    vitals: { sbp: 120, dbp: 80, hr: 78, temp: 36.8, spo2: 98 }, urgent: false, flags: [], createdAt: '2026-12-07T08:05:00Z', updatedAt: '2026-12-07T09:00:00Z', ...over,
  } as HomeCareVisit;
}

describe('GPS and time flags', () => {
  it('measures distance', () => {
    expect(Math.round(distanceM(HOME, north(1000)))).toBeGreaterThan(990);
    expect(Math.round(distanceM(HOME, north(1000)))).toBeLessThan(1010);
  });
  it('is away only beyond 300 m after the stated accuracy', () => {
    expect(checkPoint({ ...north(250), accuracyM: 10 }, HOME).kind).toBe('ok');
    expect(checkPoint({ ...north(400), accuracyM: 10 }, HOME).kind).toBe('away');
    expect(checkPoint({ ...north(400), accuracyM: 150 }, HOME).kind).toBe('ok');
    expect(checkPoint({ ...north(100), accuracyM: 800 }, HOME).kind).toBe('poor_accuracy');
    expect(checkPoint({ error: 'denied' }, HOME).kind).toBe('no_location');
    expect(checkPoint({ ...north(10), accuracyM: 10 }, null).kind).toBe('no_home');
  });
  it('flags clock skew over 10 minutes', () => {
    expect(clockSkewSeconds('2026-12-07T08:00:00Z', '2026-12-07T08:05:00Z')).toBe(300);
    expect(clockFlag(300)).toBe(false);
    expect(clockFlag(-660)).toBe(true);
  });
  it('collects every flag', () => {
    const f = visitFlags({
      arrive: { ...north(900), accuracyM: 20 }, leave: { error: 'timeout' }, home: HOME,
      arriveDeviceAt: '2026-12-07T08:00:00Z', leaveDeviceAt: '2026-12-07T08:10:00Z', deviceSubmittedAt: '2026-12-07T08:10:00Z',
      serverAt: '2026-12-07T08:30:00Z', plannedMinutes: 60, anyRedFlag: true,
    });
    expect(f.flags).toEqual(expect.arrayContaining(['away_arrive', 'no_location_leave', 'clock', 'short_visit', 'red_flag']));
    const late = visitFlags({ arrive: { ...north(10), accuracyM: 10 }, home: HOME, arriveDeviceAt: '2026-12-07T08:00:00Z', leaveDeviceAt: '2026-12-07T09:00:00Z', deviceSubmittedAt: '2026-12-08T09:00:00Z', serverAt: '2026-12-08T09:00:00Z' });
    expect(late.flags).toContain('late_entry');
    expect(late.flags).not.toContain('clock');
  });
});

describe('duties from the schedule (Africa/Lagos)', () => {
  it('uses Lagos days (UTC+1)', () => {
    expect(lagosDate('2026-12-06T23:30:00Z')).toBe('2026-12-07');
    expect(weekday('2026-12-07')).toBe(0);
    expect(weekStartOf('2026-12-13')).toBe('2026-12-07');
  });
  it('reads patterns', () => {
    expect(readPattern('Mon, Wed, Fri mornings', undefined).days).toEqual([0, 2, 4]);
    expect(readPattern('daily', undefined).days).toHaveLength(7);
    expect(readPattern('Mon-Fri', undefined).days).toEqual([0, 1, 2, 3, 4]);
    expect(readPattern('twice daily', undefined).perDay).toBe(2);
    expect(readPattern('', 3).flexiblePerWeek).toBe(3);
  });
  it('starts on the activation day and ends with the planned weeks', () => {
    expect(carePeriod(enrolment())).toEqual({ start: '2026-12-07', end: addDays('2026-12-07', 27) });
    expect(carePeriod(enrolment({ status: 'agreed' as HomeCareEnrolment['status'], activatedAt: undefined }))).toBeNull();
  });
  it('makes fixed duties on the named days, morning at 09:00 Lagos', () => {
    const s = expectedDuties(enrolment(), '2026-12-07', '2026-12-13');
    expect(s.map(x => x.date)).toEqual(['2026-12-07', '2026-12-09', '2026-12-11']);
    expect(s[0].dueAt).toBe('2026-12-07T08:00:00.000Z');
  });
  it('pro-rates flexible duties in a part week', () => {
    const e = enrolment({ team: [member({ visitPattern: '', visitsPerWeek: 7 })], schedule: { startDate: '2026-12-10', durationWeeks: 4 }, activatedAt: '2026-12-10T08:00:00Z' });
    expect(expectedDuties(e, '2026-12-07', '2026-12-13')).toHaveLength(4);
  });
  it('matches visits and gives statuses', () => {
    const e = enrolment();
    const slots = expectedDuties(e, '2026-12-07', '2026-12-13');
    const visits = [visit(), visit({ id: 'v2', clientVisitId: 'c2', arrive: { serverAt: '2026-12-10T08:00:00Z' }, createdAt: '2026-12-10T08:00:00Z', durationMinutes: 20 })];
    const board = dutyBoard(slots, visits, new Date('2026-12-11T12:00:00Z'));
    const by = Object.fromEntries(board.rows.map(r => [r.date, r]));
    expect(by['2026-12-07'].status).toBe('done');
    expect(by['2026-12-09'].rescheduled).toBe(true); // Thursday's visit made up Wednesday
    expect(by['2026-12-11'].status).toBe('outstanding');
    expect(by['2026-12-11'].late).toBe(true); // 2 h past 09:00
    const later = dutyBoard(slots, [visit()], new Date('2026-12-12T12:00:00Z'));
    expect(countDuties(later.rows).overdue).toBe(2);
  });
});

describe('chase and commend messages', () => {
  const row = (status: 'overdue' | 'done') => ({ ...expectedDuties(enrolment(), '2026-12-07', '2026-12-07')[0], status, flags: [], flagged: false, urgent: false, chases: 0, commended: false, visit: status === 'done' ? visit({ services: { items: [{ id: 'a', text: 'Antiretroviral adherence check', done: true }, { id: 'b', text: 'Wound dressing', done: true }] } }) : undefined });
  const ctx = { practiceName: 'Astro Clinic', coordinatorName: 'Chidi Eze', coordinatorPhone: '0803', patientName: 'Ngozi Amaka Obi' };
  it('uses initials only', () => {
    const t = chaseText(row('overdue'), ctx);
    expect(t).toContain('N.A.O.');
    expect(t).not.toMatch(/Ngozi|Obi/);
    expect(bulkChaseText([row('overdue')], ctx, new Map([['p1', 'Ngozi Amaka Obi']]))).not.toMatch(/Ngozi/);
  });
  it('never mentions HIV', () => {
    const t = commendText(row('done'), ctx);
    expect(t).toContain('Wound dressing');
    expect(t).not.toMatch(/antiretroviral|HIV/i);
    expect(t).not.toMatch(/Ngozi/);
  });
});

describe('visit payloads and the offline draft', () => {
  it('refuses a red flag the link does not know', () => {
    const doc = { services: [{ id: 's1', text: 'x' }], redFlags: [{ id: 'r1', sign: 'Fever', action: 'Call', urgency: 'call_coordinator' as const }], medicines: [] };
    const base = { phase: 'complete', clientVisitId: 'abcdefgh1234', arrive: { at: '2026-12-07T08:00:00Z', location: { error: 'denied' } }, deviceSubmittedAt: '2026-12-07T09:00:00Z', services: { done: ['s1'] }, redFlags: [{ id: 'r9', present: true }] };
    expect(visitPayloadProblem(base as never, doc)).not.toBeNull();
  });
  it('never stores the PIN or the signature', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const d = { ...emptyVisitDraft('abc12345'), pin: '1234', signature: 'data:image/png;base64,AAAA' } as never;
    saveVisitDraft(store, 'k', d);
    const raw = [...mem.values()].join('');
    expect(raw).not.toContain('1234"');
    expect(raw).not.toContain('base64');
    const back = loadVisitDraft(store, 'k');
    expect(back?.clientVisitId).toBe('abc12345');
    saveVisitDraft(store, 'k', { ...back!, arrive: { at: '2026-12-07T08:00:00Z', location: { error: 'denied' } }, arriveSent: true } as never);
    expect(loadVisitDraft(store, 'k')?.arriveSent).toBe(true);
  });
});

function week(over: Partial<WeekData> = {}): WeekData {
  const base = enrolment();
  const e = enrolment({ plan: { ...base.plan, goals: ['Wound closed in 3 weeks'], escalation: [{ sign: 'Fever 38.5 °C or more', action: 'Call the coordinator', urgency: 'call_coordinator' }], medications: [{ name: 'Tenofovir/lamivudine/dolutegravir', frequency: 'daily' }, { name: 'Paracetamol', dose: '1 g', frequency: 'tds' }], conditions: { hiv: { enabled: true } } as never } });
  const d = weekDataFrom({
    e, period: { start: '2026-12-07', end: '2026-12-13' }, now: new Date('2026-12-13T18:00:00Z'), settings: DEFAULT_SETTINGS,
    patient: { firstName: 'Ngozi', ageYears: 42, sex: 'female' },
    visits: [visit(), visit({ id: 'v2', clientVisitId: 'c2', arrive: { serverAt: '2026-12-09T08:00:00Z' }, createdAt: '2026-12-09T08:00:00Z', notes: 'Ngozi Obi doing well; HIV clinic visit next week' })],
  });
  return { ...d, ...over };
}

describe('the weekly report draft', () => {
  it('summarises the week, plans the next and carries the billing note', () => {
    const d = week();
    expect(d.duties.expected).toBe(3);
    const c = buildWeeklyDraft(d, { includeHiv: false });
    const text = reportText(c);
    expect(text).toContain('2 home visits');
    expect(text).toContain('Wound dressing');
    expect(text).toContain('Goal: Wound closed in 3 weeks');
    expect(text).toMatch(/Nurse \(Ada Okafor\): 3 visits/);
    expect(text).toContain(BILLING_NOTE);
    expect(text).toContain('Fever 38.5');
  });
  it('leaves HIV out unless ticked, and says so to the clinician', () => {
    const c = buildWeeklyDraft(week(), { includeHiv: false });
    expect(reportText(c)).not.toMatch(/HIV|tenofovir|dolutegravir/i);
    expect(c.notices.join(' ')).toMatch(/HIV information is left out/);
    expect(reportText(buildWeeklyDraft(week(), { includeHiv: true }))).toMatch(/dolutegravir/i);
  });
  it('calls an urgent week "needing closer attention"', () => {
    const d = week({ visits: [visit({ urgent: true, redFlags: [{ id: 'r1', sign: 'Fever 38.5 °C or more', action: 'Call', present: true }] })] });
    const c = buildWeeklyDraft(d, { includeHiv: false });
    expect(c.progress).toBe('worse');
    expect(reportText(c)).toMatch(/warning sign was noticed \(Fever/);
  });
});

describe('the assisted payload is de-identified', () => {
  const names = { patient: ['Ngozi', 'Obi', 'Ngozi Obi'], reader: 'Emeka Obi', members: ['Ada Okafor'], coordinator: 'Chidi Eze' };
  it('sends no names, phones, dates or HIV when excluded', () => {
    const d = week();
    const p = buildReportPrompt(d, buildWeeklyDraft(d, { includeHiv: false }), names, { includeHiv: false });
    expect(p).not.toMatch(/Ngozi|Obi|Ada|Okafor|Chidi|Emeka/);
    expect(p).not.toMatch(/0803\d+/);
    expect(p).not.toMatch(/2026-12-\d\d/);
    expect(p).not.toMatch(/HIV|tenofovir|dolutegravir/i);
    expect(p).toContain('"ageBand":"40-49"');
    expect(p).toContain('"day":3');
  });
  it('bands ages', () => {
    expect(ageBand(2)).toBe('under 5');
    expect(ageBand(85)).toBe('80 or over');
    expect(ageBand(null)).toBe('age unknown');
  });
  it('re-identifies on the device and keeps the billing note', () => {
    const d = week();
    const draft = buildWeeklyDraft(d, { includeHiv: false });
    const a = parseReportAssisted({ sections: [{ id: 'summary', title: 'Week', lines: ['[PATIENT] was seen by [MEMBER-1]; HIV review due'] }], concerns: ['Check [PATIENT] wound'], caveats: [] });
    expect(a).not.toBeNull();
    const merged = mergeAssisted(draft, a!, names, 'Ngozi', { includeHiv: false });
    expect(merged.sections.find(s => s.id === 'summary')).toBeUndefined(); // the only line mentioned HIV
    expect(merged.sections.some(s => s.id === 'billing')).toBe(true);
    expect(reidentifyReport('[PATIENT] and [MEMBER-1]', names, 'Ngozi')).toBe('Ngozi and Ada Okafor');
    expect(parseReportAssisted({ nonsense: true })).toBeNull();
  });
});

describe('when a report is due', () => {
  const sent = (end: string, at: string): HomeCareReport => ({ id: 'r', enrolmentId: 'e1', patientId: 'p1', periodStart: addDays(end, -6), periodEnd: end, status: 'sent', content: {} as never, includeHiv: false, assisted: false, sentAt: at, createdBy: 'u', createdAt: at, updatedAt: at });
  it('is due a week after care starts, then weekly after the last sent', () => {
    expect(reportDue(enrolment(), [], new Date('2026-12-10T10:00:00Z')).due).toBe(false);
    expect(reportDue(enrolment(), [], new Date('2026-12-13T10:00:00Z')).due).toBe(true);
    expect(reportDue(enrolment(), [sent('2026-12-13', '2026-12-13T12:00:00Z')], new Date('2026-12-17T10:00:00Z')).due).toBe(false);
    expect(reportDue(enrolment(), [sent('2026-12-13', '2026-12-13T12:00:00Z')], new Date('2026-12-20T10:00:00Z')).due).toBe(true);
    expect(nextPeriod(enrolment(), [sent('2026-12-13', '2026-12-13T12:00:00Z')], new Date('2026-12-20T10:00:00Z'))).toEqual({ start: '2026-12-14', end: '2026-12-20' });
  });
});
