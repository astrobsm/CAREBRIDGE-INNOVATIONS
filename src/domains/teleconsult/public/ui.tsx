/**
 * Pieces shared by the two patient pages. No EMR imports.
 */

import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Copy, HelpCircle, Video } from 'lucide-react';
import { Card } from '../../home-care/public/intakeUi';
import { HELP_LINK_LABEL } from '../content/help';
import { TELECONSULT_HELP_PATH } from '../route';
import { CLINIC_ZONE_LABEL, addDays, countdown, lagosDate, lagosDay, lagosLongDate, lagosTime, nairaAmount } from '../timezone';
import type { BankDetails } from './api';

export const btnPrimary = 'min-h-[48px] px-4 rounded-xl bg-teal-700 text-white font-semibold disabled:opacity-50';
export const btnPlain = 'min-h-[48px] px-4 rounded-xl border border-gray-300 bg-white text-gray-900 font-medium disabled:opacity-50';

/** `help`: the Help link (new tab, so a half-filled form or an open booking is kept). Off on the help page itself. */
export function PageShell({ title, children, help = true }: { title: string; children: ReactNode; help?: boolean }) {
  return (
    <main className="min-h-screen bg-white text-gray-900">
      <div className="mx-auto max-w-xl px-3 py-4 space-y-3">
        <header className="flex items-center gap-2">
          <Video size={22} className="text-teal-700" aria-hidden="true" />
          <h1 className="text-xl font-bold">{title}</h1>
          {help && (
            <a href={TELECONSULT_HELP_PATH} target="_blank" rel="noopener noreferrer"
              className="ml-auto inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-sm font-medium text-teal-800 underline"
              aria-label={`${HELP_LINK_LABEL} (opens in a new tab)`} data-testid="tc-help-link">
              <HelpCircle size={18} aria-hidden="true" /> {HELP_LINK_LABEL}
            </a>
          )}
        </header>
        {children}
      </div>
    </main>
  );
}

/** Ticks once a second; the countdown uses the server's clock offset when given. */
export function useNow(offsetMs = 0): Date {
  const [now, setNow] = useState(() => new Date(Date.now() + offsetMs));
  useEffect(() => {
    const t = setInterval(() => setNow(new Date(Date.now() + offsetMs)), 1000);
    return () => clearInterval(t);
  }, [offsetMs]);
  return now;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-lg border border-gray-300 text-sm font-medium"
      onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); }).catch(() => undefined); }}
      aria-label={`Copy ${label}`}>
      <Copy size={16} aria-hidden="true" /> {done ? 'Copied' : 'Copy'}
    </button>
  );
}

/** How to pay: exact amount, the account (with a copy button), the narration and the time left. */
export function BankCard({ amount, bank, reference, holdUntil, offsetMs = 0 }: { amount: number; bank: BankDetails; reference: string; holdUntil: string; offsetMs?: number }) {
  const now = useNow(offsetMs);
  const left = new Date(holdUntil).getTime() - now.getTime();
  return (
    <section className="rounded-xl border-2 border-teal-700 p-3 space-y-2" data-testid="tc-bank">
      <h2 className="text-base font-semibold">Pay by bank transfer</h2>
      <dl className="text-sm space-y-1.5">
        <div className="flex items-center justify-between gap-2"><dt className="text-gray-600">Amount</dt><dd className="text-lg font-bold" data-testid="tc-amount">{nairaAmount(amount)}</dd></div>
        <div className="flex items-center justify-between gap-2"><dt className="text-gray-600">Bank</dt><dd className="font-medium">{bank.bank_name}</dd></div>
        <div className="flex items-center justify-between gap-2"><dt className="text-gray-600">Account name</dt><dd className="font-medium text-right">{bank.account_name}</dd></div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-gray-600">Account number</dt>
          <dd className="flex items-center gap-2"><span className="text-lg font-bold tracking-wider" data-testid="tc-account">{bank.account_number}</span><CopyButton text={bank.account_number} label="account number" /></dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-gray-600">Write in the narration</dt>
          <dd className="flex items-center gap-2"><span className="font-bold tracking-wider">{reference}</span><CopyButton text={reference} label="reference" /></dd>
        </div>
      </dl>
      <p className="text-sm font-semibold" role="timer" aria-live="off" data-testid="tc-countdown">
        {left > 0 ? `Time left to pay and send the receipt: ${countdown(left)}` : 'The time to pay has ended.'}
      </p>
      <p className="text-sm text-gray-800">Your appointment is confirmed only when we have seen the money in our account.</p>
    </section>
  );
}

// ── Bookings remembered on this phone (link only; never the PIN) ────────────
const SAVED_KEY = 'tc-bookings-v1';
/**
 * Free times, a week at a time, grouped by day (Nigeria time). `load` gives
 * the free times for seven days from a Lagos date; it throws with words to show.
 * Used to book, and to move a booking (patient page and staff screen).
 */
export function SlotPicker({ load, today, maxDays, value, onChange, title = 'Day and time', testId = 'tc-slots' }: {
  load: (from: string) => Promise<string[]>; today: string; maxDays: number; value: string; onChange: (v: string) => void; title?: string; testId?: string;
}) {
  const [from, setFrom] = useState(today);
  const uid = useId();
  const [slots, setSlots] = useState<string[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    setSlots(null); setErr('');
    load(from)
      .then(s => { if (live) setSlots(s); })
      .catch((e: unknown) => { if (live) setErr(e instanceof Error && e.message ? e.message : 'These times could not be loaded.'); });
    return () => { live = false; };
  }, [load, from]);
  const byDay = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const s of slots ?? []) { const d = lagosDay(s); m.set(d, [...(m.get(d) ?? []), s]); }
    return m;
  }, [slots]);
  const lastFrom = addDays(today, Math.max(0, maxDays - 7));
  return (
    <Card title={title} testId={testId}>
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={btnPlain} disabled={from <= today} onClick={() => setFrom(addDays(from, -7) < today ? today : addDays(from, -7))}>Earlier</button>
        <span className="text-sm text-gray-700 text-center">{lagosDate(`${from}T12:00:00Z`)} – {lagosDate(`${addDays(from, 6)}T12:00:00Z`)}</span>
        <button type="button" className={btnPlain} disabled={from >= lastFrom} onClick={() => setFrom(addDays(from, 7))} data-testid="tc-later">Later</button>
      </div>
      {err && <p className="text-sm text-red-800" role="alert">{err}</p>}
      {!slots && !err && <p className="text-sm text-gray-600" role="status">Finding free times…</p>}
      {slots && slots.length === 0 && <p className="text-sm text-gray-600" data-testid="tc-no-slots">No free times this week. Try later dates.</p>}
      {/* Each day is one group of radio buttons: Tab moves day to day, the arrow keys move between its times. */}
      {[...byDay.entries()].map(([day, list]) => (
        <div key={day} role="radiogroup" aria-labelledby={`${uid}-${day}`}>
          <h3 id={`${uid}-${day}`} className="text-sm font-semibold text-gray-900">{lagosLongDate(`${day}T12:00:00Z`)}</h3>
          <div className="mt-1 grid grid-cols-3 sm:grid-cols-5 gap-2">
            {list.map(s => (
              <label key={s} className="relative block cursor-pointer" data-testid="tc-slot" data-checked={value === s ? 'true' : 'false'}>
                <input type="radio" name={`${uid}-${day}`} value={s} checked={value === s} onChange={() => onChange(s)} className="peer sr-only" data-testid="tc-slot-input" />
                <span className={`flex min-h-[48px] items-center justify-center rounded-xl border text-sm font-medium peer-focus-visible:ring-2 peer-focus-visible:ring-teal-700 peer-focus-visible:ring-offset-2 ${value === s ? 'border-teal-700 bg-teal-700 text-white' : 'border-gray-300 bg-white text-gray-900'}`}>
                  {lagosTime(s)}
                </span>
              </label>
            ))}
          </div>
        </div>
      ))}
      <p className="text-xs text-gray-600">Times are {CLINIC_ZONE_LABEL}.</p>
    </Card>
  );
}

export interface SavedBooking { reference: string; token: string; startsAt: string }

const local = (): Storage | null => { try { return window.localStorage; } catch { return null; } };

export function savedBookings(store: Storage | null = local(), now = Date.now()): SavedBooking[] {
  try {
    const list = JSON.parse(store?.getItem(SAVED_KEY) || '[]') as SavedBooking[];
    // Keep a fortnight after the appointment, newest first.
    return list.filter(b => /^[0-9a-f]{64}$/.test(b.token) && new Date(b.startsAt).getTime() > now - 14 * 864e5)
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt)).slice(0, 10);
  } catch {
    return [];
  }
}

export function rememberBooking(b: SavedBooking, store: Storage | null = local()): void {
  try {
    const rest = savedBookings(store).filter(x => x.token !== b.token);
    store?.setItem(SAVED_KEY, JSON.stringify([b, ...rest].slice(0, 10)));
  } catch { /* storage blocked: the link is still on screen */ }
}
