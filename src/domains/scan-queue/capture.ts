/**
 * A page image from a data URL (camera canvas, clipboard) compressed exactly
 * like a patient photo: long edge <= 1600 px, <= ~600 KB JPEG, plus a
 * thumbnail. Legible for Claude (which reads at ~1568 px) and inside the
 * sync batch limits.
 */
import { v4 as uuidv4 } from 'uuid';
import { compressOnCanvas } from '../review-share/photoCompress';
import { THUMB_EDGE, THUMB_QUALITY, fitToCap } from '../photos/gallery';
import type { CapturedPhoto } from '../photos/photoService';

export async function captureDataUrl(src: string): Promise<CapturedPhoto> {
  if (!/^data:image\//.test(src)) throw new Error('That is not an image');
  const full = await fitToCap(src, compressOnCanvas);
  const thumb = await compressOnCanvas(full.dataUrl, THUMB_EDGE, THUMB_QUALITY);
  return { id: uuidv4(), dataUrl: full.dataUrl, thumbDataUrl: thumb.dataUrl, width: full.width, height: full.height, bytes: full.bytes };
}

/** A stored page back into the shape the scanners hold in their trays. */
export function asCaptured(p: { id: string; dataUrl: string; thumbDataUrl?: string; width?: number; height?: number; bytes?: number }): CapturedPhoto {
  return { id: p.id, dataUrl: p.dataUrl, thumbDataUrl: p.thumbDataUrl || p.dataUrl, width: p.width ?? 0, height: p.height ?? 0, bytes: p.bytes ?? 0 };
}
