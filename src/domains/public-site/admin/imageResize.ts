/**
 * Pictures for the website, prepared on the device before upload (browser
 * canvas; no library): shrunk to at most 1920 px on the longest side, plus a
 * 640 px copy for phones. Photos become JPEG (quality 0.82); a PNG or WebP
 * with see-through parts stays PNG so a logo keeps its transparency. A
 * picture already small enough is still re-encoded (this also drops the
 * camera's location data).
 *
 * The browser parts are injectable so the rules can be tested without one.
 */

import { decode } from '../../home-care/visits/public/compress';
import { IMAGE_MAX_SIDE, IMAGE_SMALL_SIDE } from './rules';

export const JPEG_QUALITY = 0.82;

/** The size that fits inside `max` x `max`, keeping the shape; never enlarges. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** JPEG for photos; PNG when the source can be see-through and is. */
export function outputType(sourceType: string, hasAlpha: boolean): 'image/jpeg' | 'image/png' {
  return hasAlpha && (sourceType === 'image/png' || sourceType === 'image/webp') ? 'image/png' : 'image/jpeg';
}

export const extensionFor = (type: string) => (type === 'image/png' ? 'png' : 'jpg');

/** Whether any pixel is not fully opaque (RGBA bytes, sampled every `step` pixels). */
export function anyTransparent(rgba: ArrayLike<number>, step = 1): boolean {
  for (let i = 3; i < rgba.length; i += 4 * Math.max(1, step)) if (rgba[i] < 255) return true;
  return false;
}

export interface Canvas2D {
  width: number;
  height: number;
  getContext(type: '2d'): {
    drawImage(src: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void;
    getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> };
    fillStyle: string | CanvasGradient | CanvasPattern;
    fillRect(x: number, y: number, w: number, h: number): void;
    imageSmoothingQuality?: ImageSmoothingQuality;
  } | null;
  toBlob(cb: (b: Blob | null) => void, type?: string, quality?: number): void;
}

export interface ResizeDeps {
  decode: (file: Blob) => Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }>;
  makeCanvas: () => Canvas2D;
}

const browserDeps: ResizeDeps = {
  decode,
  makeCanvas: () => document.createElement('canvas') as unknown as Canvas2D,
};

export interface PreparedImage { blob: Blob; type: 'image/jpeg' | 'image/png'; width: number; height: number }

function encode(canvas: Canvas2D, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('This device could not prepare the picture.'))), type, quality));
}

/** The picture at `max` px (and its encoded type), from an already decoded source. */
async function draw(img: { source: CanvasImageSource; width: number; height: number }, max: number, type: 'image/jpeg' | 'image/png', deps: ResizeDeps): Promise<PreparedImage> {
  const size = fitWithin(img.width, img.height, max);
  const canvas = deps.makeCanvas();
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This device cannot prepare pictures.');
  if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size.width, size.height); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img.source, 0, 0, size.width, size.height);
  const blob = await encode(canvas, type, type === 'image/jpeg' ? JPEG_QUALITY : undefined);
  return { blob, type, width: size.width, height: size.height };
}

/**
 * The upload copy (at most 1920 px) and, when the picture is wider than
 * 640 px, the phone copy. Throws a plain-English message when the file cannot
 * be read.
 */
export async function prepareImage(file: Blob, deps: ResizeDeps = browserDeps): Promise<{ full: PreparedImage; small: PreparedImage | null }> {
  let img: Awaited<ReturnType<ResizeDeps['decode']>>;
  try { img = await deps.decode(file); } catch { throw new Error('That picture could not be opened. Try a JPEG or PNG.'); }
  try {
    if (!(img.width > 0 && img.height > 0)) throw new Error('That picture could not be read.');
    let type: 'image/jpeg' | 'image/png' = 'image/jpeg';
    if (file.type === 'image/png' || file.type === 'image/webp') {
      // Look for see-through pixels on a small copy.
      const probe = deps.makeCanvas();
      const s = fitWithin(img.width, img.height, 256);
      probe.width = s.width; probe.height = s.height;
      const pctx = probe.getContext('2d');
      if (pctx) {
        pctx.drawImage(img.source, 0, 0, s.width, s.height);
        type = outputType(file.type, anyTransparent(pctx.getImageData(0, 0, s.width, s.height).data));
      }
    }
    const full = await draw(img, IMAGE_MAX_SIDE, type, deps);
    const small = Math.max(img.width, img.height) > IMAGE_SMALL_SIDE ? await draw(img, IMAGE_SMALL_SIDE, type, deps) : null;
    return { full, small };
  } finally {
    img.done();
  }
}

/** A video's still picture (its frame at about 1 second) as a JPEG, or null when the browser cannot. */
export async function videoPoster(file: Blob, timeoutMs = 8000): Promise<PreparedImage | null> {
  if (typeof document === 'undefined') return null;
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.src = url;
  try {
    const ready = await new Promise<boolean>(resolve => {
      const t = setTimeout(() => resolve(false), timeoutMs);
      video.onloadeddata = () => { video.currentTime = Math.min(1, (video.duration || 2) / 2); };
      video.onseeked = () => { clearTimeout(t); resolve(true); };
      video.onerror = () => { clearTimeout(t); resolve(false); };
    });
    if (!ready || !video.videoWidth) return null;
    return await draw({ source: video, width: video.videoWidth, height: video.videoHeight }, 1280, 'image/jpeg', browserDeps);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
  }
}
