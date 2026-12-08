/**
 * Take or choose a headshot: the guidance, a 3:4 preview, "Take a photo"
 * (the front camera on a phone) and "Choose a photo". The picture is cropped
 * and shrunk on the phone (compressHeadshot.ts) before anything is kept.
 *
 * No EMR imports: used by the public pages (join form, team links) and the app.
 */
import { useId, useState } from 'react';
import { Camera, ImagePlus, UserRound } from 'lucide-react';
import { compressHeadshot } from './compressHeadshot';
import { HEADSHOT_GUIDANCE, headshotToDataUrl, type HeadshotPayload } from './headshotRules';

export type CompressHeadshot = (file: Blob) => Promise<HeadshotPayload>;

const btn = 'inline-flex items-center justify-center gap-2 min-h-[44px] px-3 rounded-xl border text-sm font-semibold';

export default function HeadshotCapture({ value, onChange, current, compress = compressHeadshot, required, label = 'Your photo', testId = 'headshot' }: {
  value: HeadshotPayload | null;
  onChange: (v: HeadshotPayload | null) => void;
  /** A photo already on file (shown until a new one is taken). */
  current?: string | null;
  compress?: CompressHeadshot;
  required?: boolean;
  label?: string;
  testId?: string;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const src = value ? headshotToDataUrl(value) : current ?? null;

  const take = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const { mime, data, width, height } = await compress(file);
      onChange({ mime, data, width, height });
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The picture could not be used. Try another one.');
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2" data-testid={testId}>
      <p className="text-sm font-medium text-gray-800">{label}{required ? <span className="text-red-700"> *</span> : null}</p>
      <div className="flex gap-3 items-start">
        <div className="w-24 flex-none aspect-[3/4] rounded-lg border border-gray-300 bg-gray-50 overflow-hidden flex items-center justify-center">
          {src ? <img src={src} alt="Your headshot" className="w-full h-full object-cover" data-testid={`${testId}-preview`} />
            : <UserRound size={40} className="text-gray-400" aria-hidden="true" />}
        </div>
        <ul className="text-xs text-gray-700 list-disc pl-4 space-y-0.5">
          {HEADSHOT_GUIDANCE.map(g => <li key={g}>{g}</li>)}
        </ul>
      </div>
      <div className="flex flex-wrap gap-2">
        <label htmlFor={`${id}-cam`} className={`${btn} bg-teal-800 border-teal-800 text-white cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
          <Camera size={18} aria-hidden="true" /> {src ? 'Take again' : 'Take a photo'}
        </label>
        <input id={`${id}-cam`} type="file" accept="image/*" capture="user" className="sr-only" disabled={busy}
          onChange={e => { void take(e.target.files?.[0]); e.target.value = ''; }} data-testid={`${testId}-camera`} />
        <label htmlFor={`${id}-file`} className={`${btn} bg-white border-gray-300 text-gray-800 cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
          <ImagePlus size={18} aria-hidden="true" /> Choose a photo
        </label>
        <input id={`${id}-file`} type="file" accept="image/jpeg,image/png,image/webp,image/*" className="sr-only" disabled={busy}
          onChange={e => { void take(e.target.files?.[0]); e.target.value = ''; }} data-testid={`${testId}-file`} />
      </div>
      {busy && <p className="text-xs text-gray-600" role="status">Preparing the photo…</p>}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
    </div>
  );
}
