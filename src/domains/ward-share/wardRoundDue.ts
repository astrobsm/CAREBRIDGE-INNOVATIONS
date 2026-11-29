/**
 * The daily ward round on the Today task list. Pure.
 *
 *   wardRoundDueTasks   one "Ward round due" per currently admitted patient
 *                       not yet reviewed today; OVERDUE from 2 pm (Lagos).
 *                       Reviewed today = the owner's own ward-round save
 *                       (a progress entry with a roundId) or a shared review
 *                       submitted today that is pending or approved. A
 *                       rejected one does not count.
 *   sharedReviewTasks   one "Shared ward round from <name> (<role>) — review
 *                       and approve" per pending submission.
 *
 * "Today" is the Lagos day (lagosTime.ts), the same day the shared link is
 * valid for.
 */

import type { TodayTask } from '../dashboard/todayAgenda';
import { isAfterWardRoundCutoff, lagosClock, lagosDayKey } from './lagosTime';
import { REVIEWER_ROLE_LABEL, type ReviewerRole } from './types';

export interface DueAdmission {
  id: string;
  patientId: string;
  status: string;
  wardName?: string;
  bedNumber?: string;
  hospitalId?: string;
}

export interface RoundEntryLike {
  patientId: string;
  roundId?: string;
  at: string;
}

export interface SubmissionLike {
  id: string;
  patient_id: string;
  status: 'pending' | 'approved' | 'rejected' | string;
  submitted_at: string;
  reviewer_name: string;
  reviewer_role: string;
}

export const wardRoundHref = (patientId: string, submissionId?: string) =>
  `/patients/${encodeURIComponent(patientId)}?tab=ward_round${submissionId ? `&wardShare=${encodeURIComponent(submissionId)}` : ''}`;

/** Patients reviewed on the Lagos day of `now`: own saves, and pending / approved shared reviews. */
export function reviewedToday(now: Date, entries: RoundEntryLike[], submissions: SubmissionLike[]): Set<string> {
  const day = lagosDayKey(now);
  const seen = new Set<string>();
  for (const e of entries) if (e.roundId && lagosDayKey(e.at) === day) seen.add(e.patientId);
  for (const s of submissions) if ((s.status === 'pending' || s.status === 'approved') && lagosDayKey(s.submitted_at) === day) seen.add(s.patient_id);
  return seen;
}

export interface DueInput {
  now: Date;
  /** The Today page's day key (the due day of the task). */
  today: string;
  admissions: DueAdmission[];
  entries: RoundEntryLike[];
  submissions: SubmissionLike[];
}

export function wardRoundDueTasks(input: DueInput): TodayTask[] {
  const seen = reviewedToday(input.now, input.entries, input.submissions);
  const overdue = isAfterWardRoundCutoff(input.now);
  const out: TodayTask[] = [];
  const done = new Set<string>();
  for (const a of input.admissions) {
    if (a.status !== 'active' || !a.patientId || done.has(a.patientId)) continue;
    done.add(a.patientId);
    if (seen.has(a.patientId)) continue;
    const where = [a.wardName, a.bedNumber && `Bed ${a.bedNumber}`].filter(Boolean).join(' · ');
    out.push({
      key: `ward-round:${a.patientId}`,
      source: 'ward_round_due',
      title: overdue ? 'Ward round overdue' : 'Ward round due',
      patientId: a.patientId,
      why: [where, overdue ? 'not reviewed by 2 pm' : 'daily review — start it, or share a link with whoever is covering'].filter(Boolean).join(' · '),
      dueDay: input.today,
      href: wardRoundHref(a.patientId),
      overdue,
      wardRound: { admissionId: a.id, hospitalId: a.hospitalId },
    });
  }
  return out;
}

export function sharedReviewTasks(submissions: SubmissionLike[]): TodayTask[] {
  return submissions.filter(s => s.status === 'pending').map(s => {
    const role = REVIEWER_ROLE_LABEL[s.reviewer_role as ReviewerRole] ?? 'Clinician';
    const day = lagosDayKey(s.submitted_at);
    return {
      key: `ward-share:${s.id}`,
      source: 'ward_round_shared' as const,
      title: `Shared ward round from ${s.reviewer_name} (${role.toLowerCase()}) — review and approve`,
      patientId: s.patient_id,
      why: `Submitted ${lagosClock(s.submitted_at)} · nothing is actioned until you approve`,
      dueDay: day,
      href: wardRoundHref(s.patient_id, s.id),
    };
  });
}
