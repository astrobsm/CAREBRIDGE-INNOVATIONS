import { describe, it, expect } from 'vitest';
import {
  canReschedule,
  dateFromInput,
  dateToInput,
  reasonText,
  rescheduleNoteLine,
  rescheduleProblem,
  rescheduleWhatsAppText,
  rescheduleWhatsAppUrl,
} from '../reschedule';

const NOW = new Date(2026, 11, 7, 8, 49); // Mon 7 Dec 2026, 08:49
const CURRENT = { appointmentDate: new Date(2026, 11, 7), appointmentTime: '09:00' };
const ok = { date: '2026-12-09', time: '10:30', reason: 'Patient is travelling', details: '' };

describe('rescheduling an appointment', () => {
  it('only appointments still to happen (or missed) can be moved', () => {
    expect(['scheduled', 'confirmed', 'no_show'].every(canReschedule)).toBe(true);
    expect(['checked_in', 'in_progress', 'completed', 'cancelled', 'rescheduled'].some(canReschedule)).toBe(false);
  });

  it('dates go to and from the date input in local time', () => {
    const d = dateFromInput('2026-12-09')!;
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 9, 0]);
    expect(dateToInput(d)).toBe('2026-12-09');
    expect(dateFromInput('2026-02-31')).toBeNull();
    expect(dateFromInput('')).toBeNull();
  });

  it('needs a future date and time that differ from now, and a reason', () => {
    expect(rescheduleProblem(ok, CURRENT, NOW)).toBeNull();
    expect(rescheduleProblem({ ...ok, date: '' }, CURRENT, NOW)).toMatch(/date/);
    expect(rescheduleProblem({ ...ok, time: '' }, CURRENT, NOW)).toMatch(/time/);
    expect(rescheduleProblem({ ...ok, date: '2026-12-07', time: '08:00' }, CURRENT, NOW)).toMatch(/future/);
    expect(rescheduleProblem({ ...ok, date: '2026-12-07', time: '09:00' }, CURRENT, NOW)).toMatch(/current date/);
    expect(rescheduleProblem({ ...ok, reason: '' }, CURRENT, NOW)).toMatch(/reason/);
    expect(rescheduleProblem({ ...ok, reason: 'Other', details: '  ' }, CURRENT, NOW)).toMatch(/Write the reason/);
    expect(rescheduleProblem({ ...ok, reason: 'Other', details: 'Family event' }, CURRENT, NOW)).toBeNull();
  });

  it('the reason reads naturally with or without details', () => {
    expect(reasonText('Patient is travelling', '')).toBe('Patient is travelling');
    expect(reasonText('Patient is travelling', ' back on the 12th ')).toBe('Patient is travelling — back on the 12th');
    expect(reasonText('Other', 'Family event')).toBe('Family event');
  });

  it('the note records when, who, from, to and why', () => {
    expect(rescheduleNoteLine({
      from: CURRENT,
      to: { date: new Date(2026, 11, 9), time: '10:30' },
      reason: 'Patient is travelling',
      by: 'Dr Okafor',
      at: NOW,
    })).toBe('Rescheduled on 7 Dec 2026 by Dr Okafor: Mon 7 Dec 2026 9:00 AM → Wed 9 Dec 2026 10:30 AM. Reason: Patient is travelling');
  });

  it('the WhatsApp message gives the new date, time, place and reason', () => {
    const text = rescheduleWhatsAppText({
      patientName: 'Ada Test',
      reference: 'APT-2026-000123',
      place: 'Test Clinic',
      to: { date: new Date(2026, 11, 9), time: '14:00' },
      reason: 'Surgeon is unavailable',
    });
    expect(text).toContain('Dear Ada,');
    expect(text).toContain('(ref APT-2026-000123)');
    expect(text).toContain('Wednesday, 9 December 2026');
    expect(text).toContain('2:00 PM');
    expect(text).toContain('Test Clinic');
    expect(text).toContain('Reason: Surgeon is unavailable');
    expect(rescheduleWhatsAppUrl('08030000000', 'Hi')).toBe('https://wa.me/2348030000000?text=Hi');
  });
});
