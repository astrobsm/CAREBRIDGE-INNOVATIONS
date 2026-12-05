/**
 * Redaction before an ECG or Doppler image leaves the device.
 *
 * ECG printouts and vascular-lab reports carry the patient's name, hospital
 * number and date of birth in the header. Before an image can be sent for an
 * Assisted reading the clinician either draws black boxes over every
 * identifier, or explicitly confirms there are none on the image.
 * `planUpload` is the gate (pure, tested); `burnRedactions` paints the boxes
 * into the pixels (canvas, browser only) so the original never travels.
 */

/** A box in fractions of the image (0–1), so it survives resizing. */
export interface RedactBox { x: number; y: number; w: number; h: number }

export interface UploadPlan {
  ok: boolean;
  reason?: string;
  boxes: RedactBox[];
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Normalise a dragged rectangle (any corner order) into a box inside the image. */
export function normaliseBox(x1: number, y1: number, x2: number, y2: number): RedactBox | null {
  const x = clamp(Math.min(x1, x2)); const y = clamp(Math.min(y1, y2));
  const w = clamp(Math.max(x1, x2)) - x; const h = clamp(Math.max(y1, y2)) - y;
  return w > 0.01 && h > 0.005 ? { x, y, w, h } : null;
}

/**
 * The gate: an image may be sent only after redaction boxes have been drawn,
 * or after the clinician has ticked "there are no identifiers on this image".
 */
export function planUpload(boxes: RedactBox[], noIdentifiersConfirmed: boolean): UploadPlan {
  const valid = boxes.filter(b => b.w > 0 && b.h > 0);
  if (!valid.length && !noIdentifiersConfirmed) {
    return { ok: false, reason: 'Cover the name, hospital number and date of birth with a box first, or confirm there are no identifiers on the image.', boxes: [] };
  }
  return { ok: true, boxes: valid };
}

/** Pixel rectangles for a given image size (what burnRedactions paints). */
export function boxesToPixels(boxes: RedactBox[], width: number, height: number) {
  return boxes.map(b => ({ x: Math.floor(b.x * width), y: Math.floor(b.y * height), w: Math.ceil(b.w * width) + 1, h: Math.ceil(b.h * height) + 1 }));
}

/** Size that fits inside maxSide, keeping the aspect ratio. */
export function fitWithin(width: number, height: number, maxSide: number) {
  const s = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.round(width * s), height: Math.round(height * s) };
}

/**
 * Paint the boxes solid black into a copy of the image, downscaled to maxSide,
 * and return a JPEG data URL. Browser only.
 */
export async function burnRedactions(src: string, boxes: RedactBox[], maxSide = 1600, quality = 0.85): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('The image could not be opened.'));
    el.src = src;
  });
  const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, maxSide);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This device cannot prepare the image.');
  ctx.drawImage(img, 0, 0, width, height);
  ctx.fillStyle = '#000';
  for (const r of boxesToPixels(boxes, width, height)) ctx.fillRect(r.x, r.y, r.w, r.h);
  return canvas.toDataURL('image/jpeg', quality);
}
