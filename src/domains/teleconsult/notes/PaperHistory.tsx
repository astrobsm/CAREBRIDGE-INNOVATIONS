/**
 * Every version of the prescriptions and test requests released to the
 * patient for one booking, newest first (20270125100000). Read on demand, for
 * the booking's clinician or a hospital admin; the server refuses anyone else.
 */

import { useState } from 'react';
import { History } from 'lucide-react';
import { explainTeleconsultError, getPaperHistory, type PaperRelease } from '../teleconsultService';
import { lagosLongDate, lagosTime } from '../timezone';
import { PAPER_KIND_LABEL, paperText } from '../content/papers';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';

export default function PaperHistory({ bookingId, refreshKey }: { bookingId: string; /** Changes after a release, so an open list reloads. */ refreshKey?: string | null }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<PaperRelease[] | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    setError('');
    try {
      setVersions(await getPaperHistory(bookingId));
      setLoadedFor(refreshKey ?? null);
    } catch (e) {
      setError(explainTeleconsultError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && (versions === null || loadedFor !== (refreshKey ?? null))) void load();
  };

  return (
    <div className="space-y-2" data-testid="tc-paper-history">
      <button type="button" className={btn} aria-expanded={open} onClick={toggle} disabled={busy} data-testid="tc-paper-history-open">
        <History size={16} aria-hidden="true" /> Versions of the papers
      </button>
      {open && (
        <div className="space-y-2">
          {busy && <p className="text-sm text-gray-600" role="status">Loading…</p>}
          {error && <p className="rounded-lg border border-red-300 bg-red-50 p-2 text-sm text-red-900" role="alert" data-testid="tc-paper-history-error">{error}</p>}
          {versions && versions.length === 0 && !busy && <p className="text-sm text-gray-700">No papers released yet.</p>}
          {versions && versions.length > 0 && (
            <ol className="space-y-2" data-testid="tc-paper-history-list">
              {versions.map(v => (
                <li key={`${v.key}:${v.version}`} className="rounded-lg border border-gray-200 bg-white p-2 text-sm" data-testid="tc-paper-version">
                  <p className="font-medium">
                    {PAPER_KIND_LABEL[v.kind]}, version {v.version}{v.withdrawn ? ' (taken off the patient\'s page)' : ''}: {lagosLongDate(v.released_at)} at {lagosTime(v.released_at)}{v.released_by_name ? `, by ${v.released_by_name}` : ''}
                  </p>
                  {v.content && <p className="mt-1 whitespace-pre-wrap break-words text-gray-800">{paperText(v.content)}</p>}
                  {v.sha256 && <p className="mt-1 text-xs text-gray-500">Check code {v.sha256.slice(0, 12)}</p>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
