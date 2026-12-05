/**
 * WhatsApp messages for home-care links. They carry the link only — never
 * the PIN, which goes by another route — and the patient's initials rather
 * than their name (the name is behind the PIN). Pure, no imports.
 */

export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).map(w => `${w[0].toUpperCase()}.`).join('');

const wa = (text: string, phoneDigits?: string | null) => `https://wa.me/${phoneDigits || ''}?text=${encodeURIComponent(text)}`;

const until = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function memberInviteText(link: string, o: { memberName?: string; roleLabel: string; patientInitials: string; practiceName: string; coordinatorName?: string; expiresAt: Date }): string {
  const hello = o.memberName?.trim() ? `Dear ${o.memberName.trim()},` : 'Hello,';
  return [
    hello,
    '',
    `${o.practiceName} would like you to join the home-care team for patient ${o.patientInitials} as ${o.roleLabel}.`,
    '',
    'The secure link below shows the patient\'s details, your duties and visit schedule, the escalation plan and the standards we work to. Please read it, then accept or decline the assignment and enter your fee per visit.',
    '',
    link,
    '',
    `I will send you the 4-digit PIN separately. The link works until ${until(o.expiresAt)}. Please do not forward it.`,
    ...(o.coordinatorName ? ['', `${o.coordinatorName}, home-care coordinator`] : []),
  ].join('\n');
}

export function patientPlanText(link: string, o: { recipientName?: string; practiceName: string; coordinatorName?: string; expiresAt: Date }): string {
  const hello = o.recipientName?.trim() ? `Dear ${o.recipientName.trim()},` : 'Hello,';
  return [
    hello,
    '',
    `Thank you for choosing ${o.practiceName} for home care. The secure link below has the proposed home-care plan, the care team, the visit schedule, the fees and the payment details, and the service agreement and consent.`,
    '',
    'Please read it carefully (with your family if you wish) and ask us any questions. When you are happy, sign the agreement on the same page.',
    '',
    link,
    '',
    `I will send you the 4-digit PIN separately. The link works until ${until(o.expiresAt)}. Care starts once the agreement is signed and the first payment is received.`,
    ...(o.coordinatorName ? ['', `${o.coordinatorName}, home-care coordinator`] : []),
  ].join('\n');
}

export function pinText(pin: string, forWhat: string): string {
  return `Your PIN for the ${forWhat} link is ${pin}. Keep it private.`;
}

export const whatsAppUrl = wa;
