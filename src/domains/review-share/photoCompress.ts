/**
 * Choose and compress the photos a review link carries.
 *
 * Each image is redrawn on a canvas at most 1024 px on its long edge and
 * saved as JPEG (quality 0.8): ~100–400 kB, and redrawing drops any EXIF
 * (GPS, device) the original carried. Newest first, until 20 photos or
 * ~6 MB, whichever comes first; the rest are counted and named in the
 * snapshot so the reviewer knows they exist.
 */

import { PHOTO_POLICY, photoNote, type PhotoCandidate } from './summaryBuilder';
import { compressOnCanvas } from '../photos/canvasCompress';

export interface CompressedPhoto {
  caption?: string;
  source: string;
  takenAt?: string;
  mime: 'image/jpeg';
  /** base64 without the data: prefix. */
  data: string;
  width: number;
  height: number;
  bytes: number;
}

export type Compressor = (dataUrl: string) => Promise<{ dataUrl: string; width: number; height: number }>;

/**
 * Browser compressor at a given long edge and JPEG quality: draw on a canvas,
 * export JPEG (which also drops EXIF). Also used for patient photos
 * (domains/photos), at their own size. It lives in photos/canvasCompress.ts
 * (no imports) so the patient's teleconsultation page can use it too.
 */
export { compressOnCanvas };

/** Browser compressor for review links: at most PHOTO_POLICY's edge and quality. */
export const canvasCompressor: Compressor = (dataUrl) => compressOnCanvas(dataUrl, PHOTO_POLICY.maxEdgePx, PHOTO_POLICY.jpegQuality);

const base64Bytes = (b64: string) => Math.floor((b64.length * 3) / 4);

export async function selectAndCompressPhotos(
  candidates: PhotoCandidate[],
  compress: Compressor = canvasCompressor,
  onProgress?: (done: number, of: number) => void,
): Promise<{ photos: CompressedPhoto[]; total: number; note?: string }> {
  const total = candidates.length;
  const photos: CompressedPhoto[] = [];
  let bytes = 0;
  let reason: 'count' | 'size' | 'failed' | undefined;
  const tryList = candidates.slice(0, PHOTO_POLICY.maxPhotos + 10);
  for (let i = 0; i < tryList.length; i++) {
    if (photos.length >= PHOTO_POLICY.maxPhotos) { reason = 'count'; break; }
    const c = tryList[i];
    onProgress?.(photos.length, Math.min(total, PHOTO_POLICY.maxPhotos));
    try {
      const out = await compress(c.dataUrl);
      const data = out.dataUrl.replace(/^data:image\/jpeg;base64,/, '');
      if (data === out.dataUrl || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) { reason ??= 'failed'; continue; }
      const size = base64Bytes(data);
      if (bytes + size > PHOTO_POLICY.maxTotalBytes) { reason = 'size'; break; }
      bytes += size;
      photos.push({ caption: c.caption, source: c.source, takenAt: c.takenAt, mime: 'image/jpeg', data, width: out.width, height: out.height, bytes: size });
    } catch {
      reason ??= 'failed';
    }
  }
  if (photos.length < total && !reason) reason = 'count';
  return { photos, total, note: photoNote(photos.length, total, reason) };
}
