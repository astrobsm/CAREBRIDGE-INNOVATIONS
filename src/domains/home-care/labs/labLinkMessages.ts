/** The WhatsApp message that carries a lab link (the PIN goes separately). Pure. */

import { initialsOf } from '../whatsapp';

export function labLinkText(link: string, o: { labName: string; patientName: string; practiceName: string; coordinatorName?: string; expiresAt: Date }): string {
  const first = o.labName.trim().split(/\s+/)[0];
  return [
    first ? `Dear ${first},` : 'Hello,',
    '',
    `Here is your lab link for the home-care patient ${initialsOf(o.patientName)}.`,
    'It shows the samples due. Tap "Sample collected" when you take each sample (it records the time and where you are), then enter each result on the same link: the results go straight to the practice.',
    'With no signal, your entries are kept on your phone and sent later.',
    '',
    link,
    '',
    `I will send the 4-digit PIN separately. The link works until ${o.expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. It is for you only; please do not forward it.`,
    ...(o.coordinatorName ? ['', `${o.coordinatorName}, home-care coordinator`] : []),
    o.practiceName,
  ].join('\n');
}
