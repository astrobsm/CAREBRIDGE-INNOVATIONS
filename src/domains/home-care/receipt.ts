/**
 * Acknowledgement of payment, staff side: maps the application row and the
 * enrolment onto the facts in receiptCore.ts (which the family's pages share),
 * so staff and family print the same receipt. The PDF: receiptPdf.ts.
 */
import { feeSummary } from './fees';
import { patientName, type PatientBasics } from './documents';
import type { ApplicationRow } from './intakeMapping';
import type { ProofRow } from './paymentProof';
import { ackFromFeeFacts, ackFromPaymentFacts, type AckPractice, type Acknowledgement } from './receiptCore';
import type { HomeCareEnrolment, HomeCareSettings } from './types';

export * from './receiptCore';

export const practiceOf = (s: HomeCareSettings): AckPractice => ({
  name: s.practiceName?.trim() || 'AstroHEALTH',
  address: s.practiceAddress?.trim() || undefined,
  phone: s.practicePhone?.trim() || undefined,
  email: s.practiceEmail?.trim() || undefined,
});

/** Why no acknowledgement can be made for this application yet, or null. */
export function applicationAckProblem(row: Pick<ApplicationRow, 'fee_status'>): string | null {
  if (row.fee_status !== 'confirmed') return 'The assessment fee is not confirmed yet.';
  return null;
}

/** The newest confirmed assessment-fee receipt (the server picks the same one for the family). */
export function newestConfirmedProof(proofs: ProofRow[] | null | undefined): ProofRow | undefined {
  return (proofs ?? [])
    .filter(p => p.status === 'confirmed' && p.purpose === 'assessment_fee')
    .sort((a, b) => (b.decided_at ?? b.created_at).localeCompare(a.decided_at ?? a.created_at))[0];
}

export function ackFromApplication(row: ApplicationRow, proofs: ProofRow[] | null | undefined, s: HomeCareSettings, now: Date): Acknowledgement {
  const problem = applicationAckProblem(row);
  if (problem) throw new Error(problem);
  const proof = newestConfirmedProof(proofs);
  const applicant = row.payload?.applicant;
  return ackFromFeeFacts({
    reference: row.reference,
    patientName: row.patient_name,
    applicantName: applicant && applicant.role !== 'patient' ? applicant.name : null,
    fee: Number(row.assessment_fee ?? s.assessmentFee),
    confirmedAt: row.fee_confirmed_at,
    confirmedByName: row.fee_confirmed_by_name,
    note: row.fee_note,
    proof: proof ? { payerName: proof.payer_name, amount: Number(proof.amount), paidOn: proof.paid_on, reference: proof.reference, decidedByName: proof.decided_by_name } : null,
  }, practiceOf(s), now);
}

/** The plan-fee acknowledgement for one payment; `payerName` from its uploaded receipt, when there is one. */
export function ackFromPayment(e: HomeCareEnrolment, paymentId: string, p: PatientBasics, s: HomeCareSettings, now: Date, payerName?: string): Acknowledgement {
  return ackFromPaymentFacts({
    payments: e.payments ?? [], paymentId, requiredUpfront: feeSummary(e).requiredUpfront,
    patientName: patientName(p), hospitalNumber: p.hospitalNumber, payerName, practice: practiceOf(s), now,
  });
}
