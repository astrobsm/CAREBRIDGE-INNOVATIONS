/** The WhatsApp message that carries the family link (the PIN goes separately). */
import { initialsOf } from '../whatsapp';

const firstName = (n?: string) => (n ?? '').trim().split(/\s+/)[0] ?? '';

export function familyLinkText(link: string, o: { familyName?: string; patientName: string; practiceName: string; coordinatorName?: string; expiresAt: Date }): string {
  return [
    firstName(o.familyName) ? `Dear ${firstName(o.familyName)},` : 'Hello,',
    '',
    `Here is the link for the care you give ${initialsOf(o.patientName)} at home (turning, feeding, diaper care and the other tasks in the care plan).`,
    'Each time you do a task, open the link and tap "Done". It records the time; for turning, choose the side and say how the skin looks; for feeding, write how much was eaten or the ml given.',
    'The page shows when each task is next due and how to do it. With no signal, your entries are kept on your phone and sent later.',
    '',
    link,
    '',
    `I will send the 4-digit PIN separately. The link works until ${o.expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. This link and PIN are for you only: other family members get their own. Please do not forward it.`,
    ...(o.coordinatorName ? ['', `${o.coordinatorName}, home-care coordinator`] : []),
    o.practiceName,
  ].join('\n');
}
