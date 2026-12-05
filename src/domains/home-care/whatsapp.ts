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

/** The open "apply for home care" link, for a patient or family. */
export function applyInviteText(link: string, o: { practiceName: string; phone?: string }): string {
  return [
    'Hello,',
    '',
    `To ask ${o.practiceName} for care at home, please fill in our short application form here:`,
    '',
    link,
    '',
    'It takes about 10 minutes. We will call you to arrange a needs assessment before anything is agreed. The home care fees cover the visits and services in your plan; medicines and laboratory tests are charged separately, only if needed.',
    '',
    `This form is not for emergencies.${o.phone ? ` For anything urgent call ${o.phone} or go to the nearest hospital.` : ' In an emergency go to the nearest hospital.'}`,
  ].join('\n');
}

/** The open "join our home care team" link, for nurses, physios and carers. */
export function joinInviteText(link: string, o: { practiceName: string }): string {
  return [
    'Hello,',
    '',
    `${o.practiceName} is building its home care team: nurses, physiotherapists, carers, dietitians and other professionals.`,
    '',
    'If you would like to be considered for home visits, please create your profile here:',
    '',
    link,
    '',
    'We will check your registration and contact you. We never ask for bank or ID details on this form.',
  ].join('\n');
}

/** A QR image of the link, from the same free QR service the booking page uses. */
export const qrCodeUrl = (data: string, size = 300) => `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(data)}`;

export const whatsAppUrl = wa;
