/**
 * Where the public surgery-link page lives: /surgery-link/<token>.
 * The token is the only secret in the link (32 random bytes, base64url); the
 * server keeps its sha256, and the page also needs a 4-digit PIN sent
 * separately. No imports: src/main.tsx reads this before anything else loads.
 */

export const SURGERY_LINK_PATH = '/surgery-link';

export function isPublicSurgeryLinkPath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase();
  return p === SURGERY_LINK_PATH || p.startsWith(`${SURGERY_LINK_PATH}/`);
}

export function surgeryLinkTokenFromPath(pathname: string): string | null {
  const m = /^\/surgery-link\/([A-Za-z0-9_-]{32,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

export function surgeryLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${SURGERY_LINK_PATH}/${token}`;
}
