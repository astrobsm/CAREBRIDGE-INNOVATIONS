/**
 * The bell's teleconsultation alerts on an open staff device.
 *
 * Every minute (online, signed in to the cloud, a role that sees
 * teleconsultations) it asks for alerts newer than the last one it has. A new
 * alert shows a toast. Any alert still fresh enough is claimed; if this device
 * wins the claim it pushes the alert to the staff the server names, so each
 * alert reaches phones once, even when the app is closed on them. If no staff
 * device is open, alerts wait in the bell until one opens (owner's choice).
 *
 * When the server is not set up for alerts, or the session cannot use them,
 * the poll stops quietly: the bell is then just empty.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { claimAlert, fetchAlerts, pushToStaff, TeleconsultError, type Deps } from '../teleconsultService';
import { ALERT_POLL_MS, alertText, alertTitle, mergeAlerts, pushable, pushPayload, readSeen, unreadCount, writeSeen, type TeleAlert } from './alerts';

export interface AlertsState {
  items: TeleAlert[];
  unread: number;
  markRead: () => void;
}

/** One poll: fetch, then claim and push what this device may push. Exported for tests. */
export async function pollOnce(
  have: TeleAlert[],
  tried: Set<number>,
  deps: Partial<Deps> = {},
  now: number = Date.now(),
): Promise<{ items: TeleAlert[]; fresh: TeleAlert[] }> {
  const after = have.reduce((m, a) => Math.max(m, a.id), 0);
  const incoming = await fetchAlerts(after, deps);
  const known = new Set(have.map(a => a.id));
  const fresh = incoming.filter(a => !known.has(a.id));
  for (const a of fresh) {
    if (tried.has(a.id) || !pushable(a, now)) continue;
    tried.add(a.id);
    try {
      const r = await claimAlert(a.id, deps);
      if (r.ok && r.recipients.length) await pushToStaff(r.recipients, pushPayload(a), deps);
    } catch { /* the bell still shows it */ }
  }
  return { items: mergeAlerts(have, incoming, now), fresh };
}

// Shared by every mounted bell in this tab, so a remount never claims an alert twice.
const triedOnThisPage = new Set<number>();
let pollInFlight: Promise<unknown> | null = null;

export function useTeleconsultAlerts(userId: string | null, enabled: boolean): AlertsState {
  const [items, setItems] = useState<TeleAlert[]>([]);
  const [seen, setSeen] = useState(0);
  const itemsRef = useRef<TeleAlert[]>([]);
  const stopped = useRef(false);
  const first = useRef(true);

  useEffect(() => {
    if (userId) setSeen(readSeen(userId));
    itemsRef.current = [];
    setItems([]);
    first.current = true;
    stopped.current = false;
  }, [userId]);

  useEffect(() => {
    if (!enabled || !userId) return;
    let alive = true;
    const tick = async () => {
      if (stopped.current || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      // Another bell (a remount) is polling: wait for it, then poll without re-claiming.
      if (pollInFlight) await pollInFlight.catch(() => undefined);
      if (!alive) return;
      try {
        const run = pollOnce(itemsRef.current, triedOnThisPage);
        pollInFlight = run;
        const { items: next, fresh } = await run.finally(() => { pollInFlight = null; });
        if (!alive) return;
        itemsRef.current = next;
        setItems(next);
        // A toast only for what arrives while the app is open (not the backlog on opening).
        if (!first.current) {
          for (const a of fresh.slice(0, 3)) toast(`${alertTitle(a)}: ${alertText(a)}`, { id: `tc-alert-${a.id}`, duration: 8000 });
        }
        first.current = false;
      } catch (e) {
        const kind = e instanceof TeleconsultError ? e.kind : 'server';
        if (kind === 'not_installed' || kind === 'forbidden' || kind === 'not_signed_in' || kind === 'not_configured') stopped.current = true;
      }
    };
    void tick();
    const t = setInterval(() => void tick(), ALERT_POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, [enabled, userId]);

  const markRead = useCallback(() => {
    const top = itemsRef.current.reduce((m, a) => Math.max(m, a.id), 0);
    if (userId && top > seen) { writeSeen(userId, top); setSeen(top); }
  }, [userId, seen]);

  return { items: enabled ? items : [], unread: enabled ? unreadCount(items, seen) : 0, markRead };
}
