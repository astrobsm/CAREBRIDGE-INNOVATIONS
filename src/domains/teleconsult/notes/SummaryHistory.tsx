/**
 * Every summary released to the patient for one booking, newest first
 * (20270121100000). Read on demand, for the booking's clinician or a
 * hospital admin; the server refuses anyone else.
 */

import { useState } from 'react';
import { History } from 'lucide-react';
import { explainTeleconsultError, getSummaryHistory, type SummaryVersion } from '../teleconsultService';
import { lagosLongDate, lagosTime } from '../timezone';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';

export default function SummaryHistory({ bookingId, refreshKey }: { bookingId: string; /** Changes after a new release, so an open list reloads. */ refreshKey?: string | null }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<SummaryVersion[] | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    setError('');
    try {
      setVersions(await getSummaryHistory(bookingId));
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
    <div className="space-y-2" data-testid="tc-summary-history">
      <button type="button" className={btn} aria-expanded={open} onClick={toggle} disabled={busy} data-testid="tc-summary-history-open">
        <History size={16} aria-hidden="true" /> Versions released to the patient
      </button>
      {open && (
        <div className="space-y-2">
          {busy && <p className="text-sm text-gray-600" role="status">Loading…</p>}
          {error && <p className="rounded-lg border border-red-300 bg-red-50 p-2 text-sm text-red-900" role="alert" data-testid="tc-summary-history-error">{error}</p>}
          {versions && versions.length === 0 && !busy && <p className="text-sm text-gray-700">Nothing released yet.</p>}
          {versions && versions.length > 0 && (
            <ol className="space-y-2" data-testid="tc-summary-history-list">
              {versions.map((v, i) => (
                <li key={v.version} className="rounded-lg border border-gray-200 bg-white p-2 text-sm" data-testid="tc-summary-version">
                  <p className="font-medium">
                    Version {v.version}{i === 0 ? ' (what the patient sees now)' : ''}: {lagosLongDate(v.released_at)} at {lagosTime(v.released_at)}{v.released_by_name ? `, by ${v.released_by_name}` : ''}
                  </p>
                  {v.backfilled && <p className="text-xs text-gray-600">Released before versions were kept; any earlier corrections were not saved.</p>}
                  <p className="mt-1 whitespace-pre-wrap break-words text-gray-800">{v.text}</p>
                  <p className="mt-1 text-xs text-gray-500">Check code {v.sha256.slice(0, 12)}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
