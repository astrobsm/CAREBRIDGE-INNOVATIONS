/**
 * Where the public consent-link page lives: /consent-link/<token>.
 * The token is the only secret in the link (32 random bytes, base64url); the
 * server keeps its sha256, and the page also needs a 4-digit PIN sent
 * separately. No imports: src/main.tsx reads this before anything else loads.
 */

export const CONSENT_LINK_PATH = '/consent-link';

export function isPublicConsentLinkPath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase();
  return p === CONSENT_LINK_PATH || p.startsWith(`${CONSENT_LINK_PATH}/`);
}

export function consentLinkTokenFromPath(pathname: string): string | null {
  const m = /^\/consent-link\/([A-Za-z0-9_-]{32,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

export function consentLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${CONSENT_LINK_PATH}/${token}`;
}
