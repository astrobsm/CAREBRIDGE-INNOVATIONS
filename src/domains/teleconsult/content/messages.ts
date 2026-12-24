/**
 * WhatsApp messages STAFF send by hand (wa.me links: the app never sends
 * anything by itself). They carry the link, never the PIN.
 *
 * DRAFT: wording for the owner's review.
 */

import { CLINIC_ZONE_LABEL, lagosDate, lagosTime, nairaAmount } from '../timezone';

export interface MessageFacts {
  patientName: string;
  reference: string;
  clinicianName: string;
  startsAt: string;
  amount?: number;
  link?: string;
}

const firstName = (name: string) => (name || '').trim().split(/\s+/)[0] || 'there';
const when = (at: string) => `${lagosDate(at)} at ${lagosTime(at)} (${CLINIC_ZONE_LABEL})`;

export function heldMessage(f: MessageFacts): string {
  return [
    `Hello ${firstName(f.patientName)}, this is about your video consultation request ${f.reference} with ${f.clinicianName} on ${when(f.startsAt)}.`,
    f.amount ? `The fee is ${nairaAmount(f.amount)}. Your appointment is confirmed only when we have seen the money in our account.` : '',
    f.link ? `Your private page (pay, follow the booking, join the call): ${f.link}` : '',
    'Open it with the 4-digit PIN you chose when booking. We will never ask you for the PIN.',
  ].filter(Boolean).join('\n\n');
}

export function confirmedMessage(f: MessageFacts, waived = false): string {
  return [
    `Hello ${firstName(f.patientName)}, ${waived ? 'there is no fee to pay for this one.' : 'we have received your payment.'} Your video consultation ${f.reference} with ${f.clinicianName} on ${when(f.startsAt)} is confirmed.`,
    f.link ? `Your private page (receipt, and the call on the day): ${f.link}` : 'Your receipt is on your private booking page.',
    'Please be somewhere quiet with a good connection a few minutes before the time.',
  ].filter(Boolean).join('\n\n');
}

/** After staff move a booking: the old and the new time. */
export function rescheduledMessage(f: MessageFacts, fromIso: string): string {
  return [
    `Hello ${firstName(f.patientName)}, your video consultation ${f.reference} with ${f.clinicianName} has moved from ${when(fromIso)} to ${when(f.startsAt)}.`,
    'Anything you have paid stays with the booking. Your private page shows the new time.',
    'If the new time does not suit you, reply to this message or call the clinic.',
  ].join('\n\n');
}

/** After staff issue a new link. The PIN is NEVER in the message: staff say it on a phone call. */
export function newLinkMessage(f: MessageFacts & { link: string }): string {
  return [
    `Hello ${firstName(f.patientName)}, here is a new private link for your video consultation ${f.reference} with ${f.clinicianName} on ${when(f.startsAt)}:`,
    f.link,
    'The old link no longer works. We will tell you your new 4-digit PIN on a phone call. We will never ask you for the PIN, and never write it here.',
  ].join('\n\n');
}

export function cancelledMessage(f: MessageFacts, reason: string): string {
  return [
    `Hello ${firstName(f.patientName)}, your video consultation ${f.reference} on ${when(f.startsAt)} has been cancelled.`,
    reason ? `Reason: ${reason}` : '',
    'If you had already paid, we will contact you about a refund or a new appointment, whichever you prefer.',
  ].filter(Boolean).join('\n\n');
}

/** A pilot invitation (20270115100000). The link works once, for this phone number, for 14 days. */
export function inviteMessage(f: { patientName?: string | null; clinicianName?: string | null; link: string; days: number }): string {
  return [
    `Hello ${firstName(f.patientName || '')}, ${f.clinicianName ? `${f.clinicianName} has` : 'the clinic has'} invited you to book a video consultation.`,
    `Book here: ${f.link}`,
    `Use this phone number when you book. The link works once, for ${f.days} days. You will choose your own 4-digit PIN; we will never ask you for it.`,
  ].join('\n\n');
}

/**
 * A follow-up invitation from the call (20270118200000). DRAFT wording, for the
 * owner to approve. The suggested date is only a suggestion.
 */
export function followUpInviteMessage(f: { patientName?: string | null; clinicianName?: string | null; link: string; aroundText: string; untilText: string }): string {
  return [
    `Hello ${firstName(f.patientName || '')}, ${f.clinicianName ? `${f.clinicianName} would` : 'the doctor would'} like to see you again by video for a follow-up, around ${f.aroundText}.`,
    `Book a time that suits you here: ${f.link}`,
    `Use this phone number when you book. The link works once, until ${f.untilText}. You will choose your own 4-digit PIN; we will never ask you for it.`,
  ].join('\n\n');
}

/** A wa.me link for a Nigerian number (0803..., +234...). */
export function waLink(phone: string, text: string): string | null {
  const digits = (phone || '').replace(/\D/g, '');
  let intl: string | null = null;
  if (/^0[789][01]\d{8}$/.test(digits)) intl = `234${digits.slice(1)}`;
  else if (/^234[789][01]\d{8}$/.test(digits)) intl = digits;
  else if (/^[789][01]\d{8}$/.test(digits)) intl = `234${digits}`;
  return intl ? `https://wa.me/${intl}?text=${encodeURIComponent(text)}` : null;
}
