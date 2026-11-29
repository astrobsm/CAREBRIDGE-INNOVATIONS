/**
 * A finger / stylus signature pad on a canvas (pointer events, no library),
 * returning a PNG data URL, plus the thumbprint options for a patient who
 * cannot write: a camera photo of the thumbprint, or "thumbprint applied on
 * the printed copy".
 */
import { useEffect, useRef, useState } from 'react';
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

export default function SignaturePad({ label, value, onChange, allowThumbprint }: {
  label: string;
  value: SignatureValue;
  onChange: (v: SignatureValue) => void;
  allowThumbprint?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  const [hasInk, setHasInk] = useState(!!value.imageDataUrl && value.method === 'signature');

  useEffect(() => {
    const c = canvas.current;
    if (!c || value.method !== 'signature') return;
    // Match the drawing buffer to the displayed size (sharp on high-DPI screens).
    const r = c.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.max(1, Math.round(r.width * dpr));
    c.height = Math.max(1, Math.round(r.height * dpr));
    const ctx = c.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111827';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, r.width, r.height);
  }, [value.method]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = e.currentTarget.getContext('2d')!;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext('2d')!;
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    dirty.current = true;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (dirty.current && canvas.current) {
      setHasInk(true);
      onChange({ method: 'signature', imageDataUrl: canvas.current.toDataURL('image/png') });
    }
  };
  const clear = () => {
    const c = canvas.current;
    if (c) {
      const ctx = c.getContext('2d')!;
      const r = c.getBoundingClientRect();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, r.width, r.height);
    }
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
    <div className="border rounded-lg p-3 bg-white">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-sm font-semibold text-gray-800">{label}</span>
        {allowThumbprint && (
          <select value={value.method} onChange={e => onChange({ method: e.target.value as SignatureValue['method'] })}
            className="text-xs border rounded px-2 py-1" aria-label={`${label}: how`}>
            <option value="signature">Signature</option>
            <option value="thumbprint_photo">Thumbprint (photo)</option>
            <option value="thumbprint_on_paper">Thumbprint on the printed copy</option>
          </select>
        )}
      </div>
      {value.method === 'signature' && (
        <>
          <canvas ref={canvas} className="w-full h-32 border border-dashed border-gray-400 rounded touch-none bg-white"
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} aria-label={`${label}: sign here`} />
          <div className="flex justify-between items-center mt-1">
            <span className="text-xs text-gray-500">{hasInk ? 'Signed' : 'Sign with a finger or stylus'}</span>
            <button type="button" onClick={clear} className="text-xs text-gray-600 flex items-center gap-1"><Eraser className="w-3 h-3" />Clear</button>
          </div>
        </>
      )}
      {value.method === 'thumbprint_photo' && (
        <div>
          <label className="inline-flex items-center gap-2 text-sm text-blue-700 cursor-pointer">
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
