/**
 * The teleconsultation report (20270119100000_teleconsult_report.sql): what the
 * server returns, the period presets in Lagos days, and the rows the Report
 * tab and its PDF both print, so the screen and the PDF never disagree.
 *
 * Practice bookings are left out by the server. No patient names or phones
 * are in the report: counts, money, clinician names and booking references.
 */

import { addDays, lagosDate, lagosDay, nairaAmount } from '../timezone';

export const REPORT_MIGRATION_FILE = 'supabase/migrations/20270119100000_teleconsult_report.sql';
export const REPORT_MAX_DAYS = 400;

export interface ReportMoneyRow { clinician_id: string; clinician_name: string; received: number; refunds_paid: number; net: number }
export interface ReportWeek { week_start: string; received: number; refunds_paid: number }
export interface ReportMonth { month: string; received: number; refunds_paid: number }
export interface ReportOwed { reference: string; clinician_name: string; amount: number; starts_at: string }
/** One patient comment: the day and the doctor only (20270122100000). */
export interface ReportComment { day: string; clinician_name: string; comment: string }
export interface ReportFeedback {
  answered: number; skipped: number; quality_average: number | string | null; quality_low: number;
  dealt_yes: number; dealt_partly: number; dealt_no: number;
  again_yes: number; again_maybe: number; again_no: number;
  comments: ReportComment[];
}

export interface TeleReport {
  ok: true;
  hospital_id: string;
  from: string;
  to: string;
  clinician_id: string | null;
  generated_at: string;
  bookings: {
    made: number; appointments: number; completed: number; upcoming: number;
    cancelled_patient: number; cancelled_staff: number; no_show_patient: number; no_show_clinician: number;
    expired: number; technical_failure: number; rescheduled: number;
  };
  payments: { paid: number; waived: number; unpaid: number; part_paid: number; receipt_waiting: number; refund_due: number; refunded: number };
  money: {
    received: number; received_for_refund: number; refunds_paid: number; net: number;
    by_clinician: ReportMoneyRow[]; by_week: ReportWeek[]; by_month: ReportMonth[];
    refunds_owed: ReportOwed[]; refunds_owed_total: number;
  };
  receipts: {
    sent: number; decided: number; accepted: number; rejected: number; waiting: number;
    average_minutes: number | null; slowest_minutes: number | null; over_2h: number; over_24h: number;
    oldest_waiting_minutes: number | null;
  };
  calls: {
    started: number; timed: number; average_minutes: number | null; video: number; audio: number; phone: number;
    emergency_panel: number; in_person_review: number;
  };
  invitations: { sent: number; used: number; revoked: number; ran_out: number; open: number; follow_up_bookings: number; from_calls?: number } | null;
  /** Patient feedback given in the period (absent until 20270122100000_teleconsult_feedback.sql is run). */
  feedback?: ReportFeedback | null;
}

export type PeriodPreset = 'this_month' | 'last_month' | 'custom';

/** The first and last Lagos day of this month or last month. */
export function presetPeriod(preset: Exclude<PeriodPreset, 'custom'>, now: Date = new Date()): { from: string; to: string } {
  const today = lagosDay(now);
  const [y, m] = today.split('-').map(Number);
  const first = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, '0')}-01`;
  if (preset === 'this_month') {
    return { from: first(y, m), to: today };
  }
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  return { from: first(py, pm), to: addDays(first(y, m), -1) };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Why this period cannot be asked for, or null. */
export function periodProblem(from: string, to: string): string | null {
  if (!DAY.test(from) || !DAY.test(to)) return 'Choose both dates.';
  if (to < from) return 'Choose a start date on or before the end date.';
  const days = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400e3);
  if (days > REPORT_MAX_DAYS) return `Choose a period of at most ${REPORT_MAX_DAYS} days.`;
  return null;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "1 Nov 2026" from "2026-11-01" (a calendar day: no time zone involved). */
export function dayLabel(ymd: string, withYear = true): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${SHORT_MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

/** "1 Nov 2026 to 30 Nov 2026" */
export function periodText(from: string, to: string): string {
  return from === to ? dayLabel(from) : `${dayLabel(from)} to ${dayLabel(to)}`;
}

/** "45 min", "3 h 05 min", "1 d 01 h"; a dash when unknown. */
export function minutesText(m: number | null | undefined): string {
  if (m === null || m === undefined || !Number.isFinite(Number(m))) return '–';
  const v = Math.max(0, Math.round(Number(m)));
  if (v < 60) return `${v} min`;
  if (v < 1440) return `${Math.floor(v / 60)} h ${String(v % 60).padStart(2, '0')} min`;
  return `${Math.floor(v / 1440)} d ${String(Math.floor((v % 1440) / 60)).padStart(2, '0')} h`;
}

const n = (v: unknown) => String(Number(v ?? 0));
const money = (v: unknown) => nairaAmount(Number(v ?? 0));

export interface ReportSection { id: string; title: string; rows: Array<[string, string]> }
export interface ReportTable { id: string; title: string; head: string[]; rows: string[][]; empty: string }

/** The label/value sections, in print order. */
export function reportSections(r: TeleReport): ReportSection[] {
  const b = r.bookings, p = r.payments, m = r.money, rc = r.receipts, c = r.calls;
  const out: ReportSection[] = [
    { id: 'bookings', title: 'Appointments in the period', rows: [
      ['Bookings made in the period', n(b.made)],
      ['Appointments in the period', n(b.appointments)],
      ['Completed', n(b.completed)],
      ['Still to come or in progress', n(b.upcoming)],
      ['Cancelled by the patient', n(b.cancelled_patient)],
      ['Cancelled by staff', n(b.cancelled_staff)],
      ['Patient did not join', n(b.no_show_patient)],
      ['Clinician did not join', n(b.no_show_clinician)],
      ['Hold ran out (not paid in time)', n(b.expired)],
      ['Technical failure', n(b.technical_failure)],
      ['Moved to another time', n(b.rescheduled)],
    ] },
    { id: 'payments', title: 'Payment of those appointments', rows: [
      ['Paid', n(p.paid)],
      ['Fee waived', n(p.waived)],
      ['Not paid', n(p.unpaid)],
      ['Part paid', n(p.part_paid)],
      ['Receipt waiting to be checked', n(p.receipt_waiting)],
      ['Refund owed', n(p.refund_due)],
      ['Refunded', n(p.refunded)],
    ] },
    { id: 'money', title: 'Money', rows: [
      ['Received (receipts accepted in the period)', money(m.received)],
      ['  of which to be refunded', money(m.received_for_refund)],
      ['Refunds paid back in the period', money(m.refunds_paid)],
      ['Net', money(m.net)],
      ['Refunds still owed (today)', money(m.refunds_owed_total)],
    ] },
    { id: 'receipts', title: 'Receipts sent in the period', rows: [
      ['Sent', n(rc.sent)],
      ['Accepted', n(rc.accepted)],
      ['Rejected', n(rc.rejected)],
      ['Still waiting', n(rc.waiting)],
      ['Average wait to be checked', minutesText(rc.average_minutes)],
      ['Longest wait', minutesText(rc.slowest_minutes)],
      ['Waited over 2 hours', n(rc.over_2h)],
      ['Waited over 24 hours', n(rc.over_24h)],
      ...(rc.waiting > 0 ? [['Oldest still waiting', minutesText(rc.oldest_waiting_minutes)] as [string, string]] : []),
    ] },
    { id: 'calls', title: 'Calls', rows: [
      ['Calls started', n(c.started)],
      ['Average length', minutesText(c.average_minutes)],
      ['By video', n(c.video)],
      ['Sound only', n(c.audio)],
      ['Moved to a phone call', n(c.phone)],
      ['Emergency panel opened', n(c.emergency_panel)],
      ['In-person review asked for', n(c.in_person_review)],
    ] },
  ];
  if (r.invitations) {
    const i = r.invitations;
    out.push({ id: 'invitations', title: 'Invitations made in the period', rows: [
      ['Sent', n(i.sent)],
      ['Used to book', n(i.used)],
      ['Revoked', n(i.revoked)],
      ['Ran out unused', n(i.ran_out)],
      ['Still open', n(i.open)],
      ['Led to a follow-up booking', n(i.follow_up_bookings)],
      ...(i.from_calls !== undefined ? [['Sent from a call for follow-up', n(i.from_calls)] as [string, string]] : []),
    ] });
  }
  if (r.feedback) {
    const f = r.feedback;
    const avg = f.quality_average === null || f.quality_average === undefined ? null : Number(f.quality_average);
    out.push({ id: 'feedback', title: 'Patient feedback given in the period', rows: [
      ['Answered', n(f.answered)],
      ['Said no thanks', n(f.skipped)],
      ['Video and sound, average (1 to 5)', avg === null || Number.isNaN(avg) ? '-' : avg.toFixed(1)],
      ['Video and sound poor or very poor', n(f.quality_low)],
      ['Problem dealt with: yes / partly / no', `${n(f.dealt_yes)} / ${n(f.dealt_partly)} / ${n(f.dealt_no)}`],
      ['Would use video again: yes / maybe / no', `${n(f.again_yes)} / ${n(f.again_maybe)} / ${n(f.again_no)}`],
    ] });
  }
  return out;
}

/** "Week of 2 Nov" for the week starting that Monday. */
const weekLabel = (ymd: string) => `Week of ${dayLabel(ymd, false)}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthLabel = (ymd: string) => `${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`;

/** The tables, in print order. */
export function reportTables(r: TeleReport): ReportTable[] {
  const m = r.money;
  return [
    { id: 'by-clinician', title: 'Takings by clinician', head: ['Clinician', 'Received', 'Refunded', 'Net'],
      rows: m.by_clinician.map(x => [x.clinician_name, money(x.received), money(x.refunds_paid), money(x.net)]),
      empty: 'No money received or paid back in this period.' },
    { id: 'by-week', title: 'Takings by week', head: ['Week', 'Received', 'Refunded'],
      rows: m.by_week.map(w => [weekLabel(w.week_start), money(w.received), money(w.refunds_paid)]),
      empty: 'No money received or paid back in this period.' },
    { id: 'by-month', title: 'Takings by month', head: ['Month', 'Received', 'Refunded'],
      rows: m.by_month.map(x => [monthLabel(x.month), money(x.received), money(x.refunds_paid)]),
      empty: 'No money received or paid back in this period.' },
    { id: 'owed', title: 'Refunds still owed', head: ['Booking', 'Clinician', 'Appointment', 'Amount'],
      rows: m.refunds_owed.map(o => [o.reference, o.clinician_name, lagosDate(o.starts_at), money(o.amount)]),
      empty: 'No refunds owed.' },
    ...(r.feedback ? [{ id: 'comments', title: 'Patient comments (newest first, at most 200)', head: ['Date', 'Clinician', 'Comment'],
      rows: r.feedback.comments.map(x => [dayLabel(x.day), x.clinician_name, x.comment]),
      empty: 'No comments in this period.' }] : []),
  ];
}

/** teleconsult-report-2026-11-01-to-2026-11-30.pdf */
export function reportFileName(r: Pick<TeleReport, 'from' | 'to'>): string {
  return `teleconsult-report-${r.from}-to-${r.to}.pdf`;
}

export function isTeleReport(v: unknown): v is TeleReport {
  const r = v as TeleReport | null;
  return !!r && r.ok === true && typeof r.from === 'string' && typeof r.to === 'string'
    && !!r.bookings && !!r.payments && !!r.money && Array.isArray(r.money.by_clinician) && !!r.receipts && !!r.calls;
}
