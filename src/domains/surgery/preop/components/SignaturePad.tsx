/**
 * A finger / stylus signature pad on a canvas (pointer events, no library),
 * returning a PNG data URL, plus the thumbprint options for a patient who
 * cannot write: a camera photo of the thumbprint, or "thumbprint applied on
 * the printed copy".
 *
 * The drawing buffer follows the pad's LAYOUT size (offsetWidth/Height, which
 * a sheet's open animation does not distort) through a ResizeObserver, and
 * every pointer position is mapped by the ratio of buffer to on-screen size,
 * so the ink lands exactly under the finger at any size, zoom or rotation. A
 * resize redraws the signature already made instead of wiping it.
 *
 * Imported by public pages (home-care links): React and icons only.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Camera } from 'lucide-react';
import type { ConsentSignature } from '../types';

export interface SignatureValue {
  method: ConsentSignature['method'];
  imageDataUrl?: string;
}

/** Shrink a photo to at most `max` px on its long side (JPEG), so the signed PDF stays small. */
export async function downscaleImage(dataUrl: string, max = 900): Promise<string> {
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('Unreadable image')); img.src = dataUrl; });
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

/**
 * A pointer position in drawing-buffer pixels. `rect` is the canvas's
 * on-screen box (getBoundingClientRect, transforms included); the ratio
 * corrects for CSS stretching, zoom and animation.
 */
export function toBufferPoint(clientX: number, clientY: number, rect: { left: number; top: number; width: number; height: number }, bufferW: number, bufferH: number) {
  const sx = rect.width > 0 ? bufferW / rect.width : 1;
  const sy = rect.height > 0 ? bufferH / rect.height : 1;
  return {
    x: Math.min(bufferW, Math.max(0, (clientX - rect.left) * sx)),
    y: Math.min(bufferH, Math.max(0, (clientY - rect.top) * sy)),
  };
}

/** Buffer size for a layout size: sharp on high-DPI screens, capped at 2× to keep the PNG small. */
export function bufferSize(cssW: number, cssH: number, dpr: number) {
  const r = Math.min(2, Math.max(1, dpr || 1));
  return { w: Math.max(1, Math.round(cssW * r)), h: Math.max(1, Math.round(cssH * r)), ratio: r };
}

/** Where to redraw a saved signature in a buffer of another size: whole, centred, aspect kept. */
export function fitRect(imgW: number, imgH: number, boxW: number, boxH: number) {
  const s = Math.min(boxW / Math.max(1, imgW), boxH / Math.max(1, imgH));
  const w = imgW * s; const h = imgH * s;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

export default function SignaturePad({ label, value, onChange, allowThumbprint }: {
  label: string;
  value: SignatureValue;
  onChange: (v: SignatureValue) => void;
  allowThumbprint?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const ratio = useRef(1);
  const saved = useRef<string | undefined>(value.method === 'signature' ? value.imageDataUrl : undefined);
  const [hasInk, setHasInk] = useState(!!value.imageDataUrl && value.method === 'signature');

  useEffect(() => { if (value.method === 'signature') saved.current = value.imageDataUrl; }, [value.method, value.imageDataUrl]);

  const paint = useCallback((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    const src = saved.current;
    if (!src) return;
    const img = new Image();
    img.onload = () => {
      const f = fitRect(img.naturalWidth, img.naturalHeight, c.width, c.height);
      ctx.drawImage(img, f.x, f.y, f.w, f.h);
    };
    img.src = src;
  }, []);

  // Keep the buffer equal to the pad's layout size, now and on every resize.
  useEffect(() => {
    const c = canvas.current;
    if (!c || value.method !== 'signature') return;
    const fit = () => {
      if (drawing.current) return;
      const { w, h, ratio: r } = bufferSize(c.offsetWidth, c.offsetHeight, window.devicePixelRatio);
      ratio.current = r;
      if (c.width === w && c.height === h) return;
      c.width = w;
      c.height = h;
      paint(c);
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(c);
    window.addEventListener('orientationchange', fit);
    return () => { ro?.disconnect(); window.removeEventListener('orientationchange', fit); };
  }, [value.method, paint]);

  const pen = (ctx: CanvasRenderingContext2D) => {
    ctx.lineWidth = 2.4 * ratio.current;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111827';
    ctx.fillStyle = '#111827';
  };
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget;
    return toBufferPoint(e.clientX, e.clientY, c.getBoundingClientRect(), c.width, c.height);
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== undefined && e.button > 0) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* older browsers */ }
    drawing.current = true;
    const ctx = e.currentTarget.getContext('2d')!;
    pen(ctx);
    const p = point(e);
    last.current = p;
    ctx.beginPath();
    ctx.arc(p.x, p.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    dirty.current = true;
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    e.preventDefault();
    const ctx = e.currentTarget.getContext('2d')!;
    pen(ctx);
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    if (dirty.current && canvas.current) {
      const url = canvas.current.toDataURL('image/png');
      saved.current = url;
      setHasInk(true);
      onChange({ method: 'signature', imageDataUrl: url });
    }
  };
  const clear = () => {
    saved.current = undefined;
    const c = canvas.current;
    if (c) paint(c);
    dirty.current = false;
    setHasInk(false);
    onChange({ method: 'signature' });
  };
  const photo = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async ev => {
      try { onChange({ method: 'thumbprint_photo', imageDataUrl: await downscaleImage(String(ev.target?.result)) }); }
      catch { /* ignore an unreadable photo */ }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="border rounded-lg p-3 bg-white min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="text-sm font-semibold text-gray-800">{label}</span>
        {allowThumbprint && (
          <select value={value.method} onChange={e => onChange({ method: e.target.value as SignatureValue['method'] })}
            className="text-sm border rounded px-2 py-1.5 w-full sm:w-auto max-w-full" aria-label={`${label}: how`}>
            <option value="signature">Signature</option>
            <option value="thumbprint_photo">Thumbprint (photo)</option>
            <option value="thumbprint_on_paper">Thumbprint on the printed copy</option>
          </select>
        )}
      </div>
      {value.method === 'signature' && (
        <>
          <div className="relative">
            <canvas ref={canvas} className="block w-full h-44 sm:h-40 border border-dashed border-gray-400 rounded touch-none select-none bg-white cursor-crosshair"
              style={{ touchAction: 'none' }}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
              aria-label={`${label}: sign here`} />
            {/* The line to sign on; drawn over the canvas, not into the signature. */}
            <div aria-hidden="true" className="pointer-events-none absolute left-4 right-4 bottom-8 border-b border-gray-300" />
            {!hasInk && <span aria-hidden="true" className="pointer-events-none absolute left-4 bottom-2 text-xs text-gray-400">Sign above the line</span>}
          </div>
          <div className="flex justify-between items-center mt-1">
            <span className="text-xs text-gray-500">{hasInk ? 'Signed' : 'Sign with a finger or stylus'}</span>
            <button type="button" onClick={clear} className="min-h-[36px] px-2 text-sm text-gray-700 flex items-center gap-1"><Eraser className="w-4 h-4" />Clear</button>
          </div>
        </>
      )}
      {value.method === 'thumbprint_photo' && (
        <div>
          <label className="inline-flex items-center gap-2 text-sm text-blue-700 cursor-pointer min-h-[36px]">
            <Camera className="w-4 h-4" />{value.imageDataUrl ? 'Retake photo' : 'Take a photo of the thumbprint'}
            <input type="file" accept="image/*" capture="environment" className="hidden" onChange={e => photo(e.target.files?.[0])} />
          </label>
          {value.imageDataUrl && <img src={value.imageDataUrl} alt="Thumbprint" className="mt-2 h-24 border rounded" />}
        </div>
      )}
      {value.method === 'thumbprint_on_paper' && (
        <p className="text-xs text-gray-600">Print the blank copy, apply the thumbprint in the signature box, and upload the signed copy. A witness must sign below.</p>
      )}
    </div>
  );
}
