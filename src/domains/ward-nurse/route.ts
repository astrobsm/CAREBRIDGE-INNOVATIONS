/**
 * Where a nurse's charting link for admitted patients lives: /nurse-link/<token>.
 * One link (and PIN) per nurse, many patients; see
 * supabase/migrations/20261231120000_ward_nurse_links.sql.
 *
 * No imports: src/main.tsx reads this before anything else loads.
 */

export const NURSE_LINK_PATH = '/nurse-link';

export function isPublicNurseLinkPath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase();
  return p === NURSE_LINK_PATH || p.startsWith(`${NURSE_LINK_PATH}/`);
}

export function nurseLinkTokenFromPath(pathname: string): string | null {
  const m = /^\/nurse-link\/([A-Za-z0-9_-]{32,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

export function nurseLinkUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${NURSE_LINK_PATH}/${token}`;
}
