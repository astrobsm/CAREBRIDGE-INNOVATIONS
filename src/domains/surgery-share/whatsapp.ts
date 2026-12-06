/**
 * The WhatsApp message for a surgery link: the link only — never the PIN,
 * which goes by another route — and the patient's initials, not the name.
 */
import type { SurgeryShareKind } from './types';

export function surgeryShareWhatsApp(link: string, kind: SurgeryShareKind, opts: {
  inviteeName?: string; sharedBy: string; patientInitials?: string; procedure?: string; expiresAt: Date; phoneDigits?: string | null;
}): string {
  const who = opts.inviteeName?.trim() ? `Dear ${opts.inviteeName.trim()}, ` : '';
  const pt = opts.patientInitials ? ` for ${opts.patientInitials}` : '';
  const op = opts.procedure ? ` (${opts.procedure})` : '';
  const until = opts.expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const task = kind === 'anaesthetist'
    ? `please do the pre-anaesthetic review${pt}${op} for ${opts.sharedBy}.`
    : `please enter the investigation results and the last 48 hours of vital signs${pt}${op}, and see the consumables to prepare, for ${opts.sharedBy}.`;
  const text = `${who}${task} The link works until ${until}; I will send the PIN separately.\n${link}`;
  return `https://wa.me/${opts.phoneDigits || ''}?text=${encodeURIComponent(text)}`;
}

export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).map(w => `${w[0].toUpperCase()}.`).join('');

/** The day after the operation, end of that day in Lagos; 7 days from now when there is no date. */
export function linkExpiry(operationDate: Date | null | undefined, now: Date = new Date()): Date {
  if (!operationDate || Number.isNaN(new Date(operationDate).getTime())) return new Date(now.getTime() + 7 * 86_400_000);
  const d = new Date(operationDate);
  // Midnight at the end of the day after the operation, Africa/Lagos (UTC+1, no DST).
  const lagos = new Date(d.getTime() + 3_600_000);
  const endUtc = Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate() + 2) - 3_600_000;
  const end = new Date(endUtc);
  return end.getTime() > now.getTime() + 3_600_000 ? end : new Date(now.getTime() + 24 * 3_600_000);
}
