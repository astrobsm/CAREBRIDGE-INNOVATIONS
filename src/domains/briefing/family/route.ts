/**
 * Where a family briefing link lives: /family-briefing/<token>. A 4-digit PIN
 * opens it, at most twice; see
 * supabase/migrations/20270102100000_briefing_family_shares.sql.
 *
 * No imports: src/main.tsx reads this before anything else loads.
 */

export const FAMILY_BRIEFING_PATH = '/family-briefing';

export function isPublicFamilyBriefingPath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase();
  return p === FAMILY_BRIEFING_PATH || p.startsWith(`${FAMILY_BRIEFING_PATH}/`);
}

export function familyBriefingTokenFromPath(pathname: string): string | null {
  const m = /^\/family-briefing\/([A-Za-z0-9_-]{32,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

export function familyBriefingUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${FAMILY_BRIEFING_PATH}/${token}`;
}
