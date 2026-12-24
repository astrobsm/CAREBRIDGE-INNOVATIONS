/**
 * The teleconsultation consent the patient (or parent/guardian) accepts when
 * booking. The server records the version, the time and the sha256 of the
 * exact text below.
 *
 * DRAFT: for clinical and legal review. Not to be used with the public until
 * the owner (and the practice's lawyer) have approved it. Changing a word
 * changes the hash; bump CONSENT_VERSION when the text changes.
 * The 12 hours and 2 changes below are the settings' defaults
 * (free_change_hours, max_reschedules); a test fails if they drift.
 * No EMR imports: the patient's pages use this file.
 */

export const CONSENT_STATUS = 'DRAFT: for clinical and legal review' as const;
export const CONSENT_VERSION = 'tc-consent-2026-12-24-draft2';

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
    text: 'The fee is shown before you book and must be paid by bank transfer before the appointment is confirmed. On your private booking page you can change the time (with the same doctor) or cancel, free of charge, up to 12 hours before the appointment starts. You can change the time up to 2 times. Your page shows the exact limits for your booking. If the doctor does not join, or the clinic cancels, you can choose a full refund or a free new appointment.',
  },
  {
    title: 'Sound recording for your notes',
    text: 'The video is never recorded. Before the call you will be asked whether the sound of the call may be recorded to help the doctor write accurate notes. You do not have to agree, and your consultation is the same if you say no. You can stop it at any time during the call. If you agree, the sound is turned into text and the sound is then deleted. The doctor checks and corrects the notes before signing them. The text is deleted 30 days after the doctor signs the note; the signed note stays in your medical record. If you agree, you may also turn on captions, which show the words on your screen during the call and are not saved.',
  },
  {
    title: 'Privacy',
    text: 'Join from a private place where you cannot be overheard, if you can. Apart from the sound recording described above, which happens only if you agree, the clinic does not record the call. You must not record it without the doctor\'s agreement. Your details and the doctor\'s notes are kept in your medical record at the clinic and protected under the Nigeria Data Protection Act 2023. The services that carry the video and turn the sound into text may process it on servers outside Nigeria. The video service does not keep the video, and the text service is not allowed to use your sound to improve its own systems.',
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
