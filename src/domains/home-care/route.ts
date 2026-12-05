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

/**
 * The two OPEN links (one practice-wide URL each, no token, no PIN):
 *   /home-care-apply   apply to be enrolled in home care;
 *   /home-care-join    offer to join the home-care team.
 */
export const HOME_CARE_APPLY_PATH = '/home-care-apply';
export const HOME_CARE_JOIN_PATH = '/home-care-join';

const under = (p: string, base: string) => p === base || p.startsWith(`${base}/`);

export function homeCareIntakeKind(pathname: string): 'apply' | 'join' | null {
  const p = (pathname || '').toLowerCase();
  if (under(p, HOME_CARE_APPLY_PATH)) return 'apply';
  if (under(p, HOME_CARE_JOIN_PATH)) return 'join';
  return null;
}

export const isPublicHomeCareIntakePath = (pathname: string) => homeCareIntakeKind(pathname) !== null;

export const homeCareApplyLink = (origin: string) => `${origin.replace(/\/+$/, '')}${HOME_CARE_APPLY_PATH}`;
export const homeCareJoinLink = (origin: string) => `${origin.replace(/\/+$/, '')}${HOME_CARE_JOIN_PATH}`;
