/**
 * Where a team member's visit-log link lives: /home-care-visit/<token>.
 * Its own path (not /home-care-link) because the visit page is a different
 * app: many visits, a draft kept on the phone, GPS.
 *
 * No imports: src/main.tsx reads this before anything else loads.
 */

export const HOME_CARE_VISIT_PATH = '/home-care-visit';

export function isPublicHomeCareVisitPath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase();
  return p === HOME_CARE_VISIT_PATH || p.startsWith(`${HOME_CARE_VISIT_PATH}/`);
}

export function homeCareVisitTokenFromPath(pathname: string): string | null {
  const m = /^\/home-care-visit\/([A-Za-z0-9_-]{32,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

export function homeCareVisitLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${HOME_CARE_VISIT_PATH}/${token}`;
}

/**
 * The family's task link lives under the same path (same hosting rules, same
 * no-EMR start-up): /home-care-visit/family/<token>.
 */
export function homeCareFamilyTokenFromPath(pathname: string): string | null {
  const m = /^\/home-care-visit\/family\/([A-Za-z0-9_-]{32,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

export const isHomeCareFamilyPath = (pathname: string) => /^\/home-care-visit\/family(\/|$)/i.test(pathname || '');

export function homeCareFamilyLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${HOME_CARE_VISIT_PATH}/family/${token}`;
}

/** A lab team member's link (samples and results): /home-care-visit/lab/<token>. */
export function homeCareLabTokenFromPath(pathname: string): string | null {
  const m = /^\/home-care-visit\/lab\/([A-Za-z0-9_-]{32,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

export const isHomeCareLabPath = (pathname: string) => /^\/home-care-visit\/lab(\/|$)/i.test(pathname || '');

export function homeCareLabLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${HOME_CARE_VISIT_PATH}/lab/${token}`;
}
