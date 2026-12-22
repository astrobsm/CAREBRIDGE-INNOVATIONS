/**
 * Renewing the chosen plan (owner, 14 Dec 2026). Pure.
 *
 * With plan options on, the family signs a 2-weekly or a monthly plan and pays
 * it up front. The plan runs from the start date (else the day care started)
 * for its period. Each renewal is paid up front for one more period of the
 * same plan, at the same weekly rate (one-off items are not charged again).
 *
 * The renewal is DUE from 72 hours before the running period ends: the
 * enrolment and the home-care list say so, and staff send the reminder on
 * WhatsApp themselves (nothing is sent automatically). Renewals are kept on
 * the enrolment, never in the signed document, so the signature stays valid.
 */

import { feeSummary, hasOwnWeeks, naira, periodCost, planOf } from './fees';
import { periodEnd } from './documents';
import { recordPayment } from './model';
import type { HomeCareEnrolment, HomeCarePayment, PlanRenewal } from './types';

type Actor = { id: string; name: string };

export const RENEWAL_NOTICE_HOURS = 72;
const DAY = 86_400_000;
const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** The first day of the plan: the start date, else the day care started. */
export function planStart(e: Pick<HomeCareEnrolment, 'schedule' | 'activatedAt'>): string | null {
  if (isDay(e.schedule?.startDate)) return e.schedule!.startDate!;
  return e.activatedAt ? e.activatedAt.slice(0, 10) : null;
}

/**
 * The renewal price: the next period (no one-off items). Each member is in it
 * only for the weeks they still work (their own weeks count from the start of
 * care); without such members it is the weekly rate × the plan's weeks.
 */
export function renewalAmount(e: Pick<HomeCareEnrolment, 'team' | 'fees' | 'schedule'> & Partial<Pick<HomeCareEnrolment, 'renewals'>>): number {
  const plan = planOf(e.fees);
  if (!plan) return 0;
  if (!hasOwnWeeks(e.team)) return Math.round(feeSummary(e).perWeek * plan.weeks);
  const k = (e.renewals ?? []).length + 1;
  return periodCost(e, k * plan.weeks, (k + 1) * plan.weeks);
}

export interface RenewalState {
  plan: { id: string; label: string; weeks: number };
  /** The running period (YYYY-MM-DD, inclusive). */
  periodStart: string;
  periodEnd: string;
  /** Hours from now to the end of the last day (negative once ended). */
  hoursLeft: number;
  /** ok: more than 72 h left; due: 72 h or less; ended: the period is over and not renewed. */
  state: 'ok' | 'due' | 'ended';
  amount: number;
  next: { start: string; end: string };
  renewals: number;
  reminderSent: boolean;
}

/** null when there is nothing to renew (no plan options, no plan chosen, not active, or no start). */
export function renewalState(e: HomeCareEnrolment, now: Date): RenewalState | null {
  const plan = planOf(e.fees);
  if (!plan || !e.fees?.planChoice || e.status !== 'active') return null;
  const start = planStart(e);
  if (!start) return null;
  const last = (e.renewals ?? []).at(-1);
  const pStart = last ? last.periodStart : start;
  const pEnd = last ? last.periodEnd : periodEnd(start, plan.weeks)!;
  // The period ends at the end of its last day, on the device's clock.
  const endsAt = new Date(`${pEnd}T23:59:59`).getTime();
  const hoursLeft = (endsAt - now.getTime()) / 3_600_000;
  const nextStart = addDays(pEnd, 1);
  return {
    plan: { id: plan.id, label: plan.label, weeks: plan.weeks },
    periodStart: pStart, periodEnd: pEnd, hoursLeft,
    state: hoursLeft < 0 ? 'ended' : hoursLeft <= RENEWAL_NOTICE_HOURS ? 'due' : 'ok',
    amount: renewalAmount(e),
    next: { start: nextStart, end: periodEnd(nextStart, plan.weeks)! },
    renewals: (e.renewals ?? []).length,
    reminderSent: e.renewalReminderSentFor === pEnd,
  };
}

/** "Wednesday 30 December 2026". */
export function longDay(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const W = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${W[d.getUTCDay()]} ${d.getUTCDate()} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** The renewal reminder, for staff to send on WhatsApp. */
export function renewalReminderText(r: RenewalState, o: {
  recipientName?: string; patientName: string; practiceName: string; practicePhone?: string; signedBy?: string;
  bankName?: string; accountName?: string; accountNumber?: string;
}): string {
  const bank = o.bankName && o.accountName && o.accountNumber;
  return [
    o.recipientName?.trim() ? `Dear ${o.recipientName.trim()},` : 'Hello,',
    '',
    r.state === 'ended'
      ? `${o.patientName}'s ${r.plan.label.toLowerCase()} with ${o.practiceName} ended on ${longDay(r.periodEnd)}.`
      : `This is a reminder that ${o.patientName}'s ${r.plan.label.toLowerCase()} with ${o.practiceName} ends on ${longDay(r.periodEnd)}.`,
    '',
    `To continue care without a break, please renew before then: ${naira(r.amount)} for the next ${r.plan.weeks} weeks (${longDay(r.next.start)} to ${longDay(r.next.end)}), paid up front.`,
    ...(bank ? ['', 'Please pay into:', `Bank: ${o.bankName}`, `Account name: ${o.accountName}`, `Account number: ${o.accountNumber}`, `Use "${o.patientName} renewal" as the narration, then send the receipt to this WhatsApp number (or upload it on your plan link).`] : []),
    '',
    'If you would like to change the plan or stop care, please tell us.',
    ...(o.practicePhone ? ['', `Questions: ${o.practicePhone}.`] : []),
    ...(o.signedBy ? ['', `${o.signedBy}, ${o.practiceName}`] : []),
  ].join('\n');
}

export function markRenewalReminderSent(e: HomeCareEnrolment, r: RenewalState, actor: Actor, now: Date): HomeCareEnrolment {
  return {
    ...e, renewalReminderSentFor: r.periodEnd, renewalReminderSentAt: now.toISOString(), updatedAt: now.toISOString(),
    history: [...e.history, { status: 'note', at: now.toISOString(), by: actor.id, byName: actor.name, note: `Renewal reminder sent on WhatsApp (plan ends ${r.periodEnd}, ${naira(r.amount)}).` }],
  };
}

/** The renewal is paid: the payment is recorded and the plan runs one more period. */
export function recordRenewal(e: HomeCareEnrolment, payment: HomeCarePayment, actor: Actor, now: Date): HomeCareEnrolment {
  const r = renewalState(e, now);
  if (!r) throw new Error('There is no running plan to renew.');
  const paid = recordPayment(e, payment, actor, now);
  const renewal: PlanRenewal = {
    id: globalThis.crypto.randomUUID(), plan: r.plan.id as PlanRenewal['plan'],
    periodStart: r.next.start, periodEnd: r.next.end, amount: Math.round(payment.amount), paymentId: payment.id,
    at: now.toISOString(), by: actor.id, byName: actor.name,
  };
  return {
    ...paid,
    renewals: [...(e.renewals ?? []), renewal],
    history: [...paid.history, { status: 'note', at: now.toISOString(), by: actor.id, byName: actor.name, note: `${r.plan.label} renewed: ${naira(payment.amount)} for ${r.next.start} to ${r.next.end}.` }],
  };
}
