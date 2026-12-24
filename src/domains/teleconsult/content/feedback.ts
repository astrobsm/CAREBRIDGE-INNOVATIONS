/**
 * Feedback after the call: the three questions on the patient's private page
 * (20270122100000_teleconsult_feedback.sql).
 *
 * DRAFT: for the owner's review, like every patient-facing word in
 * teleconsultation. The rules come from the server:
 *   - asked once per booking, after the doctor signs the note, for 30 days;
 *   - never for a practice booking;
 *   - a skip is kept too, so the question is not asked again;
 *   - the comment is at most 500 characters;
 *   - the answers are deleted 1 year after they are given (DRAFT period).
 * No EMR imports: the patient's pages use this file. Never name the video or
 * transcription companies here.
 */

export const FEEDBACK_CONTENT_STATUS = 'DRAFT: for the owner\'s review' as const;

export const FEEDBACK_COMMENT_MAX = 500;
export const FEEDBACK_KEEP_TEXT = '1 year';

export const FEEDBACK_TITLE = 'How was your video consultation?';
export const FEEDBACK_INTRO =
  'Three short questions to help the clinic improve video consultations. The clinic sees your answers without your name or phone number, and they do not change your care.';

export const QUALITY_QUESTION = 'How good were the video and sound?';
/** 1 to 5, worst first. */
export const QUALITY_LABELS = ['Very poor', 'Poor', 'Fair', 'Good', 'Very good'] as const;

export type DealtWith = 'yes' | 'partly' | 'no';
export const DEALT_QUESTION = 'Was your problem dealt with?';
export const DEALT_OPTIONS: readonly { value: DealtWith; label: string }[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'partly', label: 'Partly' },
  { value: 'no', label: 'No' },
];

export type UseAgain = 'yes' | 'maybe' | 'no';
export const AGAIN_QUESTION = 'Would you use a video consultation again?';
export const AGAIN_OPTIONS: readonly { value: UseAgain; label: string }[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'maybe', label: 'Maybe' },
  { value: 'no', label: 'No' },
];

export const COMMENT_LABEL = 'Anything else you would like to tell us? (optional)';
export const COMMENT_HINT =
  'Please do not write medical questions or new symptoms here: nobody reads this to answer them. For anything about your health, call the clinic. In an emergency, call 112.';

export const FEEDBACK_PRIVACY =
  `Your answers are kept for ${FEEDBACK_KEEP_TEXT} and then deleted.`;

export const FEEDBACK_SEND = 'Send';
export const FEEDBACK_SKIP = 'No thanks';
export const FEEDBACK_THANKS = 'Thank you. Your answers have been sent.';
export const FEEDBACK_SKIPPED = 'No problem. We will not ask again for this consultation.';

export interface FeedbackAnswers {
  quality: number | null;
  dealtWith: DealtWith | null;
  useAgain: UseAgain | null;
  comment: string;
}

/** What is missing, in words, or null when the answers can be sent. */
export function feedbackProblem(a: FeedbackAnswers): string | null {
  if (!a.quality || a.quality < 1 || a.quality > 5 || !Number.isInteger(a.quality)) return 'Choose how good the video and sound were.';
  if (!a.dealtWith) return 'Say whether your problem was dealt with.';
  if (!a.useAgain) return 'Say whether you would use a video consultation again.';
  if (a.comment.trim().length > FEEDBACK_COMMENT_MAX) return `Keep the comment to ${FEEDBACK_COMMENT_MAX} characters or fewer.`;
  return null;
}

/** The server's refusals, in words. */
export function feedbackErrorText(error: string, detail?: string): string {
  switch (error) {
    case 'already': return 'Thank you: answers for this consultation have already been sent.';
    case 'not_offered': return 'Feedback can no longer be sent for this consultation.';
    case 'bad_payload':
      return detail === 'comment' ? `Keep the comment to ${FEEDBACK_COMMENT_MAX} characters or fewer.` : 'Some answers need checking. Look at the questions and try again.';
    case 'wrong_pin': case 'pin_required': case 'locked': case 'invalid':
      return 'Your page needs to be opened again with your PIN. Reload the page and try again.';
    default: return 'The answers could not be sent. Try again.';
  }
}
