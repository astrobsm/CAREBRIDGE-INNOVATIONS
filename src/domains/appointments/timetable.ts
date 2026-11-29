/**
 * Pure timetable logic for the appointment diary, built on the standing
 * weekly timetable in src/data/clinicLocations.ts (WEEKLY_SESSIONS):
 *
 *  - day keys and times (local calendar days, HH:mm)
 *  - which ward rounds / theatre lists fall in a date range (diary blocks)
 *  - whether a chosen appointment time overlaps one of them
 *  - the next dates a session runs
 *  - matching hospitals by name robustly
 *  - merging online (public) bookings into the diary without showing a
 *    visit twice
 *  - finding bookings left on Thursday after the clinic circuit moved to
 *    Tuesday, and suggesting the Tuesday slot for each
 *
 * No database or DOM access here, so all of it is unit-tested.
 */

import { format } from 'date-fns';
import {
  WEEKLY_SESSIONS,
  generateTimeSlots,
  calculateSlotEndTime,
  formatPhoneForWhatsApp,
  type WeeklySession,
} from '../../data/clinicLocations';
import type { PublicClinicBooking } from '../../types';

// ---------------------------------------------------------------------------
// Days and times
// ---------------------------------------------------------------------------

/** A local calendar day, YYYY-MM-DD. */
export type DayKey = string;

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The local calendar day of a value. A bare 'YYYY-MM-DD' is read as that
 * local day (not UTC midnight); a Date is read in local time.
 */
export function dayKeyOf(value: Date | string | number | null | undefined): DayKey | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight of a day key. */
export function dateFromDayKey(key: DayKey): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDaysToKey(key: DayKey, days: number): DayKey {
  const d = dateFromDayKey(key);
  d.setDate(d.getDate() + days);
  return dayKeyOf(d)!;
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOfKey(key: DayKey): number {
  return dateFromDayKey(key).getDay();
}

export function minutesOf(time: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(time || '');
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function timeFromMinutes(total: number): string {
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** "8", "4:30" — the 12-hour clock without its am/pm. */
function clock12(time: string): { text: string; pm: boolean } {
  const mins = minutesOf(time) ?? 0;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const h12 = h % 12 || 12;
  return { text: m ? `${h12}:${pad(m)}` : String(h12), pm: h >= 12 };
}

/** "8–9 am", "10 am–5 pm", "4:30–5:30 pm". */
export function formatTimeRange(start: string, end: string): string {
  const a = clock12(start);
  const b = clock12(end);
  const suffix = (pm: boolean) => (pm ? 'pm' : 'am');
  if (a.pm === b.pm) return `${a.text}–${b.text} ${suffix(b.pm)}`;
  return `${a.text} ${suffix(a.pm)}–${b.text} ${suffix(b.pm)}`;
}

// ---------------------------------------------------------------------------
// Hospital names
// ---------------------------------------------------------------------------

/** Lower case, "saint" → "st", apostrophes dropped, punctuation → spaces. */
export function normaliseHospitalName(name: string | null | undefined): string {
  return (name || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bsaint\b/g, 'st')
    .replace(/\brosa\b/g, 'roza')
    .replace(/\s+/g, ' ')
    .trim();
}

const NOISE_WORDS = new Set(['hospital', 'hospitals', 'clinic', 'the', 'specialist', 'medical', 'centre', 'center']);

/**
 * The distinctive part of a hospital name: "St. Patrick's Hospital,
 * Independence Layout" → "st patricks"; "Niger Foundation Hospital" →
 * "niger foundation"; "St. Gabriel's Hospital (Damija)" → "st gabriels".
 */
export function hospitalKey(name: string | null | undefined): string {
  const base = (name || '').replace(/\([^)]*\)/g, ' ').split(',')[0];
  return normaliseHospitalName(base)
    .split(' ')
    .filter(w => w && !NOISE_WORDS.has(w))
    .join(' ');
}

/** Does a hospital record name (`a`) refer to the timetable / booking hospital `b`? */
export function hospitalNamesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const ka = hospitalKey(a);
  const kb = hospitalKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const na = ` ${normaliseHospitalName(a)} `;
  const nb = ` ${normaliseHospitalName(b)} `;
  // The record may carry extra words ("Mercy Hospital, Enugu"); a shortened
  // record name only matches when its key is distinctive enough (two words:
  // "Niger Hospital" must not match "Niger Foundation Hospital").
  return na.includes(` ${kb} `) || (ka.includes(' ') && nb.includes(` ${ka} `));
}

/** Does a hospital (by name, or a bare code such as "NFH") host this session? */
export function hospitalMatchesSession(name: string | null | undefined, session: Pick<WeeklySession, 'hospitalName' | 'hospitalCode'>): boolean {
  if (!name) return false;
  if (normaliseHospitalName(name) === session.hospitalCode.toLowerCase()) return true;
  return hospitalNamesMatch(name, session.hospitalName);
}

/** "Niger Foundation Hospital" → "Niger Foundation" (for compact labels). */
export function shortHospitalName(name: string): string {
  const base = name.replace(/\([^)]*\)/g, ' ').split(',')[0];
  const short = base.replace(/\b(Hospital|Clinic)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  return short || name;
}

// ---------------------------------------------------------------------------
// Timetable blocks (ward rounds and theatre lists)
// ---------------------------------------------------------------------------

export type BlockType = 'ward_round' | 'theatre';

export interface TimetableBlock {
  /** `${sessionId}@${date}` — stable per occurrence. */
  id: string;
  sessionId: string;
  type: BlockType;
  date: DayKey;
  startTime: string;
  endTime: string;
  hospitalName: string;
  hospitalCode: string;
  /** "Ward round · Niger Foundation 8–9 am" */
  label: string;
}

const TYPE_LABEL: Record<BlockType, string> = { ward_round: 'Ward round', theatre: 'Theatre' };

export function sessionLabel(s: Pick<WeeklySession, 'type' | 'hospitalName' | 'startTime' | 'endTime'>): string {
  const kind = s.type === 'clinic' ? 'Clinic' : TYPE_LABEL[s.type];
  return `${kind} · ${shortHospitalName(s.hospitalName)} ${formatTimeRange(s.startTime, s.endTime)}`;
}

/** Active, non-bookable sessions: ward rounds and theatre lists. */
export function blockingSessions(sessions: WeeklySession[] = WEEKLY_SESSIONS): WeeklySession[] {
  return sessions.filter(s => s.isActive && (s.type === 'ward_round' || s.type === 'theatre'));
}

/** Every ward round / theatre occurrence from `from` to `to` (inclusive). */
export function timetableBlocksBetween(from: DayKey, to: DayKey, sessions: WeeklySession[] = WEEKLY_SESSIONS): TimetableBlock[] {
  const blocking = blockingSessions(sessions);
  const out: TimetableBlock[] = [];
  if (from > to) return out;
  for (let day = from, guard = 0; day <= to && guard < 400; day = addDaysToKey(day, 1), guard++) {
    const wd = weekdayOfKey(day);
    for (const s of blocking) {
      if (s.dayOfWeek !== wd) continue;
      out.push({
        id: `${s.id}@${day}`,
        sessionId: s.id,
        type: s.type as BlockType,
        date: day,
        startTime: s.startTime,
        endTime: s.endTime,
        hospitalName: s.hospitalName,
        hospitalCode: s.hospitalCode,
        label: sessionLabel(s),
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
}

/** Ward rounds / theatre lists that a visit at `time` for `duration` minutes would overlap. */
export function overlappingBlocks(
  date: Date | string | null | undefined,
  time: string | null | undefined,
  durationMinutes = 30,
  sessions: WeeklySession[] = WEEKLY_SESSIONS,
): TimetableBlock[] {
  const day = dayKeyOf(date ?? null);
  const start = minutesOf(time);
  if (!day || start === null) return [];
  const end = start + Math.max(1, durationMinutes || 30);
  return timetableBlocksBetween(day, day, sessions).filter(b => {
    const bs = minutesOf(b.startTime)!;
    const be = minutesOf(b.endTime)!;
    return start < be && bs < end;
  });
}

/** Blocks whose hour row in the day/week grid starts at `hour` or that cover it. */
export function blocksInHour(blocks: TimetableBlock[], date: DayKey, hour: number): TimetableBlock[] {
  const rowStart = hour * 60;
  const rowEnd = rowStart + 60;
  return blocks.filter(b => b.date === date && minutesOf(b.startTime)! < rowEnd && rowStart < minutesOf(b.endTime)!);
}

// ---------------------------------------------------------------------------
// Next dates a session runs
// ---------------------------------------------------------------------------

/** The next `count` dates (from `from`, inclusive) on which a session runs. */
export function nextSessionDates(session: Pick<WeeklySession, 'dayOfWeek'>, from: DayKey, count: number): DayKey[] {
  const out: DayKey[] = [];
  let day = addDaysToKey(from, (session.dayOfWeek - weekdayOfKey(from) + 7) % 7);
  while (out.length < count) {
    out.push(day);
    day = addDaysToKey(day, 7);
  }
  return out;
}

export interface SessionOccurrence {
  session: WeeklySession;
  date: DayKey;
}

/** The next `count` occurrences of the sessions picked by `pick`, soonest first. */
export function upcomingSessions(
  pick: (s: WeeklySession) => boolean,
  from: DayKey,
  count: number,
  sessions: WeeklySession[] = WEEKLY_SESSIONS,
): SessionOccurrence[] {
  const chosen = sessions.filter(s => s.isActive && pick(s));
  const all: SessionOccurrence[] = [];
  for (const s of chosen) for (const date of nextSessionDates(s, from, count)) all.push({ session: s, date });
  return all
    .sort((a, b) => a.date.localeCompare(b.date) || a.session.startTime.localeCompare(b.session.startTime))
    .slice(0, count);
}

// ---------------------------------------------------------------------------
// Online bookings in the diary
// ---------------------------------------------------------------------------

/** Last ten digits — "0803 123 4567", "+2348031234567" and "2348031234567" agree. */
export function phoneKey(phone: string | null | undefined): string {
  const digits = (phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

/** Digits for a wa.me link, in international form (Nigeria by default). */
export function whatsappNumber(phone: string): string {
  return formatPhoneForWhatsApp(phone).replace(/\D/g, '');
}

export interface DiaryAppointmentLike {
  id: string;
  appointmentDate: Date | string;
  appointmentTime: string;
  status?: string;
  patientWhatsApp?: string;
  patientPhone?: string;
  notes?: string;
  reasonForVisit?: string;
}

/**
 * Was this online booking already entered in the diary as an appointment?
 * Same day and time, and either the same phone number or the booking
 * reference written into the appointment's notes / reason.
 */
export function bookingMatchesAppointment(b: PublicClinicBooking, a: DiaryAppointmentLike): boolean {
  const ref = (b.bookingNumber || '').trim().toLowerCase();
  if (ref && `${a.notes || ''} ${a.reasonForVisit || ''}`.toLowerCase().includes(ref)) return true;
  if (dayKeyOf(a.appointmentDate) !== dayKeyOf(b.appointmentDate)) return false;
  if ((a.appointmentTime || '').slice(0, 5) !== (b.timeSlot || '').slice(0, 5)) return false;
  const pk = phoneKey(b.phoneNumber);
  if (!pk) return false;
  return phoneKey(a.patientWhatsApp) === pk || phoneKey(a.patientPhone) === pk;
}

/** Online bookings that are not already in the diary as an appointment. */
export function onlineBookingsNotInDiary<B extends PublicClinicBooking>(bookings: B[], appointments: DiaryAppointmentLike[]): B[] {
  return bookings.filter(b => !appointments.some(a => bookingMatchesAppointment(b, a)));
}

export type DiaryEntry<A extends DiaryAppointmentLike> =
  | { kind: 'appointment'; key: string; date: DayKey; time: string; appointment: A }
  | { kind: 'online'; key: string; date: DayKey; time: string; booking: PublicClinicBooking };

/** Appointments and online bookings in one list, earliest first, each visit once. */
export function mergeDiaryEntries<A extends DiaryAppointmentLike>(appointments: A[], bookings: PublicClinicBooking[]): DiaryEntry<A>[] {
  const entries: DiaryEntry<A>[] = [];
  for (const a of appointments) {
    const date = dayKeyOf(a.appointmentDate);
    if (!date) continue;
    entries.push({ kind: 'appointment', key: `apt:${a.id}`, date, time: a.appointmentTime || '', appointment: a });
  }
  for (const b of onlineBookingsNotInDiary(bookings, appointments)) {
    const date = dayKeyOf(b.appointmentDate);
    if (!date) continue;
    entries.push({ kind: 'online', key: `online:${b.id}`, date, time: b.timeSlot || '', booking: b });
  }
  return entries.sort((x, y) => x.date.localeCompare(y.date) || x.time.localeCompare(y.time));
}

/** An online booking nobody has confirmed with the patient yet (today or later). */
export function isAwaitingConfirmation(b: Pick<PublicClinicBooking, 'status' | 'confirmationSentAt' | 'appointmentDate'>, today: DayKey): boolean {
  if (b.status !== 'confirmed' || b.confirmationSentAt) return false;
  const day = dayKeyOf(b.appointmentDate);
  return !!day && day >= today;
}

// ---------------------------------------------------------------------------
// Thursday → Tuesday
// ---------------------------------------------------------------------------

/** The clinics that ran on Thursday until the circuit moved to Tuesday. */
export const MOVED_FROM_THURSDAY_IDS = ['raymond-anikwe', 'st-marys', 'roza-mystica', 'mercy'] as const;
export const THURSDAY = 4;

export function movedClinics(sessions: WeeklySession[] = WEEKLY_SESSIONS): WeeklySession[] {
  return sessions.filter(s => (MOVED_FROM_THURSDAY_IDS as readonly string[]).includes(s.id));
}

/** The moved clinic a booking or appointment belongs to (by code first, then by hospital name). */
export function movedClinicFor(
  ref: { hospitalCode?: string | null; hospitalName?: string | null },
  sessions: WeeklySession[] = WEEKLY_SESSIONS,
): WeeklySession | undefined {
  const clinics = movedClinics(sessions);
  const code = (ref.hospitalCode || '').trim().toUpperCase();
  if (code) {
    const byCode = clinics.find(c => c.hospitalCode === code);
    if (byCode) return byCode;
    // A known code of a clinic that did not move: never fall through to the name.
    if (sessions.some(s => s.hospitalCode === code)) return undefined;
  }
  return clinics.find(c => hospitalMatchesSession(ref.hospitalName, c));
}

export interface TuesdaySuggestion {
  date: DayKey;
  time: string;
  endTime: string;
  /** The Tuesday of the same week had already passed, so the next one is offered. */
  nextWeek: boolean;
  /** The old time was outside the Tuesday session, or taken. */
  timeChanged: boolean;
  /** Every slot in the session is already taken; the time is offered anyway. */
  clash: boolean;
}

/**
 * The Tuesday to offer instead of a Thursday visit: the Tuesday of the same
 * week (the next one if that has passed), at the same time if it falls in
 * the Tuesday session, otherwise the session start. `takenTimes` are slots
 * already held on that Tuesday; the first free slot from the chosen time on
 * is offered instead.
 */
export function suggestTuesday(
  oldDate: DayKey,
  oldTime: string,
  clinic: Pick<WeeklySession, 'dayOfWeek' | 'startTime' | 'endTime' | 'slotDuration'>,
  opts: { today: DayKey; takenTimes?: (date: DayKey) => string[] },
): TuesdaySuggestion {
  const shift = clinic.dayOfWeek - weekdayOfKey(oldDate);
  let date = addDaysToKey(oldDate, shift);
  let nextWeek = false;
  if (date < opts.today) {
    date = addDaysToKey(date, 7);
    nextWeek = true;
  }
  const slot = clinic.slotDuration || 20;
  const start = minutesOf(clinic.startTime)!;
  const end = minutesOf(clinic.endTime)!;
  const t = minutesOf(oldTime);
  let time = t !== null && t >= start && t + slot <= end ? timeFromMinutes(t) : clinic.startTime;
  let timeChanged = time !== (oldTime || '').slice(0, 5);
  let clash = false;

  const taken = new Set((opts.takenTimes?.(date) || []).map(x => x.slice(0, 5)));
  if (taken.has(time)) {
    const slots = generateTimeSlots(clinic.startTime, clinic.endTime, slot);
    const free = slots.find(s => s > time && !taken.has(s)) || slots.find(s => !taken.has(s));
    if (free) {
      time = free;
      timeChanged = true;
    } else {
      clash = true;
    }
  }
  return { date, time, endTime: calculateSlotEndTime(time, slot), nextWeek, timeChanged, clash };
}

const ACTIVE_BOOKING = new Set(['confirmed', 'checked_in']);
const ACTIVE_APPOINTMENT = new Set(['scheduled', 'confirmed']);

export interface RescheduleAppointmentInput extends DiaryAppointmentLike {
  hospitalName?: string;
  locationType?: string;
  patientName?: string;
  appointmentNumber?: string;
  duration?: number;
}

/**
 * A diary appointment as findNeedsRescheduling reads it: with its hospital's
 * name (the hospital record, else the location), location type and patient
 * name. Shared by the diary and the Today screen so both count the same visits.
 */
export function rescheduleInputFor<A extends DiaryAppointmentLike & {
  hospitalId?: string;
  location?: { type?: string; hospitalName?: string };
}>(a: A, hospitalNames: Record<string, string> | undefined, patientName?: string): A & RescheduleAppointmentInput {
  return {
    ...a,
    hospitalName: (a.hospitalId && hospitalNames?.[a.hospitalId]) || a.location?.hospitalName,
    locationType: a.location?.type,
    patientName,
  };
}

export interface RescheduleItem {
  key: string;
  kind: 'online' | 'appointment';
  id: string;
  patientName: string;
  phone: string;
  reference?: string;
  oldDate: DayKey;
  oldTime: string;
  clinic: WeeklySession;
  suggestion: TuesdaySuggestion;
}

/**
 * Future visits still on a Thursday at a clinic that moved to Tuesday.
 * Online bookings match by hospital code (falling back to the hospital
 * name); diary appointments by their hospital's name. Online bookings that
 * were already entered as appointments are listed once, as the appointment.
 */
export function findNeedsRescheduling(input: {
  bookings: PublicClinicBooking[];
  appointments: RescheduleAppointmentInput[];
  today: DayKey;
  sessions?: WeeklySession[];
}): RescheduleItem[] {
  const sessions = input.sessions ?? WEEKLY_SESSIONS;
  const { today } = input;

  // Times already held at each clinic, per day, for the slot suggestion.
  const heldByCode = (code: string) => (date: DayKey) =>
    input.bookings
      .filter(b => b.hospitalCode === code && dayKeyOf(b.appointmentDate) === date && ACTIVE_BOOKING.has(b.status))
      .map(b => b.timeSlot);

  const items: RescheduleItem[] = [];
  const onThursday = (day: DayKey | null): day is DayKey => !!day && day >= today && weekdayOfKey(day) === THURSDAY;

  for (const b of onlineBookingsNotInDiary(input.bookings, input.appointments)) {
    if (!ACTIVE_BOOKING.has(b.status)) continue;
    const day = dayKeyOf(b.appointmentDate);
    if (!onThursday(day)) continue;
    const clinic = movedClinicFor(b, sessions);
    if (!clinic) continue;
    items.push({
      key: `online:${b.id}`,
      kind: 'online',
      id: b.id,
      patientName: b.fullName,
      phone: b.phoneNumber,
      reference: b.bookingNumber,
      oldDate: day,
      oldTime: (b.timeSlot || '').slice(0, 5),
      clinic,
      suggestion: suggestTuesday(day, b.timeSlot, clinic, { today, takenTimes: heldByCode(clinic.hospitalCode) }),
    });
  }

  for (const a of input.appointments) {
    if (a.status && !ACTIVE_APPOINTMENT.has(a.status)) continue;
    if (a.locationType && a.locationType !== 'hospital') continue;
    const day = dayKeyOf(a.appointmentDate);
    if (!onThursday(day)) continue;
    const clinic = movedClinicFor({ hospitalName: a.hospitalName }, sessions);
    if (!clinic) continue;
    items.push({
      key: `apt:${a.id}`,
      kind: 'appointment',
      id: a.id,
      patientName: a.patientName || 'Patient',
      phone: a.patientWhatsApp || a.patientPhone || '',
      reference: a.appointmentNumber,
      oldDate: day,
      oldTime: (a.appointmentTime || '').slice(0, 5),
      clinic,
      suggestion: suggestTuesday(day, a.appointmentTime, clinic, { today }),
    });
  }

  return items.sort((x, y) => x.oldDate.localeCompare(y.oldDate) || x.oldTime.localeCompare(y.oldTime));
}

const longDay = (key: DayKey) => format(dateFromDayKey(key), 'EEEE d MMMM');
const time12 = (t: string) => {
  const c = clock12(t);
  return `${c.text}${c.text.includes(':') ? '' : ':00'} ${c.pm ? 'PM' : 'AM'}`;
};

/** The polite WhatsApp message offering the Tuesday. */
export function rescheduleMessage(item: Pick<RescheduleItem, 'patientName' | 'oldDate' | 'oldTime' | 'clinic' | 'suggestion' | 'reference'>): string {
  const first = (item.patientName || '').trim().split(/\s+/)[0] || 'there';
  return [
    `Dear ${first},`,
    '',
    `Our clinic at ${item.clinic.hospitalName} now holds on Tuesdays instead of Thursdays.`,
    `Your appointment is on ${longDay(item.oldDate)} at ${time12(item.oldTime)}${item.reference ? ` (ref ${item.reference})` : ''}.`,
    `May we move it to ${longDay(item.suggestion.date)} at ${time12(item.suggestion.time)}?`,
    '',
    'Please reply YES to accept, or tell us a time that suits you better. We apologise for the change.',
    '',
    'CareBridge Health',
  ].join('\n');
}

export function rescheduleWhatsAppUrl(item: Parameters<typeof rescheduleMessage>[0] & { phone: string }): string {
  return `https://wa.me/${whatsappNumber(item.phone)}?text=${encodeURIComponent(rescheduleMessage(item))}`;
}
