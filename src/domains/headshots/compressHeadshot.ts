/**
 * Turns a picture from the camera or the gallery into a headshot on the
 * phone: the centre 3:4 portrait, at most 600 px tall, JPEG, quality stepped
 * down until it is at most about 80 kB (headshotRules.ts). The camera's own
 * orientation is applied. Browser only (canvas).
 */

import { base64Bytes, pickQuality } from '../home-care/visits/photoRules';
import { decode } from '../home-care/visits/public/compress';
import {
  HEADSHOT_MAX_BYTES, HEADSHOT_QUALITIES, HEADSHOT_TARGET_BYTES, headshotOutputSize, portraitCrop, type HeadshotPayload,
} from './headshotRules';

export interface CompressedHeadshot extends HeadshotPayload { mime: 'image/jpeg'; width: number; height: number; bytes: number }

export async function compressHeadshot(file: Blob): Promise<CompressedHeadshot> {
  if (!/^image\//.test(file.type || 'image/')) throw new Error('That file is not a picture.');
  const img = await decode(file);
  try {
    const crop = portraitCrop(img.width, img.height);
    const size = headshotOutputSize(crop.sw, crop.sh);
    if (!size.width) throw new Error('The picture could not be read.');
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This phone cannot prepare the picture.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, size.width, size.height);
    const at = new Map<number, string>();
    const encode = (q: number) => { const d = canvas.toDataURL('image/jpeg', q).replace(/^data:image\/jpeg;base64,/, ''); at.set(q, d); return base64Bytes(d); };
    const pick = pickQuality(encode, HEADSHOT_TARGET_BYTES, HEADSHOT_QUALITIES);
    const data = at.get(pick.quality) ?? '';
    if (!data || pick.bytes > HEADSHOT_MAX_BYTES) throw new Error('The picture is too detailed. Take it again against a plain wall.');
    return { data, mime: 'image/jpeg', width: size.width, height: size.height, bytes: pick.bytes };
  } finally { img.done(); }
}
