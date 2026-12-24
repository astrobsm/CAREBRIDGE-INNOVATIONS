/**
 * Where the patient's teleconsultation pages live (no sign-in):
 *   /teleconsult/book            the booking form
 *   /teleconsult/visit/<token>   the private page for one booking (link + PIN)
 *   /teleconsult/help            plain-words help (no server call)
 * The token is 64 hex characters made by the server, which keeps only its
 * sha256. No imports: src/main.tsx reads this before anything else loads.
 */

export const TELECONSULT_PATH = '/teleconsult';
export const TELECONSULT_BOOK_PATH = '/teleconsult/book';
export const TELECONSULT_VISIT_PATH = '/teleconsult/visit';
export const TELECONSULT_HELP_PATH = '/teleconsult/help';

/** /teleconsult/help (a trailing slash too). */
export function isTeleconsultHelpPath(pathname: string): boolean {
  return /^\/teleconsult\/help\/?$/i.test(pathname || '');
}

/** The two public pages. The staff screen is /teleconsultations (signed in). */
export function isPublicTeleconsultPath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase();
  return p === TELECONSULT_PATH || p.startsWith(`${TELECONSULT_PATH}/`);
}

export function teleconsultTokenFromPath(pathname: string): string | null {
  const m = /^\/teleconsult\/visit\/([0-9a-f]{64})\/?$/i.exec(pathname || '');
  return m ? m[1].toLowerCase() : null;
}

export function teleconsultVisitLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${TELECONSULT_VISIT_PATH}/${token}`;
}

export function teleconsultBookLink(origin: string): string {
  return `${origin.replace(/\/+$/, '')}${TELECONSULT_BOOK_PATH}`;
}

/** A pilot invitation: the booking page with ?invite=<64 hex>. */
export function teleconsultInviteLink(origin: string, token: string): string {
  return `${teleconsultBookLink(origin)}?invite=${token}`;
}

export function inviteTokenFromSearch(search: string): string | null {
  let v: string | null = null;
  try { v = new URLSearchParams(search || '').get('invite'); } catch { v = null; }
  return v && /^[0-9a-f]{64}$/i.test(v) ? v.toLowerCase() : null;
}
