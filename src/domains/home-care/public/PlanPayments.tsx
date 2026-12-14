/**
 * On the patient's plan link: "Paid? Upload the proof of payment" for the
 * plan's up-front fees, and the receipts sent with what the practice said.
 * The practice checks each receipt with the bank; once the up-front fees are
 * confirmed (and the agreement is signed), care starts.
 */

import { useCallback, useEffect, useState } from 'react';
import { naira } from '../fees';
import { proofRefusalInWords, type ProofListItem, type ProofPayload } from '../paymentProof';
import type { LinkApi } from './api';
import { LinkApiError } from './api';
import PaymentProofForm, { ProofList } from './PaymentProofForm';
import ReceiptDownload from './ReceiptDownload';
import { ackFromPaymentFacts, methodLabel, type AckPayment, type AckPractice } from '../receiptCore';

export default function PlanPayments({ api, token, pin, upfront, signed, practice, patient }: {
  api: LinkApi; token: string; pin: string; upfront: number; signed: boolean;
  practice: AckPractice; patient: { name: string; hospitalNumber?: string };
}) {
  const [proofs, setProofs] = useState<ProofListItem[] | null>(null);
  const [payments, setPayments] = useState<AckPayment[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.payments(token, pin);
      if (r.ok) { setProofs(r.proofs); setPayments(r.payments ?? null); } else setUnavailable(true);
    } catch { setUnavailable(true); }
  }, [api, token, pin]);
  useEffect(() => { void load(); }, [load]);

  const send = async (p: ProofPayload): Promise<string | null> => {
    setBusy(true);
    try {
      const r = await api.payments(token, pin, p);
      if (r.ok) { setProofs(r.proofs); setPayments(r.payments ?? null); return null; }
      return proofRefusalInWords(r);
    } catch (e) {
      return e instanceof LinkApiError ? e.message : 'Sending failed. Try again.';
    } finally { setBusy(false); }
  };

  // The server is not updated yet (or refused): the page works as before.
  if (unavailable || !proofs) return null;
  // Recorded payments (cash and POS too) once the server sends them; a confirmed receipt counts even before its payment syncs.
  const recorded = (payments ?? []).reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0);
  const confirmed = Math.max(recorded, proofs.filter(p => p.status === 'confirmed').reduce((s, p) => s + p.amount, 0));
  const paidUp = upfront > 0 && confirmed >= upfront;
  const pending = proofs.some(p => p.status === 'pending');

  return (
    <section className="rounded-xl border-2 border-teal-300 bg-white p-3 space-y-3" data-testid="hc-plan-payments">
      <h2 className="text-base font-bold text-gray-900">{paidUp ? 'Payment received' : 'Paid? Upload the proof of payment'}</h2>
      {paidUp ? (
        <p className="text-sm text-emerald-900">The practice has confirmed {naira(confirmed)}. {signed ? 'Care starts as planned — the coordinator will confirm the first visit.' : 'Please sign the agreement below so care can start.'}</p>
      ) : (
        <>
          <p className="text-sm text-gray-700">To pay before care starts: <strong>{naira(upfront)}</strong>{confirmed > 0 ? ` (${naira(confirmed)} confirmed so far)` : ''}. After paying into the account above, send a picture or screenshot of the receipt here. The practice checks it with the bank; care starts once the payment is confirmed{signed ? '' : ' and the agreement is signed'}.</p>
          {pending && <p className="text-sm text-gray-700">We have your receipt and will check it shortly.</p>}
          <PaymentProofForm amount={Math.max(0, upfront - confirmed)} busy={busy} onSend={send} testId="hc-plan-proof" />
        </>
      )}
      <ProofList proofs={proofs} />
      {payments && payments.length > 0 && (
        <div className="space-y-2 border-t pt-2" data-testid="hc-plan-receipts">
          <h3 className="text-sm font-semibold text-gray-900">Your receipts</h3>
          {payments.map(p => (
            <div key={p.id} className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 space-y-1">
              <p className="text-sm text-emerald-950">{naira(Number(p.amount))} · {p.date} · {methodLabel(p.method)}</p>
              <ReceiptDownload testId={`hc-plan-receipt-${p.id.slice(0, 8)}`} make={() => ackFromPaymentFacts({
                payments, paymentId: p.id, requiredUpfront: upfront, patientName: patient.name, hospitalNumber: patient.hospitalNumber,
                payerName: p.payerName, practice, now: new Date(),
              })} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
