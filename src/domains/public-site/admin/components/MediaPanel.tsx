/** Everything uploaded for the website: upload, describe (alt text) and remove. */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { Trash2 } from 'lucide-react';
import { deleteMedia, mediaRefOf, siteErrorMessage, updateMediaAlt, type MediaRow } from '../service';
import { IMAGE_MAX_SIDE, MAX_UPLOAD_BYTES, mb } from '../rules';
import { editBtn, MediaThumb, UploadButton } from './MediaField';

function MediaCard({ r, disabled, onChanged }: { r: MediaRow; disabled: boolean; onChanged: () => void }) {
  const [alt, setAlt] = useState(r.alt ?? '');
  return (
    <li className="rounded-xl border border-gray-200 bg-white overflow-hidden" data-testid="media-row">
      <MediaThumb media={mediaRefOf(r)} className="aspect-[4/3] w-full" />
      <div className="p-3 space-y-2">
        <p className="text-xs text-gray-500">{r.kind === 'image' ? 'Picture' : 'Video'} · {mb(r.bytes)}{r.width ? ` · ${r.width}×${r.height}` : ''}</p>
        <input className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm" placeholder="Describe it (for screen readers)" value={alt} maxLength={300} disabled={disabled}
          onChange={e => setAlt(e.target.value)}
          onBlur={async () => { if (alt === (r.alt ?? '')) return; try { await updateMediaAlt(r.id, alt); onChanged(); } catch (err) { toast.error(siteErrorMessage(err)); } }} />
        <button type="button" className={editBtn} disabled={disabled}
          onClick={async () => {
            if (!window.confirm('Remove this file? Anywhere on the website that still uses it will show nothing in its place.')) return;
            try { await deleteMedia(r); toast.success('Removed.'); onChanged(); } catch (err) { toast.error(siteErrorMessage(err)); }
          }}><Trash2 className="h-4 w-4" aria-hidden="true" />Remove</button>
      </div>
    </li>
  );
}

export default function MediaPanel({ rows, disabled, onChanged }: { rows: MediaRow[]; disabled: boolean; onChanged: () => void }) {
  return (
    <div className="space-y-4" data-testid="media-panel">
      <p className="text-sm text-gray-600">
        Pictures are shrunk on this device to at most {IMAGE_MAX_SIDE} px (with a small copy for phones) before they are uploaded.
        Videos are uploaded as they are: MP4, WebM or MOV, at most {mb(MAX_UPLOAD_BYTES)} each. Visitors download a video only when they press Play.
      </p>
      <div className="flex flex-wrap gap-2">
        <UploadButton kind="image" onDone={() => onChanged()} testId="media-upload-image" />
        <UploadButton kind="video" onDone={() => onChanged()} testId="media-upload-video" />
      </div>
      {rows.length === 0 && <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">Nothing uploaded yet.</p>}
      <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {rows.map(r => <MediaCard key={r.id} r={r} disabled={disabled} onChanged={onChanged} />)}
      </ul>
    </div>
  );
}
