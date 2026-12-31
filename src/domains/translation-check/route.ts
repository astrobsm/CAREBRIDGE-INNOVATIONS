/**
 * Where a fluent speaker checks one handout language: /translation-check/<token>.
 * One link (and PIN) per language; see
 * supabase/migrations/20270131100000_translation_check_links.sql.
 *
 * No imports: src/main.tsx reads this before anything else loads.
 */

export const TRANSLATION_CHECK_PATH = '/translation-check';

/** The public checker page only (a token after the path); the bare path is the Settings screen. */
export function isPublicTranslationCheckPath(pathname: string): boolean {
  return /^\/translation-check\/[^/]+\/?$/i.test(pathname || '');
}

export function translationCheckTokenFromPath(pathname: string): string | null {
  const m = /^\/translation-check\/([A-Za-z0-9_-]{32,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

export function translationCheckUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${TRANSLATION_CHECK_PATH}/${token}`;
}
