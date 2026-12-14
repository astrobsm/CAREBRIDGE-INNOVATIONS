/**
 * The home assessment visit (owner, 14 Dec 2026): accept first, then the day,
 * time and fee on WhatsApp, the fee received, and only then the visit
 * confirmed. Fictional people and numbers only.
 */
import { describe, expect, it } from 'vitest';
import {
  bookVisit, clearVisitFee, markVisitSent, recordVisitFee, visitBookingText, visitConfirmed, visitConfirmedText, visitFeeBlocksCompletion,
  visitFeeOf, visitFeeProblem, visitFeeState, visitProblem, visitRecipients, visitWhen,
} from '../assessmentVisit';
import { assessmentProblem } from '../lifecycle';
import type { HomeCareEnrolment, NeedsAssessment } from '../types';

const actor = { id: 'u1', name: 'Nurse Test' };
const now = new Date('2026-12-15T09:00:00');
const enrolment = (assessment?: NeedsAssessment): HomeCareEnrolment => ({
  id: 'e1', patientId: 'p1', status: 'draft', assessment, history: [], team: [], fees: {}, schedule: {}, payments: [],
} as unknown as HomeCareEnrolment);

const facts = {
  recipientName: 'Emeka Testperson', patientIsRecipient: false, patientFirstName: 'Ada', practiceName: 'Test Practice',
  practicePhone: '0800 000 0000', signedBy: 'Nurse Test', reference: 'HC-ABC234',
  visit: { date: '2026-12-16', time: '10:00' }, fee: 30000,
  bankName: 'Test Bank', accountName: 'Test Practice', accountNumber: '0000000001', fromApplication: true,
};

describe('the fee for the visit', () => {
  it('takes the fee quoted on the application, else the one typed, else Settings', () => {
    expect(visitFeeOf({ visitFee: 20000 }, 30000, { assessment_fee: 25000 })).toBe(25000);
    expect(visitFeeOf({ visitFee: 20000 }, 30000, null)).toBe(20000);
    expect(visitFeeOf({}, 30000, { assessment_fee: null })).toBe(30000);
    expect(visitFeeOf({ visitFee: 0 }, 30000)).toBe(0);
  });

  it('is paid when recorded here or confirmed on the application', () => {
    expect(visitFeeState({}, 30000)).toBe('awaiting');
    expect(visitFeeState({}, 0)).toBe('none');
    expect(visitFeeState({}, 30000, { fee_status: 'confirmed' })).toBe('paid');
    expect(visitFeeState({}, 30000, { fee_status: 'not_required' })).toBe('none');
    expect(visitFeeState({ visitFeeRecord: { status: 'waived', note: 'Staff relative', at: '', by: '', byName: '' } }, 30000)).toBe('waived');
  });
});

describe('the day and time', () => {
  it('needs a real day, not in the past, and a time', () => {
    expect(visitProblem(undefined, now)).toMatch(/day/);
    expect(visitProblem({ date: '2026-02-30', time: '10:00' }, now)).toMatch(/day/);
    expect(visitProblem({ date: '2026-12-14', time: '10:00' }, now)).toMatch(/past/);
    expect(visitProblem({ date: '2026-12-15' }, now)).toMatch(/time/);
    expect(visitProblem({ date: '2026-12-15', time: '25:00' }, now)).toMatch(/time/);
    expect(visitProblem({ date: '2026-12-15', time: '16:30' }, now)).toBeNull();
    expect(visitWhen({ date: '2026-12-16', time: '10:00' })).toBe('Wednesday 16 December 2026 at 10:00');
  });

  it('booking makes it a home visit, and moving it clears the "sent" marks', () => {
    const a = bookVisit({ source: 'application', place: 'clinic' }, { date: '2026-12-16', time: '10:00' });
    expect(a).toMatchObject({ homeVisit: true, place: 'clinic', visit: { date: '2026-12-16', time: '10:00' } });
    const sent = { ...a, visit: { ...a.visit, notifiedAt: 'x', confirmedSentAt: 'y' } };
    expect(bookVisit(sent, { date: '2026-12-16', time: '10:00' }).visit?.notifiedAt).toBe('x');
    expect(bookVisit(sent, { date: '2026-12-17', time: '10:00' }).visit).toEqual({ date: '2026-12-17', time: '10:00' });
    expect(bookVisit(undefined, { date: '2026-12-16' })).toMatchObject({ source: 'direct', place: 'home' });
  });
});

describe('the messages', () => {
  it('message 1: day, time, fee and bank details; the visit confirmed only after payment', () => {
    const t = visitBookingText(facts);
    expect(t).toMatch(/^Dear Emeka Testperson,/);
    expect(t).toContain('We have accepted the application');
    expect(t).toContain('visit Ada at home on Wednesday 16 December 2026 at 10:00');
    expect(t).toContain('The assessment visit fee is ₦30,000');
    expect(t).toContain('separate from the home care fees');
    expect(t).toContain('Account number: 0000000001');
    expect(t).toContain('Use "HC-ABC234" as the narration');
    expect(t).toContain('The visit is confirmed once the fee is received');
    expect(t).toContain('Nurse Test, Test Practice');
  });

  it('message 1: writing to the patient, no fee, a direct enrolment', () => {
    const t = visitBookingText({ ...facts, patientIsRecipient: true, fee: 0, fromApplication: false, reference: undefined });
    expect(t).toContain('visit you at home');
    expect(t).toContain('There is no fee for this assessment visit');
    expect(t).not.toContain('Account number');
    expect(t).not.toContain('accepted');
  });

  it('message 1 leaves out the bank lines when Settings has no account', () => {
    expect(visitBookingText({ ...facts, accountNumber: '' })).not.toContain('Please pay into');
  });

  it('message 2: fee received and the visit confirmed', () => {
    const t = visitConfirmedText({ ...facts, feeState: 'paid' });
    expect(t).toContain('We have received the assessment visit fee of ₦30,000 (HC-ABC234)');
    expect(t).toContain('CONFIRMED for Wednesday 16 December 2026 at 10:00');
    expect(visitConfirmedText({ ...facts, feeState: 'waived' })).not.toContain('received the assessment visit fee');
  });
});

describe('recording the fee and confirming the visit', () => {
  const booked = enrolment(bookVisit({ source: 'direct' }, { date: '2026-12-16', time: '10:00' }));

  it('is not confirmed until the fee is in', () => {
    expect(visitConfirmed(booked.assessment, 30000)).toBe(false);
    expect(visitFeeBlocksCompletion(booked.assessment, 30000)).toMatch(/Record the assessment-visit fee/);
    expect(visitFeeBlocksCompletion(enrolment({ source: 'direct' }).assessment, 30000)).toBeNull(); // nothing booked here: older flow untouched
  });

  it('records a payment (with how it was paid) and confirms the visit', () => {
    expect(visitFeeProblem({ status: 'paid', note: 'transfer' })).toMatch(/amount/);
    expect(visitFeeProblem({ status: 'paid', amount: 30000, note: '' })).toMatch(/how it was paid/);
    expect(visitFeeProblem({ status: 'waived', note: '' })).toMatch(/why/);
    const paid = recordVisitFee(booked, { status: 'paid', amount: 30000, note: 'Transfer, receipt on WhatsApp' }, actor, now);
    expect(paid.assessment?.visitFeeRecord).toMatchObject({ status: 'paid', amount: 30000, byName: 'Nurse Test' });
    expect(paid.history.at(-1)?.note).toContain('₦30,000');
    expect(visitConfirmed(paid.assessment, 30000)).toBe(true);
    expect(visitFeeBlocksCompletion(paid.assessment, 30000)).toBeNull();
    expect(() => recordVisitFee(booked, { status: 'paid', note: 'x' }, actor, now)).toThrow();
  });

  it('a fee confirmed on the application confirms the visit too', () => {
    expect(visitConfirmed(booked.assessment, 30000, { fee_status: 'confirmed' })).toBe(true);
  });

  it('waived with a reason confirms the visit; removing the record needs a reason', () => {
    const waived = recordVisitFee(booked, { status: 'waived', note: 'Hardship, approved by the consultant' }, actor, now);
    expect(visitConfirmed(waived.assessment, 30000)).toBe(true);
    expect(() => clearVisitFee(waived, '', actor, now)).toThrow();
    const cleared = clearVisitFee(waived, 'Entered on the wrong patient', actor, now);
    expect(cleared.assessment?.visitFeeRecord).toBeUndefined();
    expect(cleared.assessment?.visit?.date).toBe('2026-12-16');
  });

  it('marks when each message was sent, in the history', () => {
    const s = markVisitSent(booked, 'booking', actor, now);
    expect(s.assessment?.visit?.notifiedAt).toBe(now.toISOString());
    expect(s.history.at(-1)?.note).toContain('Wednesday 16 December 2026 at 10:00');
    expect(markVisitSent(s, 'confirmed', actor, now).assessment?.visit).toMatchObject({ notifiedAt: now.toISOString(), confirmedSentAt: now.toISOString() });
  });

  it('the visit fields do not affect the needs-assessment form check', () => {
    expect(assessmentProblem({ ...booked.assessment, date: '2026-12-16', place: 'home', findings: 'Needs daily dressings', careLevel: 'daily' })).toBeNull();
  });
});

describe('who to send it to', () => {
  it('lists the applicant, contacts, next of kin and patient, once per number', () => {
    const r = visitRecipients({
      applicant: { name: 'Emeka Testperson', phone: '08030000001', isPatient: false },
      contacts: [{ name: 'Emeka Testperson', relationship: 'son', phone: '0803 000 0001' }, { name: 'Ngozi Testperson', relationship: 'daughter', phone: '08030000002' }],
      nextOfKin: { name: 'Obi Testperson', relationship: 'brother', phone: '08030000003' },
      patient: { name: 'Ada Testperson', phone: '' },
    });
    expect(r.map(x => x.name)).toEqual(['Emeka Testperson', 'Ngozi Testperson', 'Obi Testperson']);
    expect(r[2].label).toBe('Obi Testperson (next of kin, brother)');
    expect(visitRecipients({ patient: { name: 'Ada Testperson', phone: '08030000009' } })[0]).toMatchObject({ isPatient: true });
    expect(visitRecipients({})).toEqual([]);
  });
});
