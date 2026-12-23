/**
 * "Ready to open?" in Settings → Video consultations: each launch item with a
 * tick or a cross and what to do. Read-only; it never changes anything.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getAccessToken } from '../../../services/authToken';
import { isVapidConfigured } from '../../../services/webPushService';
import { listAvailability, serverReadiness } from '../teleconsultService';
import { fetchKeyReadiness, lagosToday, readinessItems, type KeyReadiness, type ReadinessItem, type ServerReadiness } from '../readiness';
import type { TeleconsultAvailability, TeleconsultClinician, TeleconsultSettings } from '../types';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50';

/** Gathers the facts (server, keys, available times) and returns the list; undefined while loading. */
export function useReadiness(hospitalId: string, settings: TeleconsultSettings | null, clinicians: TeleconsultClinician[]) {
  const [server, setServer] = useState<ServerReadiness | null | undefined>(undefined);
  const [keys, setKeys] = useState<KeyReadiness | null | undefined>(undefined);
  const [availability, setAvailability] = useState<Record<string, TeleconsultAvailability[]>>({});
  const [round, setRound] = useState(0);
  const recheck = useCallback(() => setRound(r => r + 1), []);

  useEffect(() => {
    let live = true;
    setServer(undefined); setKeys(undefined);
    serverReadiness(hospitalId).then(
      r => { if (live) setServer({ lockdown: typeof r?.lockdown === 'boolean' ? r.lockdown : null, payment_checkers: Number(r?.payment_checkers) || 0 }); },
      () => { if (live) setServer(null); },
    );
    getAccessToken().then(t => fetchKeyReadiness(t)).then(k => { if (live) setKeys(k); }, () => { if (live) setKeys(null); });
    return () => { live = false; };
  }, [hospitalId, round]);

  const activeIds = useMemo(() => clinicians.filter(c => c.active).map(c => c.user_id).join(','), [clinicians]);
  useEffect(() => {
    let live = true;
    const ids = activeIds ? activeIds.split(',') : [];
    setAvailability({});
    for (const id of ids) {
      listAvailability(hospitalId, id).then(rows => { if (live) setAvailability(a => ({ ...a, [id]: rows })); }, () => { /* left unknown */ });
    }
    return () => { live = false; };
  }, [hospitalId, activeIds, round]);

  const items = useMemo<ReadinessItem[] | undefined>(() => {
    if (server === undefined || keys === undefined) return undefined;
    return readinessItems({ settings, clinicians, availability, server, keys, pushConfigured: isVapidConfigured(), today: lagosToday() });
  }, [settings, clinicians, availability, server, keys]);

  return { items, recheck };
}

export function ReadinessPanel({ items, onRecheck }: { items: ReadinessItem[] | undefined; onRecheck: () => void }) {
  if (!items) return <p className="text-sm text-gray-600" role="status" data-testid="tc-ready-loading">Checking what is ready…</p>;
  const missing = items.filter(i => i.ok !== true);
  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-2 text-sm" data-testid="tc-ready" aria-labelledby="tc-ready-h">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="tc-ready-h" className="text-base font-semibold flex-1">Ready to open?</h2>
        <button type="button" className={btn} onClick={onRecheck} data-testid="tc-ready-recheck">Check again</button>
      </div>
      <p className={missing.length ? 'text-amber-900' : 'text-emerald-800'} data-testid="tc-ready-summary">
        {missing.length === 0 ? 'Everything on this list is ready.' : `${missing.length} of ${items.length} not ready yet. Booking can still be opened, but patients may meet the problems below.`}
      </p>
      <ul className="space-y-2">
        {items.map(i => (
          <li key={i.id} className="flex gap-2" data-testid={`tc-ready-${i.id}`} data-ok={i.ok === null ? 'unknown' : String(i.ok)}>
            <span aria-hidden="true" className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i.ok === true ? 'bg-emerald-100 text-emerald-800' : i.ok === false ? 'bg-red-100 text-red-800' : 'bg-gray-200 text-gray-700'}`}>
              {i.ok === true ? '✓' : i.ok === false ? '✗' : '?'}
            </span>
            <span className="min-w-0">
              <span className="font-medium">{i.label}</span>
              <span className="sr-only">{i.ok === true ? ': ready' : i.ok === false ? ': not ready' : ': not known'}</span>
              {!i.required && <span className="text-gray-500"> (recommended)</span>}
              {i.ok !== true && <span className="block text-gray-700">{i.fix}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
