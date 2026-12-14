/**
 * The home assessment visit, booked from the enrolment page. Pure.
 *
 * The owner's order (14 Dec 2026), after an application is accepted (or an
 * enrolment is started directly):
 *
 *   1. Staff set the DAY and TIME of the assessment visit.
 *   2. A WhatsApp message (staff tap Send; nothing is sent by itself) tells
 *      the family the day, the time and the assessment-visit fee, with the
 *      bank details.
 *   3. When the fee is received, staff record it (or confirm the receipt the
 *      family uploaded on the application's fee page). Only then is the visit
 *      CONFIRMED, and a second message says so.
 *   4. The assessment is done at home; the plan and its fees follow.
 *
 * The fee is separate from the care fees and never added to the package.
 * A booked visit with a fee still owed blocks "Mark assessment complete"
 * until the fee is recorded or waived with a reason. Enrolments with no
 * booking here (older ones, clinic or phone assessments) are not affected.
 */

import { plannedVisitText } from './intakeMapping';
import type { AssessmentVisitBooking, AssessmentVisitFeeRecord, HomeCareEnrolment, NeedsAssessment } from './types';

type Actor = { id: string; name: string };

/** The application's fee as read from the server (home_care_applications). */
export interface ApplicationFeeFacts {
  assessment_fee?: number | null;
  fee_status?: 'awaiting' | 'confirmed' | 'not_required';
  fee_confirmed_at?: string | null;
  fee_confirmed_by_name?: string | null;
  fee_note?: string | null;
}

export type VisitFeeState = 'paid' | 'waived' | 'awaiting' | 'none';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The fee for this visit: the one quoted on the application, else the one typed here, else Settings. */
export function visitFeeOf(a: NeedsAssessment | null | undefined, settingsFee: number, app?: ApplicationFeeFacts | null): number {
  const pick = [app?.assessment_fee, a?.visitFee, settingsFee].find(n => typeof n === 'number' && Number.isFinite(n) && n >= 0);
  return Math.round(pick ?? 0);
}

/** Paid / waived / still owed / no fee. A fee confirmed on the application counts as paid. */
export function visitFeeState(a: NeedsAssessment | null | undefined, fee: number, app?: ApplicationFeeFacts | null): VisitFeeState {
  if (a?.visitFeeRecord?.status === 'paid') return 'paid';
  if (a?.visitFeeRecord?.status === 'waived') return 'waived';
  if (app?.fee_status === 'confirmed') return 'paid';
  if (app?.fee_status === 'not_required') return 'none';
  return fee > 0 ? 'awaiting' : 'none';
}

/** What is wrong with the day and time, or null. Today counts; the past does not. */
export function visitProblem(v: AssessmentVisitBooking | undefined, today: Date): string | null {
  if (!v?.date || !DAY.test(v.date) || !plannedVisitText({ date: v.date })) return 'Choose the day of the assessment visit.';
  const pad = (n: number) => String(n).padStart(2, '0');
  const t = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`; // the device's own day (WAT)
  if (v.date < t) return 'The day of the visit is in the past.';
  if (!v.time || !TIME.test(v.time)) return 'Choose the time of the visit.';
  return null;
}

/** "Tuesday 16 December 2026 at 10:00", or null. */
export const visitWhen = (v: AssessmentVisitBooking | undefined) => (v?.time && TIME.test(v.time) ? plannedVisitText(v) : null);

/** The visit is confirmed once it has a day and time and the fee is settled. */
export function visitConfirmed(a: NeedsAssessment | null | undefined, fee: number, app?: ApplicationFeeFacts | null): boolean {
  const st = visitFeeState(a, fee, app);
  return !!visitWhen(a?.visit) && st !== 'awaiting';
}

/** A booked visit whose fee is still owed: the reason the assessment cannot be completed yet, or null. */
export function visitFeeBlocksCompletion(a: NeedsAssessment | null | undefined, fee: number, app?: ApplicationFeeFacts | null): string | null {
  if (!a?.visit?.date) return null;
  return visitFeeState(a, fee, app) === 'awaiting'
    ? 'Record the assessment-visit fee first (or waive it with a reason): the visit is confirmed only after payment.'
    : null;
}

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-GB')}`;
const hello = (name?: string | null) => (name?.trim() ? `Dear ${name.trim()},` : 'Hello,');

export interface VisitMessageFacts {
  recipientName?: string;
  /** "you" when writing to the patient; otherwise the patient's first name. */
  patientIsRecipient: boolean;
  patientFirstName?: string;
  practiceName: string;
  practicePhone?: string;
  signedBy?: string;
  /** The application reference (narration); else the patient's name. */
  reference?: string;
  visit: AssessmentVisitBooking;
  fee: number;
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  /** True when the application was accepted (the first line says so). */
  fromApplication?: boolean;
}

const whom = (f: VisitMessageFacts) => (f.patientIsRecipient ? 'you' : (f.patientFirstName?.trim() || 'the patient'));

/** Message 1: the day, the time and the fee (with the bank details). */
export function visitBookingText(f: VisitMessageFacts): string {
  const when = visitWhen(f.visit) ?? 'a day and time we will agree with you';
  const bank = f.bankName && f.accountName && f.accountNumber;
  const narration = f.reference || (f.patientFirstName ? `${f.patientFirstName} home assessment` : 'home assessment');
  return [
    hello(f.recipientName),
    '',
    f.fromApplication
      ? `Thank you for applying to ${f.practiceName} for home care${f.reference ? ` (reference ${f.reference})` : ''}. We have accepted the application.`
      : `Thank you for choosing ${f.practiceName} for home care.`,
    '',
    `The next step is a home assessment: a clinician will visit ${whom(f)} at home on ${when}, to assess the care needed.`,
    '',
    ...(f.fee > 0 ? [
      `The assessment visit fee is ${naira(f.fee)}. It pays for the assessment only and is separate from the home care fees.`,
      ...(bank ? ['', 'Please pay into:', `Bank: ${f.bankName}`, `Account name: ${f.accountName}`, `Account number: ${f.accountNumber}`, `Use "${narration}" as the narration.`] : []),
      '',
      'Then send a picture or screenshot of the receipt to this WhatsApp number. The visit is confirmed once the fee is received.',
    ] : ['There is no fee for this assessment visit.']),
    '',
    'Please tell us at once if that day or time does not suit you.',
    '',
    'After the assessment we will send you the care plan and its fees.',
    ...(f.practicePhone ? ['', `Questions: ${f.practicePhone}.`] : []),
    ...(f.signedBy ? ['', `${f.signedBy}, ${f.practiceName}`] : []),
  ].join('\n');
}

/** Message 2: the fee is received and the visit is confirmed. */
export function visitConfirmedText(f: VisitMessageFacts & { feeState: VisitFeeState }): string {
  const when = visitWhen(f.visit);
  return [
    hello(f.recipientName),
    '',
    ...(f.feeState === 'paid' ? [`We have received the assessment visit fee of ${naira(f.fee)}${f.reference ? ` (${f.reference})` : ''} — thank you.`, ''] : []),
    when
      ? `Your home assessment visit is CONFIRMED for ${when}, at the address you gave.`
      : 'Your home assessment visit is confirmed. We will call you to agree the time.',
    '',
    'Please make sure someone is at home, and keep ready any hospital notes, discharge letters, medicines and test results.',
    '',
    'You receive the care plan and its fees straight after the assessment. Care starts once those fees are paid.',
    ...(f.practicePhone ? ['', `Questions: ${f.practicePhone}.`] : []),
    ...(f.signedBy ? ['', `${f.signedBy}, ${f.practiceName}`] : []),
  ].join('\n');
}

// ── Changes to the enrolment ────────────────────────────────────────────────

const iso = (d: Date) => d.toISOString();
const note = (e: HomeCareEnrolment, actor: Actor, now: Date, text: string) => [...(e.history ?? []), { status: 'note' as const, at: iso(now), by: actor.id, byName: actor.name, note: text }];

/** Book (or move) the visit: a home visit, at home. Clears "sent" marks when the day or time changes. */
export function bookVisit(a: NeedsAssessment | null | undefined, v: { date?: string; time?: string }): NeedsAssessment {
  const prior = a ?? { source: 'direct' as const };
  const moved = prior.visit?.date !== v.date || prior.visit?.time !== v.time;
  return {
    ...prior,
    homeVisit: true,
    place: prior.place ?? 'home',
    visit: moved ? { date: v.date, time: v.time } : { ...prior.visit, date: v.date, time: v.time },
  };
}

/** The family was sent message 1 (or 2). */
export function markVisitSent(e: HomeCareEnrolment, which: 'booking' | 'confirmed', actor: Actor, now: Date): HomeCareEnrolment {
  const a = e.assessment ?? { source: 'direct' as const };
  const when = visitWhen(a.visit) ?? 'no day set';
  const visit = { ...a.visit, ...(which === 'booking' ? { notifiedAt: iso(now) } : { confirmedSentAt: iso(now) }) };
  return {
    ...e, assessment: { ...a, visit }, updatedAt: iso(now),
    history: note(e, actor, now, which === 'booking' ? `Assessment visit (${when}) and fee sent to the family on WhatsApp.` : `Assessment visit confirmation (${when}) sent on WhatsApp.`),
  };
}

export function visitFeeProblem(r: { status: 'paid' | 'waived'; note: string; amount?: number }): string | null {
  if (r.status === 'paid') {
    if (!(typeof r.amount === 'number' && Number.isFinite(r.amount) && r.amount > 0)) return 'Enter the amount received.';
    if (r.note.trim().length < 3) return 'Say how it was paid (e.g. transfer, receipt on WhatsApp; cash, receipt no. 123).';
  } else if (r.note.trim().length < 3) return 'Say why the fee is waived.';
  return null;
}

/** Record the fee received (or waived). */
export function recordVisitFee(e: HomeCareEnrolment, r: { status: 'paid' | 'waived'; note: string; amount?: number; viaApplication?: boolean }, actor: Actor, now: Date): HomeCareEnrolment {
  const problem = visitFeeProblem(r);
  if (problem) throw new Error(problem);
  const a = e.assessment ?? { source: 'direct' as const };
  const rec: AssessmentVisitFeeRecord = {
    status: r.status, note: r.note.trim(), at: iso(now), by: actor.id, byName: actor.name,
    ...(r.status === 'paid' ? { amount: Math.round(r.amount!) } : {}),
    ...(r.viaApplication ? { viaApplication: true } : {}),
  };
  return {
    ...e, assessment: { ...a, visitFeeRecord: rec }, updatedAt: iso(now),
    history: note(e, actor, now, r.status === 'paid'
      ? `Assessment-visit fee received: ${naira(rec.amount!)} — ${rec.note}. Visit confirmed.`
      : `Assessment-visit fee waived: ${rec.note}.`),
  };
}

/** Undo a fee recorded by mistake (with a reason in the history). */
export function clearVisitFee(e: HomeCareEnrolment, reason: string, actor: Actor, now: Date): HomeCareEnrolment {
  if (reason.trim().length < 3) throw new Error('Say why the fee record is being removed.');
  const a = e.assessment ?? { source: 'direct' as const };
  const { visitFeeRecord: _r, ...rest } = a;
  return { ...e, assessment: rest, updatedAt: iso(now), history: note(e, actor, now, `Assessment-visit fee record removed: ${reason.trim()}.`) };
}

// ── Who to send it to ───────────────────────────────────────────────────────

export interface Recipient { key: string; name: string; label: string; phone: string; isPatient: boolean }

/** Everyone the message could go to, with a phone: the applicant, the enrolment's contacts, the next of kin, the patient. */
export function visitRecipients(o: {
  applicant?: { name: string; phone?: string; isPatient: boolean } | null;
  contacts?: { name: string; relationship?: string; phone: string }[];
  nextOfKin?: { name?: string; relationship?: string; phone?: string } | null;
  patient?: { name: string; phone?: string } | null;
}): Recipient[] {
  const out: Recipient[] = [];
  const seen = new Set<string>();
  const add = (r: Omit<Recipient, 'key'>) => {
    const digits = r.phone.replace(/\D/g, '');
    if (digits.length < 7 || seen.has(digits)) return;
    seen.add(digits);
    out.push({ ...r, key: `${out.length}:${digits}` });
  };
  if (o.applicant?.phone) add({ name: o.applicant.name, label: `${o.applicant.name} (${o.applicant.isPatient ? 'the patient, applied' : 'applied'})`, phone: o.applicant.phone, isPatient: o.applicant.isPatient });
  for (const c of o.contacts ?? []) if (c.phone) add({ name: c.name, label: `${c.name}${c.relationship ? ` (${c.relationship})` : ''}`, phone: c.phone, isPatient: false });
  if (o.nextOfKin?.phone && o.nextOfKin.name) add({ name: o.nextOfKin.name, label: `${o.nextOfKin.name} (next of kin${o.nextOfKin.relationship ? `, ${o.nextOfKin.relationship}` : ''})`, phone: o.nextOfKin.phone, isPatient: false });
  if (o.patient?.phone) add({ name: o.patient.name, label: `${o.patient.name} (the patient)`, phone: o.patient.phone, isPatient: true });
  return out;
}
