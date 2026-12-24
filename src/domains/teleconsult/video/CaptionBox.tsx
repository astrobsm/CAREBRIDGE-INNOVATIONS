/**
 * Live captions on the call screen: the hook that runs the stream while
 * captions are on, and the box that shows the last few lines.
 *
 * DRAFT wording (patient-facing): the owner must approve it before launch.
 */

import { useEffect, useRef, useState } from 'react';
import { addCaption, EMPTY_CAPTIONS, type CaptionCredential, type CaptionState, type CaptionWho } from './captions';
import { browserCaptionEnv, CaptionStream, type CaptionEnv, type CaptionStatus, type CaptionTracks } from './captionStream';

export function useLiveCaptions(opts: {
  on: boolean;
  getTracks: () => CaptionTracks;
  getCredential: () => Promise<CaptionCredential>;
  /** Tests pass a fake; null means this browser cannot do captions. */
  env?: CaptionEnv | null;
}): { status: CaptionStatus | null; captions: CaptionState } {
  const [status, setStatus] = useState<CaptionStatus | null>(null);
  const [captions, setCaptions] = useState<CaptionState>(EMPTY_CAPTIONS);
  const latest = useRef(opts);
  latest.current = opts;

  useEffect(() => {
    if (!opts.on) { setStatus(null); return; }
    const env = opts.env === undefined ? browserCaptionEnv() : opts.env;
    if (!env) {
      setStatus({ s: 'failed', words: 'This browser cannot show captions. Try Chrome, Edge, Firefox or Safari, kept up to date.' });
      return;
    }
    setCaptions(EMPTY_CAPTIONS);
    const stream = new CaptionStream(
      () => latest.current.getTracks(),
      () => latest.current.getCredential(),
      ev => setCaptions(c => addCaption(c, ev)),
      s => setStatus(s),
      env,
    );
    stream.start();
    // Captions off, or the call screen closed: the stream stops and the words go.
    return () => { stream.stop(); setCaptions(EMPTY_CAPTIONS); };
  }, [opts.on, opts.env]);

  return { status, captions };
}

const STATUS_WORDS: Record<'starting' | 'retrying', string> = {
  starting: 'Starting captions…',
  retrying: 'Captions reconnecting…',
};

export function CaptionBox({ captions, status, label }: {
  captions: CaptionState;
  status: CaptionStatus | null;
  /** Who each line belongs to, as shown: "You", "Doctor", the patient's first name. */
  label: (who: CaptionWho) => string;
}) {
  const interim = (['peer', 'me'] as const).filter(w => captions.interim[w]);
  const statusWords = status?.s === 'failed' ? status.words : status && status.s !== 'live' ? STATUS_WORDS[status.s] : '';
  return (
    <section className="rounded-xl bg-gray-950 px-3 py-2 text-white" aria-label="Live captions" data-testid="tc-captions" data-status={status?.s ?? 'off'}>
      {/* Only finished lines are read out; the words still being heard are shown, not announced. */}
      <div aria-live="polite" aria-atomic="false" aria-relevant="additions" data-testid="tc-captions-lines">
        {captions.lines.map(l => (
          <p key={l.id} className="text-lg leading-snug break-words" data-testid="tc-caption-line" data-who={l.who}>
            <span className="font-semibold text-amber-200">{label(l.who)}:</span> {l.text}
          </p>
        ))}
      </div>
      {interim.map(w => (
        <p key={w} className="text-lg leading-snug break-words text-gray-200" aria-hidden="true" data-testid="tc-caption-interim" data-who={w}>
          <span className="font-semibold text-amber-200">{label(w)}:</span> {captions.interim[w]}
        </p>
      ))}
      {!captions.lines.length && !interim.length && !statusWords && (
        <p className="text-base text-gray-200" data-testid="tc-captions-empty">Captions will appear here when someone speaks.</p>
      )}
      {statusWords && <p className="text-sm text-amber-100" role="status" data-testid="tc-captions-status">{statusWords}</p>}
      <p className="mt-1 text-xs text-gray-300">Captions are made automatically and may contain mistakes. They are not saved.</p>
    </section>
  );
}
