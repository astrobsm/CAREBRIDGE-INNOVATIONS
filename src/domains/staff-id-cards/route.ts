/**
 * Where the public staff-card check lives: /verify-staff/<code>. The QR code
 * on the back of a staff ID card opens it; it needs no sign-in.
 *
 * No imports: src/main.tsx reads this before anything else loads.
 */

export const VERIFY_STAFF_PATH = '/verify-staff';

export function isPublicVerifyStaffPath(pathname: string): boolean {
  const p = (pathname || '').toLowerCase();
  return p === VERIFY_STAFF_PATH || p.startsWith(`${VERIFY_STAFF_PATH}/`);
}

/** The code from /verify-staff/<code> (20-128 URL-safe characters), or null. */
export function verifyStaffTokenFromPath(pathname: string): string | null {
  const m = /^\/verify-staff\/([A-Za-z0-9_-]{20,128})\/?$/i.exec(pathname || '');
  return m ? m[1] : null;
}

/** The address the QR code holds: the app's own origin + /verify-staff/<code>. */
export function verifyStaffUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${VERIFY_STAFF_PATH}/${token}`;
}
