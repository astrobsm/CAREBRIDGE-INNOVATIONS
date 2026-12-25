/**
 * "Photo series": a full-screen in-app camera on one patient. Take photo after
 * photo without leaving; each is compressed as soon as it is taken (long edge
 * ≤ 1280 px, ≤ ~200 KB), only the compressed copy is kept, and the whole
 * series is saved to this patient (no name to type), marked "to analyse".
 * Falls back to the phone's own camera / file picker when the camera cannot
 * open here. The camera is released on close and while the page is hidden.
 * Loaded lazily from the patient page.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, Flashlight, ImagePlus, X } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { compressOnCanvas } from '../../review-share/photoCompress';
import { PHOTO_KIND_LABEL, SERIES_KINDS, type PhotoKind } from '../records';
import { SERIES_MAX_EDGE, SERIES_MAX_PHOTOS } from '../gallery';
import { readFileAsDataUrl, savePhotos } from '../photoService';
import { compressSeriesShot, seriesProblem, seriesRoom, seriesRows, type SeriesShot } from '../series';
import { ConsentCheckbox } from './PhotoCapture';

export interface SeriesPatient {
  id: string;
  name: string;
  hospitalNumber?: string;
  hospitalId?: string;
}

const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/** Smaller than this, the frame is not a usable photo (the camera is still starting). */
export const MIN_FRAME_EDGE = 320;

type FrameSource = CanvasImageSource & { width?: number; height?: number; videoWidth?: number; videoHeight?: number };

/** Draw a frame at most SERIES_MAX_EDGE on its long edge (never the full sensor size); null if it is too small to be a photo. */
function drawScaled(frame: FrameSource, w: number, h: number): string | null {
  if (Math.max(w, h) < MIN_FRAME_EDGE) return null;
  const scale = Math.min(1, SERIES_MAX_EDGE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9);
}

type ImageCaptureLike = { grabFrame: () => Promise<ImageBitmap> };
type ImageCaptureCtor = new (track: MediaStreamTrack) => ImageCaptureLike;

/**
 * The current frame, straight from the camera track where the browser can
 * (ImageCapture: the track's own resolution), else from the video element.
 */
async function grabFrame(video: HTMLVideoElement, track: MediaStreamTrack | undefined): Promise<string | null> {
  const Ctor = (globalThis as unknown as { ImageCapture?: ImageCaptureCtor }).ImageCapture;
  if (Ctor && track && track.readyState === 'live') {
    try {
      const bmp = await new Ctor(track).grabFrame();
      try { const out = drawScaled(bmp, bmp.width, bmp.height); if (out) return out; } finally { bmp.close(); }
    } catch { /* fall back to the video element */ }
  }
  return drawScaled(video, video.videoWidth || 0, video.videoHeight || 0);
}

/** The torch is not in the DOM types yet; Chrome on Android reports and accepts it. */
type TorchTrack = Omit<MediaStreamTrack, 'getCapabilities'> & { getCapabilities?: () => { torch?: boolean } };

const PhotoSeriesCamera: React.FC<{ patient: SeriesPatient; onClose: () => void }> = ({ patient, onClose }) => {
  const { user } = useAuth();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [live, setLive] = useState(false);
  const [cameraProblem, setCameraProblem] = useState('');
  const [shots, setShots] = useState<SeriesShot[]>([]);
  const [busy, setBusy] = useState(0);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [kind, setKind] = useState<PhotoKind>('clinical');
  const [bodySite, setBodySite] = useState('');
  const [caption, setCaption] = useState('');
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Each start/stop bumps the generation: a camera that opens after the
  // screen closed (or after a newer start) is stopped at once, never leaked.
  const generation = useRef(0);
  const starting = useRef(false);

  const stop = useCallback(() => {
    generation.current += 1;
    stream.current?.getTracks().forEach(t => t.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setLive(false);
    setTorch(null);
  }, []);

  const start = useCallback(async () => {
    if (stream.current || starting.current) return;
    if (!navigator.mediaDevices?.getUserMedia) { setCameraProblem('This browser cannot open the camera here. Use "Add from the phone camera" below.'); return; }
    starting.current = true;
    const mine = ++generation.current;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (mine !== generation.current) { s.getTracks().forEach(t => t.stop()); return; }
      stream.current = s;
      const track = s.getVideoTracks()[0] as unknown as TorchTrack | undefined;
      // The phone took the camera back (a call, another app): say so, and reopen when asked.
      (track as unknown as MediaStreamTrack | undefined)?.addEventListener('ended', () => {
        if (stream.current !== s) return;
        stream.current = null;
        if (video.current) video.current.srcObject = null;
        setLive(false);
        setCameraProblem('The camera stopped. Tap "Reopen the camera", or use "Add from the phone camera" below.');
      });
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); }
      // Closed, restarted or ended while the preview was starting: leave that state alone.
      if (mine !== generation.current || stream.current !== s) return;
      setTorch(track?.getCapabilities?.().torch ? false : null);
      setLive(true);
      setCameraProblem('');
    } catch {
      if (mine === generation.current) setCameraProblem('The camera could not be opened (permission refused, or in use by another app). Use "Add from the phone camera" below.');
    } finally {
      starting.current = false;
    }
  }, []);

  // Open on mount; release on close and while the page is hidden.
  useEffect(() => {
    void start();
    const onVisible = () => { if (document.visibilityState === 'hidden') stop(); else void start(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { document.removeEventListener('visibilitychange', onVisible); stop(); };
  }, [start, stop]);

  const room = seriesRoom(shots.length);

  const add = async (src: string) => {
    setBusy(n => n + 1);
    try {
      const shot = await compressSeriesShot(src, compressOnCanvas);
      setShots(prev => (prev.length >= SERIES_MAX_PHOTOS ? prev : [...prev, shot]));
      setError('');
    } catch (e) {
      toast.error(messageOf(e, 'The photo could not be kept'));
    } finally {
      setBusy(n => n - 1);
    }
  };

  const shoot = async () => {
    if (!video.current || !live) return;
    if (room.full) { toast.error(room.full); return; }
    try {
      const frame = await grabFrame(video.current, stream.current?.getVideoTracks()[0]);
      if (!frame) { toast.error('The camera is still starting. Try again in a moment.'); return; }
      await add(frame);
    } catch (e) { toast.error(messageOf(e, 'The photo could not be taken')); }
  };

  const pickFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const f of Array.from(files).slice(0, room.left)) {
      try { await add(await readFileAsDataUrl(f)); } catch (e) { toast.error(messageOf(e, 'The photo could not be read')); }
    }
    if (files.length > room.left) toast.error(`Only ${room.left} more photo${room.left === 1 ? '' : 's'} fit in this series.`);
    if (fileInput.current) fileInput.current.value = '';
  };

  const toggleTorch = async () => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try { await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); } catch { setTorch(null); }
  };

  const close = () => {
    if (shots.length && !window.confirm(`Discard ${shots.length} photo${shots.length === 1 ? '' : 's'} not yet saved?`)) return;
    stop();
    onClose();
  };

  const save = async () => {
    setError('');
    if (!user) { setError('Sign in to save photos'); return; }
    const details = { patientId: patient.id, hospitalId: patient.hospitalId, kind, bodySite, caption, consentForPhotography: consent };
    const problem = seriesProblem(shots, details);
    if (problem) { setError(problem); return; }
    setSaving(true);
    try {
      await savePhotos(seriesRows(shots, details, user), user);
      toast.success(`${shots.length} photo${shots.length === 1 ? '' : 's'} saved to ${patient.name}. They are in the To analyse list on the Wounds & photos tab.`);
      stop();
      onClose();
    } catch (e) {
      setError(messageOf(e, 'The photos could not be saved. They are still here; try again.'));
    } finally {
      setSaving(false);
    }
  };

  const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm';

  return (
    <div className="fixed inset-0 z-[90] bg-black flex flex-col" role="dialog" aria-modal="true" aria-label={`Photo series for ${patient.name}`} data-testid="photo-series">
      <header className="flex items-center gap-3 px-3 py-2 bg-gray-900 text-white">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold truncate" data-testid="photo-series-patient">{patient.name}</p>
          {patient.hospitalNumber && <p className="text-xs text-gray-300 truncate">{patient.hospitalNumber}</p>}
        </div>
        <span className="text-sm tabular-nums" aria-live="polite" data-testid="photo-series-count">{shots.length} / {SERIES_MAX_PHOTOS}{busy ? ' · keeping…' : ''}</span>
        <button type="button" onClick={close} className="p-2 -mr-1 rounded-full hover:bg-white/10" aria-label="Close the camera"><X size={22} /></button>
      </header>

      <div className="relative flex-1 min-h-0 bg-black">
        <video ref={video} playsInline muted className={`h-full w-full object-contain ${live ? '' : 'hidden'}`} aria-label="Camera view" />
        {!live && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-gray-200">
            {cameraProblem || 'Opening the camera…'}
          </div>
        )}
        {live && torch !== null && (
          <button type="button" onClick={() => void toggleTorch()} aria-pressed={torch} className="absolute top-3 right-3 rounded-full bg-black/50 p-3 text-white" aria-label={torch ? 'Turn the light off' : 'Turn the light on'}>
            <Flashlight size={20} />
          </button>
        )}
      </div>

      {shots.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto px-3 py-2 bg-gray-900" aria-label="Photos in this series">
          {shots.map((s, i) => (
            <li key={s.id} className="relative flex-none">
              <img src={s.thumbDataUrl} alt={`Photo ${i + 1}`} className="h-16 w-16 rounded-md object-cover border border-gray-700" />
              <button type="button" onClick={() => setShots(prev => prev.filter(x => x.id !== s.id))} aria-label={`Remove photo ${i + 1}`}
                className="absolute -top-1.5 -right-1.5 rounded-full bg-white p-0.5 text-gray-800 shadow"><X size={12} /></button>
            </li>
          ))}
        </ul>
      )}

      <div className="bg-gray-900 px-3 pb-3 pt-2 flex items-center justify-center gap-6">
        <button type="button" onClick={() => fileInput.current?.click()} disabled={!!room.full} className="rounded-full bg-white/10 p-3 text-white disabled:opacity-40" aria-label="Add from the phone camera or files">
          <ImagePlus size={22} />
        </button>
        <button type="button" onClick={() => void shoot()} disabled={!live || !!room.full} data-testid="photo-series-shutter"
          className="h-16 w-16 rounded-full border-4 border-white bg-white/20 active:bg-white/60 disabled:opacity-40 inline-flex items-center justify-center text-white" aria-label="Take photo">
          <Camera size={26} />
        </button>
        <span className="w-12" aria-hidden="true" />
        <input ref={fileInput} type="file" accept="image/*" capture="environment" multiple className="hidden"
          aria-label="Add from the phone camera or files" onChange={e => void pickFiles(e.target.files)} data-testid="photo-series-files" />
      </div>
      {!live && (
        <div className="bg-gray-900 px-3 pb-2 flex justify-center gap-4">
          {cameraProblem && <button type="button" onClick={() => { setCameraProblem(''); void start(); }} className="text-sm text-sky-300 underline">Reopen the camera</button>}
          <button type="button" onClick={() => fileInput.current?.click()} className="text-sm text-sky-300 underline">Add from the phone camera</button>
        </div>
      )}

      <form className="bg-white max-h-[45vh] overflow-y-auto p-3 space-y-2" onSubmit={e => { e.preventDefault(); void save(); }}>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-gray-700">Kind
            <select className={field} value={kind} onChange={e => setKind(e.target.value as PhotoKind)}>
              {SERIES_KINDS.map(k => <option key={k} value={k}>{PHOTO_KIND_LABEL[k]}</option>)}
            </select>
          </label>
          <label className="text-xs text-gray-700">Site (optional)
            <input className={field} value={bodySite} onChange={e => setBodySite(e.target.value)} placeholder="e.g. left heel" maxLength={120} />
          </label>
        </div>
        <label className="block text-xs text-gray-700">Note for every photo (optional)
          <input className={field} value={caption} onChange={e => setCaption(e.target.value)} placeholder="e.g. before dressing change" maxLength={200} />
        </label>
        <ConsentCheckbox checked={consent} onChange={v => { setConsent(v); setError(''); }} />
        {room.full && <p className="text-xs text-amber-700" role="status">{room.full}</p>}
        {error && <p className="text-xs text-red-700" role="alert">{error}</p>}
        <button type="submit" disabled={saving || busy > 0 || !shots.length} data-testid="photo-series-save"
          className="w-full min-h-[48px] rounded-xl bg-rose-600 text-white font-semibold disabled:opacity-50">
          {saving ? 'Saving…' : busy ? 'Keeping the last photo…' : `Save ${shots.length} photo${shots.length === 1 ? '' : 's'}`}
        </button>
        <p className="text-[11px] text-gray-500">Each photo is kept at up to 1280 px (about 200 KB). Saved photos go to this patient and wait in the To analyse list.</p>
      </form>
    </div>
  );
};

export default PhotoSeriesCamera;
