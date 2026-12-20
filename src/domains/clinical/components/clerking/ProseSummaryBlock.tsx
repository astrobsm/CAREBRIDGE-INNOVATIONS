/**
 * The "Summary" block of a clerking note: the clinician chooses, each time,
 * whether the app writes it (instant, free, offline — clerking/summary.ts)
 * or Claude does (needs internet — clerking/summaryAi.ts). Either result
 * lands in an editable textarea; editing marks it edited.
 */
import React, { useEffect, useState } from 'react';
import type { ProseSummary } from '../../clerking/records';
import { messageOf } from '../../clerking/lifecycle';
import { ReadableClerking } from './ReadableClerking';

interface Props {
  value?: ProseSummary | null;
  onChange: (v: ProseSummary | null) => void;
  /** The app summary (pure, synchronous or from local data). */
  writeWithApp: () => string | Promise<string>;
  /** Claude's summary; throws with a readable reason. */
  writeWithClaude: () => Promise<string>;
  userName?: string;
  readOnly?: boolean;
  /** Extra controls (e.g. Save on a signed note). */
  actions?: React.ReactNode;
}

function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return online;
}

export const ProseSummaryBlock: React.FC<Props> = ({ value, onChange, writeWithApp, writeWithClaude, userName, readOnly, actions }) => {
  const online = useOnline();
  const [busy, setBusy] = useState<'app' | 'claude' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const replaceOk = () => !value?.text?.trim() || !value.edited || window.confirm('Replace the edited summary with a new one?');

  const write = async (source: 'app' | 'claude') => {
    if (!replaceOk()) return;
    setError(null);
    setBusy(source);
    try {
      const text = source === 'app' ? await writeWithApp() : await writeWithClaude();
      onChange({ text, source, edited: false, at: new Date().toISOString(), by: userName });
      setEditing(false);
    } catch (e) {
      setError(messageOf(e, source === 'claude' ? 'Claude could not write the summary' : 'Could not write the summary'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3 space-y-2" data-testid="prose-summary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-gray-900">Summary</h4>
        {value?.text && (
          <span className="text-[11px] text-gray-500">
            Written by {value.source === 'claude' ? 'Claude' : 'the app'}{value.edited ? ', edited' : ''}{value.by ? ` · ${value.by}` : ''} · {new Date(value.at).toLocaleString()}
          </span>
        )}
      </div>
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => write('app')} disabled={!!busy}
            className="px-3 py-1.5 text-xs rounded-lg bg-sky-700 text-white disabled:opacity-50 text-left">
            {busy === 'app' ? 'Writing…' : 'Write with app'}
            <span className="block text-[10px] opacity-80">Instant · free · works offline</span>
          </button>
          <button type="button" onClick={() => write('claude')} disabled={!!busy || !online} title={online ? undefined : 'Needs an internet connection'}
            className="px-3 py-1.5 text-xs rounded-lg bg-purple-600 text-white disabled:opacity-50 text-left">
            {busy === 'claude' ? 'Asking Claude…' : 'Write with Claude'}
            <span className="block text-[10px] opacity-80">{online ? 'Needs internet · sends no name or hospital number' : 'Offline — needs internet'}</span>
          </button>
          {actions}
        </div>
      )}
      {error && <p className="text-xs text-amber-800">{error}</p>}
      {value && (editing && !readOnly ? (
        <div className="space-y-1">
          <textarea rows={10} aria-label="Summary"
            className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-[15px] leading-relaxed bg-white"
            value={value.text}
            onChange={e => onChange({ ...value, text: e.target.value, edited: true })} />
          <button type="button" onClick={() => setEditing(false)} className="text-xs font-semibold text-sky-800 underline">Done editing</button>
        </div>
      ) : (
        <div className="rounded-lg border border-gray-200 bg-white px-3.5 py-3">
          <ReadableClerking text={value.text} empty={<p className="text-xs text-gray-500">The summary is empty.</p>} />
          {!readOnly && (
            <button type="button" onClick={() => setEditing(true)} className="mt-2 text-xs font-semibold text-sky-800 underline">Edit the text</button>
          )}
        </div>
      ))}
      {!value && (
        <p className="text-xs text-gray-500">No summary yet.{readOnly ? '' : ' Choose how to write it; signing writes the app one if there is none.'}</p>
      )}
    </div>
  );
};

export default ProseSummaryBlock;
