/**
 * The patient's help page, /teleconsult/help (no sign-in).
 *
 * DRAFT: for the owner's review, like every patient-facing word in
 * teleconsultation. The facts come from the code, not from guesses:
 *   - PIN: 4 digits; 5 wrong tries lock the page for 15 minutes (VisitApp).
 *   - Join opens 15 minutes before the start (video/joinRules JOIN_OPENS_MIN).
 *   - Changing or cancelling: up to free_change_hours (12 by default) before
 *     the start, at most max_reschedules changes (2 by default); both are set
 *     per hospital, and the private page shows the exact limits.
 *   - Keeping periods: the owner's choices of 23 Dec 2026 (20270113100000).
 * No EMR imports: the patient's pages use this file. Never name the video or
 * transcription companies here.
 */

export const HELP_CONTENT_STATUS = 'DRAFT: for the owner\'s review' as const;

export const HELP_TITLE = 'Help with video consultations';

export const HELP_INTRO =
  'A video consultation is a visit with a doctor by video call on your phone or computer. This page explains what you need, how to book and pay, and what happens on the day.';

export interface HelpSection {
  id: string;
  title: string;
  /** Short paragraphs. */
  text?: readonly string[];
  /** A list, read in order when `numbered`. */
  items?: readonly string[];
  numbered?: boolean;
  /** Shown in a red box (the emergency section). */
  urgent?: boolean;
}

/** {emergency}: the emergency number (112 unless the clinic set another). */
export const HELP_SECTIONS: readonly HelpSection[] = [
  {
    id: 'emergency',
    title: 'This is not an emergency service',
    urgent: true,
    text: [
      'If you or the person you care for is very unwell now (for example chest pain, difficulty breathing, a fit, heavy bleeding or sudden weakness), do not book. Call {emergency} or go to the nearest hospital emergency department.',
      'If you become very unwell before or during the call, stop and get help in person.',
    ],
  },
  {
    id: 'need',
    title: 'What you need',
    items: [
      'A smartphone, tablet or computer with a camera and a microphone.',
      'Mobile data or Wi-Fi with enough credit for a video call. If the connection is poor, the call can continue with sound only.',
      'A quiet, private place with good light, where others cannot overhear.',
      'Your phone charged, and the number you booked with switched on: if the video fails, the doctor phones you on it.',
      'For a child under 18: a parent or guardian must be present for the whole call.',
    ],
  },
  {
    id: 'book',
    title: 'Booking',
    numbered: true,
    items: [
      'Open the booking page. If the clinic sent you an invitation link, use that link and the phone number it was sent to.',
      'Answer the emergency question, then choose the doctor and a time.',
      'Fill in your details, read the consent and agree to it.',
      'Choose a 4-digit PIN. Remember it: you need it to open your private page. The clinic will never ask you for it.',
      'Save your private page link (bookmark it, or copy it somewhere safe). It is how you pay, follow the booking and join the call.',
    ],
  },
  {
    id: 'pay',
    title: 'Paying by bank transfer',
    numbered: true,
    items: [
      'Your time is held for a short while (the page shows how long). Pay the exact amount shown into the account shown.',
      'Write your booking reference (it starts with TC-) in the narration, so the clinic can find your payment.',
      'On your private page, add a picture or screenshot of the transfer receipt and press "Send the proof of payment".',
      'The clinic checks that the money has arrived. Your appointment is confirmed only then, and your page shows a receipt.',
      'If the receipt is not accepted, your page says why. You can send another one.',
    ],
  },
  {
    id: 'pin',
    title: 'Your private page and PIN',
    items: [
      'Open your private page with your 4-digit PIN. After 5 wrong tries it locks for 15 minutes.',
      'Forgot the PIN, or lost the link? Call the clinic. They can give you a new PIN on a phone call, or send you a new link. They will never write your PIN in a message.',
      'Do not share your link or PIN with anyone you do not want to see your booking.',
    ],
  },
  {
    id: 'join',
    title: 'On the day',
    numbered: true,
    items: [
      'From 15 minutes before your time, open your private page and press "Join the video consultation".',
      'Allow the camera and microphone when your phone asks. Check that you can see yourself and that the sound bar moves when you speak.',
      'You wait in the waiting room until the doctor lets you in. You can leave and come back with the same link.',
      'At the start, the doctor checks your name and date of birth, where you are now, a number to call you back, and who is with you. This is so help can be sent if you need it.',
    ],
  },
  {
    id: 'fails',
    title: 'If the video does not work',
    items: [
      'Move closer to the Wi-Fi or to a window, and close other apps. The page keeps trying to reconnect.',
      'If the video cannot be restored, the doctor continues by phone and calls the number you booked with. Your page then says the consultation continues by phone.',
      'If the consultation cannot be completed because of a problem on the clinic\'s side, you can choose a free new appointment or a full refund.',
    ],
  },
  {
    id: 'after',
    title: 'After the consultation',
    items: [
      'Your doctor may send you a written summary: what you talked about, your plan, your medicines and when to get help. Open your private page with your PIN to read it.',
      'Press "Print or save as PDF" on that page to keep a copy.',
      'If the doctor corrects the summary, the new version replaces it on your page.',
      'Your doctor may also put your prescriptions and test requests on the same page. Show them to a pharmacy or laboratory on your phone, or print them. They may call the clinic to confirm them first.',
    ],
  },
  {
    id: 'recording',
    title: 'Recording for the notes, and captions',
    items: [
      'The video is never recorded.',
      'Before the call you are asked whether the sound may be recorded to help the doctor write accurate notes. The sound is turned into text and then deleted; your doctor checks the notes before they are saved. You do not have to agree, and the consultation is the same if you say no. You can stop the recording at any time.',
      'Captions show the words on your screen during the call, for anyone who finds it hard to hear. They work only if you agreed to the recording for the notes, and they are not saved. Press "Captions" in the call to turn them on or off.',
      'Messages typed in the call are for that call only and are not saved.',
    ],
  },
  {
    id: 'change',
    title: 'Changing or cancelling',
    items: [
      'On your private page you can change the time (with the same doctor) or cancel, up to 12 hours before the appointment. You can change the time up to 2 times. Your page shows the exact limits for your booking and how many changes you have left.',
      'After that, call the clinic.',
      'If the clinic has to move your appointment, they will tell you the new time.',
    ],
  },
  {
    id: 'refunds',
    title: 'Refunds',
    items: [
      'If you cancel on your private page in time, a fee you paid is refunded by bank transfer.',
      'If the doctor does not join, or the clinic cancels, you can choose a full refund or a free new appointment.',
      'Refunds are paid back by bank transfer by the clinic staff. Call the clinic if you have not received yours.',
    ],
  },
  {
    id: 'privacy',
    title: 'Your privacy',
    items: [
      'Your details and the doctor\'s notes are kept in your medical record at the clinic, protected under the Nigeria Data Protection Act 2023. Completed consultations are part of your medical record.',
      'The picture of your payment receipt is deleted 90 days after the clinic checks it. The payer\'s name, amount, date and bank reference are kept for the accounts.',
      'The text made from the sound of the call is deleted 30 days after the doctor signs the note. The signed note stays in your record.',
      'Bookings that never became a consultation (for example cancelled or not paid) are deleted after 1 year.',
      'If you answer the three short questions after your consultation, staff see the answers without your name or phone number, and they are deleted 1 year after you send them.',
      'The services that carry the call and turn the sound into text may process it on servers outside Nigeria. They do not keep the video.',
    ],
  },
  {
    id: 'contact',
    title: 'Still need help?',
    text: [
      'Call the clinic on the number in the message they sent you, or reply to that message. For anything urgent, call {emergency}.',
    ],
  },
];

export const HELP_BOOK_LINK = 'Book a video consultation';
export const HELP_LINK_LABEL = 'Help';

export function helpText(text: string, emergency: string = '112'): string {
  return text.split('{emergency}').join(emergency || '112');
}

/** Every word on the page, in order (tests check it for names that must not appear). */
export function allHelpText(): string {
  return [HELP_TITLE, HELP_INTRO, ...HELP_SECTIONS.flatMap(s => [s.title, ...(s.text ?? []), ...(s.items ?? [])]), HELP_BOOK_LINK, HELP_LINK_LABEL].join('\n');
}
