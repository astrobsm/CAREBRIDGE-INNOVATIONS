/**
 * Photos the patient sends before the video visit (20270128100000).
 *
 * The patient, or family, sends photos of the wound or the problem from the
 * private visit page (link + PIN). The server keeps them with the booking and
 * puts them in the patient's record, marked "to analyse", as soon as the
 * booking is linked to a patient record (or straight away if it already is).
 *
 * All the wording here is a DRAFT for the owner to confirm. It never names a
 * service or a supplier. The consent version is saved with every photo; a
 * changed sentence needs a new version label.
 */
import type { BookingStatus, CallStatus, PaymentStatus } from '../types';

/** Saved with each photo. Change it whenever PHOTO_CONSENT_TEXT changes. */
export const PATIENT_PHOTO_CONSENT_VERSION = 'tc-photo-consent-2026-12-25-draft1';

/** At most this many photos per booking (the server refuses more). */
export const PATIENT_PHOTO_MAX = 10;
/** The server's hard ceiling for one photo, in bytes (photos are shrunk to about 200 KB first). */
export const PATIENT_PHOTO_HARD_MAX_BYTES = 250_000;
/** The server's ceiling for one thumbnail, in bytes. */
export const PATIENT_THUMB_MAX_BYTES = 60_000;
/** Longest edge the server accepts, in pixels (the photo-series size). */
export const PATIENT_PHOTO_MAX_EDGE = 1280;
/** "Where on the body", at most this many characters. */
export const BODY_SITE_MAX = 120;

export type PatientPhotoKind = 'wound' | 'clinical';

export const PHOTO_CARD_TITLE = 'Send photos to your doctor';
export const PHOTO_CARD_INTRO = 'If your visit is about a wound, a rash, a swelling or anything else the doctor should see, you can send clear photos before the call. The doctor will look at them before or during your consultation.';
export const PHOTO_TIPS = [
  'Use good daylight or a bright room. Do not use a filter.',
  'Take one photo close up and one from further away, so the doctor can see where it is.',
  'If you can, put a coin or a ruler beside it to show the size.',
  'Do not include your face or anyone else unless the doctor asked for it.',
] as const;
export const KIND_QUESTION = 'What do the photos show?';
export const KIND_OPTIONS: readonly { value: PatientPhotoKind; label: string }[] = [
  { value: 'wound', label: 'A wound or ulcer' },
  { value: 'clinical', label: 'Skin, a swelling or something else' },
];
export const BODY_SITE_LABEL = 'Where on the body is it? (optional)';
export const BODY_SITE_HINT = 'For example: left leg, above the ankle.';
export const PICK_LABEL = 'Choose or take photos';
export const PHOTO_CONSENT_TEXT = 'I agree to send these photos to the clinic. They will be kept in my medical record, seen only by the clinic\'s staff caring for me, and used for my care.';
export const SEND_LABEL = 'Send the photos';
export const SENT_TEXT = 'Sent. Your doctor will see them.';
export const NOT_EMERGENCY_TEXT = 'Photos are not checked straight away. If the wound is bleeding heavily, very painful, or you feel very unwell, call {emergency} or go to the nearest emergency department.';

/** How many sent, in words. */
export function sentCountText(count: number, max = PATIENT_PHOTO_MAX): string {
  if (count <= 0) return `You can send up to ${max} photos.`;
  const left = Math.max(0, max - count);
  return `${count} ${count === 1 ? 'photo' : 'photos'} sent. ${left ? `You can send ${left} more.` : 'You cannot send any more for this visit.'}`;
}

/**
 * Should the page offer the photos at all? Only for a confirmed, paid (or
 * free) booking whose call has not ended: never while a hold waits for
 * payment, and never on a finished, cancelled, moved, missed or ended one.
 * The server decides again (app_teleconsult_photos_open), with the time.
 */
export function showsPatientPhotos(b: { booking_status: BookingStatus; payment_status: PaymentStatus; call_status: CallStatus }): boolean {
  return b.booking_status === 'confirmed'
    && (b.payment_status === 'confirmed' || b.payment_status === 'waived')
    && b.call_status !== 'ended';
}

/** What is wrong before sending, or null. */
export function photoSendProblem(a: { count: number; already: number; kind: PatientPhotoKind | null; consent: boolean; bodySite: string }): string | null {
  if (a.count <= 0) return 'Choose at least one photo.';
  if (a.already + a.count > PATIENT_PHOTO_MAX) {
    const left = Math.max(0, PATIENT_PHOTO_MAX - a.already);
    return left ? `You can send ${left} more ${left === 1 ? 'photo' : 'photos'} for this visit. Remove some first.` : 'You cannot send any more photos for this visit.';
  }
  if (!a.kind) return 'Say what the photos show.';
  if (a.bodySite.trim().length > BODY_SITE_MAX) return `Keep "where on the body" to ${BODY_SITE_MAX} characters.`;
  if (!a.consent) return 'Tick the box to agree before sending.';
  return null;
}

/** A refusal from the server, in words. */
export function photoErrorText(error: string, detail?: string): string {
  switch (error) {
    case 'closed': return 'Photos can no longer be sent for this visit. If the doctor needs more, they will tell you.';
    case 'too_many': return `You have already sent ${PATIENT_PHOTO_MAX} photos for this visit.`;
    case 'rate_limited': return 'Too many tries from this connection. Wait an hour, then try again.';
    case 'bad_payload': return detail === 'too_big'
      ? 'One photo is too large to send. Take it again a little further away, then send it.'
      : 'One photo could not be sent. Choose it again and retry.';
    case 'wrong_pin': return 'The PIN is not right. Open the page again with your PIN.';
    case 'locked': return 'This page is locked for 15 minutes after wrong PINs. Try again later.';
    case 'pin_required':
    case 'invalid': return 'This link cannot be used. Open the page again from the link the clinic sent.';
    default: return 'The photos could not be sent. Check the connection and try again.';
  }
}
