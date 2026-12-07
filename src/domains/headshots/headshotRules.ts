/**
 * Headshots: a passport-style photo of a member of staff or of the home-care
 * team, for their profile and (later) their ID card. Pure (no DOM, no
 * storage), shared by the public pages, the EMR and the tests.
 *
 * The phone crops the picture to a 3:4 portrait from the centre, makes it at
 * most 600 px tall as JPEG, and steps the quality down until it is at most
 * about 80 kB. The server applies the same checks as for a visit photo
 * (app_home_care_headshot_problem in
 * supabase/migrations/20261215100000_staff_headshots.sql): JPEG / PNG / WebP,
 * base64, the file's magic bytes, at most 300 kB decoded.
 */

import { PHOTO_MIMES, base64Bytes, sniffMime, type PhotoMime } from '../home-care/visits/photoRules';

/** Width : height of the portrait (3:4, like a passport photo). */
export const HEADSHOT_ASPECT = 3 / 4;
export const HEADSHOT_MAX_HEIGHT = 600;
export const HEADSHOT_TARGET_BYTES = 80_000;
export const HEADSHOT_MAX_BYTES = 300_000;
export const HEADSHOT_MAX_BASE64 = 400_000;
/** JPEG qualities tried in turn until the headshot fits the target. */
export const HEADSHOT_QUALITIES = [0.86, 0.78, 0.7, 0.62, 0.54, 0.46, 0.38] as const;

/** What a page sends for a headshot (no data: prefix). */
export interface HeadshotPayload {
  mime: PhotoMime;
  data: string;
  width?: number;
  height?: number;
}

/** How to take a good headshot, shown next to the buttons. */
export const HEADSHOT_GUIDANCE = [
  'Face the camera, head and shoulders in the picture.',
  'Stand in front of a plain, light wall, in good light.',
  'No sunglasses, cap or hat (religious head coverings are fine).',
  'Only you in the picture.',
] as const;

/** The centre 3:4 portrait of a picture (source rectangle, whole pixels). */
export function portraitCrop(width: number, height: number, aspect: number = HEADSHOT_ASPECT): { sx: number; sy: number; sw: number; sh: number } {
  if (!(width > 0) || !(height > 0)) return { sx: 0, sy: 0, sw: 0, sh: 0 };
  if (width / height > aspect) {
    // Too wide: keep the full height, trim the sides.
    const sw = Math.max(1, Math.round(height * aspect));
    return { sx: Math.floor((width - sw) / 2), sy: 0, sw, sh: height };
  }
  // Too tall (or exact): keep the full width, trim top and bottom equally.
  const sh = Math.max(1, Math.round(width / aspect));
  return { sx: 0, sy: Math.floor((height - sh) / 2), sw: width, sh };
}

/** The size the cropped portrait is drawn at: at most `maxHeight` tall, never enlarged. */
export function headshotOutputSize(cropWidth: number, cropHeight: number, maxHeight: number = HEADSHOT_MAX_HEIGHT): { width: number; height: number } {
  if (!(cropWidth > 0) || !(cropHeight > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, maxHeight / cropHeight);
  return { width: Math.max(1, Math.round(cropWidth * scale)), height: Math.max(1, Math.round(cropHeight * scale)) };
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
const dimOk = (v: unknown) => v === undefined || (typeof v === 'number' && v >= 1 && v <= 8000);

/** What is wrong with a headshot payload, or null. Mirrors the server's check. */
export function headshotPayloadProblem(p: unknown): string | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not an object';
  const o = p as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    if (!['mime', 'data', 'width', 'height'].includes(k)) return `unknown field ${k.slice(0, 40)}`;
  }
  if (!PHOTO_MIMES.includes(o.mime as PhotoMime)) return 'mime';
  if (!dimOk(o.width) || !dimOk(o.height)) return 'dimensions';
  if (typeof o.data !== 'string') return 'data';
  if (o.data.length > HEADSHOT_MAX_BASE64) return 'too large';
  if (o.data.length < 200 || o.data.length % 4 !== 0 || !B64.test(o.data)) return 'data';
  if (base64Bytes(o.data) > HEADSHOT_MAX_BYTES) return 'too large';
  if (sniffMime(o.data) !== o.mime) return 'not an image';
  return null;
}

/** A refusal (from the check above or the server) in words. */
export function headshotProblemInWords(code: string): string {
  const c = code.replace(/^photo:\s*/, '');
  if (c === 'missing' || c === 'photo') return 'Add a photo of your face (take one now or choose one).';
  if (c === 'too large') return 'The photo is too large. Take it again (it is made smaller on the phone).';
  if (c === 'not an image' || c === 'mime' || c === 'data' || c === 'not an object' || c === 'dimensions' || c.startsWith('unknown field')) {
    return 'That file is not a photo this page can use. Use a JPEG, PNG or WebP picture.';
  }
  if (c === 'limit') return 'Too many photos were sent from this link today. Try again tomorrow.';
  if (c === 'not_available') return 'Photos cannot be added from this link.';
  return 'The photo could not be saved. Try again.';
}

/** An <img> source for a stored headshot, or null when it is not a picture this app made. */
export function headshotDataUrl(mime: string | null | undefined, data: string | null | undefined): string | null {
  if (!mime || !data || !PHOTO_MIMES.includes(mime as PhotoMime) || !B64.test(data)) return null;
  return `data:${mime};base64,${data}`;
}

/** The mime and base64 of a data URL made by headshotDataUrl, or null. */
export function splitHeadshotDataUrl(url: string | null | undefined): { mime: PhotoMime; data: string } | null {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(url ?? '');
  return m ? { mime: m[1] as PhotoMime, data: m[2] } : null;
}

/**
 * A user's photo for an <img>: the stored data URL (the users.avatar column),
 * or an https address an older record may hold. Null when there is none.
 */
export function userHeadshot(user: { avatar?: string | null } | null | undefined): string | null {
  const a = (user?.avatar ?? '').trim();
  if (!a) return null;
  if (splitHeadshotDataUrl(a)) return a;
  return /^https:\/\/\S+$/.test(a) ? a : null;
}

/** The data URL saved on a user's record for a headshot payload. */
export const headshotToDataUrl = (p: Pick<HeadshotPayload, 'mime' | 'data'>) => `data:${p.mime};base64,${p.data}`;

/**
 * A phone number reduced to compare: digits only, Nigerian numbers written
 * the local way (+234 803 ... -> 0803 ...). Null when under 7 digits.
 * Mirrors app_home_care_phone_norm in the migration.
 */
export function normalisePhone(phone: string | null | undefined): string | null {
  const d = String(phone ?? '').replace(/\D/g, '');
  if (d.length < 7) return null;
  if (/^234\d{10}$/.test(d)) return `0${d.slice(3)}`;
  if (/^[1-9]\d{9}$/.test(d)) return `0${d}`;
  return d;
}

/**
 * Should the page ask for a headshot now? Only when it is known that there is
 * none (null = not known yet, e.g. offline: do not ask), and the person has
 * not said "Not now" this time.
 */
export function shouldAskForHeadshot(s: { onFile: boolean | null; dismissed: boolean; allowed?: boolean }): boolean {
  if (s.allowed === false) return false;
  return s.onFile === false && !s.dismissed;
}

/** Where "Not now" is remembered for a signed-in user (sessionStorage: asked again next time the app is opened). */
export const headshotDismissKey = (userId: string) => `headshot-prompt-dismissed:${userId}`;
