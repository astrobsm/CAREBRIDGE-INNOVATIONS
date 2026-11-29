/**
 * Photos on the public ward-round page: redrawn on a canvas as JPEG (which
 * also drops EXIF such as GPS), stepping down size and quality until the
 * base64 fits the server's per-photo limit. Self-contained: the public page
 * must not import the EMR.
 */

import { LIMITS } from '../types';

export type Draw = (dataUrl: string, maxEdge: number, quality: number) => Promise<{ dataUrl: string; width: number; height: number }>;

/** Sizes and qualities tried in order. */
export const LADDER: Array<{ edge: number; quality: number }> = [
  { edge: 1280, quality: 0.8 },
  { edge: 1280, quality: 0.65 },
  { edge: 1024, quality: 0.6 },
  { edge: 800, quality: 0.55 },
  { edge: 640, quality: 0.5 },
];

export const drawOnCanvas: Draw = (dataUrl, maxEdge, quality) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) { reject(new Error('No canvas')); return; }
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    resolve({ dataUrl: canvas.toDataURL('image/jpeg', quality), width, height });
  };
  img.onerror = () => reject(new Error('This image could not be read.'));
  img.src = dataUrl;
});

/** Compress until it fits (base64 ≤ maxChars), or throw. */
export async function fitPhoto(src: string, draw: Draw = drawOnCanvas, maxChars: number = LIMITS.photoChars): Promise<{ data: string; width: number; height: number }> {
  for (const step of LADDER) {
    const out = await draw(src, step.edge, step.quality);
    const data = out.dataUrl.replace(/^data:image\/jpeg;base64,/, '');
    if (data === out.dataUrl || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error('This image could not be converted.');
    if (data.length <= maxChars) return { data, width: out.width, height: out.height };
  }
  throw new Error('This photo is too large even after compression.');
}

export const readFile = (file: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error('The file could not be read.'));
  r.readAsDataURL(file);
});
