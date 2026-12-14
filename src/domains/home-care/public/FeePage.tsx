/**
 * The application's fee page: shown straight after the application is sent,
 * and again from its private link (/home-care-apply#fee=HC-XXXXXX.<token>;
 * the token stays in the #fragment, so it never reaches a server log).
 *
 *   Welcome -> the home assessment fee and the account to pay into -> upload
 *   the receipt -> the receipts sent and what the practice said -> once the
 *   fee is confirmed: "we will call you to book the home visit".
 *
 * The practice confirms the fee before it accepts the application and books
 * the visit. The fee is separate from the care plan's fees.
 */

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, MessageCircle } from 'lucide-react';
import { naira } from '../fees';
import { BUILT_IN_ACCOUNT, feePageUrl, proofRefusalInWords, type ProofPayload } from '../paymentProof';
import { EMERGENCY_NOTICE } from '../intake';
import { IntakeApiError, type FeePageResult, type IntakeApi, type PublicInfo } from './intakeApi';
import { CallPractice, EmergencyNotice, Shell } from './intakeUi';
import PaymentProofForm, { ProofList } from './PaymentProofForm';
import ReceiptDownload from './ReceiptDownload';
import { ackFromFeeFacts, feeFactsFromAnswer } from '../receiptCore';

type Open = Extract<FeePageResult, { ok: true }>;

const fmt = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export default function FeePage({ api, info, title, reference, token, justSent, origin }: {
  api: IntakeApi; info: PublicInfo | null; title: string; reference: string; token: string; justSent?: boolean; origin: string;
}) {
  const [page, setPage] = useState<Open | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = feePageUrl(origin, reference, token);

  const load = useCallback(async () => {
    try {
      const r = await api.fee(reference, token);
      if (r.ok) { setPage(r); setError(null); } else setError(proofRefusalInWords(r));
    } catch (e) { setError(e instanceof IntakeApiError ? e.message : 'The page could not be loaded. Try again.'); }
  }, [api, reference, token]);
  useEffect(() => { void load(); }, [load]);

  const send = async (p: ProofPayload): Promise<string | null> => {
    setBusy(true);
    try {
      const r = await api.fee(reference, token, p);
      if (r.ok) { setPage(r); window.scrollTo?.(0, 0); return null; }
      return proofRefusalInWords(r);
    } catch (e) {
      return e instanceof IntakeApiError ? e.message : 'Sending failed. Try again.';
    } finally { setBusy(false); }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setCopied(false); }
  };

  const fee = page?.assessment_fee ?? page?.fee.assessment_fee ?? null;
  const bank = {
    bankName: page?.fee.bank_name || BUILT_IN_ACCOUNT.bankName,
    accountName: page?.fee.account_name || BUILT_IN_ACCOUNT.accountName,
    accountNumber: page?.fee.account_number || BUILT_IN_ACCOUNT.accountNumber,
  };
  const pending = page?.proofs.some(p => p.status === 'pending');
  const closed = page && (page.status === 'declined');
  const confirmed = page && (page.fee_status === 'confirmed' || page.fee_status === 'not_required');

  return (
    <Shell title={title} info={info}>
      <div className="space-y-4" data-testid="hc-fee-page">
        <div className="text-center space-y-2">
          <span className="mx-auto inline-flex rounded-full bg-emerald-50 p-3 text-emerald-700"><CheckCircle2 size={32} aria-hidden="true" /></span>
          <h1 className="text-lg font-bold text-gray-900">{justSent ? 'Welcome — your application is received' : 'Your home-care application'}</h1>
          <p className="text-sm text-gray-700">Reference <strong className="font-mono text-lg tracking-wider" data-testid="hc-apply-ref">{reference}</strong>{page ? ` · ${page.patient_name}` : ''}</p>
          {page && <p className="text-xs text-gray-500">Received {fmt(page.submitted_at)}</p>}
        </div>

        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error} <button type="button" className="underline" onClick={() => void load()}>Try again</button></p>}
        {!page && !error && <p className="text-center text-sm text-gray-600" role="status">Loading…</p>}

        {page && closed && (
          <div className="rounded-xl border border-gray-300 bg-gray-50 p-3 text-sm" data-testid="hc-fee-closed">
            <p className="font-semibold">We are not able to take this application forward.</p>
            <p>The practice will contact you, or you can call us.</p>
          </div>
        )}

        {page && !closed && confirmed && (
          <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-3 space-y-1" data-testid="hc-fee-confirmed">
            <p className="font-semibold text-emerald-900">{page.fee_status === 'not_required' ? 'No assessment fee is needed.' : 'Your assessment fee is confirmed — thank you.'}</p>
            <p className="text-sm text-emerald-900">We will call you to book the home visit. A clinician assesses the patient at home, and you receive the care plan and its fees straight after. Care starts once those fees are paid.</p>
            {page.fee_status === 'confirmed' && page.receipt && (
              <ReceiptDownload testId="hc-fee-receipt" make={() => ackFromFeeFacts(feeFactsFromAnswer(page.reference, page.patient_name, page.receipt!), {
                name: info?.practice_name?.trim() || title, address: info?.practice_address?.trim() || undefined,
                phone: info?.practice_phone?.trim() || undefined, email: info?.practice_email?.trim() || undefined,
              }, new Date())} />
            )}
          </div>
        )}

        {page && !closed && !confirmed && (
          <>
            <section className="rounded-xl border-2 border-teal-300 bg-teal-50 p-3 space-y-2" data-testid="hc-fee-due">
              <h2 className="text-base font-semibold text-gray-900">Next step: the home assessment fee</h2>
              <p className="text-3xl font-bold text-teal-900" data-testid="hc-fee-amount">{fee != null ? naira(fee) : '—'}</p>
              <p className="text-sm text-gray-800">A clinician visits the patient at home to assess the care needed. You receive the care plan and its fees straight after the visit. This fee pays for the assessment only; it is separate from the care fees.</p>
              <div className="rounded-lg bg-white border border-teal-200 p-2.5 text-sm" data-testid="hc-fee-bank">
                <p>Bank: <strong>{bank.bankName}</strong></p>
                <p>Account name: <strong>{bank.accountName}</strong></p>
                <p>Account number: <strong className="font-mono text-base tracking-wider">{bank.accountNumber}</strong></p>
                <p className="text-xs text-gray-600 mt-1">Use the reference <strong>{reference}</strong> or the patient's name as the transfer narration. Pay the practice only — never a staff member directly.</p>
              </div>
            </section>

            <section className="rounded-xl border border-gray-200 p-3 space-y-3">
              <h2 className="text-base font-semibold text-gray-900">{page.proofs.length ? 'Send another receipt' : 'Paid? Upload the proof of payment'}</h2>
              {pending && <p className="text-sm text-gray-700">We have your receipt and will check it with the bank. You do not need to send it again.</p>}
              <PaymentProofForm amount={fee ?? 0} busy={busy} onSend={send} testId="hc-fee-proof" />
            </section>
          </>
        )}

        {page && page.proofs.length > 0 && (
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-gray-900">Receipts you sent</h2>
            <ProofList proofs={page.proofs} />
          </section>
        )}

        <section className="rounded-xl border border-gray-200 p-3 space-y-2" data-testid="hc-fee-link">
          <h2 className="text-base font-semibold text-gray-900">Keep this page</h2>
          <p className="text-sm text-gray-700">To upload the receipt later or check its progress, open this private link. Do not share it.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-lg border border-gray-300 text-sm"><Copy size={16} aria-hidden="true" /> {copied ? 'Link copied' : 'Copy the link'}</button>
            <a className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-lg border border-gray-300 text-sm" target="_blank" rel="noreferrer"
              href={`https://wa.me/?text=${encodeURIComponent(`My home-care application ${reference}: ${link}`)}`}><MessageCircle size={16} aria-hidden="true" /> Send it to myself on WhatsApp</a>
          </div>
        </section>

        <EmergencyNotice text={EMERGENCY_NOTICE} />
        <div className="text-center"><CallPractice info={info} /></div>
      </div>
    </Shell>
  );
}
