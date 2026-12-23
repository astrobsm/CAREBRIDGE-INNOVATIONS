/**
 * The paid invoice of a video consultation. The server gives each paid
 * booking ONE invoice id when its payment is confirmed (invoice_id, never
 * changed afterwards). The staff browser writes the invoice under that id in
 * the device database and syncs it like any invoice, so pressing twice, two
 * staff at once, or two devices still make a single invoice.
 *
 * The invoice needs a patient record: a booking not yet matched gets its
 * invoice when it is matched. A waived fee has no invoice (nothing was paid).
 */

import type { Invoice } from '../../../types';
import { VISIT_KIND_LABEL, type TeleconsultBooking } from '../types';
import { lagosDate, lagosTime } from '../timezone';

export const invoiceNumberFor = (reference: string) => `INV-${reference}`;

/** Why no invoice can be written for this booking (yet), or null. */
export function invoiceProblem(b: Pick<TeleconsultBooking, 'payment_status' | 'invoice_id' | 'patient_id'> & { is_rehearsal?: boolean }): string | null {
  if (b.is_rehearsal) return 'practice';
  if (b.payment_status !== 'confirmed' && b.payment_status !== 'refund_due' && b.payment_status !== 'refunded') return 'not paid';
  if (!b.invoice_id) return 'no invoice id';
  if (!b.patient_id) return 'no patient';
  return null;
}

export function teleconsultInvoice(b: TeleconsultBooking, createdBy: string, now = new Date()): Invoice {
  const fee = Number(b.fee_quoted);
  const received = Number(b.amount_received ?? 0);
  const paid = Math.min(received, fee);
  return {
    id: b.invoice_id!,
    invoiceNumber: invoiceNumberFor(b.reference),
    patientId: b.patient_id!,
    hospitalId: b.hospital_id,
    items: [{
      id: `${b.invoice_id}-1`,
      description: `${VISIT_KIND_LABEL[b.visit_kind]} by video with ${b.clinician_name}, ${lagosDate(b.starts_at)} ${lagosTime(b.starts_at)}`,
      category: 'consultation',
      quantity: 1,
      unitPrice: fee,
      amount: fee,
      total: fee,
    }],
    subtotal: fee,
    total: fee,
    totalAmount: fee,
    amountPaid: paid,
    paidAmount: paid,
    balance: Math.max(fee - paid, 0),
    status: paid >= fee ? 'paid' : 'partial',
    paymentMethod: 'bank_transfer',
    paidAt: b.payment_confirmed_at ? new Date(b.payment_confirmed_at) : now,
    notes: `Video consultation ${b.reference}${received > fee ? ` (received ${received}, more than the fee)` : ''}`,
    createdBy,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Write the invoice once (in the device database, then sync). Returns true if
 * it was written now, false if there was nothing to do. An invoice already on
 * this device under that id is never overwritten (staff may have edited it).
 */
export async function ensureTeleconsultInvoice(b: TeleconsultBooking, createdBy: string): Promise<boolean> {
  if (invoiceProblem(b)) return false;
  // Loaded here so the builder above stays free of the device database (tests, light pages).
  const [{ db }, { syncRecord }] = await Promise.all([import('../../../database'), import('../../../services/cloudSyncService')]);
  if (await db.invoices.get(b.invoice_id!)) return false;
  const invoice = teleconsultInvoice(b, createdBy);
  try {
    await db.invoices.add(invoice);
  } catch {
    return false; // written by another tab a moment ago
  }
  void syncRecord('invoices', invoice as unknown as Record<string, unknown>);
  return true;
}
