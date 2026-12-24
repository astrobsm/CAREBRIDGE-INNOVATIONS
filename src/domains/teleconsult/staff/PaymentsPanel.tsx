/**
 * Payments: the receipts patients sent, oldest first, and the refunds still
 * to pay back. Only the payments role sees this tab, and the server checks the
 * role again on every decision.
 *
 *   Confirm        the money is in the account (type what actually arrived)
 *   Not accepted   with a reason the patient sees; they can send another
 *   Refund         money that came after the time was lost or cancelled
 *   Mark refund paid, with a note of how it was paid back
 *
 * Two staff deciding the same receipt at once: the server lets one through
 * and tells the other who decided it.
 */

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, Check, Image as ImageIcon, RefreshCw, RotateCcw, X } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { CLINIC_ZONE_LABEL, lagosDate, lagosTime, nairaAmount } from '../timezone';
import { PAYMENT_STATUS_LABEL, VISIT_KIND_LABEL, type TeleconsultBooking, type TeleconsultProof } from '../types';
import {
  confirmPayment, getBookings, listPendingProofs, listRefundsDue, markRefunded, proofImage, refundProof, rejectPayment,
} from '../teleconsultService';
import { ensureTeleconsultInvoice } from './invoice';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';
const btnPrimary = 'min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-1.5';
const input = 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-base';

export interface PaymentsQueue { proofs: TeleconsultProof[]; bookings: Record<string, TeleconsultBooking>; refunds: TeleconsultBooking[] }

export async function loadPaymentsQueue(hospitalId: string): Promise<PaymentsQueue> {
  const [proofs, refunds] = await Promise.all([listPendingProofs(hospitalId), listRefundsDue(hospitalId)]);
  const list = await getBookings([...new Set(proofs.map(p => p.booking_id))]);
  return { proofs, refunds, bookings: Object.fromEntries(list.map(b => [b.id, b])) };
}

export default function PaymentsPanel({ hospitalId, onCount }: { hospitalId: string; onCount?: (n: number) => void }) {
  const [q, setQ] = useState<PaymentsQueue | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      const next = await loadPaymentsQueue(hospitalId);
      setQ(next);
      onCount?.(next.proofs.length);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [hospitalId, onCount]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const t = setInterval(() => void load(), 30_000); return () => clearInterval(t); }, [load]);

  if (error) return <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert" data-testid="tc-pay-error">{error}</p>;
  if (!q) return <p className="text-sm text-gray-600" role="status">Loading…</p>;
  return (
    <div className="space-y-4" data-testid="tc-payments">
      <div className="flex justify-end"><button type="button" className={btn} onClick={() => void load()}><RefreshCw size={16} aria-hidden="true" /> Refresh</button></div>
      <section className="space-y-2" data-testid="tc-pay-queue">
        <h2 className="text-base font-semibold">Receipts to check ({q.proofs.length})</h2>
        <p className="text-sm text-gray-600">Check each one against the bank account before confirming. A booking is confirmed only when the money has arrived.</p>
        {q.proofs.length === 0 ? <p className="text-sm text-gray-600">No receipts waiting.</p> : (
          <ul className="space-y-2">
            {q.proofs.map(p => <li key={p.id}><ProofCard p={p} b={q.bookings[p.booking_id]} onDone={load} /></li>)}
          </ul>
        )}
      </section>
      <section className="space-y-2" data-testid="tc-refunds">
        <h2 className="text-base font-semibold">Refunds to pay back ({q.refunds.length})</h2>
        {q.refunds.length === 0 ? <p className="text-sm text-gray-600">No refunds due.</p> : (
          <ul className="space-y-2">
            {q.refunds.map(b => <li key={b.id}><RefundCard b={b} onDone={load} /></li>)}
          </ul>
        )}
      </section>
      <p className="text-xs text-gray-500">Times are {CLINIC_ZONE_LABEL}.</p>
    </div>
  );
}

function BookingLine({ b }: { b?: TeleconsultBooking }) {
  if (!b) return <p className="text-sm text-gray-600">Booking details not available. Refresh.</p>;
  const received = Number(b.amount_received ?? 0);
  return (
    <div>
      <p className="font-semibold">{b.is_rehearsal && <span className="mr-1.5 rounded-full bg-purple-700 px-2 py-0.5 text-xs font-bold tracking-wide text-white" data-testid="tc-pay-practice">PRACTICE</span>}{b.patient_name} <span className="text-sm font-normal text-gray-600">· {b.reference}</span></p>
      {b.is_rehearsal && <p className="text-sm text-purple-900">Practice booking for staff training: no real money, no invoice and no receipt.</p>}
      <p className="text-sm text-gray-800">{lagosDate(b.starts_at)}, {lagosTime(b.starts_at)} · {b.clinician_name} · {VISIT_KIND_LABEL[b.visit_kind]}</p>
      <p className="text-sm text-gray-800">Fee {nairaAmount(b.fee_quoted)}{received > 0 ? ` · already received ${nairaAmount(received)}` : ''} · {PAYMENT_STATUS_LABEL[b.payment_status]}</p>
    </div>
  );
}

function ProofCard({ p, b, onDone }: { p: TeleconsultProof; b?: TeleconsultBooking; onDone: () => Promise<void> }) {
  const { user } = useAuth();
  const due = b ? Math.max(Number(b.fee_quoted) - Number(b.amount_received ?? 0), 0) : 0;
  const [amount, setAmount] = useState(String(p.amount_claimed));
  const [note, setNote] = useState('');
  const [panel, setPanel] = useState<'' | 'reject' | 'refund'>('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [img, setImg] = useState<string | null | undefined>(undefined);
  const n = Number(amount);
  const amountOk = amount.trim() !== '' && Number.isFinite(n) && n > 0 && n <= 1e8;

  async function showImage() {
    try { setImg(await proofImage(p.id)); } catch (e) { toast.error(e instanceof Error ? e.message : String(e)); }
  }
  async function run(what: 'confirm' | 'reject' | 'refund') {
    setBusy(true);
    try {
      if (what === 'confirm') {
        const r = await confirmPayment(p.id, n, note.trim());
        if (r.payment_status === 'confirmed') {
          toast.success('Payment confirmed. The booking is confirmed.');
          const [fresh] = await getBookings([p.booking_id]);
          if (fresh && user) await ensureTeleconsultInvoice(fresh, user.id).catch(() => false);
        } else {
          toast.success(`Part payment recorded. ${r.balance ? `${nairaAmount(r.balance)} still to pay.` : ''}`);
        }
      } else if (what === 'reject') {
        await rejectPayment(p.id, reason.trim());
        toast.success('Marked not accepted. The patient sees the reason and can send another receipt.');
      } else {
        await refundProof(p.id, n, reason.trim());
        toast.success('Recorded as money to pay back (Refunds below).');
      }
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e), { duration: 8000 });
      await onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="min-w-0 overflow-hidden rounded-xl border border-gray-200 p-3 space-y-2" data-testid="tc-pay-proof">
      <BookingLine b={b} />
      <div className="rounded-lg bg-gray-50 p-2 text-sm space-y-0.5">
        <p className="break-words"><strong>{nairaAmount(p.amount_claimed)}</strong> from {p.payer_name}, paid on {p.paid_on}{p.reference ? ` · ref ${p.reference}` : ''}</p>
        {p.note && <p className="text-gray-700">Note: {p.note}</p>}
        <p className="text-xs text-gray-600">Sent {lagosDate(p.created_at)} {lagosTime(p.created_at)}</p>
      </div>
      {p.late && (
        <p className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900" data-testid="tc-pay-late">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> Sent after the hold ended. Confirming keeps the booking only if the time is still free; otherwise use Refund.
        </p>
      )}
      {p.same_image_as && (
        <p className="flex gap-2 rounded-lg border border-red-300 bg-red-50 p-2 text-sm text-red-900" data-testid="tc-pay-same-image">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> The same picture was sent for booking {p.same_image_as}. Check the bank statement carefully.
        </p>
      )}
      {p.image_deleted_at ? (
        <p className="text-sm text-gray-700" data-testid="tc-pay-image-deleted">The picture was deleted on {lagosDate(p.image_deleted_at)}, 90 days after the decision. The details above are kept.</p>
      ) : img === undefined ? (
        <button type="button" className={btn} onClick={() => void showImage()} data-testid="tc-pay-show"><ImageIcon size={16} aria-hidden="true" /> Show the receipt</button>
      ) : img === null ? <p className="text-sm text-gray-700">The picture could not be shown.</p> : (
        <img src={img} alt={`Receipt sent by ${p.payer_name}`} className="block h-auto max-h-[28rem] w-full max-w-md rounded-lg border border-gray-200 object-contain object-left" data-testid="tc-pay-image" />
      )}
      <label className="block text-sm font-medium">Amount that reached the account (₦)
        <input className={input} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} data-testid="tc-pay-amount" />
      </label>
      {amountOk && b && n < due && <p className="text-sm text-amber-900" data-testid="tc-pay-part">Less than the {nairaAmount(due)} due: this is recorded as part payment and the patient is asked for the rest.</p>}
      <label className="block text-sm font-medium">Note (optional, staff only)
        <input className={input} value={note} maxLength={300} onChange={e => setNote(e.target.value)} data-testid="tc-pay-note" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={busy || !amountOk} onClick={() => void run('confirm')} data-testid="tc-pay-confirm"><Check size={16} aria-hidden="true" /> Confirm: the money is in</button>
        <button type="button" className={btn} disabled={busy} onClick={() => { setPanel(panel === 'reject' ? '' : 'reject'); setReason(''); }} data-testid="tc-pay-reject"><X size={16} aria-hidden="true" /> Not accepted</button>
        <button type="button" className={btn} disabled={busy} onClick={() => { setPanel(panel === 'refund' ? '' : 'refund'); setReason(''); }} data-testid="tc-pay-refund"><RotateCcw size={16} aria-hidden="true" /> Refund</button>
      </div>
      {panel !== '' && (
        <div className={`rounded-lg border p-3 space-y-2 ${panel === 'reject' ? 'border-red-200 bg-red-50' : 'border-sky-200 bg-sky-50'}`}>
          <label className="block text-sm font-medium">
            {panel === 'reject' ? 'Reason (the patient sees it)' : 'Note (for example, "Paid after the time was given away")'}
            <input className={input} value={reason} maxLength={300} onChange={e => setReason(e.target.value)} data-testid="tc-pay-reason" />
          </label>
          {panel === 'refund' && <p className="text-sm">Use this only for money that reached the account but cannot be used for this booking. It is listed under Refunds until you mark it paid back.</p>}
          <button type="button" className={panel === 'reject' ? 'min-h-[44px] px-4 rounded-lg bg-red-700 text-white text-sm font-semibold disabled:opacity-50' : btnPrimary}
            disabled={busy || reason.trim().length < 3 || (panel === 'refund' && !amountOk)} onClick={() => void run(panel)} data-testid="tc-pay-decide">
            {panel === 'reject' ? 'Mark not accepted' : `Record ${amountOk ? nairaAmount(n) : ''} to pay back`}
          </button>
        </div>
      )}
    </article>
  );
}

function RefundCard({ b, onDone }: { b: TeleconsultBooking; onDone: () => Promise<void> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      await markRefunded(b.id, note.trim());
      toast.success('Refund marked as paid back.');
      await onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      await onDone();
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="rounded-xl border border-gray-200 p-3 space-y-2" data-testid="tc-refund">
      <BookingLine b={b} />
      <p className="text-sm font-semibold">To pay back: {nairaAmount(b.amount_received)}{b.cancel_reason ? ` · Cancelled: ${b.cancel_reason}` : ''}</p>
      <label className="block text-sm font-medium">How it was paid back (for example, "Transfer to payer, ref 12345")
        <input className={input} value={note} maxLength={300} onChange={e => setNote(e.target.value)} data-testid="tc-refund-note" />
      </label>
      <button type="button" className={btnPrimary} disabled={busy || note.trim().length < 3} onClick={() => void go()} data-testid="tc-refund-done"><Check size={16} aria-hidden="true" /> Mark refund paid</button>
    </article>
  );
}
