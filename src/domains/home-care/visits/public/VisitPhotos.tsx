/**
 * Photos on the visit page: up to 4 for the visit being recorded (wound,
 * dressing, meal...), each with a kind and a short caption. "Take photo"
 * opens the back camera; "Upload from device" picks from the gallery. The
 * photo is shrunk on the phone and kept there (IndexedDB) until the visit is
 * sent; then it follows.
 */

import { useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { MAX_PHOTOS_PER_VISIT, PHOTO_CAPTION_MAX, PHOTO_KINDS, PHOTO_KIND_LABEL, type PhotoKind } from '../photoRules';
import type { PendingPhoto } from './photoQueue';

const chip = 'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50';

export function PhotoThumb({ p }: { p: Pick<PendingPhoto, 'mime' | 'data' | 'caption' | 'kind'> }) {
  return <img src={`data:${p.mime};base64,${p.data}`} alt={p.caption || PHOTO_KIND_LABEL[p.kind as PhotoKind] || 'Photo'} className="h-20 w-20 rounded-lg border object-cover bg-gray-100" />;
}

export default function VisitPhotos({ photos, onAdd, onChange, onRemove, busy }: {
  photos: PendingPhoto[];
  onAdd: (file: File) => Promise<void>;
  onChange: (p: PendingPhoto) => void;
  onRemove: (p: PendingPhoto) => void;
  busy?: boolean;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = photos.length >= MAX_PHOTOS_PER_VISIT;

  const pick = async (files: FileList | null) => {
    const list = Array.from(files ?? []).slice(0, MAX_PHOTOS_PER_VISIT - photos.length);
    if (!list.length) return;
    setWorking(true); setError(null);
    try { for (const f of list) await onAdd(f); }
    catch (e) { setError(e instanceof Error ? e.message : 'The picture could not be added.'); }
    finally {
      setWorking(false);
      if (camera.current) camera.current.value = '';
      if (gallery.current) gallery.current.value = '';
    }
  };

  return (
    <fieldset className="space-y-2" data-testid="hcv-photos">
      <legend className="text-base font-semibold text-gray-900">Photos (optional, up to {MAX_PHOTOS_PER_VISIT})</legend>
      <p className="text-xs text-gray-600">Wound, dressing, meals, skin... Ask permission before photographing the patient; avoid faces. Photos are made smaller on the phone and sent with the visit.</p>
      {photos.map(p => (
        <div key={p.key} className={`flex gap-2 rounded-lg border p-2 ${p.error ? 'border-red-300 bg-red-50' : 'border-gray-200'}`} data-testid="hcv-photo">
          <PhotoThumb p={p} />
          <div className="flex-1 space-y-1">
            <select className="w-full rounded-lg border border-gray-300 px-2 min-h-[40px] text-sm" value={p.kind} aria-label="What the photo shows"
              onChange={e => onChange({ ...p, kind: e.target.value as PhotoKind })}>
              {PHOTO_KINDS.map(k => <option key={k} value={k}>{PHOTO_KIND_LABEL[k]}</option>)}
            </select>
            <input className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm" value={p.caption} maxLength={PHOTO_CAPTION_MAX} placeholder="Short caption (optional)"
              aria-label="Caption" onChange={e => onChange({ ...p, caption: e.target.value })} />
            {p.error && <p className="text-xs text-red-800">{p.error}</p>}
          </div>
          <button type="button" className="self-start p-2 text-gray-600" aria-label="Remove photo" onClick={() => onRemove(p)}><Trash2 size={18} /></button>
        </div>
      ))}
      {!full && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={chip} disabled={busy || working} onClick={() => camera.current?.click()} data-testid="hcv-photo-camera"><Camera size={18} />Take photo</button>
          <button type="button" className={chip} disabled={busy || working} onClick={() => gallery.current?.click()} data-testid="hcv-photo-upload"><ImagePlus size={18} />Upload from device</button>
          <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => void pick(e.target.files)} aria-hidden="true" tabIndex={-1} />
          <input ref={gallery} type="file" accept="image/jpeg,image/png,image/webp,image/*" multiple className="hidden" onChange={e => void pick(e.target.files)} aria-hidden="true" tabIndex={-1} />
        </div>
      )}
      {working && <p className="text-xs text-gray-600" role="status">Preparing the photo…</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </fieldset>
  );
}
