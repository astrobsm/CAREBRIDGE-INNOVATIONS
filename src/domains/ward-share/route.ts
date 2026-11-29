/**
 * Where the public shared ward-round page lives.
 *
 * A shared ward-round link is /ward-review/<token>. The token is the only
 * secret in the link: 32 random bytes, base64url. The server keeps only its
 * sha256, and the link also needs a 4-digit PIN sent separately.
 *
 * No imports here: src/main.tsx reads this before anything else loads.
 */

export const WARD_REVIEW_PATH = '/ward-review';

/** True for /ward-review and anything under it. */
export function isPublicWardReviewPath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase();
  return p === WARD_REVIEW_PATH || p.startsWith(`${WARD_REVIEW_PATH}/`);
}

/** The token in /ward-review/<token>, or null when there is none that could be valid. */
export function wardReviewTokenFromPath(pathname: string): string | null {
  const m = /^\/ward-review\/([A-Za-z0-9_-]{32,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

/** The link the reviewer opens. */
export function wardReviewLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${WARD_REVIEW_PATH}/${token}`;
}
