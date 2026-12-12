/**
 * Web addresses of the site's pictures and videos: files in the public
 * site-media bucket, or the logo that ships with the site (public/astrohealth).
 *
 * Pure; shared by the public site and the editor.
 */

import type { MediaRef } from './schema';

export const MEDIA_BUCKET = 'site-media';

/** The built-in logo in three widths (public/astrohealth/logo-<w>.jpg). */
export const BUILTIN_LOGO_WIDTHS = [480, 800, 1200] as const;
export const builtinLogoUrl = (w: (typeof BUILTIN_LOGO_WIDTHS)[number] = 800) => `/astrohealth/logo-${w}.jpg`;

/** The public address of a file in the site-media bucket. */
export function storageUrl(supabaseUrl: string, path: string): string {
  const base = (supabaseUrl || '').replace(/\/+$/, '');
  return `${base}/storage/v1/object/public/${MEDIA_BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export interface ImageSources { src: string; srcSet?: string; width?: number; height?: number }

/** src / srcset for a picture (the small copy for phones when there is one). */
export function imageSources(ref: MediaRef | null | undefined, supabaseUrl: string): ImageSources | null {
  if (!ref || ref.kind !== 'image') return null;
  if (ref.path === 'builtin:logo') {
    return {
      src: builtinLogoUrl(800),
      srcSet: BUILTIN_LOGO_WIDTHS.map(w => `${builtinLogoUrl(w)} ${w}w`).join(', '),
      width: 1536, height: 1024,
    };
  }
  if (ref.path.startsWith('builtin:')) return null;
  if (!supabaseUrl) return null;
  const full = storageUrl(supabaseUrl, ref.path);
  if (ref.small && ref.w && ref.w > 640) {
    return { src: full, srcSet: `${storageUrl(supabaseUrl, ref.small)} 640w, ${full} ${ref.w}w`, width: ref.w, height: ref.h };
  }
  return { src: full, width: ref.w, height: ref.h };
}

export function videoSources(ref: MediaRef | null | undefined, supabaseUrl: string): { src: string; poster?: string } | null {
  if (!ref || ref.kind !== 'video' || ref.path.startsWith('builtin:') || !supabaseUrl) return null;
  return { src: storageUrl(supabaseUrl, ref.path), poster: ref.poster ? storageUrl(supabaseUrl, ref.poster) : undefined };
}
