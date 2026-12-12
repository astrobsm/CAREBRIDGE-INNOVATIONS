/**
 * A signature drawn on the pad (dark ink on white) made ready for the card:
 * cropped to the ink, the white made transparent so only the ink prints over
 * the card's artwork, and scaled to fit the settings' signature box.
 * The pixel work is pure (tested); signatureFromPad does the canvas part.
 */

const INK_THRESHOLD = 235; // brighter than this (on every channel) counts as paper

export interface InkBox { x: number; y: number; w: number; h: number }

/** The smallest box holding all the ink, or null when nothing was drawn. */
export function inkBounds(data: Uint8ClampedArray, width: number, height: number, pad = 0): InkBox | null {
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i + 3] === 0) continue;
      if (data[i] < INK_THRESHOLD || data[i + 1] < INK_THRESHOLD || data[i + 2] < INK_THRESHOLD) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const x = Math.max(0, minX - pad);
  const y = Math.max(0, minY - pad);
  return { x, y, w: Math.min(width, maxX + pad + 1) - x, h: Math.min(height, maxY + pad + 1) - y };
}

/**
 * Paper becomes transparent and ink keeps its colour, with soft edges kept
 * (opacity follows how dark the pixel is), in place.
 */
export function paperToTransparent(data: Uint8ClampedArray): Uint8ClampedArray {
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const ink = Math.max(0, Math.min(1, (INK_THRESHOLD - lum) / (INK_THRESHOLD - 60)));
    data[i + 3] = Math.round(ink * data[i + 3]);
  }
  return data;
}

/** Scale (never up) so a w x h image fits maxW x maxH. */
export function fitWithin(w: number, h: number, maxW: number, maxH: number): { w: number; h: number } {
  const s = Math.min(1, maxW / Math.max(1, w), maxH / Math.max(1, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** The pad's PNG as a cropped, transparent PNG for the card (browser only). */
export async function signatureFromPad(dataUrl: string, maxW = 600, maxH = 200): Promise<string> {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const src = document.createElement('canvas');
  src.width = img.naturalWidth;
  src.height = img.naturalHeight;
  const sctx = src.getContext('2d');
  if (!sctx) throw new Error('This device cannot prepare the signature.');
  sctx.drawImage(img, 0, 0);
  const all = sctx.getImageData(0, 0, src.width, src.height);
  const box = inkBounds(all.data, src.width, src.height, 6);
  if (!box) throw new Error('Sign in the box first.');
  const cut = sctx.getImageData(box.x, box.y, box.w, box.h);
  paperToTransparent(cut.data);
  const crop = document.createElement('canvas');
  crop.width = box.w;
  crop.height = box.h;
  crop.getContext('2d')!.putImageData(cut, 0, 0);
  const size = fitWithin(box.w, box.h, maxW, maxH);
  const out = document.createElement('canvas');
  out.width = size.w;
  out.height = size.h;
  const octx = out.getContext('2d')!;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(crop, 0, 0, size.w, size.h);
  return out.toDataURL('image/png');
}
