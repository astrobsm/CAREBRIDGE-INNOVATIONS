/**
 * The running plan and its renewal (renewal.ts): when it ends, the renewal
 * price, "Send the renewal reminder on WhatsApp" (staff send it; from 72 h
 * before the end the card turns amber, red once ended), and "Renewal paid"
 * (records the payment and adds one more period). A receipt uploaded on the
 * plan link during the plan renews it too (the enrolment page).
 */
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { MessageCircle, RefreshCw } from 'lucide-react';
import { AsyncButton } from '../../../components/motion';
import { whatsappNumber } from '../../patients/patientTimeline';
import { visitRecipients } from '../assessmentVisit';
import { naira } from '../fees';
import { paymentProblem } from '../model';
import { longDay, markRenewalReminderSent, recordRenewal, type RenewalState } from '../renewal';
import { renewalReminderText } from '../renewal';
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS, type HomeCareEnrolment, type HomeCarePayment, type HomeCareSettings, type PaymentMethod } from '../types';
import { whatsAppUrl } from '../whatsapp';
import { Num, Section, Select, Text, btn, btnPrimary } from './ui';

type Actor = { id: string; name: string };

const today = () => { const d = new Date(); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

export function renewalHeadline(r: RenewalState): string {
  if (r.state === 'ended') return `Ended ${longDay(r.periodEnd)} — not renewed`;
  const days = Math.floor(r.hoursLeft / 24);
  if (r.state === 'due') return r.hoursLeft < 24 ? `Ends today/tomorrow (${longDay(r.periodEnd)}) — renewal due` : `Ends in ${days} day${days === 1 ? '' : 's'} (${longDay(r.periodEnd)}) — renewal due`;
  return `Runs to ${longDay(r.periodEnd)}`;
}

export default function RenewalSection({ e, r, canPay, canManage, actor, settings, patient, persist, dirty }: {
  e: HomeCareEnrolment;
  r: RenewalState;
  canPay: boolean;
  canManage: boolean;
  actor: Actor;
  settings: HomeCareSettings;
  patient: { name: string; phone?: string; nextOfKin?: { name?: string; relationship?: string; phone?: string } } | null;
  persist: (next: HomeCareEnrolment) => Promise<void>;
  dirty: boolean;
}) {
  const recipients = useMemo(() => visitRecipients({
    contacts: [
      ...(e.agreement?.signer?.phone ? [{ name: e.agreement.signer.name, relationship: e.agreement.signer.capacity === 'patient' ? 'the patient, signed' : 'signed the agreement', phone: e.agreement.signer.phone }] : []),
      ...(e.plan?.emergencyContacts ?? []),
    ],
    nextOfKin: patient?.nextOfKin,
    patient: patient ? { name: patient.name, phone: patient.phone } : null,
  }), [e.agreement, e.plan?.emergencyContacts, patient]);
  const [to, setTo] = useState('');
  const recipient = recipients.find(x => x.key === to) ?? recipients[0];
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState<{ amount?: number; date: string; method: PaymentMethod; reference: string }>({ amount: r.amount, date: today(), method: 'transfer', reference: '' });

  const text = renewalReminderText(r, {
    recipientName: recipient?.name, patientName: patient?.name ?? 'the patient', practiceName: settings.practiceName, practicePhone: settings.practicePhone,
    signedBy: actor.name, bankName: settings.bankName, accountName: settings.accountName, accountNumber: settings.accountNumber,
  });

  const sent = async () => {
    try { await persist(markRenewalReminderSent(e, r, actor, new Date())); } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save'); }
  };

  const record = async () => {
    const payment: HomeCarePayment = {
      id: globalThis.crypto.randomUUID(), amount: pay.amount ?? 0, date: pay.date, method: pay.method,
      reference: pay.reference.trim() || undefined, receivedBy: actor.id, receivedByName: actor.name, note: `${r.plan.label} renewal`, recordedAt: '',
    };
    const problem = paymentProblem(payment);
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    try {
      await persist(recordRenewal(e, payment, actor, new Date()));
      toast.success(`Renewed to ${longDay(r.next.end)}`);
      setPaying(false);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save'); } finally { setBusy(false); }
  };

  const tone = r.state === 'ended' ? 'red' : r.state === 'due' ? 'amber' : undefined;
  return (
    <Section id="hc-renewal" title={`${r.plan.label} and renewal`} summary={renewalHeadline(r)} open={r.state !== 'ok'} tone={tone}>
      <div className="space-y-3" data-testid="hc-renewal">
        <p className={`rounded-lg p-2 text-sm ${r.state === 'ended' ? 'bg-red-50 text-red-900' : r.state === 'due' ? 'bg-amber-50 text-amber-950' : 'bg-teal-50 text-teal-950'}`} data-testid="hc-renewal-state">
          {r.plan.label}: {longDay(r.periodStart)} to <strong>{longDay(r.periodEnd)}</strong>{r.renewals ? ` (renewed ${r.renewals} time${r.renewals === 1 ? '' : 's'})` : ''}.{' '}
          {r.state === 'ok'
            ? `The renewal reminder becomes due 72 hours before it ends.`
            : r.state === 'due' ? 'Renewal is due: send the reminder and record the payment when it comes.' : 'It has ended without a renewal. Renew it, or finish home care below.'}
        </p>
        <p className="text-sm">Next {r.plan.weeks} weeks ({longDay(r.next.start)} to {longDay(r.next.end)}): <strong data-testid="hc-renewal-amount">{naira(r.amount)}</strong>, paid up front.</p>

        <div className="space-y-2 border-t pt-2">
          {recipients.length > 1 && <Select label="Send to" value={recipient?.key} options={recipients.map(x => ({ id: x.key, label: x.label }))} onChange={setTo} />}
          <a className={`${r.state !== 'ok' && !r.reminderSent ? btnPrimary : btn} inline-flex items-center gap-1`} href={whatsAppUrl(text, whatsappNumber(recipient?.phone))} target="_blank" rel="noreferrer"
            onClick={() => { if (canManage) void sent(); }} data-testid="hc-renewal-remind">
            <MessageCircle size={16} /> {r.reminderSent ? 'Send the renewal reminder again' : 'Send the renewal reminder on WhatsApp'}</a>
          {r.reminderSent && e.renewalReminderSentAt && <p className="text-xs text-gray-600" data-testid="hc-renewal-sent">Reminder sent {new Date(e.renewalReminderSentAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</p>}
        </div>

        {canPay && (
          <div className="space-y-2 border-t pt-2">
            {!paying ? (
              <button type="button" className={btn} onClick={() => setPaying(true)} disabled={dirty} data-testid="hc-renewal-paid"><RefreshCw size={16} className="inline" /> Renewal paid — record it…</button>
            ) : (
              <div className="rounded-lg border border-gray-300 p-2 space-y-2" data-testid="hc-renewal-form">
                <div className="grid grid-cols-2 gap-2">
                  <Num label="Amount received (₦)" value={pay.amount} onChange={v => setPay(p => ({ ...p, amount: v }))} testId="hc-renewal-pay-amount" />
                  <Text label="Date paid" type="date" value={pay.date} onChange={v => setPay(p => ({ ...p, date: v }))} />
                  <Select label="How" value={pay.method} options={PAYMENT_METHODS.map(m => ({ id: m, label: PAYMENT_METHOD_LABEL[m] }))} onChange={m => setPay(p => ({ ...p, method: m }))} />
                  <Text label="Transfer / POS reference" value={pay.reference} onChange={v => setPay(p => ({ ...p, reference: v }))} testId="hc-renewal-pay-ref" />
                </div>
                <div className="flex gap-2">
                  <AsyncButton type="button" className={btnPrimary} busy={busy} onClick={() => void record()} workingLabel="Saving…" data-testid="hc-renewal-pay-save">Record — renew to {longDay(r.next.end)}</AsyncButton>
                  <button type="button" className={btn} onClick={() => setPaying(false)}>Cancel</button>
                </div>
              </div>
            )}
            <p className="text-xs text-gray-600">A receipt the family uploads on the plan link renews the plan too, once you confirm it above.</p>
          </div>
        )}
      </div>
    </Section>
  );
}
