/**
 * Two ways to bring in a wound photograph: take one now with the camera, or
 * upload one already on the device (gallery, files, a photo sent on WhatsApp).
 *
 * A single <input capture="environment"> opens the camera directly on most
 * phones and offers no gallery, so a photo taken earlier with the reference
 * marker in frame could not be used. The upload input has no `capture`, so the
 * phone shows its normal picker.
 */
import { useRef } from 'react';
import { Camera, ImagePlus, Loader2 } from 'lucide-react';

export function PhotoSourceButtons({
  onFile,
  busy = false,
  busyText = 'Reading the photo…',
  hint,
  takeLabel = 'Take photo',
  uploadLabel = 'Upload from device',
  beforePick,
}: {
  onFile: (file: File) => void;
  /**
   * Runs before the camera or the file picker opens; it calls `open` to go on
   * (e.g. once consent for photography is confirmed) or never, to stop. `open`
   * must be called from a click for the picker to open on every browser.
   */
  beforePick?: (open: () => void) => void;
  busy?: boolean;
  busyText?: string;
  /** One line under the buttons, e.g. what must be in frame. */
  hint?: string;
  takeLabel?: string;
  uploadLabel?: string;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    // Cleared so choosing the same file again still fires.
    e.target.value = '';
    if (f) onFile(f);
  };

  const pick = (ref: React.RefObject<HTMLInputElement>) => {
    const open = () => ref.current?.click();
    if (beforePick) beforePick(open); else open();
  };

  const btn =
    'flex-1 py-5 border-2 border-dashed rounded-xl flex flex-col items-center gap-1.5 text-sm font-medium disabled:opacity-60';

  return (
    <div>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handle} />
      <input ref={uploadRef} type="file" accept="image/*" className="hidden" onChange={handle} />
      {busy ? (
        <div className="w-full py-6 border-2 border-dashed border-teal-300 rounded-xl text-teal-700 flex flex-col items-center gap-2">
          <Loader2 className="w-6 h-6 animate-spin" />
          <span className="text-sm font-medium">{busyText}</span>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={() => pick(cameraRef)}
            className={`${btn} border-teal-300 text-teal-700 hover:bg-teal-50`}
          >
            <Camera className="w-6 h-6" />
            {takeLabel}
          </button>
          <button
            type="button"
            onClick={() => pick(uploadRef)}
            className={`${btn} border-gray-300 text-gray-700 hover:bg-gray-50`}
          >
            <ImagePlus className="w-6 h-6" />
            {uploadLabel}
          </button>
        </div>
      )}
      {hint && <p className="mt-1.5 text-xs text-gray-500 text-center">{hint}</p>}
    </div>
  );
}

export default PhotoSourceButtons;
