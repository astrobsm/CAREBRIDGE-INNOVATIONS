/**
 * Read a photograph into a batch (or a clinic photo set): downscaled to the
 * frame that is traced on (the same limit as the single assessment), with the
 * reference marker looked for on the full frame and offered as a shortcut.
 *
 * Shared by "Measure several wounds" (BatchMeasureFlow) and "Clinic photos"
 * (ClinicPhotosFlow), so a photo taken in either is the same frame.
 */

import { detectCalibrationMarker } from '../../../services/woundMeasurementEngine';
import type { BatchPhoto } from './batchCapture';
import { TRACE_FRAME_MAX_PX, prepareTraceFrame } from './capturedFrame';

/** JPEG quality of the stored frame (the single assessment keeps its frame at the same). */
export const SOURCE_FRAME_QUALITY = 0.8;

/** A folder or name tag only needs to be readable. */
export const ID_PHOTO_MAX_PX = 1280;

const round = (v: number) => Math.round(v * 10) / 10;

export async function readWoundPhoto(
  file: File,
  { maxPx = TRACE_FRAME_MAX_PX, detectMarker = true }: { maxPx?: number; detectMarker?: boolean } = {},
): Promise<BatchPhoto> {
  const bitmap = await createImageBitmap(file);
  const full = document.createElement('canvas');
  full.width = bitmap.width;
  full.height = bitmap.height;
  const ctx = full.getContext('2d');
  if (!ctx) throw new Error('Could not read the photograph.');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();

  let detected: BatchPhoto['detected'] = null;
  const frame = prepareTraceFrame(full, maxPx);
  if (detectMarker) {
    try {
      const c = await detectCalibrationMarker(full);
      if (c?.pixelsPerCm) {
        const ratio = frame.width / full.width;
        detected = { pixelsPerCm: round(c.pixelsPerCm * ratio), method: c.method, label: 'detected green marker' };
      }
    } catch (e) {
      console.warn('[WoundPhoto] Marker detection failed:', e);
    }
  }
  const dataUrl = frame.canvas.toDataURL('image/jpeg', SOURCE_FRAME_QUALITY);
  // Release the full-size frame before the next photo arrives.
  full.width = 0;
  full.height = 0;
  return {
    id: crypto.randomUUID(),
    dataUrl,
    width: frame.width,
    height: frame.height,
    takenAt: new Date().toISOString(),
    detected,
  };
}
