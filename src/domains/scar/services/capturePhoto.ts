/**
 * A scar photograph made ready for measurement and storage.
 *
 * The photograph was stored at full camera resolution (JPEG 0.85) inside the
 * assessment row: several MB of base64 per assessment, synced as one JSON
 * column. It is now stored at most SCAR_PHOTO_MAX_EDGE px on its long edge,
 * JPEG 0.8 (lower only if needed to stay near SCAR_PHOTO_TARGET_BYTES).
 *
 * What the measurements need, and how it stays consistent:
 *  - The quality gate and the calibration marker run on the FULL-resolution
 *    frame, exactly as before (the green marker is detected from the most
 *    pixels available).
 *  - Everything measured afterwards (the scar and reference-skin traces, the
 *    morphometry, the colour sampling, the profile elevation) is done on the
 *    STORED image. So the pixels-per-cm found on the full frame is rescaled by
 *    the same factor as the image: a length of N px at full size is N x scale px
 *    in the stored image, and N x scale / (ppc x scale) = N / ppc cm. The
 *    stored image, its width/height and its pixelsPerCm always agree.
 *  - Colour is sampled from the downscaled canvas pixels (means over a traced
 *    region; downscaling averages neighbouring pixels, which a mean already
 *    does).
 * Assessments saved before this keep their full-size photographs.
 */

export const SCAR_PHOTO_MAX_EDGE = 1600;
export const SCAR_PHOTO_TARGET_BYTES = 400 * 1024;
/** JPEG qualities tried in turn until the photo is within the target (the last is kept regardless). */
export const SCAR_PHOTO_QUALITY_LADDER = [0.8, 0.72, 0.65, 0.6] as const;

/** Size that fits within `maxEdge` on the long edge (never enlarged), and the factor applied. */
export function fitWithin(width: number, height: number, maxEdge = SCAR_PHOTO_MAX_EDGE): { width: number; height: number; scale: number } {
  const long = Math.max(width, height);
  if (!(long > maxEdge)) return { width, height, scale: 1 };
  const k = maxEdge / long;
  const w = Math.max(1, Math.round(width * k));
  const h = Math.max(1, Math.round(height * k));
  // The factor actually applied along the long edge (rounding included).
  const scale = (width >= height ? w / width : h / height);
  return { width: w, height: h, scale };
}

/** Pixels-per-cm of the same scene after the image is resized by `scale`. */
export function rescalePixelsPerCm(pixelsPerCm: number | null, scale: number): number | null {
  if (pixelsPerCm == null || !Number.isFinite(pixelsPerCm) || pixelsPerCm <= 0) return pixelsPerCm ?? null;
  return pixelsPerCm * scale;
}

/** Decoded size of a base64 data URL. */
export function dataUrlBytes(dataUrl: string): number {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
}

/** The parts of a canvas this needs (a real HTMLCanvasElement in the app, a fake in tests). */
export interface CanvasLike {
  width: number;
  height: number;
  getContext(kind: '2d'): {
    drawImage(src: unknown, dx: number, dy: number, dw: number, dh: number): void;
    getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    imageSmoothingEnabled?: boolean;
    imageSmoothingQuality?: string;
  } | null;
  toDataURL(type: string, quality?: number): string;
}

export interface PreparedScarFrame<Q> {
  dataUrl: string;
  width: number;
  height: number;
  /** For the stored image (already rescaled). */
  pixelsPerCm: number | null;
  quality: Q;
  /** Kept for colour sampling; not persisted. */
  pixels: Uint8ClampedArray;
  /** Stored size / captured size (1 when not resized). */
  scale: number;
  bytes: number;
}

export interface PrepareDeps<Q, C extends CanvasLike> {
  assessQuality(canvas: C, opts: { cropped?: boolean }): Q;
  detectPixelsPerCm(canvas: C): Promise<number | null>;
  createCanvas(width: number, height: number): C;
}

/**
 * Gate and calibrate a frame at full size, then downscale and encode it.
 * See the file comment for why the scale stays consistent.
 */
export async function prepareScarFrame<Q, C extends CanvasLike>(
  source: C,
  deps: PrepareDeps<Q, C>,
  options: { cropped?: boolean; maxEdge?: number; targetBytes?: number } = {},
): Promise<PreparedScarFrame<Q>> {
  const quality = deps.assessQuality(source, { cropped: options.cropped });

  let fullPixelsPerCm: number | null = null;
  try {
    fullPixelsPerCm = await deps.detectPixelsPerCm(source);
  } catch { /* the gate's calibration check reports this */ }

  const fit = fitWithin(source.width, source.height, options.maxEdge ?? SCAR_PHOTO_MAX_EDGE);
  let target: C = source;
  if (fit.scale !== 1) {
    target = deps.createCanvas(fit.width, fit.height);
    const ctx = target.getContext('2d');
    if (!ctx) throw new Error('Could not read the photograph.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, fit.width, fit.height);
  }
  const ctx = target.getContext('2d');
  if (!ctx) throw new Error('Could not read the photograph.');
  const pixels = ctx.getImageData(0, 0, target.width, target.height).data;

  const cap = options.targetBytes ?? SCAR_PHOTO_TARGET_BYTES;
  let dataUrl = '';
  let bytes = 0;
  for (const q of SCAR_PHOTO_QUALITY_LADDER) {
    dataUrl = target.toDataURL('image/jpeg', q);
    bytes = dataUrlBytes(dataUrl);
    if (bytes <= cap) break;
  }

  return {
    dataUrl,
    width: target.width,
    height: target.height,
    pixelsPerCm: rescalePixelsPerCm(fullPixelsPerCm, fit.scale),
    quality,
    pixels,
    scale: fit.scale,
    bytes,
  };
}
