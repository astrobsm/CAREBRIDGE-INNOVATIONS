/**
 * The friendly "Add your photo" window: the capture, Save, and "Not now"
 * (the caller decides how long "Not now" lasts). Plain markup, no EMR
 * imports: the public link pages use it as well as the app.
 */
import { useEffect, useRef, useState } from 'react';
import HeadshotCapture, { type CompressHeadshot } from './HeadshotCapture';
import type { HeadshotPayload } from './headshotRules';

export const HEADSHOT_PROMPT_TITLE = 'Add your photo';

export default function HeadshotPrompt({ intro, onSave, onDismiss, compress, testId = 'headshot-prompt' }: {
  intro: string;
  /** Save the photo; resolve to an error in words, or null when saved. */
  onSave: (p: HeadshotPayload) => Promise<string | null>;
  onDismiss: () => void;
  compress?: CompressHeadshot;
  testId?: string;
}) {
  const [photo, setPhoto] = useState<HeadshotPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titleRef.current?.focus(); }, []);

  const save = async () => {
    if (!photo) return;
    setBusy(true); setError(null);
    try {
      const problem = await onSave(photo);
      if (problem) setError(problem);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'The photo could not be saved. Try again.');
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-gray-900/50 p-0 sm:p-4"
      role="dialog" aria-modal="true" aria-labelledby={`${testId}-title`} data-testid={testId}
      onKeyDown={e => { if (e.key === 'Escape' && !busy) onDismiss(); }}>
      <div className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white p-4 space-y-3 shadow-xl">
        <h2 id={`${testId}-title`} ref={titleRef} tabIndex={-1} className="text-lg font-bold text-gray-900 outline-none">{HEADSHOT_PROMPT_TITLE}</h2>
        <p className="text-sm text-gray-700">{intro}</p>
        <HeadshotCapture value={photo} onChange={setPhoto} compress={compress} label="Headshot" testId={`${testId}-capture`} />
        {error && <p className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" role="alert">{error}</p>}
        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end pt-1">
          <button type="button" onClick={onDismiss} disabled={busy} className="min-h-[44px] px-4 rounded-xl border border-gray-300 text-gray-800 font-semibold" data-testid={`${testId}-later`}>Not now</button>
          <button type="button" onClick={() => void save()} disabled={!photo || busy} className="min-h-[44px] px-4 rounded-xl bg-teal-800 text-white font-semibold disabled:opacity-50" data-testid={`${testId}-save`}>
            {busy ? 'Saving…' : 'Save photo'}
          </button>
        </div>
      </div>
    </div>
  );
}
