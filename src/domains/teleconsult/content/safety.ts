/**
 * The safety check shown BEFORE any slot is offered.
 *
 * DRAFT: for clinical review. Every patient-facing word here must be
 * approved by the owner before teleconsultation booking is opened.
 * No EMR imports: the patient's pages use this file.
 */

export const SAFETY_CONTENT_STATUS = 'DRAFT: for clinical review' as const;

export const SAFETY_TITLE = 'Is this an emergency?';

export const SAFETY_INTRO =
  'A video consultation is not for emergencies. If any of these is happening now, do not book — call {emergency} or go to the nearest emergency department.';

export const EMERGENCY_SIGNS: readonly string[] = [
  'Chest pain or pressure, or pain spreading to the arm, neck or jaw',
  'Difficulty breathing, or lips or face turning blue',
  'Fainting, a fit (seizure), or being hard to wake up',
  'Sudden weakness or numbness of the face, arm or leg, or sudden difficulty speaking',
  'Heavy bleeding that does not stop with pressure',
  'A severe injury, a burn larger than the palm of the hand, or a burn to the face or private parts',
  'A wound or limb that is rapidly becoming more swollen, dark, cold or very painful',
  'High fever with confusion, a stiff neck or a new rash that does not fade when pressed',
  'Thoughts of harming yourself or someone else',
  'In pregnancy: bleeding, severe abdominal pain, fits, or the baby moving much less',
  'A child who is floppy, will not feed, or is breathing fast or with difficulty',
];

export const SAFETY_NONE_APPLY = 'None of these is happening now';
export const SAFETY_SOME_APPLY = 'One or more of these is happening now';

export const SAFETY_STOP_TITLE = 'Please get emergency help now';
export const SAFETY_STOP_TEXT =
  'Call {emergency} or go to the nearest hospital emergency department straight away. Do not wait for a video consultation.';

export function withEmergency(text: string, emergency: string): string {
  return text.split('{emergency}').join(emergency || '112');
}
