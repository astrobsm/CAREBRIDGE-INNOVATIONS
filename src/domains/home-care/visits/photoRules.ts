/**
 * Photos on a home-care visit: the limits, the payload the visit page sends
 * and its check. Pure (no DOM, no storage), shared by the public visit page,
 * the EMR and the tests. The server applies the same rules
 * (app_home_care_visit_photo_problem in
 * supabase/migrations/20261208100000_home_care_settings_photos_reports.sql).
 *
 * Sizes: the phone shrinks each photo to at most 1280 px on the longest side
 * as JPEG, stepping the quality down until it is at most 250 kB; the server
 * refuses anything over 300 kB decoded (400 000 base64 characters).
 */

export const PHOTO_KINDS = ['wound', 'dressing', 'meal', 'medicine', 'skin', 'home', 'other'] as const;
export type PhotoKind = typeof PHOTO_KINDS[number];
export const PHOTO_KIND_LABEL: Record<PhotoKind, string> = {
  wound: 'Wound', dressing: 'Dressing', meal: 'Meal', medicine: 'Medicines', skin: 'Skin / pressure area', home: 'Home / equipment', other: 'Other',
};
export const PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoMime = typeof PHOTO_MIMES[number];

export const MAX_PHOTOS_PER_VISIT = 4;
export const MAX_PHOTOS_PER_DAY = 40;
export const PHOTO_MAX_SIDE = 1280;
export const PHOTO_TARGET_BYTES = 250_000;
export const PHOTO_MAX_BYTES = 300_000;
export const PHOTO_MAX_BASE64 = 400_000;
export const PHOTO_CAPTION_MAX = 140;
/** Photos the clinician may put in one weekly report. */
export const MAX_REPORT_PHOTOS = 6;
/** JPEG qualities tried in turn until the photo fits the target. */
export const JPEG_QUALITIES = [0.82, 0.72, 0.62, 0.52, 0.42] as const;

/** What the visit page sends for one photo (app_home_care_visit_photo_add). */
export interface VisitPhotoPayload {
  v: 1;
  clientVisitId: string;
  clientPhotoId: string;
  kind: PhotoKind;
  caption?: string;
  mime: PhotoMime;
  /** Base64, no data: prefix. */
  data: string;
  width?: number;
  height?: number;
  takenAt?: string;
}

/** The width and height that fit within `max` px on the longest side (never enlarged). */
export function fitWithin(width: number, height: number, max: number = PHOTO_MAX_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Decoded size of a base64 string (no data: prefix). */
export function base64Bytes(b64: string): number {
  const s = b64.replace(/\s/g, '');
  if (!s) return 0;
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  return Math.floor((s.length * 3) / 4) - pad;
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** The first bytes of a base64 string. */
export function headBytes(b64: string, n = 12): number[] {
  const chunk = b64.slice(0, Math.ceil(n / 3) * 4);
  try {
    const bin = atob(chunk);
    return Array.from(bin.slice(0, n), c => c.charCodeAt(0));
  } catch { return []; }
}

/** The image type the bytes really are, or null. */
export function sniffMime(b64: string): PhotoMime | null {
  const b = headBytes(b64, 12);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

/** The first quality step at which the photo fits the target, or the last tried. */
export function pickQuality(sizeAt: (q: number) => number, target: number = PHOTO_TARGET_BYTES, qualities: readonly number[] = JPEG_QUALITIES): { quality: number; bytes: number } {
  let last = { quality: qualities[qualities.length - 1] as number, bytes: Infinity };
  for (const q of qualities) {
    const bytes = sizeAt(q);
    last = { quality: q, bytes };
    if (bytes <= target) return last;
  }
  return last;
}

const ID = /^[A-Za-z0-9-]{8,64}$/;

/** What is wrong with a photo payload, or null. Mirrors the server's check. */
export function photoPayloadProblem(p: unknown): string | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not an object';
  const o = p as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    if (!['v', 'clientVisitId', 'clientPhotoId', 'kind', 'caption', 'mime', 'data', 'width', 'height', 'takenAt'].includes(k)) return `unknown field ${k.slice(0, 40)}`;
  }
  if (typeof o.clientVisitId !== 'string' || !ID.test(o.clientVisitId)) return 'visit id';
  if (typeof o.clientPhotoId !== 'string' || !ID.test(o.clientPhotoId)) return 'photo id';
  if (!PHOTO_KINDS.includes(o.kind as PhotoKind)) return 'kind';
  if (o.caption !== undefined && (typeof o.caption !== 'string' || o.caption.length > PHOTO_CAPTION_MAX)) return 'caption';
  if (!PHOTO_MIMES.includes(o.mime as PhotoMime)) return 'mime';
  for (const k of ['width', 'height'] as const) {
    if (o[k] !== undefined && (typeof o[k] !== 'number' || !((o[k] as number) >= 1 && (o[k] as number) <= 8000))) return 'dimensions';
  }
  if (typeof o.data !== 'string') return 'data';
  if (o.data.length > PHOTO_MAX_BASE64) return 'too large';
  if (o.data.length < 200 || o.data.length % 4 !== 0 || !B64.test(o.data)) return 'data';
  if (base64Bytes(o.data) > PHOTO_MAX_BYTES) return 'too large';
  if (sniffMime(o.data) !== o.mime) return 'not an image';
  return null;
}

/** A refusal from the server (or the check above) in words for the team member. */
export function photoProblemInWords(code: string): string {
  if (code === 'too large') return 'The photo is too large. Take it again (it is made smaller on the phone).';
  if (code === 'not an image' || code === 'mime' || code === 'data') return 'That file is not a photo this page can send. Use a JPEG, PNG or WebP picture.';
  if (code === 'too_many') return `A visit can have at most ${MAX_PHOTOS_PER_VISIT} photos.`;
  if (code === 'no_visit') return 'The visit has not reached the server yet. Send the visit first; the photos follow.';
  if (code === 'too_late') return 'Photos can be added only within 8 days of the visit.';
  if (code === 'limit') return 'The day\'s photo limit for this link has been reached. Try again tomorrow or tell the coordinator.';
  return 'The photo could not be sent. It is kept on this phone — try again.';
}
