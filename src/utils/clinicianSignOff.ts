/**
 * Clinician sign-off on generated documents (fitness assessment, substance-use
 * clinical summary). Before sign-off the PDF says it is a draft for the
 * clinician to check; after, it names who signed and when. Pure.
 */

/** Roles that may sign off a clinical document (doctors). */
export const DOCTOR_SIGNER_ROLES: readonly string[] = [
  'super_admin', 'surgeon', 'doctor', 'plastic_surgeon', 'anaesthetist', 'consultant',
  'resident', 'registrar', 'senior_registrar', 'medical_officer', 'house_officer',
];

export const maySignOff = (role?: string | null): boolean => !!role && DOCTOR_SIGNER_ROLES.includes(role);

export interface SignOff {
  byId: string;
  byName: string;
  role?: string;
  /** ISO time of sign-off. */
  at: string;
  /** Fingerprint of what was signed; a change makes the sign-off lapse. */
  key: string;
}

/** A short, stable fingerprint (FNV-1a) of the signed content. */
export function contentKey(...parts: unknown[]): string {
  const s = JSON.stringify(parts);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${s.length.toString(36)}-${h.toString(36)}`;
}

/** The sign-off still covers this content. */
export const signOffValid = (s: SignOff | null | undefined, key: string): s is SignOff => !!s && s.key === key;

const ROLE_HIDDEN = new Set(['super_admin', 'hospital_admin']);
const roleWord = (role?: string) => (role && !ROLE_HIDDEN.has(role) ? ` (${role.replace(/_/g, ' ')})` : '');

export function formatSignedAt(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "Reviewed and approved by Dr A (consultant) on 21/12/2026 14:05." (owner 30 Dec 2026: one wording for every signed document) */
export const signedLine = (s: Pick<SignOff, 'byName' | 'role' | 'at'>): string =>
  `Reviewed and approved by ${s.byName}${roleWord(s.role)} on ${formatSignedAt(s.at)}.`;
