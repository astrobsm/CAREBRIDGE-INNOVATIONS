/**
 * Pictures for the card, made on the device (browser only, canvas):
 *   the card photo   the person's headshot as a small 3:4 JPEG (300 x 400,
 *                    under ~55 000 base64 characters), copied onto the card
 *                    so the printed card and the verify page keep the photo
 *                    it was issued with;
 *   logo, signature  uploaded in the card settings: PNG (transparency kept),
 *                    at most 600 px, under the settings' size limit.
 */

import { decode } from '../home-care/visits/public/compress';
import { portraitCrop } from '../headshots/headshotRules';
import type { CardPhoto } from './service';
import { CARD_IMAGE_MAX_CHARS } from './settings';

const CARD_PHOTO_W = 300;
const CARD_PHOTO_H = 400;
const CARD_PHOTO_MAX_CHARS = 55_000;

async function loadImage(src: string): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  if (/^data:/.test(src)) {
    const img = new Image();
    img.src = src;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => undefined };
  }
  // An older https photo address: fetched once (it must allow it).
  const res = await fetch(src, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error('The photo could not be downloaded.');
  return decode(await res.blob());
}

/** The headshot (data URL or https address) as the card's photo. */
export async function cardPhotoFrom(src: string): Promise<CardPhoto> {
  const img = await loadImage(src);
  try {
    const crop = portraitCrop(img.width, img.height, CARD_PHOTO_W / CARD_PHOTO_H);
    if (!crop.sw) throw new Error('The photo could not be read.');
    const canvas = document.createElement('canvas');
    canvas.width = CARD_PHOTO_W;
    canvas.height = CARD_PHOTO_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This device cannot prepare the photo.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, CARD_PHOTO_W, CARD_PHOTO_H);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, CARD_PHOTO_W, CARD_PHOTO_H);
    for (const q of [0.88, 0.8, 0.72, 0.64, 0.56, 0.48, 0.4]) {
      const data = canvas.toDataURL('image/jpeg', q).replace(/^data:image\/jpeg;base64,/, '');
      if (data.length <= CARD_PHOTO_MAX_CHARS) return { mime: 'image/jpeg', data, width: CARD_PHOTO_W, height: CARD_PHOTO_H };
    }
    throw new Error('The photo is too detailed for the card. Ask for a new one against a plain wall.');
  } finally { img.done(); }
}

/** An uploaded logo or signature as a small PNG data URL (JPEG on white if the PNG is too large). */
export async function settingsImageFrom(file: Blob, maxW: number, maxH: number): Promise<string> {
  if (!/^image\//.test(file.type || 'image/')) throw new Error('That file is not a picture.');
  const img = await decode(file);
  try {
    let scale = Math.min(1, maxW / img.width, maxH / img.height);
    for (let attempt = 0; attempt < 4; attempt++) {
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('This device cannot prepare the picture.');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img.source, 0, 0, w, h);
      const png = canvas.toDataURL('image/png');
      if (png.length <= CARD_IMAGE_MAX_CHARS) return png;
      const flat = document.createElement('canvas');
      flat.width = w;
      flat.height = h;
      const f = flat.getContext('2d')!;
      f.fillStyle = '#fff';
      f.fillRect(0, 0, w, h);
      f.drawImage(canvas, 0, 0);
      const jpg = flat.toDataURL('image/jpeg', 0.85);
      if (jpg.length <= CARD_IMAGE_MAX_CHARS) return jpg;
      scale *= 0.7;
    }
    throw new Error('The picture is too large. Use a smaller or simpler image.');
  } finally { img.done(); }
}
