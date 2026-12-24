/**
 * "The doctor is running late" (20270123100000): the wording, for staff and
 * for the patient's page. DRAFT: for the owner's review. Never names a
 * company or AI. No EMR imports: the patient's pages use this file.
 */

export const LATE_CONTENT_STATUS = 'DRAFT: for the owner\'s review' as const;

/** The choices staff have: minutes late (0 is "ready now"). */
export const LATE_CHOICES = [10, 20, 30] as const;
export type LateMinutes = 0 | (typeof LATE_CHOICES)[number];

export interface LateNotice {
  minutes: LateMinutes;
  set_at: string;
  set_by_name?: string | null;
  clinician_name?: string;
}

/** What the patient reads. `clock` turns an ISO time into "10:45 (Nigeria time, WAT)". */
export function patientLateText(late: LateNotice, doctor: string, clock: (iso: string) => string, where: 'page' | 'waiting'): string {
  if (late.minutes === 0) {
    return where === 'waiting'
      ? `${doctor} is ready now and will let you in shortly. Please keep this page open.`
      : `${doctor} is ready now. Open the video consultation when the Join button shows.`;
  }
  return `${doctor} is running about ${late.minutes} minutes late. Please keep this page open: you will be let in as soon as they are ready. Updated at ${clock(late.set_at)}.`;
}

/** The staff label on the button and on the clinic board. */
export function staffLateLabel(minutes: LateMinutes): string {
  return minutes === 0 ? 'Ready now' : `Running ${minutes} min late`;
}

/** The server's refusals in words. */
export function lateRefusal(error: string): string {
  switch (error) {
    case 'not_confirmed': return 'Only a confirmed booking can be marked as running late.';
    case 'started': return 'The call has started, so the patient no longer sees this notice.';
    case 'minutes': return 'Choose 10, 20 or 30 minutes, or Ready now.';
    default: return 'The notice could not be saved. Try again.';
  }
}
