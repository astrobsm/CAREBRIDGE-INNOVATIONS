/**
 * Acknowledgement of payment: what a receipt for the family says.
 *
 *   assessment fee  from a confirmed application (its confirmed receipt, or
 *                   the fee paid another way and confirmed with a note);
 *   plan fees       from one recorded (not voided) enrolment payment.
 *
 * Pure: the PDF is drawn by receiptPdf.ts. The receipt number is derived from
 * the application reference or the payment id, so re-printing gives the same
 * number.
 */
import { feeSummary, paidTotal } from './fees';
import { patientName, type PatientBasics } from './documents';
import type { ApplicationRow } from './intakeMapping';
import type { ProofRow } from './paymentProof';
import { PAYMENT_METHOD_LABEL, type HomeCareEnrolment, type HomeCarePayment, type HomeCareSettings } from './types';

export type AckKind = 'assessment_fee' | 'plan_fees';

export const ACK_PURPOSE: Record<AckKind, string> = {
  assessment_fee: 'Home assessment fee (home visit to assess the care needed)',
  plan_fees: 'Home-care plan fees',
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

const practiceOf = (s: HomeCareSettings): AckPractice => ({
  name: s.practiceName?.trim() || 'AstroHEALTH',
  address: s.practiceAddress?.trim() || undefined,
  phone: s.practicePhone?.trim() || undefined,
  email: s.practiceEmail?.trim() || undefined,
});

export const ackNumberForApplication = (reference: string) => `ACK-${reference}`;
export const ackNumberForPayment = (paymentId: string) => `ACK-HP-${paymentId.replace(/[^a-z0-9]/gi, '').slice(0, 8).toUpperCase()}`;

/** Why no acknowledgement can be made for this application yet, or null. */
export function applicationAckProblem(row: Pick<ApplicationRow, 'fee_status'>): string | null {
  if (row.fee_status !== 'confirmed') return 'The assessment fee is not confirmed yet.';
  return null;
}

/**
 * The assessment-fee acknowledgement. Uses the newest confirmed receipt for
 * the payer, amount, date and reference; without one (paid another way) the
 * fee itself and the confirmation note.
 */
export function ackFromApplication(row: ApplicationRow, proofs: ProofRow[] | null | undefined, s: HomeCareSettings, now: Date): Acknowledgement {
  const problem = applicationAckProblem(row);
  if (problem) throw new Error(problem);
  const proof = (proofs ?? [])
    .filter(p => p.status === 'confirmed' && p.purpose === 'assessment_fee')
    .sort((a, b) => (b.decided_at ?? b.created_at).localeCompare(a.decided_at ?? a.created_at))[0];
  const applicant = row.payload?.applicant;
  const fallbackPayer = applicant && applicant.role !== 'patient' && applicant.name ? applicant.name : row.patient_name;
  return {
    kind: 'assessment_fee',
    number: ackNumberForApplication(row.reference),
    issuedAt: now.toISOString(),
    practice: practiceOf(s),
    patientName: row.patient_name,
    applicationRef: row.reference,
    payerName: proof?.payer_name || fallbackPayer || undefined,
    amount: Number(proof?.amount ?? row.assessment_fee ?? s.assessmentFee),
    paidOn: proof?.paid_on ?? row.fee_confirmed_at?.slice(0, 10) ?? undefined,
    method: proof ? 'Bank transfer' : undefined,
    reference: proof?.reference || undefined,
    confirmedBy: proof?.decided_by_name || row.fee_confirmed_by_name || undefined,
    note: proof ? undefined : row.fee_note || undefined,
  };
}

/** Why no acknowledgement can be made for this payment, or null. */
export function paymentAckProblem(p: Pick<HomeCarePayment, 'voidedAt'> | undefined): string | null {
  if (!p) return 'Payment not found.';
  if (p.voidedAt) return 'This payment was voided: no acknowledgement.';
  return null;
}

/** The plan-fee acknowledgement for one payment; `payerName` from its uploaded receipt, when there is one. */
export function ackFromPayment(e: HomeCareEnrolment, paymentId: string, p: PatientBasics, s: HomeCareSettings, now: Date, payerName?: string): Acknowledgement {
  const pay = (e.payments ?? []).find(x => x.id === paymentId);
  const problem = paymentAckProblem(pay);
  if (problem) throw new Error(problem);
  const payment = pay as HomeCarePayment;
  const counted = (e.payments ?? []).filter(x => !x.voidedAt && (x.recordedAt ?? '') <= (payment.recordedAt ?? ''));
  const paidToDate = paidTotal(counted);
  const required = feeSummary(e).requiredUpfront;
  return {
    kind: 'plan_fees',
    number: ackNumberForPayment(payment.id),
    issuedAt: now.toISOString(),
    practice: practiceOf(s),
    patientName: patientName(p),
    hospitalNumber: p.hospitalNumber || undefined,
    payerName: payerName?.trim() || undefined,
    amount: Number(payment.amount),
    paidOn: payment.date,
    method: PAYMENT_METHOD_LABEL[payment.method] ?? payment.method,
    reference: payment.reference || undefined,
    confirmedBy: payment.receivedByName || undefined,
    paidToDate,
    stillToPay: required > 0 ? Math.max(0, required - paidToDate) : undefined,
    note: payment.note || undefined,
  };
}

export const ackFileName = (a: Pick<Acknowledgement, 'number' | 'patientName'>) =>
  `payment-acknowledgement-${a.number.toLowerCase()}-${a.patientName.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}.pdf`;

/** The short message that goes with the PDF when it is shared. */
export function ackShareText(a: Acknowledgement): string {
  return `${a.practice.name}: acknowledgement of payment ${a.number} for ${a.patientName} — NGN ${Math.round(a.amount).toLocaleString('en-GB')} received. Thank you.`;
}
