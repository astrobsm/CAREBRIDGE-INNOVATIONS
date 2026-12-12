/**
 * Where the public website lives: /astrohealth (AstroHealth Services - Home
 * Care), with /astrohealth/events and /astrohealth/events/<slug> below it.
 * It needs no sign-in.
 *
 * No imports: src/main.tsx reads this before anything else loads.
 */

export const SITE_PATH = '/astrohealth';

export function isPublicSitePath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase();
  return p === SITE_PATH || p.startsWith(`${SITE_PATH}/`);
}

export type SiteView =
  | { name: 'home' }
  | { name: 'events' }
  | { name: 'event'; slug: string }
  | { name: 'not_found' };

/** Which page of the website a path is. */
export function parseSitePath(pathname: string): SiteView {
  const p = (pathname || '').replace(/\/+$/, '').toLowerCase();
  if (p === SITE_PATH || p === '') return { name: 'home' };
  if (p === `${SITE_PATH}/events`) return { name: 'events' };
  const m = /^\/astrohealth\/events\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(p);
  if (m && m[1].length <= 80) return { name: 'event', slug: m[1] };
  return { name: 'not_found' };
}

export function sitePathFor(view: SiteView): string {
  if (view.name === 'events') return `${SITE_PATH}/events`;
  if (view.name === 'event') return `${SITE_PATH}/events/${view.slug}`;
  return SITE_PATH;
}
