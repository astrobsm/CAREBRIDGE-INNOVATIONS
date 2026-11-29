import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  WEEKLY_SESSIONS,
  CLINIC_LOCATIONS,
  WARD_ROUND_SESSIONS,
  getClinicById,
} from '../../../data/clinicLocations';
import type { PublicClinicBooking } from '../../../types';
import {
  addDaysToKey,
  bookingMatchesAppointment,
  dayKeyOf,
  findNeedsRescheduling,
  formatTimeRange,
  hospitalMatchesSession,
  hospitalNamesMatch,
  isAwaitingConfirmation,
  mergeDiaryEntries,
  movedClinicFor,
  nextSessionDates,
  overlappingBlocks,
  phoneKey,
  rescheduleMessage,
  rescheduleWhatsAppUrl,
  sessionLabel,
  suggestTuesday,
  timetableBlocksBetween,
  upcomingSessions,
  weekdayOfKey,
  whatsappNumber,
} from '../timetable';

// Week of Mon 30 Nov 2026: Tue 1 Dec, Wed 2, Thu 3, Fri 4, Sat 5.
const MON = '2026-11-30';
const TUE = '2026-12-01';
const WED = '2026-12-02';
const THU = '2026-12-03';
const FRI = '2026-12-04';
const SAT = '2026-12-05';
const TODAY = '2026-11-29'; // Sunday

let n = 0;
const booking = (extra: Partial<PublicClinicBooking> = {}): PublicClinicBooking => ({
  id: `b${++n}`,
  bookingNumber: `CBK-2026-X${n}`,
  fullName: 'Ada Obi',
  phoneNumber: '08031234567',
  hospitalCode: 'SMH',
  hospitalName: "St. Mary's Hospital",
  appointmentDate: THU,
  timeSlot: '15:20',
  slotEndTime: '15:40',
  termsAccepted: true,
  termsAcceptedAt: new Date(2026, 10, 20),
  status: 'confirmed',
  createdAt: new Date(2026, 10, 20),
  updatedAt: new Date(2026, 10, 20),
  ...extra,
});

describe('the weekly timetable', () => {
  it('runs the whole former Thursday circuit on Tuesday, same ids and times', () => {
    const expected: Record<string, [string, string]> = {
      'raymond-anikwe': ['10:00', '12:00'],
      'st-marys': ['15:00', '16:00'],
      'roza-mystica': ['16:30', '17:30'],
      mercy: ['17:30', '18:30'],
    };
    for (const [id, [start, end]] of Object.entries(expected)) {
      const c = getClinicById(id)!;
      expect(c, id).toBeDefined();
      expect([c.dayOfWeek, c.dayName, c.startTime, c.endTime]).toEqual([2, 'Tuesday', start, end]);
    }
  });

  it('has nothing left on Thursday and no Thursday ward round', () => {
    expect(WEEKLY_SESSIONS.filter(s => s.dayOfWeek === 4)).toEqual([]);
    expect(WEEKLY_SESSIONS.some(s => s.id === 'niger-foundation-ward-round-thu')).toBe(false);
    expect(WEEKLY_SESSIONS.some(s => /thursday/i.test(s.dayName))).toBe(false);
  });

  it('holds Niger Foundation ward rounds Mon, Wed and Fri 08:00-09:00', () => {
    const nfh = WARD_ROUND_SESSIONS.filter(s => s.hospitalCode === 'NFH');
    expect(nfh.map(s => s.dayOfWeek).sort()).toEqual([1, 3, 5]);
    for (const s of nfh) expect([s.startTime, s.endTime, s.type]).toEqual(['08:00', '09:00', 'ward_round']);
  });

  it('keeps every day name consistent with its day number, and ids unique', () => {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    for (const s of WEEKLY_SESSIONS) expect(s.dayName).toBe(names[s.dayOfWeek]);
    expect(new Set(WEEKLY_SESSIONS.map(s => s.id)).size).toBe(WEEKLY_SESSIONS.length);
  });

  it('offers patients clinic sessions only', () => {
    expect(CLINIC_LOCATIONS.every(c => (c as { type?: string }).type === 'clinic')).toBe(true);
    const page = readFileSync(join(process.cwd(), 'src/domains/appointments/pages/public/PublicBookingPage.tsx'), 'utf8');
    expect(page).toMatch(/CLINIC_LOCATIONS/);
    expect(page).not.toMatch(/WEEKLY_SESSIONS/);
  });
});

describe('days and labels', () => {
  it('reads a bare day as that local day and a Date in local time', () => {
    expect(dayKeyOf('2026-12-03')).toBe('2026-12-03');
    expect(dayKeyOf(new Date(2026, 11, 3, 23, 30))).toBe('2026-12-03');
    expect(dayKeyOf('nonsense')).toBeNull();
    expect(weekdayOfKey(THU)).toBe(4);
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('formats compact time ranges', () => {
    expect(formatTimeRange('08:00', '09:00')).toBe('8–9 am');
    expect(formatTimeRange('10:00', '17:00')).toBe('10 am–5 pm');
    expect(formatTimeRange('16:30', '17:30')).toBe('4:30–5:30 pm');
  });

  it('labels a ward round block', () => {
    expect(sessionLabel(WARD_ROUND_SESSIONS[0])).toBe('Ward round · Niger Foundation 8–9 am');
  });
});

describe('timetable blocks', () => {
  it('lists the week of ward rounds and the Saturday theatre list, not clinics', () => {
    const blocks = timetableBlocksBetween(MON, '2026-12-06');
    expect(blocks.map(b => `${b.date} ${b.type} ${b.startTime}`)).toEqual([
      `${MON} ward_round 08:00`,
      `${WED} ward_round 08:00`,
      `${FRI} ward_round 08:00`,
      `${SAT} theatre 10:00`,
    ]);
  });

  it('flags a time that overlaps a ward round or theatre list', () => {
    expect(overlappingBlocks(MON, '08:30', 30).map(b => b.type)).toEqual(['ward_round']);
    expect(overlappingBlocks(MON, '07:30', 30)).toEqual([]); // ends as the round starts
    expect(overlappingBlocks(MON, '07:45', 30)).toHaveLength(1);
    expect(overlappingBlocks(MON, '09:00', 30)).toEqual([]);
    expect(overlappingBlocks(new Date(2026, 11, 5), '14:00', 30).map(b => b.type)).toEqual(['theatre']);
    expect(overlappingBlocks(TUE, '08:30', 30)).toEqual([]);
    expect(overlappingBlocks(THU, '13:00', 60)).toEqual([]); // old Thursday round is gone
    expect(overlappingBlocks('', '08:30')).toEqual([]);
  });
});

describe('next session dates', () => {
  it('includes today when the session runs today', () => {
    const mon = WARD_ROUND_SESSIONS.find(s => s.dayOfWeek === 1)!;
    expect(nextSessionDates(mon, MON, 2)).toEqual([MON, '2026-12-07']);
    expect(nextSessionDates(mon, TUE, 1)).toEqual(['2026-12-07']);
  });

  it('gives the next ward rounds in order', () => {
    const next = upcomingSessions(s => s.type === 'ward_round', TODAY, 4);
    expect(next.map(o => o.date)).toEqual([MON, WED, FRI, '2026-12-07']);
  });
});

describe('hospital matching', () => {
  it('matches names robustly', () => {
    const nfh = WARD_ROUND_SESSIONS[0];
    expect(hospitalMatchesSession('Niger Foundation Hospital', nfh)).toBe(true);
    expect(hospitalMatchesSession('NIGER FOUNDATION HOSPITAL, ENUGU', nfh)).toBe(true);
    expect(hospitalMatchesSession('Niger Foundation Hospital & Diagnostic Centre', nfh)).toBe(true);
    expect(hospitalMatchesSession('NFH', nfh)).toBe(true);
    expect(hospitalMatchesSession('Niger Hospital', nfh)).toBe(false);
    expect(hospitalNamesMatch("Saint Mary's Hospital", "St. Mary's Hospital")).toBe(true);
    expect(hospitalNamesMatch('Rosa Mystica Hospital', 'Roza-Mystica Hospital')).toBe(true);
    expect(hospitalNamesMatch("St. Patrick's Hospital", "St. Mary's Hospital")).toBe(false);
  });

  it('finds the moved clinic by code first, then by name', () => {
    expect(movedClinicFor({ hospitalCode: 'RAH' })?.id).toBe('raymond-anikwe');
    expect(movedClinicFor({ hospitalCode: 'rmh' })?.id).toBe('roza-mystica');
    expect(movedClinicFor({ hospitalName: 'Mercy Hospital Enugu' })?.id).toBe('mercy');
    expect(movedClinicFor({ hospitalCode: 'NFH', hospitalName: 'Mercy' })).toBeUndefined();
    expect(movedClinicFor({ hospitalName: 'Niger Foundation Hospital' })).toBeUndefined();
  });
});

describe('Thursday to Tuesday suggestion', () => {
  const smh = getClinicById('st-marys')! as Parameters<typeof suggestTuesday>[2];

  it('offers the Tuesday of the same week at the same time when it is in the session', () => {
    expect(suggestTuesday(THU, '15:20', smh, { today: TODAY })).toMatchObject({ date: TUE, time: '15:20', endTime: '15:40', nextWeek: false, timeChanged: false });
  });

  it('falls back to the session start when the old time is outside it', () => {
    const raymond = getClinicById('raymond-anikwe')!;
    expect(suggestTuesday(THU, '13:00', raymond, { today: TODAY })).toMatchObject({ date: TUE, time: '10:00', timeChanged: true });
    expect(suggestTuesday(THU, '11:50', raymond, { today: TODAY })).toMatchObject({ time: '10:00' }); // would run past 12:00
  });

  it('offers the next Tuesday when that week\'s has passed', () => {
    expect(suggestTuesday(THU, '15:00', smh, { today: WED })).toMatchObject({ date: '2026-12-08', nextWeek: true });
  });

  it('moves to the next free slot when the time is taken', () => {
    const taken = () => ['15:20', '15:40'];
    expect(suggestTuesday(THU, '15:20', smh, { today: TODAY, takenTimes: taken })).toMatchObject({ time: '15:00', timeChanged: true, clash: false });
    const full = () => ['15:00', '15:20', '15:40'];
    expect(suggestTuesday(THU, '15:20', smh, { today: TODAY, takenTimes: full })).toMatchObject({ time: '15:20', clash: true });
  });
});

describe('online bookings in the diary', () => {
  const apt = (extra: Record<string, unknown> = {}) => ({
    id: 'a1',
    appointmentDate: new Date(THU), // form convention: UTC midnight
    appointmentTime: '15:20',
    status: 'scheduled',
    patientWhatsApp: '+2348031234567',
    ...extra,
  });

  it('normalises phone numbers', () => {
    expect(phoneKey('0803 123 4567')).toBe(phoneKey('+234 803 123 4567'));
    expect(whatsappNumber('0803 123 4567')).toBe('2348031234567');
  });

  it('recognises a booking already entered as an appointment', () => {
    const b = booking();
    expect(bookingMatchesAppointment(b, apt())).toBe(true);
    expect(bookingMatchesAppointment(b, apt({ appointmentTime: '15:40' }))).toBe(false);
    expect(bookingMatchesAppointment(b, apt({ patientWhatsApp: '08099999999' }))).toBe(false);
    expect(bookingMatchesAppointment(b, apt({ patientWhatsApp: '', notes: `From online booking ${b.bookingNumber}`, appointmentTime: '09:00' }))).toBe(true);
  });

  it('merges without showing a visit twice, earliest first', () => {
    const converted = booking({ id: 'conv' });
    const fresh = booking({ id: 'fresh', appointmentDate: TUE, timeSlot: '10:00', phoneNumber: '08070000000' });
    const entries = mergeDiaryEntries([apt()], [converted, fresh]);
    expect(entries.map(e => e.key)).toEqual(['online:fresh', 'apt:a1']);
  });

  it('marks a future unconfirmed booking as awaiting confirmation', () => {
    expect(isAwaitingConfirmation(booking(), TODAY)).toBe(true);
    expect(isAwaitingConfirmation(booking({ confirmationSentAt: new Date() }), TODAY)).toBe(false);
    expect(isAwaitingConfirmation(booking({ status: 'cancelled' }), TODAY)).toBe(false);
    expect(isAwaitingConfirmation(booking({ appointmentDate: '2026-11-01' }), TODAY)).toBe(false);
  });
});

describe('needs rescheduling', () => {
  it('lists future Thursday visits at the moved clinics only', () => {
    const items = findNeedsRescheduling({
      today: TODAY,
      bookings: [
        booking({ id: 'thu-smh' }),
        booking({ id: 'tue-smh', appointmentDate: TUE }),
        booking({ id: 'past', appointmentDate: '2026-11-26' }),
        booking({ id: 'cancelled', status: 'cancelled' }),
        booking({ id: 'nfh', hospitalCode: 'NFH', hospitalName: 'Niger Foundation Hospital' }),
        booking({ id: 'thu-rah', hospitalCode: 'RAH', hospitalName: 'Raymond Anikwe Hospital', timeSlot: '10:40', phoneNumber: '08050000000' }),
      ],
      appointments: [
        { id: 'apt-mercy', appointmentDate: new Date(THU), appointmentTime: '17:30', status: 'scheduled', hospitalName: 'Mercy Hospital', locationType: 'hospital', patientName: 'Chidi Eze', patientWhatsApp: '08061111111' },
        { id: 'apt-home', appointmentDate: new Date(THU), appointmentTime: '17:30', status: 'scheduled', hospitalName: 'Mercy Hospital', locationType: 'home' },
        { id: 'apt-unknown', appointmentDate: new Date(THU), appointmentTime: '17:30', status: 'scheduled' },
        { id: 'apt-done', appointmentDate: new Date(THU), appointmentTime: '17:30', status: 'completed', hospitalName: 'Mercy Hospital' },
      ],
    });
    expect(items.map(i => i.key)).toEqual(['online:thu-rah', 'online:thu-smh', 'apt:apt-mercy']);
    // 'tue-smh' already holds 15:20 that Tuesday, so the next free slot is offered.
    expect(items[1].suggestion).toMatchObject({ date: TUE, time: '15:40', timeChanged: true });
    expect(items[2]).toMatchObject({ patientName: 'Chidi Eze', phone: '08061111111', suggestion: { date: TUE, time: '17:30' } });
  });

  it('lists a booking already entered as an appointment once, as the appointment', () => {
    const items = findNeedsRescheduling({
      today: TODAY,
      bookings: [booking({ id: 'dup' })],
      appointments: [{ id: 'apt', appointmentDate: THU, appointmentTime: '15:20', status: 'scheduled', patientWhatsApp: '08031234567', hospitalName: "St Mary's Hospital" }],
    });
    expect(items.map(i => i.key)).toEqual(['apt:apt']);
  });

  it('writes a polite WhatsApp message offering the Tuesday', () => {
    const [item] = findNeedsRescheduling({ today: TODAY, bookings: [booking()], appointments: [] });
    const text = rescheduleMessage(item);
    expect(text).toMatch(/^Dear Ada,/);
    expect(text).toMatch(/Thursday 3 December at 3:20 PM/);
    expect(text).toMatch(/Tuesday 1 December at 3:20 PM/);
    const url = rescheduleWhatsAppUrl(item);
    expect(url.startsWith('https://wa.me/2348031234567?text=')).toBe(true);
    expect(decodeURIComponent(url.split('text=')[1])).toBe(text);
  });
});
