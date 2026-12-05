/**
 * WhatsApp chases (a duty not yet recorded) and commendations (a duty done).
 * Pure. Confidentiality: the patient appears by initials only; no diagnosis;
 * nothing that mentions HIV, whatever the member's sharing (a WhatsApp
 * message can be read over a shoulder or forwarded); never the PIN.
 */

import { mentionsHiv } from '../conditions';
import { initialsOf } from '../whatsapp';
import { dayLabel, visitDay, type DutyRow } from './schedule';

export interface MessageContext {
  practiceName: string;
  coordinatorName?: string;
  coordinatorPhone?: string;
  /** Patient's full name: only the initials are used. */
  patientName: string;
}

const firstName = (n?: string) => (n ?? '').trim().split(/\s+/)[0] || '';
const hello = (n?: string) => (firstName(n) ? `Dear ${firstName(n)},` : 'Hello,');
const sign = (c: MessageContext) => (c.coordinatorName ? [`${c.coordinatorName}, home-care coordinator, ${c.practiceName}`] : [`${c.practiceName} home-care team`]);

export const roleWord = (r: Pick<DutyRow, 'role' | 'roleDetail'>) => (r.roleDetail?.trim() || r.role.replace(/_/g, ' ')).toLowerCase();

/** When a duty was due, in words: "Mon 7 Dec (morning)" or "this week (by Sun 13 Dec)". */
export function dueText(r: Pick<DutyRow, 'date' | 'flexible' | 'timeLabel'>): string {
  if (r.flexible) return `in the week ending ${dayLabel(r.date)}`;
  return `${dayLabel(r.date)}${r.timeLabel ? ` (${r.timeLabel})` : ''}`;
}

/** Service names safe to put in a message (no HIV wording), at most `max`. */
export function safeServices(texts: string[], max = 3): string[] {
  return texts.filter(t => !mentionsHiv(t)).map(t => t.trim()).filter(Boolean).slice(0, max);
}

export function chaseText(r: DutyRow, c: MessageContext): string {
  const who = initialsOf(c.patientName);
  const overdue = r.status === 'overdue';
  return [
    hello(r.memberName),
    '',
    overdue
      ? `This is a reminder from ${c.practiceName}: the ${roleWord(r)} visit for patient ${who} due ${dueText(r)} has not been recorded.`
      : `A gentle reminder from ${c.practiceName}: the ${roleWord(r)} visit for patient ${who} is due ${dueText(r)} and has not been recorded yet.`,
    '',
    'If you have already been, please record it now on your visit link (Arrive → services → Leave) — it works even with weak signal and sends when you are back online.',
    `If you cannot make it, please call me${c.coordinatorPhone ? ` on ${c.coordinatorPhone}` : ''} today so we can arrange cover for the patient.`,
    '',
    'Thank you.',
    ...sign(c),
  ].join('\n');
}

/** One message for everything overdue for one member (across their patients). */
export function bulkChaseText(rows: DutyRow[], c: Omit<MessageContext, 'patientName'>, patientNames: Map<string, string>): string {
  const first = rows[0];
  const lines = rows.map(r => `• Patient ${initialsOf(patientNames.get(r.patientId) ?? 'Patient')} — ${roleWord(r)} visit due ${dueText(r)}`);
  return [
    hello(first?.memberName),
    '',
    `This is a reminder from ${c.practiceName}: these home-care visits have not been recorded:`,
    ...lines,
    '',
    'If you have been, please record each one on your visit link now. If any was missed, please call me' + (c.coordinatorPhone ? ` on ${c.coordinatorPhone}` : '') + ' today so we can arrange cover.',
    '',
    'Thank you.',
    ...sign({ ...c, patientName: '' }),
  ].join('\n');
}

export function commendText(r: DutyRow, c: MessageContext): string {
  const v = r.visit;
  const done = safeServices((v?.services?.items ?? []).filter(i => i.done).map(i => i.text));
  const vitals = v?.vitals && Object.keys(v.vitals).some(k => k !== 'painTool');
  const what = [...done, ...(vitals ? ['recording the vital signs'] : [])];
  const when = v ? dayLabel(visitDay(v)) : dayLabel(r.date);
  return [
    hello(r.memberName),
    '',
    `Thank you for the ${roleWord(r)} visit to patient ${initialsOf(c.patientName)} on ${when}${what.length ? ` — ${what.join('; ')}` : ''}.`,
    v?.urgent ? 'Thank you too for raising the warning sign promptly: that is exactly what keeps patients safe at home.' : 'Your visit was recorded clearly and on time.',
    'Your careful work makes a real difference to the patient and the family.',
    '',
    ...sign(c),
  ].join('\n');
}

/** The message carrying a member's visit link (the PIN goes separately). */
export function visitLinkText(link: string, o: { memberName?: string; roleLabel: string; patientName: string; practiceName: string; coordinatorName?: string; expiresAt: Date }): string {
  return [
    hello(o.memberName),
    '',
    `Here is your visit link for patient ${initialsOf(o.patientName)} (${o.roleLabel.toLowerCase()}). Use it at EVERY visit, at the patient's home:`,
    '1. Tap "I have arrived" (it records the time and your location).',
    '2. Tick the services you gave, enter the vital signs, answer the red-flag questions, and ask the patient or family to confirm.',
    '3. Tap "I am leaving", then "Send the visit". With no signal it is kept on your phone — send it when you are back online.',
    '',
    link,
    '',
    `I will send the 4-digit PIN separately. The link works until ${o.expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Please do not forward it.`,
    ...(o.coordinatorName ? ['', `${o.coordinatorName}, home-care coordinator`] : []),
  ].join('\n');
}
