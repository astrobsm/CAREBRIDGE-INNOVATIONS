/**
 * The teleconsultation consent the patient (or parent/guardian) accepts when
 * booking. The server records the version, the time and the sha256 of the
 * exact text below.
 *
 * DRAFT: for clinical and legal review. Not to be used with the public until
 * the owner (and the practice's lawyer) have approved it. Changing a word
 * changes the hash; bump CONSENT_VERSION when the text changes.
 * No EMR imports: the patient's pages use this file.
 */

export const CONSENT_STATUS = 'DRAFT: for clinical and legal review' as const;
export const CONSENT_VERSION = 'tc-consent-2026-12-22-draft1';

export const CONSENT_TITLE = 'Consent to a video consultation';

export const CONSENT_SECTIONS: readonly { title: string; text: string }[] = [
  {
    title: 'What this is',
    text: 'A consultation with a doctor by video call (or by phone if the video fails), instead of a visit in person. The doctor will ask about your problem, look at what can be shown on camera, and give advice, a plan and, where safe, a prescription.',
  },
  {
    title: 'Its limits',
    text: 'The doctor cannot examine you physically, take blood or do tests during the call. Some problems cannot be judged safely by video. If the doctor decides you need to be seen in person, they will tell you and help you book it; the video consultation may then end early.',
  },
  {
    title: 'Not for emergencies',
    text: 'Do not use a video consultation for an emergency. If your condition gets worse before or during the call, call 112 or go to the nearest emergency department. At the start of the call you will be asked where you are now and for a number to call you back, so help can be sent if needed.',
  },
  {
    title: 'If the technology fails',
    text: 'Calls can drop or be poor on mobile data. If the video cannot be restored, the doctor may continue by phone. If the consultation cannot be completed because of a problem on our side, you can choose a free new appointment or a full refund.',
  },
  {
    title: 'Fees and refunds',
    text: 'The fee is shown before you book and must be paid by bank transfer before the appointment is confirmed. You can cancel or move the appointment free of charge up to 12 hours before it starts (one move per booking). If the doctor does not join, or the clinic cancels, you can choose a full refund or a free new appointment.',
  },
  {
    title: 'Privacy',
    text: 'Join from a private place where you cannot be overheard, if you can. The call is not recorded by the clinic, and you must not record it without the doctor\'s agreement. Your details and the doctor\'s notes are kept in your medical record at the clinic and protected under the Nigeria Data Protection Act 2023. The video service that carries the call may process it on servers outside Nigeria; it does not keep the video.',
  },
  {
    title: 'Who may be present',
    text: 'Tell the doctor at the start who else is with you. A child under 18 must have a parent or guardian present for the whole call.',
  },
  {
    title: 'Your right to stop',
    text: 'You can stop the consultation, or withdraw this consent, at any time. The fee rules above then apply.',
  },
];

export const CONSENT_ACCEPT =
  'I have read this, I understand the limits of a video consultation, and I agree to have one. If I am booking for a child or for someone who cannot decide, I am their parent or guardian.';

/** The exact text whose hash is recorded (stable order and separators). */
export function consentText(): string {
  return [CONSENT_VERSION, CONSENT_TITLE, ...CONSENT_SECTIONS.map(s => `${s.title}\n${s.text}`), CONSENT_ACCEPT].join('\n\n');
}

/** sha256 of consentText(), as 64 hex characters. */
export async function consentHash(subtle: SubtleCrypto | undefined = globalThis.crypto?.subtle): Promise<string> {
  if (!subtle) throw new Error('This browser cannot record the consent. Update it, or use Chrome or Safari.');
  const bytes = new TextEncoder().encode(consentText());
  const digest = await subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
