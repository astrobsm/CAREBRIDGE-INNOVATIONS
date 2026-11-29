/** Moving an appointment moves its reminders; a stale reminder is never sent. */
import { describe, it, expect } from 'vitest';
import { appointmentMoved, appointmentStart, reminderStillDue } from '../appointmentReminderRules';

const thu = { appointmentDate: new Date(2026, 11, 3), appointmentTime: '10:20' };
const tue = { appointmentDate: new Date(2026, 11, 1), appointmentTime: '10:20' };

describe('appointment reminders follow a reschedule', () => {
  it('detects a change of day or time, not a no-op', () => {
    expect(appointmentMoved(thu, tue)).toBe(true);
    expect(appointmentMoved(thu, { ...thu, appointmentTime: '11:00' })).toBe(true);
    expect(appointmentMoved(thu, { appointmentDate: new Date(2026, 11, 3, 15, 0), appointmentTime: '10:20' })).toBe(false);
  });
  it('builds the start from the date and the HH:mm time', () => {
    const s = appointmentStart(tue);
    expect([s.getDate(), s.getHours(), s.getMinutes()]).toEqual([1, 10, 20]);
  });
  it('never sends a reminder timed at or after the visit, or for a visit that is off', () => {
    const before = new Date(2026, 10, 30, 10, 20); // Monday, 24 h before Tuesday
    const oldThursdayReminder = new Date(2026, 11, 2, 10, 20); // Wednesday: after the moved visit
    expect(reminderStillDue(before, { ...tue, status: 'scheduled' })).toBe(true);
    expect(reminderStillDue(oldThursdayReminder, { ...tue, status: 'scheduled' })).toBe(false);
    expect(reminderStillDue(appointmentStart(tue), { ...tue, status: 'scheduled' })).toBe(false);
    expect(reminderStillDue(before, { ...tue, status: 'cancelled' })).toBe(false);
    expect(reminderStillDue(before, undefined)).toBe(false);
  });
});
