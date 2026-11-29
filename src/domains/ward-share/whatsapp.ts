/**
 * The WhatsApp message for a shared ward-round link. It carries the link
 * only — never the PIN, which goes by another route — and the patient's
 * initials and bed rather than their name. Pure, no imports.
 */
export function wardShareWhatsApp(link: string, opts: { inviteeName?: string; sharedBy: string; patientLabel?: string; phoneDigits?: string | null }): string {
  const who = opts.inviteeName?.trim() ? `Dear ${opts.inviteeName.trim()}, ` : '';
  const text = `${who}please do today's ward round review${opts.patientLabel ? ` for ${opts.patientLabel}` : ''} for ${opts.sharedBy}. The link works until midnight today and takes one review; I will send the PIN separately.\n${link}`;
  return `https://wa.me/${opts.phoneDigits || ''}?text=${encodeURIComponent(text)}`;
}

/** "N.E." from "Ngozi Eze". */
export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).map(w => `${w[0].toUpperCase()}.`).join('');
