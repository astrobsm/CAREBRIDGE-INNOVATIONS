/**
 * The photograph behind one assessment, as a thumbnail that opens the viewer —
 * or, when the assessment has none, a placeholder that says how to add one.
 *
 * Every stored image still goes through StoredWoundImage, so a storage
 * reference that a browser cannot load shows "not available" rather than a
 * broken image.
 */
import { ImageOff } from 'lucide-react';
import type { WoundAssessmentPhoto } from '../monitorTypes';
import { StoredWoundImage, pickImageSrc } from './StoredWoundImage';

export function AssessmentPhotoThumb({
  photo,
  alt,
  onOpen,
  size = 'md',
  emptyText = 'No photo — Edit to add one',
}: {
  photo: WoundAssessmentPhoto | null;
  alt: string;
  onOpen?: () => void;
  size?: 'sm' | 'md' | 'lg';
  emptyText?: string;
}) {
  const box = size === 'sm' ? 'w-14 h-14' : size === 'lg' ? 'w-full h-40' : 'w-24 h-24';
  if (!photo) {
    return (
      <div
        className={`${box} shrink-0 rounded-lg border border-dashed border-gray-300 bg-gray-50 text-gray-400 text-[10px] leading-tight flex flex-col items-center justify-center gap-0.5 text-center p-1`}
      >
        <ImageOff className="w-4 h-4" aria-hidden />
        {emptyText}
      </div>
    );
  }
  const img = (
    <StoredWoundImage
      src={pickImageSrc(photo.imageData, photo.url)}
      alt={alt}
      className="w-full h-full object-cover"
    />
  );
  if (!onOpen) return <div className={`${box} shrink-0 rounded-lg overflow-hidden border bg-gray-50`}>{img}</div>;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`${box} shrink-0 rounded-lg overflow-hidden border bg-gray-50 hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-teal-500`}
      aria-label={`Open ${alt}`}
    >
      {img}
    </button>
  );
}

export default AssessmentPhotoThumb;
