/**
 * Phone numbers as the editor types them ("0803 123 4567", "+234 803 ...")
 * turned into WhatsApp and call links. A link only opens WhatsApp or the
 * phone's dialler: nothing is ever sent without the visitor pressing Send.
 *
 * Pure; shared by the public site and the editor.
 */

/** Digits only. */
export const digitsOf = (s: string) => (s || '').replace(/\D/g, '');

/**
 * The number in international form without "+", or null when it is not a
 * phone number. Nigerian local numbers (0 + 10 digits) become 234 + 10 digits;
 * a leading "00" is dropped; anything else with 7-15 digits is kept as typed.
 */
export function internationalNumber(raw: string): string | null {
  const t = (raw || '').trim();
  if (!t || !/^[+0-9 ()./-]+$/.test(t)) return null;
  let d = digitsOf(t);
  if (d.startsWith('00')) d = d.slice(2);
  else if (!t.startsWith('+') && d.length === 11 && d.startsWith('0')) d = `234${d.slice(1)}`;
  if (d.startsWith('2340')) d = `234${d.slice(4)}`; // +234 0803... typed with the trunk 0
  return d.length >= 7 && d.length <= 15 ? d : null;
}

export function isPhone(raw: string): boolean {
  return internationalNumber(raw) !== null;
}

/** https://wa.me/<number>[?text=...], or null when there is no valid number. */
export function whatsappLink(raw: string, text?: string): string | null {
  const n = internationalNumber(raw);
  if (!n) return null;
  const msg = (text || '').trim();
  return `https://wa.me/${n}${msg ? `?text=${encodeURIComponent(msg)}` : ''}`;
}

/** tel:+<number>, or null when there is no valid number. */
export function callLink(raw: string): string | null {
  const n = internationalNumber(raw);
  return n ? `tel:+${n}` : null;
}

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function mailLink(raw: string): string | null {
  const e = (raw || '').trim();
  return e && e.length <= 254 && EMAIL_RE.test(e) ? `mailto:${e}` : null;
}

/** Only https:// (and http://) links are shown as links. */
export function safeWebLink(raw: string): string | null {
  const u = (raw || '').trim();
  return /^https?:\/\/[^\s<>"']+$/i.test(u) && u.length <= 500 ? u : null;
}
