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

export default function PlanPayments({ api, token, pin, upfront, signed }: { api: LinkApi; token: string; pin: string; upfront: number; signed: boolean }) {
  const [proofs, setProofs] = useState<ProofListItem[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.payments(token, pin);
      if (r.ok) setProofs(r.proofs); else setUnavailable(true);
    } catch { setUnavailable(true); }
  }, [api, token, pin]);
  useEffect(() => { void load(); }, [load]);

  const send = async (p: ProofPayload): Promise<string | null> => {
    setBusy(true);
    try {
      const r = await api.payments(token, pin, p);
      if (r.ok) { setProofs(r.proofs); return null; }
      return proofRefusalInWords(r);
    } catch (e) {
      return e instanceof LinkApiError ? e.message : 'Sending failed. Try again.';
    } finally { setBusy(false); }
  };

  // The server is not updated yet (or refused): the page works as before.
  if (unavailable || !proofs) return null;
  const confirmed = proofs.filter(p => p.status === 'confirmed').reduce((s, p) => s + p.amount, 0);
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
    </section>
  );
}
