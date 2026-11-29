/**
 * Shared ward-round submissions, read from the cloud (they are written there
 * by the public page and are not synced to the device). Pending ones and
 * today's, refreshed every two minutes, when the tab regains focus and when
 * the connection returns. Offline (or not set up) it keeps the last answer and
 * says why in `problem`.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { WardSubmissionRow } from './approval';
import { explainWardShareError, listSubmissions } from './wardShareService';
import { lagosDayKey } from './lagosTime';

const REFRESH_MS = 2 * 60_000;

export function useWardSubmissions(opts: { patientId?: string; enabled?: boolean } = {}) {
  const enabled = opts.enabled !== false;
  const [rows, setRows] = useState<WardSubmissionRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    if (!enabled) return;
    try {
      const today = lagosDayKey(new Date());
      const [pending, recent] = await Promise.all([
        listSubmissions({ patientId: opts.patientId, status: 'pending' }),
        listSubmissions({ patientId: opts.patientId, sinceDay: opts.patientId ? undefined : today }),
      ]);
      const byId = new Map<string, WardSubmissionRow>();
      for (const r of [...pending, ...recent]) byId.set(r.id, r);
      if (!alive.current) return;
      setRows([...byId.values()].sort((a, b) => b.submitted_at.localeCompare(a.submitted_at)));
      setProblem(null);
    } catch (e) {
      if (alive.current) setProblem(explainWardShareError(e).message);
    } finally {
      if (alive.current) setLoaded(true);
    }
  }, [enabled, opts.patientId]);

  useEffect(() => {
    alive.current = true;
    if (!enabled) return () => { alive.current = false; };
    void reload();
    const t = setInterval(() => void reload(), REFRESH_MS);
    const again = () => void reload();
    window.addEventListener('focus', again);
    window.addEventListener('online', again);
    return () => {
      alive.current = false;
      clearInterval(t);
      window.removeEventListener('focus', again);
      window.removeEventListener('online', again);
    };
  }, [enabled, reload]);

  return { rows, loaded, problem, reload };
}
