/**
 * The acknowledgement of payment for a video consultation: the same PDF as
 * the home-care receipts (home-care/receiptCore.ts + receiptPdf.ts), made
 * from what the patient's page or the staff list already has. No EMR
 * imports: the patient's private page uses this file.
 *
 * The number comes from the booking reference (ACK-TC-XXXXXX), so a reprint
 * by staff or by the patient carries the same number.
 */

import { lagosDay, type AckPractice, type Acknowledgement } from '../home-care/receiptCore';
import { lagosDate, lagosTime } from './timezone';

export interface TeleconsultAckFacts {
  reference: string;
  patientName: string;
  hospitalNumber?: string | null;
  /** The practice (hospital) name; AstroHEALTH when unknown. */
  practiceName?: string | null;
  /** What reached the account in all. */
  amount: number;
  payerName?: string | null;
  /** YYYY-MM-DD */
  paidOn?: string | null;
  transferReference?: string | null;
  confirmedAt?: string | null;
  confirmedBy?: string | null;
  clinicianName: string;
  startsAt: string;
}

export const ackNumberForTeleconsult = (reference: string) => `ACK-${reference}`;

const text = (v: string | null | undefined) => (v ?? '').trim() || undefined;

/** Why no acknowledgement can be made, or null. */
export function teleconsultAckProblem(f: { paymentStatus: string; amount: number }): string | null {
  if (!['confirmed', 'refund_due', 'refunded'].includes(f.paymentStatus)) return 'The payment has not been confirmed yet.';
  if (!(f.amount > 0)) return 'No money was received for this booking.';
  return null;
}

export function ackFromTeleconsultFacts(f: TeleconsultAckFacts, now: Date): Acknowledgement {
  const practice: AckPractice = { name: text(f.practiceName) ?? 'AstroHEALTH' };
  return {
    kind: 'teleconsult',
    number: ackNumberForTeleconsult(f.reference),
    issuedAt: now.toISOString(),
    practice,
    patientName: f.patientName,
    hospitalNumber: text(f.hospitalNumber),
    applicationRef: f.reference,
    payerName: text(f.payerName) ?? f.patientName,
    amount: Number(f.amount),
    paidOn: text(f.paidOn) ?? lagosDay(f.confirmedAt),
    method: 'Bank transfer',
    reference: text(f.transferReference),
    confirmedBy: text(f.confirmedBy),
    note: `Video consultation with ${f.clinicianName}, ${lagosDate(f.startsAt)} at ${lagosTime(f.startsAt)} (Nigeria time)`,
  };
}
