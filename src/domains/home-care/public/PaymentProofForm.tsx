/**
 * "Upload the proof of payment" — used on the application's fee page and on
 * the patient's plan link. A picture or screenshot of the receipt (shrunk on
 * the phone first), who paid, how much, when and the transfer reference;
 * then the receipts already sent and what the practice said about each.
 */

import { useRef, useState } from 'react';
import { CheckCircle2, Clock, ImagePlus, XCircle } from 'lucide-react';
import { naira } from '../fees';
import {
  PROOF_LIMITS, PROOF_STATUS_TEXT, lagosToday, proofPayloadOf, proofPayloadProblem, proofProblemInWords,
  type ProofForm, type ProofListItem, type ProofPayload,
} from '../paymentProof';
import { compressPhoto } from '../visits/public/compress';

const field = 'mt-1 block w-full min-h-[44px] rounded-lg border border-gray-300 px-3 text-base';
const fmtDay = (d: string) => { const x = new Date(`${d}T12:00:00`); return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

export function ProofList({ proofs }: { proofs: ProofListItem[] }) {
  if (proofs.length === 0) return null;
  return (
    <ul className="space-y-2" data-testid="proof-list">
      {proofs.map(p => (
        <li key={p.id} className={`rounded-lg border p-2.5 text-sm ${p.status === 'confirmed' ? 'border-emerald-300 bg-emerald-50' : p.status === 'rejected' ? 'border-red-200 bg-red-50' : 'border-gray-200 bg-white'}`}>
          <p className="flex items-center gap-1.5 font-semibold">
            {p.status === 'confirmed' ? <CheckCircle2 size={16} className="text-emerald-700" aria-hidden="true" /> : p.status === 'rejected' ? <XCircle size={16} className="text-red-700" aria-hidden="true" /> : <Clock size={16} className="text-gray-500" aria-hidden="true" />}
            {PROOF_STATUS_TEXT[p.status]}
          </p>
          <p className="text-gray-700">{naira(p.amount)} paid {fmtDay(p.paid_on)}{p.reference ? ` · ref ${p.reference}` : ''}</p>
          {p.status === 'rejected' && p.decision_note && <p className="text-red-800">Reason: {p.decision_note}</p>}
        </li>
      ))}
    </ul>
  );
}

export default function PaymentProofForm({ amount, payerName, busy, onSend, testId = 'proof-form' }: {
  /** The amount to pay (prefilled). */
  amount: number;
  payerName?: string;
  busy: boolean;
  /** Send it; resolve with a problem in words, or null when sent. */
  onSend: (p: ProofPayload) => Promise<string | null>;
  testId?: string;
}) {
  const [f, setF] = useState<ProofForm>({ payerName: payerName ?? '', amount: amount > 0 ? String(amount) : '', paidOn: lagosToday(), reference: '', note: '' });
  const [photo, setPhoto] = useState<{ data: string; mime: 'image/jpeg'; width: number; height: number } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const set = (p: Partial<ProofForm>) => setF(x => ({ ...x, ...p }));

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setPreparing(true); setProblem(null);
    try { setPhoto(await compressPhoto(file)); } catch (e) { setProblem(e instanceof Error ? e.message : 'The picture could not be read. Try a screenshot.'); } finally { setPreparing(false); }
  };

  const send = async () => {
    if (!photo) { setProblem('Add a picture or screenshot of the receipt.'); return; }
    const payload = proofPayloadOf(f, photo);
    const p = proofPayloadProblem(payload);
    if (p) { setProblem(proofProblemInWords(p)); return; }
    setProblem(null);
    const r = await onSend(payload);
    if (r) { setProblem(r); return; }
    setPhoto(null); set({ reference: '', note: '' });
    if (input.current) input.current.value = '';
  };

  return (
    <div className="space-y-3" data-testid={testId}>
      <div>
        <input ref={input} type="file" accept="image/*" className="sr-only" id={`${testId}-file`} data-testid={`${testId}-file`} onChange={e => void pick(e.target.files?.[0])} />
        <label htmlFor={`${testId}-file`} className="flex min-h-[52px] cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-teal-400 bg-teal-50 px-3 text-sm font-semibold text-teal-900">
          <ImagePlus size={18} aria-hidden="true" /> {preparing ? 'Preparing the picture…' : photo ? 'Change the picture' : 'Add a picture or screenshot of the receipt'}
        </label>
        {photo && <img src={`data:${photo.mime};base64,${photo.data}`} alt="The receipt to send" className="mt-2 max-h-56 rounded-lg border bg-white object-contain" data-testid={`${testId}-preview`} />}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="text-sm font-medium text-gray-800">Name of the person who paid <span className="text-red-700">*</span></span>
          <input className={field} value={f.payerName} onChange={e => set({ payerName: e.target.value })} maxLength={PROOF_LIMITS.payerMax} autoComplete="name" data-testid={`${testId}-payer`} /></label>
        <label className="block"><span className="text-sm font-medium text-gray-800">Amount paid (₦) <span className="text-red-700">*</span></span>
          <input className={field} inputMode="decimal" value={f.amount} onChange={e => set({ amount: e.target.value.replace(/[^\d.,]/g, '') })} data-testid={`${testId}-amount`} /></label>
        <label className="block"><span className="text-sm font-medium text-gray-800">Date paid <span className="text-red-700">*</span></span>
          <input className={field} type="date" value={f.paidOn} max={lagosToday()} onChange={e => set({ paidOn: e.target.value })} /></label>
        <label className="block"><span className="text-sm font-medium text-gray-800">Transfer reference <span className="text-gray-500 font-normal">(if any)</span></span>
          <input className={field} value={f.reference} onChange={e => set({ reference: e.target.value })} maxLength={PROOF_LIMITS.referenceMax} /></label>
      </div>
      <label className="block"><span className="text-sm font-medium text-gray-800">Note <span className="text-gray-500 font-normal">(optional)</span></span>
        <input className={field} value={f.note} onChange={e => set({ note: e.target.value })} maxLength={PROOF_LIMITS.noteMax} placeholder="e.g. Paid from my wife's account" /></label>
      {problem && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-800">{problem}</p>}
      <button type="button" disabled={busy || preparing} onClick={() => void send()} className="w-full min-h-[52px] rounded-xl bg-teal-800 font-semibold text-white disabled:opacity-50" data-testid={`${testId}-send`}>
        {busy ? 'Sending…' : 'Send the proof of payment'}
      </button>
    </div>
  );
}
