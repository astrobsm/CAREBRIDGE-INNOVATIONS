/**
 * The WhatsApp message for a consent link: the link only — never the PIN,
 * which goes by another route — and the patient's initials, not the name.
 */

export function consentShareWhatsApp(link: string, opts: {
  sharedBy: string; patientInitials?: string; expiresAt: Date; phoneDigits?: string | null;
}): string {
  const pt = opts.patientInitials ? ` (${opts.patientInitials})` : '';
  const until = opts.expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' });
  const text = `Hello${pt}, this is the consent form for your operation from ${opts.sharedBy}. Please open the link, read the form carefully, answer the questions and sign it. The link works until ${until}; the PIN will be sent to you separately.\n${link}`;
  return `https://wa.me/${opts.phoneDigits || ''}?text=${encodeURIComponent(text)}`;
}

export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).map(w => `${w[0].toUpperCase()}.`).join('');

export const consentLinkExpiry = (now: Date = new Date(), days = 7) => new Date(now.getTime() + days * 86_400_000);
