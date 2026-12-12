/**
 * A picture or video field: preview, Upload (shrunk on the device), Choose
 * from the uploads already made, Remove. The uploads list is shared through
 * MediaLibraryContext (WebsiteEditorPage loads it once).
 */
import { createContext, useContext, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Film, ImagePlus, Library, Trash2 } from 'lucide-react';
import { Sheet } from '../../../../components/motion';
import { imageSources, storageUrl } from '../../content/media';
import type { MediaKind, MediaRef } from '../../content/schema';
import { mediaRefOf, siteErrorMessage, uploadMedia, type Actor, type MediaRow } from '../service';
import { MAX_UPLOAD_BYTES, mb } from '../rules';

export interface MediaLibrary {
  rows: MediaRow[];
  supabaseUrl: string;
  actor: Actor;
  disabled: boolean;
  onUploaded: (row: MediaRow) => void;
}
export const MediaLibraryContext = createContext<MediaLibrary>({ rows: [], supabaseUrl: '', actor: {}, disabled: true, onUploaded: () => undefined });

export const editBtn = 'inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50';

export function MediaThumb({ media, className = '' }: { media: MediaRef | null; className?: string }) {
  const { supabaseUrl } = useContext(MediaLibraryContext);
  if (!media) return <span className={`inline-flex items-center justify-center bg-gray-100 text-xs text-gray-400 ${className}`}>None</span>;
  if (media.kind === 'video') {
    const poster = media.poster ? storageUrl(supabaseUrl, media.poster) : null;
    return (
      <span className={`relative inline-flex items-center justify-center overflow-hidden bg-gray-900 ${className}`}>
        {poster && <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" loading="lazy" />}
        <Film className="relative h-6 w-6 text-white" aria-hidden="true" />
      </span>
    );
  }
  const s = imageSources(media, supabaseUrl);
  return (
    <span className={`inline-flex items-center justify-center overflow-hidden bg-gray-100 ${className}`}>
      {s ? <img src={s.src} alt={media.alt ?? ''} className="h-full w-full object-cover" loading="lazy" /> : <span className="text-xs text-gray-400">?</span>}
    </span>
  );
}

/** Upload button: returns the new upload through onDone. */
export function UploadButton({ kind, onDone, label, testId }: { kind: MediaKind; onDone: (row: MediaRow) => void; label?: string; testId?: string }) {
  const lib = useContext(MediaLibraryContext);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <label className={`${editBtn} cursor-pointer ${lib.disabled || busy ? 'opacity-50 pointer-events-none' : ''}`}>
      {kind === 'image' ? <ImagePlus className="h-4 w-4" aria-hidden="true" /> : <Film className="h-4 w-4" aria-hidden="true" />}
      {busy ? (kind === 'image' ? 'Preparing and uploading…' : 'Uploading the video…') : label ?? (kind === 'image' ? 'Upload picture' : 'Upload video')}
      <input
        ref={input}
        type="file"
        className="sr-only"
        accept={kind === 'image' ? 'image/jpeg,image/png,image/webp' : 'video/mp4,video/webm,video/quicktime'}
        disabled={lib.disabled || busy}
        data-testid={testId}
        onChange={async e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          setBusy(true);
          try {
            const row = await uploadMedia(f, kind, lib.actor);
            lib.onUploaded(row);
            onDone(row);
            toast.success(kind === 'image' ? 'Picture uploaded.' : 'Video uploaded.');
          } catch (err) {
            toast.error(siteErrorMessage(err), { duration: 8000 });
          } finally {
            setBusy(false);
          }
        }}
      />
    </label>
  );
}

export function LibrarySheet({ kind, onPick, onClose }: { kind: MediaKind; onPick: (ref: MediaRef) => void; onClose: () => void }) {
  const lib = useContext(MediaLibraryContext);
  const rows = lib.rows.filter(r => r.kind === kind);
  return (
    <Sheet onClose={onClose} label={kind === 'image' ? 'Choose a picture' : 'Choose a video'} size="lg">
      {close => (
        <div className="p-4 sm:p-6 space-y-4">
          <h2 className="text-lg font-semibold">{kind === 'image' ? 'Choose a picture' : 'Choose a video'}</h2>
          {rows.length === 0 && <p className="text-sm text-gray-600">Nothing uploaded yet. Use Upload instead.</p>}
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {rows.map(r => (
              <li key={r.id}>
                <button type="button" className="block w-full rounded-lg border border-gray-200 overflow-hidden text-left hover:ring-2 hover:ring-blue-500" onClick={() => { onPick(mediaRefOf(r)); close(); }}>
                  <MediaThumb media={mediaRefOf(r)} className="aspect-[4/3] w-full" />
                  <span className="block px-2 py-1 text-xs text-gray-600 truncate">{r.alt || new Date(r.created_at).toLocaleDateString()}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className={editBtn} onClick={close}>Cancel</button>
        </div>
      )}
    </Sheet>
  );
}

export default function MediaField({ label, help, kind, value, onChange, testId }: {
  label: string; help?: string; kind: MediaKind; value: MediaRef | null; onChange: (v: MediaRef | null) => void; testId?: string;
}) {
  const lib = useContext(MediaLibraryContext);
  const [picking, setPicking] = useState(false);
  return (
    <div className="space-y-1.5" data-testid={testId}>
      <p className="text-sm font-medium text-gray-800">{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        <MediaThumb media={value} className="h-16 w-24 rounded-lg border border-gray-200" />
        <UploadButton kind={kind} onDone={row => onChange(mediaRefOf(row))} label={value ? 'Replace' : undefined} testId={testId ? `${testId}-upload` : undefined} />
        <button type="button" className={editBtn} disabled={lib.disabled} onClick={() => setPicking(true)}><Library className="h-4 w-4" aria-hidden="true" />Choose</button>
        {value && <button type="button" className={editBtn} disabled={lib.disabled} onClick={() => onChange(null)}><Trash2 className="h-4 w-4" aria-hidden="true" />Remove</button>}
      </div>
      {help && <p className="text-xs text-gray-500">{help}</p>}
      {kind === 'video' && <p className="text-xs text-gray-500">MP4, WebM or MOV, at most {mb(MAX_UPLOAD_BYTES)}. Visitors download it only when they press Play.</p>}
      {picking && <LibrarySheet kind={kind} onPick={onChange} onClose={() => setPicking(false)} />}
    </div>
  );
}
