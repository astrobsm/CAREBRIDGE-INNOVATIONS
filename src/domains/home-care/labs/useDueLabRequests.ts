/**
 * Runs makeDueLabRequests for the given enrolments when the page opens, when
 * the device comes back online, and every 30 minutes while it stays open.
 */
import { useEffect, useRef, useState } from 'react';
import type { HomeCareEnrolment } from '../types';
import { makeDueLabRequests, type MakeResult } from './labRequestService';

const EVERY_MS = 30 * 60_000;

export function useDueLabRequests(enrolments: HomeCareEnrolment[] | undefined, actor: { id?: string; hospitalId?: string } | null | undefined): MakeResult | null {
  const [result, setResult] = useState<MakeResult | null>(null);
  const latest = useRef({ enrolments, actor });
  latest.current = { enrolments, actor };
  const key = (enrolments ?? []).filter(e => e.status === 'active' && (e.plan?.labSchedule?.length ?? 0) > 0)
    .map(e => `${e.id}:${e.updatedAt}`).join(',');
  useEffect(() => {
    if (!key || !actor?.id) return;
    let stop = false;
    const run = () => {
      const { enrolments: list, actor: who } = latest.current;
      if (!list || !who?.id) return;
      void makeDueLabRequests(list, { id: who.id, hospitalId: who.hospitalId }).then(r => { if (!stop) setResult(r); });
    };
    run();
    const t = window.setInterval(run, EVERY_MS);
    window.addEventListener('online', run);
    return () => { stop = true; window.clearInterval(t); window.removeEventListener('online', run); };
  }, [key, actor?.id]);
  return result;
}
