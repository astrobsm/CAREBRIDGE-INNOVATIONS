/**
 * Today's video clinic board: every video consultation of the clinic day
 * (Nigeria time) with what it is waiting for: payment, the patient waiting,
 * in the call, overdue (10+ minutes past the start with nobody in the call),
 * the running-late notice and whether the note is signed. Refreshes every 30
 * seconds and when the screen is shown again. Online only (the page says so).
 * Practice bookings are listed with a PRACTICE tag: staff rehearse on the real
 * day, and the board is where the front desk watches. Tapping a row opens the
 * booking's card on the Bookings tab.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import { explainTeleconsultError, listBoardBookings, listRunningLate, type BoardBooking, type StaffLate } from '../teleconsultService';
import { CLINIC_ZONE_LABEL, lagosDay, lagosDayLong, lagosTime } from '../timezone';
import { CALL_WORDS, PAYMENT_WORDS, boardCounts, boardRows, lagosDayRange, type BoardRow } from './board';

export const BOARD_REFRESH_MS = 30_000;

const chip = 'rounded-full px-2 py-0.5 text-xs font-semibold';
const PAY_CLASS: Record<BoardRow['payment'], string> = {
  paid: 'bg-emerald-100 text-emerald-800', waived: 'bg-emerald-100 text-emerald-800', receipt: 'bg-amber-100 text-amber-900',
  unpaid: 'bg-red-100 text-red-800', refund_due: 'bg-amber-100 text-amber-900', refunded: 'bg-gray-100 text-gray-700',
};
const CALL_CLASS: Record<BoardRow['call'], string> = {
  not_started: 'bg-gray-100 text-gray-800', waiting: 'bg-teal-700 text-white', in_call: 'bg-teal-100 text-teal-900',
  ended: 'bg-gray-100 text-gray-700', did_not_happen: 'bg-gray-100 text-gray-700', cancelled: 'bg-gray-100 text-gray-600',
};

export default function ClinicBoard({ hospitalId, now: fixedNow }: { hospitalId: string; now?: Date }) {
  const [list, setList] = useState<BoardBooking[] | null>(null);
  const [late, setLate] = useState<Map<string, StaffLate>>(new Map());
  const [error, setError] = useState('');
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(() => fixedNow ?? new Date());
  const day = lagosDay(tick);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const rows = await listBoardBookings({ hospitalId, ...lagosDayRange(day) });
      const notices = await listRunningLate(hospitalId, rows.map(r => r.id)).catch(() => new Map<string, StaffLate>());
      setList(rows);
      setLate(notices);
      setError('');
      setCheckedAt(new Date());
    } catch (e) {
      setError(explainTeleconsultError(e).message);
    } finally {
      setBusy(false);
    }
  }, [hospitalId, day]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (fixedNow) return;
    const t = setInterval(() => { setTick(new Date()); void load(); }, BOARD_REFRESH_MS);
    const onShow = () => { if (document.visibilityState === 'visible') { setTick(new Date()); void load(); } };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onShow); window.removeEventListener('focus', onShow); };
  }, [load, fixedNow]);

  const rows = useMemo(() => boardRows(list ?? [], late, tick), [list, late, tick]);
  const counts = boardCounts(rows);

  return (
    <div className="space-y-3" data-testid="tc-board">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 min-w-[12rem] text-base font-semibold">Today, {lagosDayLong(day)}</h2>
        <button type="button" className="min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
          onClick={() => void load()} disabled={busy} data-testid="tc-board-refresh"><RefreshCw size={16} aria-hidden="true" /> Refresh</button>
      </div>
      <p className="text-sm text-gray-700" role="status" data-testid="tc-board-counts">
        {counts.total} {counts.total === 1 ? 'consultation' : 'consultations'} · {counts.waiting} waiting · {counts.inCall} in the call
        {counts.overdue ? ` · ${counts.overdue} overdue` : ''}{counts.unsigned ? ` · ${counts.unsigned} ${counts.unsigned === 1 ? 'note' : 'notes'} to sign` : ''}
        {checkedAt ? ` · checked ${lagosTime(checkedAt)}` : ''}
      </p>
      {error && <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert" data-testid="tc-board-error">{error}</p>}
      {!list && !error && <p className="text-sm text-gray-600" role="status">Loading…</p>}
      {list && rows.length === 0 && <p className="text-sm text-gray-700" data-testid="tc-board-empty">No video consultations today.</p>}
      {rows.length > 0 && (
        <ul className="space-y-2" aria-label="Today's video consultations">
          {rows.map(r => <li key={r.id}><BoardItem r={r} /></li>)}
        </ul>
      )}
      <p className="text-xs text-gray-600">Times are {CLINIC_ZONE_LABEL}. The board refreshes every 30 seconds. Overdue: 10 minutes past the start and nobody in the call.</p>
    </div>
  );
}

function BoardItem({ r }: { r: BoardRow }) {
  const to = `/teleconsultations?tab=bookings&booking=${encodeURIComponent(r.id)}${r.practice ? '&practice=1' : ''}`;
  const border = r.overdue ? 'border-red-400 bg-red-50/60' : r.call === 'waiting' ? 'border-teal-600 bg-teal-50/60' : r.practice ? 'border-dashed border-purple-400' : 'border-gray-200';
  return (
    <Link to={to} className={`block rounded-xl border p-3 min-w-0 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 ${border}`}
      data-testid="tc-board-row" data-call={r.call} data-overdue={r.overdue ? 'true' : undefined}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-base font-bold tabular-nums">{lagosTime(r.startsAt)}</span>
        <span className="font-semibold break-words min-w-0">{r.patient}</span>
        <span className="text-sm text-gray-700 break-words min-w-0">with {r.doctor}</span>
        {r.practice && <span className={`${chip} bg-purple-700 text-white tracking-wide`} data-testid="tc-board-practice">PRACTICE</span>}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <span className={`${chip} ${PAY_CLASS[r.payment]}`} data-testid="tc-board-pay">{PAYMENT_WORDS[r.payment]}</span>
        <span className={`${chip} ${CALL_CLASS[r.call]}`} data-testid="tc-board-call">
          {CALL_WORDS[r.call]}{r.waitingSince ? ` since ${lagosTime(r.waitingSince)}` : ''}
        </span>
        {r.overdue && <span className={`${chip} bg-red-700 text-white inline-flex items-center gap-1`} data-testid="tc-board-overdue"><AlertTriangle size={12} aria-hidden="true" /> Overdue</span>}
        {r.late && <span className={`${chip} bg-amber-100 text-amber-950 inline-flex items-center gap-1`} data-testid="tc-board-late"><Clock size={12} aria-hidden="true" /> {r.late}</span>}
        {r.call === 'ended' && (r.signed
          ? <span className={`${chip} bg-emerald-100 text-emerald-800 inline-flex items-center gap-1`} data-testid="tc-board-signed"><CheckCircle2 size={12} aria-hidden="true" /> Note signed</span>
          : <span className={`${chip} bg-amber-100 text-amber-900`} data-testid="tc-board-unsigned">Note not signed</span>)}
      </div>
    </Link>
  );
}
