import { describe, it, expect } from 'vitest';
import type { Appointment, PublicClinicBooking, Surgery } from '../../../types';
import type { RecallEntry } from '../../surgery/journey/recall';
import {
  sessionsOnDay, buildAgenda, agendaCounts, classifyDue, daysOverdue, gatherTasks, groupTasks, clockOf, tomorrowOf,
} from '../todayAgenda';
import { timetableRoundId } from '../../ward-rounds/timetableRounds';

// Week of Sunday 29 Nov 2026.
const MON = '2026-11-30';
const TUE = '2026-12-01';
const WED = '2026-12-02';
const THU = '2026-12-03';
const FRI = '2026-12-04';
const SAT = '2026-12-05';

const hospitals = [
  { id: 'h-nfh', name: 'Niger Foundation Hospital', isActive: true },
  { id: 'h-mercy', name: 'Mercy Hospital, Enugu', isActive: true },
  { id: 'h-rah', name: 'Raymond Anikwe Hospital', isActive: true },
  { id: 'h-other', name: 'Some Other Hospital', isActive: true },
];

let n = 0;
const appt = (day: string, time: string, extra: Partial<Appointment> = {}) => ({
  id: `a${++n}`, patientId: `p${n}`, hospitalId: 'h-mercy', appointmentDate: day, appointmentTime: time,
  status: 'scheduled', location: { type: 'hospital' }, ...extra,
}) as unknown as Appointment;

const booking = (day: string, time: string, extra: Partial<PublicClinicBooking> = {}) => ({
  id: `b${++n}`, bookingNumber: `CBK-${n}`, fullName: 'Ada Obi', phoneNumber: '08031234567',
  hospitalCode: 'RAH', hospitalName: 'Raymond Anikwe Hospital', appointmentDate: day, timeSlot: time, slotEndTime: '',
  status: 'confirmed', ...extra,
}) as unknown as PublicClinicBooking;

const surgery = (day: Date, hospitalId: string, extra: Partial<Surgery> = {}) => ({
  id: `s${++n}`, patientId: `p${n}`, hospitalId, procedureName: 'Split skin graft', scheduledDate: day, status: 'scheduled', ...extra,
}) as unknown as Surgery;

const base = { appointments: [] as Appointment[], bookings: [] as PublicClinicBooking[], surgeries: [] as Surgery[], hospitals, admissions: [], wardRounds: [] };

describe('timetable sessions for a weekday', () => {
  it('Tuesday runs the four-clinic circuit in order', () => {
    expect(sessionsOnDay(TUE).map(s => [s.type, s.hospitalCode, s.startTime])).toEqual([
      ['clinic', 'RAH', '10:00'], ['clinic', 'SMH', '15:00'], ['clinic', 'RMH', '16:30'], ['clinic', 'MCH', '17:30'],
    ]);
  });
  it('Niger Foundation ward rounds run Monday, Wednesday and Friday at 08:00', () => {
    for (const day of [MON, WED, FRI]) {
      const rounds = sessionsOnDay(day).filter(s => s.type === 'ward_round');
      expect(rounds.map(s => [s.hospitalCode, s.startTime])).toEqual([['NFH', '08:00']]);
    }
    for (const day of [TUE, THU, SAT]) expect(sessionsOnDay(day).filter(s => s.type === 'ward_round')).toEqual([]);
  });
  it('Thursday has nothing now the circuit moved; Saturday is theatre', () => {
    expect(sessionsOnDay(THU)).toEqual([]);
    expect(sessionsOnDay(SAT).map(s => s.type)).toEqual(['theatre']);
  });
});

describe('agenda', () => {
  it('orders sessions and visits by time, a session before the patients at the same time, untimed last', () => {
    const items = buildAgenda({
      ...base, day: TUE,
      appointments: [appt(TUE, '17:30'), appt(TUE, '', { hospitalId: 'h-rah' }), appt(TUE, '10:00', { hospitalId: 'h-rah' })],
      bookings: [booking(TUE, '10:20')],
    });
    expect(items.map(i => `${i.kind}@${i.time}`)).toEqual([
      'clinic@10:00', 'appointment@10:00', 'online@10:20', 'clinic@15:00', 'clinic@16:30', 'clinic@17:30', 'appointment@17:30', 'appointment@',
    ]);
  });

  it('shows an online booking already entered in the diary once, as the appointment', () => {
    const a = appt(TUE, '10:20', { hospitalId: 'h-rah', patientWhatsApp: '+234 803 123 4567' });
    const b = booking(TUE, '10:20');
    const items = buildAgenda({ ...base, day: TUE, appointments: [a], bookings: [b] });
    expect(items.filter(i => i.kind === 'appointment' || i.kind === 'online').map(i => i.key)).toEqual([`apt:${a.id}`]);
    // The clinic counts the visit once too.
    expect(items.find(i => i.kind === 'clinic' && i.session.hospitalCode === 'RAH')).toMatchObject({ booked: 1 });
  });

  it('a booking entered as an appointment that was later cancelled does not come back', () => {
    const a = appt(TUE, '10:20', { hospitalId: 'h-rah', patientWhatsApp: '08031234567', status: 'cancelled' });
    const items = buildAgenda({ ...base, day: TUE, appointments: [a], bookings: [booking(TUE, '10:20')] });
    expect(items.filter(i => i.kind === 'appointment' || i.kind === 'online')).toEqual([]);
  });

  it('counts booked patients per clinic and flags online bookings awaiting confirmation', () => {
    const items = buildAgenda({
      ...base, day: TUE, today: TUE,
      appointments: [appt(TUE, '17:40'), appt(TUE, '17:50'), appt(WED, '17:40'), appt(TUE, '18:00', { status: 'cancelled' })],
      bookings: [booking(TUE, '10:20'), booking(TUE, '10:40', { confirmationSentAt: new Date() }), booking(TUE, '11:00', { status: 'cancelled' })],
    });
    const booked = Object.fromEntries(items.flatMap(i => (i.kind === 'clinic' ? [[i.session.hospitalCode, i.booked]] : [])));
    expect(booked).toEqual({ RAH: 2, SMH: 0, RMH: 0, MCH: 2 });
    expect(agendaCounts(items)).toEqual({ appointments: 4, onlineAwaiting: 1, wardRounds: 0, operations: 0 });
  });

  it('ward rounds carry the admitted count and an existing round record', () => {
    const admissions = [
      { id: 'ad1', patientId: 'x1', hospitalId: 'h-nfh', status: 'active' },
      { id: 'ad2', patientId: 'x2', hospitalId: 'h-nfh', status: 'active' },
      { id: 'ad3', patientId: 'x3', hospitalId: 'h-nfh', status: 'discharged' },
      { id: 'ad4', patientId: 'x4', hospitalId: 'h-mercy', status: 'active' },
    ];
    const round = { id: timetableRoundId('NFH', MON), hospitalId: 'h-nfh', roundDate: new Date(2026, 10, 30), status: 'in_progress' as const };
    const items = buildAgenda({ ...base, day: MON, admissions, wardRounds: [round] });
    const wr = items.find(i => i.kind === 'ward_round');
    expect(wr).toMatchObject({ time: '08:00', hospitalId: 'h-nfh', admitted: 2, round: { id: round.id } });
    expect(agendaCounts(items).wardRounds).toBe(1);
  });

  it('puts the day\'s operations on the theatre list of their hospital; others stand alone', () => {
    const onList = surgery(new Date(2026, 11, 5, 10, 0), 'h-nfh');
    const elsewhere = surgery(new Date(2026, 11, 5, 14, 30), 'h-other');
    const cancelled = surgery(new Date(2026, 11, 5, 11, 0), 'h-nfh', { status: 'cancelled' });
    const nextWeek = surgery(new Date(2026, 11, 12, 10, 0), 'h-nfh');
    const items = buildAgenda({ ...base, day: SAT, surgeries: [onList, elsewhere, cancelled, nextWeek] });
    expect(items.map(i => `${i.kind}@${i.time}`)).toEqual(['theatre@10:00', 'surgery@14:30']);
    const theatre = items[0];
    expect(theatre.kind === 'theatre' && theatre.surgeries.map(s => s.id)).toEqual([onList.id]);
    expect(agendaCounts(items).operations).toBe(2);
  });
});

describe('task due / overdue classification', () => {
  it('classifies against today', () => {
    expect(classifyDue('2026-11-28', '2026-11-29')).toBe('overdue');
    expect(classifyDue('2026-11-29', '2026-11-29')).toBe('today');
    expect(classifyDue('2026-11-30', '2026-11-29')).toBe('later');
    expect(daysOverdue('2026-11-26', '2026-11-29')).toBe(3);
    expect(daysOverdue('2026-11-30', '2026-11-29')).toBe(0);
    expect(tomorrowOf('2026-11-30')).toBe('2026-12-01');
  });

  const TODAY = '2026-11-29';

  it('lists open plan items for active problems only, dated from when they were accepted', () => {
    const tasks = gatherTasks({
      today: TODAY,
      problems: [{ id: 'pr1', status: 'active', label: 'Cellulitis' }, { id: 'pr2', status: 'resolved', label: 'Old' }],
      planItems: [
        { id: 'i1', patientId: 'p1', kind: 'investigation', text: 'Wound swab m/c/s', status: 'pending', problemId: 'pr1', createdAt: '2026-11-27T09:00:00' },
        { id: 'i2', patientId: 'p1', kind: 'treatment', text: 'IV ceftriaxone', status: 'in_progress', problemId: null, createdAt: '2026-11-29T08:00:00' },
        { id: 'i3', patientId: 'p1', kind: 'investigation', text: 'FBC', status: 'pending', problemId: 'pr2', createdAt: '2026-11-20T08:00:00' },
        { id: 'i4', patientId: 'p1', kind: 'investigation', text: 'ESR', status: 'done', problemId: 'pr1', createdAt: '2026-11-20T08:00:00' },
      ],
    });
    expect(tasks.map(t => [t.key, classifyDue(t.dueDay, TODAY), t.done?.kind])).toEqual([
      ['plan:i1', 'overdue', 'plan_item'], ['plan:i2', 'today', 'plan_item'],
    ]);
    expect(tasks[0].href).toBe('/patients/p1?tab=visits');
    expect(tasks[0].why).toContain('Cellulitis');
  });

  it('lists clerkings awaiting review', () => {
    const tasks = gatherTasks({
      today: TODAY,
      encounters: [
        { id: 'e1', patientId: 'p2', clerking: { status: 'pending_review', kind: 'initial', submittedAt: '2026-11-28T18:00:00', createdByName: 'Dr House' } },
        { id: 'e2', patientId: 'p2', clerking: { status: 'signed', kind: 'initial' } },
      ],
    });
    expect(tasks.map(t => [t.source, t.patientId, classifyDue(t.dueDay, TODAY)])).toEqual([['clerking_review', 'p2', 'overdue']]);
    expect(tasks[0].done).toBeUndefined();
  });

  it('keeps one WhatsApp reminder per visit, only while the visit is still on', () => {
    const appointments = [
      { id: 'v1', patientId: 'p3', appointmentDate: '2026-11-30', appointmentTime: '10:00', status: 'scheduled' as const },
      { id: 'v2', patientId: 'p4', appointmentDate: '2026-11-30', appointmentTime: '10:00', status: 'cancelled' as const },
    ];
    const r = (id: string, appointmentId: string, at: Date, extra = {}) =>
      ({ id, appointmentId, patientId: 'p', channel: 'whatsapp' as const, status: 'pending' as const, scheduledFor: at, ...extra });
    const tasks = gatherTasks({
      today: TODAY,
      appointments,
      reminders: [
        r('r48', 'v1', new Date(2026, 10, 28, 10)), r('r24', 'v1', new Date(2026, 10, 29, 10)),
        r('r1', 'v1', new Date(2026, 10, 30, 9)), // tomorrow: beyond today's horizon
        r('rx', 'v2', new Date(2026, 10, 29, 10)),
        r('push', 'v1', new Date(2026, 10, 29, 10), { channel: 'push_notification' }),
        r('sent', 'v1', new Date(2026, 10, 29, 11), { status: 'sent' }),
      ],
    });
    expect(tasks.map(t => [t.key, t.done])).toEqual([['reminder:v1', { kind: 'whatsapp_reminder', id: 'r24', appointmentId: 'v1' }]]);
    // The Tomorrow preview reaches the 1-hour reminder.
    const tomorrow = gatherTasks({ today: TODAY, horizon: '2026-11-30', appointments, reminders: [r('r1', 'v1', new Date(2026, 10, 30, 9))] });
    expect(groupTasks(tomorrow, TODAY).later.map(t => t.key)).toEqual(['reminder:v1']);
  });

  it('adds the diary counts, post-op recalls, treatment sessions and the latest NPWT change', () => {
    const recall = [
      { id: 'next:s1:k', kind: 'next_due', patientId: 'p5', patientName: 'Chi', surgeryId: 's1', title: 'Dressing review', dueDate: '2026-11-27' },
      { id: 'recall:s2:k', kind: 'template_recall', patientId: 'p6', patientName: 'Eze', surgeryId: 's2', title: 'Scar review' },
      { id: 'appt:a1', kind: 'missed', patientId: 'p7', patientName: 'Obi', title: 'Visit', dueDate: '2026-11-20' },
      { id: 'next:s3:k', kind: 'next_due', patientId: 'p8', patientName: 'Uche', surgeryId: 's3', title: 'Later', dueDate: '2026-12-20' },
    ] as RecallEntry[];
    const tasks = gatherTasks({
      today: TODAY, needsRescheduling: 3, onlineAwaiting: 1, recall,
      treatmentSessions: [
        { id: 't1', treatmentPlanId: 'tp', patientId: 'p9', title: 'Dressing', category: 'dressing', status: 'scheduled', scheduledAt: new Date(2026, 10, 29, 15) },
        { id: 't2', treatmentPlanId: 'tp', patientId: 'p9', title: 'Done', status: 'completed', scheduledAt: new Date(2026, 10, 28, 15) },
      ],
      npwtSessions: [
        { id: 'n1', patientId: 'p10', woundLocation: 'Left leg', sessionDate: new Date(2026, 10, 20), nextChangeDate: new Date(2026, 10, 23) },
        { id: 'n2', patientId: 'p10', woundLocation: 'Left leg', sessionDate: new Date(2026, 10, 26), nextChangeDate: new Date(2026, 10, 29, 9) },
      ],
    });
    expect(tasks.map(t => t.key).sort()).toEqual([
      'npwt:n2', 'online-confirm', 'recall:next:s1:k', 'recall:recall:s2:k', 'reschedule', 'treatment:t1',
    ]);
    const g = groupTasks(tasks, TODAY);
    expect(g.overdue.map(t => t.key)).toEqual(['recall:next:s1:k']);
    expect(tasks.find(t => t.key === 'treatment:t1')?.why).toBe('Dressing change at 15:00');
    expect(tasks.find(t => t.key === 'reschedule')?.title).toBe('3 visits need rescheduling');
  });
});

describe('clockOf', () => {
  it('reads a local time, and no time for midnight or a bare day', () => {
    expect(clockOf(new Date(2026, 10, 29, 7, 5))).toBe('07:05');
    expect(clockOf(new Date(2026, 10, 29))).toBe('');
    expect(clockOf('2026-11-29')).toBe('');
  });
});
