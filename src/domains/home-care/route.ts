/**
 * Where the public home-care link page lives: /home-care-link/<token>.
 * One path for both kinds of link (a team member's duty link and the
 * patient's plan-and-agreement link); the server says which it is.
 *
 * No imports: src/main.tsx reads this before anything else loads.
 */

export const HOME_CARE_LINK_PATH = '/home-care-link';

export function isPublicHomeCareLinkPath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase();
  return p === HOME_CARE_LINK_PATH || p.startsWith(`${HOME_CARE_LINK_PATH}/`);
}

export function homeCareTokenFromPath(pathname: string): string | null {
  const m = /^\/home-care-link\/([A-Za-z0-9_-]{32,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

export function homeCareLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${HOME_CARE_LINK_PATH}/${token}`;
}
