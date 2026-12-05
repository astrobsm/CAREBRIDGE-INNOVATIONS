/** Record (or void) an up-front payment: amount, date, method, reference, who received it. */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { AsyncButton, Sheet } from '../../../components/motion';
import { feeSummary, naira, paidTotal } from '../fees';
import { paymentProblem, recordPayment, voidPayment, type Actor } from '../model';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL, type HomeCareEnrolment, type HomeCarePayment, type PaymentMethod } from '../types';
import { Num, Select, Text, btn, btnPrimary } from './ui';

const today = () => new Date().toISOString().slice(0, 10);

export default function PaymentSheet({ open, onClose, e, actor, onEnrolment }: {
  open: boolean; onClose: () => void; e: HomeCareEnrolment; actor: Actor & { name: string }; onEnrolment: (next: HomeCareEnrolment) => Promise<void>;
}) {
  const f = feeSummary(e);
  const paid = paidTotal(e.payments);
  const [amount, setAmount] = useState<number | undefined>(Math.max(0, f.requiredUpfront - paid) || undefined);
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [reference, setReference] = useState('');
  const [receivedByName, setReceivedByName] = useState(actor.name);
  const [voidReason, setVoidReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const draft: Partial<HomeCarePayment> = { amount, date, method: method || undefined, reference: reference.trim() || undefined, receivedBy: receivedByName.trim() ? actor.id : '', receivedByName: receivedByName.trim() };
  const problem = paymentProblem(draft);

  const save = async () => {
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    try {
      const p: HomeCarePayment = { ...(draft as HomeCarePayment), id: globalThis.crypto.randomUUID(), recordedAt: new Date().toISOString() };
      await onEnrolment(recordPayment(e, p, actor, new Date()));
      toast.success('Payment recorded');
      onClose();
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not record the payment'); } finally { setBusy(false); }
  };

  return (
    <Sheet open={open} onClose={onClose} label="Record a payment" size="md">
      <div className="p-4 space-y-3" data-testid="hc-payment">
        <h2 className="text-lg font-bold">Payments</h2>
        <p className="text-sm">Required before care starts: <strong>{naira(f.requiredUpfront)}</strong> ({f.upfrontLabel}). Received: <strong>{naira(paid)}</strong>.</p>
        <Num label="Amount received (₦)" value={amount} onChange={setAmount} testId="hc-pay-amount" />
        <Text label="Date" type="date" value={date} onChange={setDate} />
        <Select label="Method" value={method} options={PAYMENT_METHODS.map(m => ({ id: m, label: PAYMENT_METHOD_LABEL[m] }))} onChange={setMethod} />
        <Text label={method === 'cash' ? 'Receipt number (optional)' : 'Transfer / POS reference'} value={reference} onChange={setReference} />
        <Text label="Received by" value={receivedByName} onChange={setReceivedByName} />
        {problem && amount != null && <p className="text-xs text-amber-800">{problem}</p>}
        <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={!!problem} onClick={() => void save()}>Record payment</AsyncButton>

        {e.payments.length > 0 && (
          <div className="space-y-2 pt-2 border-t">
            {e.payments.map(p => (
              <div key={p.id} className={`text-sm rounded-lg border p-2 ${p.voidedAt ? 'opacity-60 line-through' : ''}`}>
                <p>{p.date} · {naira(p.amount)} · {PAYMENT_METHOD_LABEL[p.method]}{p.reference ? ` · ref ${p.reference}` : ''} · {p.receivedByName || p.receivedBy}</p>
                {p.voidedAt ? <p className="text-xs no-underline">Voided: {p.voidReason}</p> : (
                  <div className="flex gap-2 items-end mt-1">
                    <div className="flex-1"><Text label="Reason to void" value={voidReason[p.id]} onChange={v => setVoidReason(o => ({ ...o, [p.id]: v }))} /></div>
                    <button type="button" className={btn} disabled={busy || !voidReason[p.id]?.trim()} onClick={async () => {
                      try { await onEnrolment(voidPayment(e, p.id, voidReason[p.id] ?? '', actor, new Date())); toast.success('Payment voided'); } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not void'); }
                    }}>Void</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}
