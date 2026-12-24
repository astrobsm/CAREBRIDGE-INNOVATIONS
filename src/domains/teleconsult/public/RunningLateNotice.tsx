/**
 * "The doctor is running late" on the patient's private page and in the
 * waiting room (20270123100000). Asked with the link and PIN every
 * `intervalMs` and whenever the page is shown again. A failed check keeps
 * the last answer; a refusal (or no notice) shows nothing. DRAFT wording.
 */

import { useEffect, useState } from 'react';
import { Clock, UserCheck } from 'lucide-react';
import { patientLateText, type LateNotice } from '../content/runningLate';
import type { TeleconsultApi } from './api';

type LateApi = Pick<TeleconsultApi, 'late'>;

export function useRunningLate(api: LateApi, token: string, pin: string, enabled: boolean, intervalMs: number): LateNotice | null {
  const [late, setLate] = useState<LateNotice | null>(null);
  useEffect(() => {
    if (!enabled || !token) { setLate(null); return; }
    let live = true;
    const ask = async () => {
      try {
        const r = await api.late(token, pin);
        if (!live) return;
        setLate(r.ok ? r.late : null);
      } catch { /* no connection: keep the last answer, ask again later */ }
    };
    void ask();
    const t = setInterval(() => void ask(), intervalMs);
    const onShow = () => { if (document.visibilityState === 'visible') void ask(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', onShow); };
  }, [api, token, pin, enabled, intervalMs]);
  return late;
}

export function LateNoticeView({ late, doctor, clock, where }: {
  late: LateNotice | null; doctor: string; clock: (iso: string) => string; where: 'page' | 'waiting';
}) {
  if (!late) return null;
  const ready = late.minutes === 0;
  return (
    <p className={`flex gap-2 rounded-lg border p-3 text-sm ${ready ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-950'}`}
      data-testid="tc-running-late" data-minutes={late.minutes}>
      {ready ? <UserCheck size={18} className="flex-none" aria-hidden="true" /> : <Clock size={18} className="flex-none" aria-hidden="true" />}
      <span>{patientLateText(late, doctor, clock, where)}</span>
    </p>
  );
}

export default function RunningLateNotice({ api, token, pin, enabled, intervalMs, doctor, clock, where }: {
  api: LateApi; token: string; pin: string; enabled: boolean; intervalMs: number;
  doctor: string; clock: (iso: string) => string; where: 'page' | 'waiting';
}) {
  const late = useRunningLate(api, token, pin, enabled, intervalMs);
  // The live region stays mounted so a screen reader hears the notice when it appears.
  return <div role="status" aria-live="polite" data-testid="tc-running-late-region"><LateNoticeView late={late} doctor={doctor} clock={clock} where={where} /></div>;
}
