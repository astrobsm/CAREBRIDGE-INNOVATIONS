/**
 * Shrinks a photo on the phone before it is kept or sent: JPEG, at most
 * 1280 px on the longest side, quality stepped down until it is at most
 * 250 kB (photoRules.ts). The camera's own orientation is applied. Browser
 * only (canvas).
 */

import { base64Bytes, fitWithin, pickQuality, PHOTO_MAX_BYTES, PHOTO_MAX_SIDE } from '../photoRules';

export interface CompressedPhoto { data: string; mime: 'image/jpeg'; width: number; height: number; bytes: number }

/** Decode a picture with the camera's orientation applied (call done() when finished). */
export async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close() };
    } catch { /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

export async function compressPhoto(file: Blob): Promise<CompressedPhoto> {
  if (!/^image\//.test(file.type || 'image/')) throw new Error('That file is not a picture.');
  const img = await decode(file);
  try {
    const size = fitWithin(img.width, img.height, PHOTO_MAX_SIDE);
    if (!size.width) throw new Error('The picture could not be read.');
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This phone cannot prepare the picture.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.drawImage(img.source, 0, 0, size.width, size.height);
    const at = new Map<number, string>();
    const encode = (q: number) => { const d = canvas.toDataURL('image/jpeg', q).replace(/^data:image\/jpeg;base64,/, ''); at.set(q, d); return base64Bytes(d); };
    const pick = pickQuality(encode);
    const data = at.get(pick.quality) ?? '';
    if (!data || pick.bytes > PHOTO_MAX_BYTES) throw new Error('The picture is too detailed to send. Take it again from a little further away.');
    return { data, mime: 'image/jpeg', width: size.width, height: size.height, bytes: pick.bytes };
  } finally { img.done(); }
}
