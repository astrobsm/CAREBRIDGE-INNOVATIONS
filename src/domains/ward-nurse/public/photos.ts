/**
 * A photo for the nurse link: the visit link's compressor (JPEG, at most
 * 1280 px, at most ~300 kB) and a 320 px thumbnail for the record's gallery
 * (patient_photos needs both). Browser only (canvas).
 */

import { compressPhoto, decode } from '../../home-care/visits/public/compress';
import { fitWithin } from '../../home-care/visits/photoRules';

export const THUMB_SIDE = 320;

export interface PreparedPhoto { data: string; thumb: string; width: number; height: number; bytes: number }

export async function makeThumb(file: Blob): Promise<string> {
  const img = await decode(file);
  try {
    const size = fitWithin(img.width, img.height, THUMB_SIDE);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, size.width);
    canvas.height = Math.max(1, size.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This phone cannot prepare the picture.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.7).replace(/^data:image\/jpeg;base64,/, '');
  } finally { img.done(); }
}

export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
  const full = await compressPhoto(file);
  const thumb = await makeThumb(file);
  return { data: full.data, thumb, width: full.width, height: full.height, bytes: full.bytes };
}
