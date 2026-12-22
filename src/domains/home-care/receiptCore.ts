/**
 * Acknowledgement of payment — the part shared by the staff screens and the
 * family's public pages (fee page, plan link). It imports nothing from the
 * EMR, so the public pages can load it; receipt.ts maps the staff-side
 * records onto these facts, and the public pages map the RPC answers onto
 * them, so both print the same receipt.
 *
 *   assessment fee  the newest confirmed receipt (payer, amount, date,
 *                   reference); without one (paid another way) the fee, the
 *                   applicant and the confirmation note;
 *   plan fees       one recorded, not voided, payment, with the total received
 *                   up to it and what is still owed before care starts.
 *
 * The number comes from the application reference or the payment id, so a
 * reprint (by staff or the family) carries the same number.
 */
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from './types';

/** teleconsult: a video consultation fee (src/domains/teleconsult/receipt.ts). */
export type AckKind = 'assessment_fee' | 'plan_fees' | 'teleconsult';

export const ACK_PURPOSE: Record<AckKind, string> = {
  assessment_fee: 'Home assessment fee (home visit to assess the care needed)',
  plan_fees: 'Home-care plan fees',
  teleconsult: 'Video consultation fee',
};

export interface AckPractice { name: string; address?: string; phone?: string; email?: string }

export interface Acknowledgement {
  kind: AckKind;
  number: string;
  /** ISO time the acknowledgement was made. */
  issuedAt: string;
  practice: AckPractice;
  patientName: string;
  hospitalNumber?: string;
  applicationRef?: string;
  payerName?: string;
  amount: number;
  /** YYYY-MM-DD */
  paidOn?: string;
  method?: string;
  reference?: string;
  confirmedBy?: string;
  /** Plan fees only: counted payments up to and including this one. */
  paidToDate?: number;
  /** Plan fees only: what is still owed before care starts (0 = nothing). */
  stillToPay?: number;
  note?: string;
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion'];

const belowHundred = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? `-${ONES[n % 10]}` : ''}`);
const belowThousand = (n: number) => {
  const h = Math.floor(n / 100), rest = n % 100;
  if (!h) return belowHundred(rest);
  return `${ONES[h]} hundred${rest ? ` and ${belowHundred(rest)}` : ''}`;
};

/** "Thirty thousand naira only" — whole naira, British "and". */
export function nairaInWords(amount: number): string {
  const n = Math.round(Math.abs(Number(amount) || 0));
  if (n === 0) return 'Zero naira only';
  const groups: number[] = [];
  for (let x = n; x > 0; x = Math.floor(x / 1000)) groups.push(x % 1000);
  const parts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (!g) continue;
    // "One thousand and fifty": the last group under a hundred, after a higher group, takes "and".
    const and = i === 0 && g < 100 && parts.length > 0 ? 'and ' : '';
    parts.push(`${and}${belowThousand(g)}${SCALES[i] ? ` ${SCALES[i]}` : ''}`);
  }
  const words = parts.join(' ');
  return `${words[0].toUpperCase()}${words.slice(1)} naira only`;
}

export const ackNumberForApplication = (reference: string) => `ACK-${reference}`;
export const ackNumberForPayment = (paymentId: string) => `ACK-HP-${paymentId.replace(/[^a-z0-9]/gi, '').slice(0, 8).toUpperCase()}`;

const text = (v: string | null | undefined) => (v ?? '').trim() || undefined;

/** The Lagos (UTC+1) calendar day of an ISO time, YYYY-MM-DD. */
export function lagosDay(iso: string | null | undefined): string | undefined {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? undefined : new Date(t + 3600_000).toISOString().slice(0, 10);
}

// ── The assessment fee ──────────────────────────────────────────────────────

/** What the receipt for the assessment fee is made from (staff: the application row; family: the fee page). */
export interface FeeAckFacts {
  reference: string;
  patientName: string;
  /** The person who applied, when not the patient. */
  applicantName?: string | null;
  fee: number;
  confirmedAt?: string | null;
  confirmedByName?: string | null;
  note?: string | null;
  /** The newest confirmed receipt, if the fee was confirmed from one. */
  proof?: { payerName: string; amount: number; paidOn: string; reference?: string | null; decidedByName?: string | null } | null;
}

export function ackFromFeeFacts(f: FeeAckFacts, practice: AckPractice, now: Date): Acknowledgement {
  const p = f.proof ?? null;
  return {
    kind: 'assessment_fee',
    number: ackNumberForApplication(f.reference),
    issuedAt: now.toISOString(),
    practice,
    patientName: f.patientName,
    applicationRef: f.reference,
    payerName: text(p?.payerName) ?? text(f.applicantName) ?? text(f.patientName),
    amount: Number(p?.amount ?? f.fee),
    paidOn: p?.paidOn ?? lagosDay(f.confirmedAt),
    method: p ? 'Bank transfer' : undefined,
    reference: text(p?.reference),
    confirmedBy: text(p?.decidedByName) ?? text(f.confirmedByName),
    note: p ? undefined : text(f.note),
  };
}

/** The fee page's 'receipt' (app_home_care_apply_fee, 20261222100000_home_care_family_receipts.sql). */
export interface FeeReceiptAnswer {
  applicant_name: string | null;
  fee: number;
  confirmed_at: string | null;
  confirmed_by_name: string | null;
  note: string | null;
  proof: { payer_name: string; amount: number; paid_on: string; reference: string | null; decided_by_name: string | null } | null;
}

export const feeFactsFromAnswer = (reference: string, patientName: string, r: FeeReceiptAnswer): FeeAckFacts => ({
  reference, patientName, applicantName: r.applicant_name, fee: Number(r.fee), confirmedAt: r.confirmed_at,
  confirmedByName: r.confirmed_by_name, note: r.note,
  proof: r.proof ? { payerName: r.proof.payer_name, amount: Number(r.proof.amount), paidOn: r.proof.paid_on, reference: r.proof.reference, decidedByName: r.proof.decided_by_name } : null,
});

// ── The plan fees ───────────────────────────────────────────────────────────

/** A recorded payment as the enrolment keeps it (the same keys on the server). */
export interface AckPayment {
  id: string;
  amount: number;
  date: string;
  method: PaymentMethod | string;
  reference?: string | null;
  receivedByName?: string | null;
  recordedAt?: string | null;
  note?: string | null;
  voidedAt?: string | null;
  /** On the plan link: the payer of the uploaded receipt the payment came from. */
  payerName?: string | null;
}

/** Why no acknowledgement can be made for this payment, or null. */
export function paymentAckProblem(p: Pick<AckPayment, 'voidedAt'> | undefined): string | null {
  if (!p) return 'Payment not found.';
  if (p.voidedAt) return 'This payment was voided: no acknowledgement.';
  return null;
}

/** Counted (not voided) payments recorded up to and including this one. */
export function paidUpTo(payments: AckPayment[], payment: AckPayment): number {
  return Math.round(payments
    .filter(x => !x.voidedAt && (x.recordedAt ?? '') <= (payment.recordedAt ?? ''))
    .reduce((s, x) => s + Math.max(0, Number(x.amount) || 0), 0));
}

export const methodLabel = (m: string) => PAYMENT_METHOD_LABEL[m as PaymentMethod] ?? m;

export function ackFromPaymentFacts(o: {
  payments: AckPayment[]; paymentId: string; requiredUpfront: number;
  patientName: string; hospitalNumber?: string; payerName?: string | null; practice: AckPractice; now: Date;
}): Acknowledgement {
  const pay = o.payments.find(x => x.id === o.paymentId);
  const problem = paymentAckProblem(pay);
  if (problem) throw new Error(problem);
  const payment = pay as AckPayment;
  const paidToDate = paidUpTo(o.payments, payment);
  return {
    kind: 'plan_fees',
    number: ackNumberForPayment(payment.id),
    issuedAt: o.now.toISOString(),
    practice: o.practice,
    patientName: o.patientName,
    hospitalNumber: text(o.hospitalNumber),
    payerName: text(o.payerName),
    amount: Number(payment.amount),
    paidOn: payment.date,
    method: methodLabel(payment.method),
    reference: text(payment.reference),
    confirmedBy: text(payment.receivedByName),
    paidToDate,
    stillToPay: o.requiredUpfront > 0 ? Math.max(0, Math.round(o.requiredUpfront) - paidToDate) : undefined,
    note: text(payment.note),
  };
}

export const ackFileName = (a: Pick<Acknowledgement, 'number' | 'patientName'>) =>
  `payment-acknowledgement-${a.number.toLowerCase()}-${a.patientName.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}.pdf`;

/** The short message that goes with the PDF when it is shared. */
export function ackShareText(a: Acknowledgement): string {
  return `${a.practice.name}: acknowledgement of payment ${a.number} for ${a.patientName} — NGN ${Math.round(a.amount).toLocaleString('en-GB')} received. Thank you.`;
}
