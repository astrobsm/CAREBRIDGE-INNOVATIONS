/**
 * When a weekly report is due, and the period it covers. Pure.
 *
 * Due for an active enrolment when the last SENT report is 7 or more days
 * old, or none has been sent and care has run 7 days. The next period runs
 * from the day after the last report's end (or the start of care) to today,
 * at most 7 days back.
 */

import { addDays, carePeriod, daysBetween, lagosDate } from '../visits/schedule';
import type { HomeCareEnrolment } from '../types';
import type { HomeCareReport } from './reportTypes';

export const REPORT_INTERVAL_DAYS = 7;

export function lastSent(reports: HomeCareReport[], enrolmentId: string): HomeCareReport | undefined {
  return reports.filter(r => r.enrolmentId === enrolmentId && r.status === 'sent' && r.sentAt)
    .sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : a.periodEnd > b.periodEnd ? -1 : 0))[0];
}

export function reportDue(e: HomeCareEnrolment, reports: HomeCareReport[], now: Date): { due: boolean; daysSince: number | null } {
  if (e.status !== 'active') return { due: false, daysSince: null };
  const today = lagosDate(now);
  const last = lastSent(reports, e.id);
  if (last?.sentAt) {
    const d = daysBetween(lagosDate(last.sentAt), today);
    return { due: d >= REPORT_INTERVAL_DAYS, daysSince: d };
  }
  const p = carePeriod(e);
  if (!p) return { due: false, daysSince: null };
  const ran = daysBetween(p.start, today);
  return { due: ran >= REPORT_INTERVAL_DAYS - 1, daysSince: null };
}

export function nextPeriod(e: HomeCareEnrolment, reports: HomeCareReport[], now: Date): { start: string; end: string } {
  const today = lagosDate(now);
  const last = lastSent(reports, e.id);
  const careStart = carePeriod(e)?.start ?? today;
  let start = last ? addDays(last.periodEnd, 1) : careStart;
  const floor = addDays(today, -(REPORT_INTERVAL_DAYS - 1));
  if (start < floor) start = floor;
  if (start < careStart) start = careStart;
  if (start > today) start = today;
  return { start, end: today };
}
