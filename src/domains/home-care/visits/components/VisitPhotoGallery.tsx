/**
 * The photos a team member added to a visit, for the coordinator: from the
 * device cache, the images fetched from the cloud the first time they are
 * shown (then kept on this device).
 */
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../../database';
import { PHOTO_KIND_LABEL, type PhotoKind } from '../photoRules';
import { loadPhotoImages } from '../visitService';
import type { HomeCareVisitPhoto } from '../visitTypes';

export const photoLabel = (p: Pick<HomeCareVisitPhoto, 'kind' | 'caption'>) =>
  [PHOTO_KIND_LABEL[p.kind as PhotoKind] ?? 'Photo', p.caption?.trim()].filter(Boolean).join(' — ');

export const photoSrc = (p: Pick<HomeCareVisitPhoto, 'mime' | 'data'>) =>
  (p.data && /^image\/(jpeg|png|webp)$/.test(p.mime) && /^[A-Za-z0-9+/]+={0,2}$/.test(p.data.slice(0, 64)) ? `data:${p.mime};base64,${p.data}` : null);

/** Fetch missing images of these photos when online; reports a failure once. */
export function usePhotoImages(photos: HomeCareVisitPhoto[] | undefined): string | null {
  const [error, setError] = useState<string | null>(null);
  const missing = (photos ?? []).filter(p => !p.data).map(p => p.id).join(',');
  useEffect(() => {
    if (!missing || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    let live = true;
    loadPhotoImages(missing.split(',')).then(() => { if (live) setError(null); })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : 'Could not fetch the photos'); });
    return () => { live = false; };
  }, [missing]);
  return error;
}

export default function VisitPhotoGallery({ visitId }: { visitId: string }) {
  const photos = useLiveQuery(() => db.homeCareVisitPhotos.where('visitId').equals(visitId).sortBy('createdAt'), [visitId]);
  const error = usePhotoImages(photos);
  const [big, setBig] = useState<HomeCareVisitPhoto | null>(null);
  if (!photos?.length) return null;
  return (
    <div className="space-y-1" data-testid="hc-visit-photos">
      <p className="font-semibold">Photos ({photos.length})</p>
      <div className="flex flex-wrap gap-2">
        {photos.map(p => {
          const src = photoSrc(p);
          return (
            <figure key={p.id} className="w-28">
              {src
                ? <button type="button" onClick={() => setBig(p)} aria-label={`Open photo: ${photoLabel(p)}`}><img src={src} alt={photoLabel(p)} className="h-28 w-28 rounded-lg border object-cover bg-gray-100" /></button>
                : <div className="h-28 w-28 rounded-lg border bg-gray-100 text-xs text-gray-500 flex items-center justify-center text-center p-1">{error ? 'Not on this device (offline)' : 'Loading…'}</div>}
              <figcaption className="text-xs text-gray-700 mt-0.5">{photoLabel(p)}</figcaption>
            </figure>
          );
        })}
      </div>
      {error && <p className="text-xs text-amber-800">{error}</p>}
      {big && photoSrc(big) && (
        <div className="rounded-lg border p-2 space-y-1">
          <img src={photoSrc(big)!} alt={photoLabel(big)} className="w-full rounded" />
          <p className="text-xs text-gray-700">{photoLabel(big)}{big.takenAt ? ` · ${new Date(big.takenAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}` : ''}</p>
          <button type="button" className="text-xs underline" onClick={() => setBig(null)}>Close</button>
        </div>
      )}
    </div>
  );
}
