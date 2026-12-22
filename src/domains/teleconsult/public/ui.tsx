/**
 * Pieces shared by the two patient pages. No EMR imports.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { Copy, Video } from 'lucide-react';
import { countdown, nairaAmount } from '../timezone';
import type { BankDetails } from './api';

export const btnPrimary = 'min-h-[48px] px-4 rounded-xl bg-teal-700 text-white font-semibold disabled:opacity-50';
export const btnPlain = 'min-h-[48px] px-4 rounded-xl border border-gray-300 bg-white text-gray-900 font-medium disabled:opacity-50';

export function PageShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-white text-gray-900">
      <div className="mx-auto max-w-xl px-3 py-4 space-y-3">
        <header className="flex items-center gap-2">
          <Video size={22} className="text-teal-700" aria-hidden="true" />
          <h1 className="text-xl font-bold">{title}</h1>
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
