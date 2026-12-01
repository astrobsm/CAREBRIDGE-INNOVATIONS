/**
 * The medicines to buy: one line per current medicine with its dose and the
 * quantity needed, for the pharmacist or a relative. Pure.
 *
 * - Current lines only (patientLines().active); a line on hold is left out
 *   (not to be bought until a doctor resumes it), and so is a withdrawn one.
 * - Quantity: the prescribed quantity; if none was written, worked out from
 *   the frequency and duration (calculateQuantity); otherwise "as directed".
 * - A line the in-house pharmacy has already dispensed is marked, so nobody
 *   buys it twice.
 */
import type { Medication } from '../../types';
import { calculateQuantity } from '../../data/prescribingCatalogue';
import { isHeld } from './withdrawal';
import { isBuyingOutside, lineRefOf } from './sourcing';
import type { RxLine } from './lines';

export interface ShoppingItem {
  /** "Rifampicin 300 mg" */
  name: string;
  /** "oral, 12 hourly, for 10 days" */
  directions: string;
  /** "20" or "as directed" */
  quantity: string;
  dispensed: boolean;
  instructions?: string;
  /** The line, for marking it "patient to buy outside" (sourcing.ts). */
  prescriptionId: string;
  lineRef: string;
  /** A doctor marked it as bought outside. */
  outside: boolean;
}

const ROUTE_WORD: Record<string, string> = {
  intravenous: 'IV', 'central intravenous': 'IV (central)', intramuscular: 'IM', subcutaneous: 'subcutaneous',
};

export function quantityOf(m: Pick<Medication, 'quantity' | 'frequency' | 'duration'>): string {
  if (m.quantity && m.quantity > 0) return String(m.quantity);
  const q = m.frequency && m.duration ? calculateQuantity(m.frequency, m.duration) : 0;
  return q > 0 ? String(q) : 'as directed';
}

export function shoppingItems(active: RxLine[]): ShoppingItem[] {
  return active
    .filter(l => !isHeld(l.med) && !l.med.withdrawnAt)
    .map(l => {
      const m = l.med;
      const route = m.route ? (ROUTE_WORD[m.route] ?? m.route) : '';
      const duration = (m.duration || '').trim();
      return {
        name: [m.name, (m.dosage || '').trim()].filter(Boolean).join(' '),
        directions: [route, m.frequency, duration && `for ${duration}`].filter(Boolean).join(', '),
        quantity: quantityOf(m),
        dispensed: !!m.isDispensed,
        instructions: m.instructions?.trim() || undefined,
        prescriptionId: l.prescription.id,
        lineRef: lineRefOf(m),
        outside: isBuyingOutside(m),
      };
    });
}

/** One line per medicine, numbered, as plain text (WhatsApp / SMS). */
export function shoppingText(items: ShoppingItem[]): string[] {
  return items.map((it, i) => `${i + 1}. ${it.name} — ${it.directions} — Qty: ${it.quantity}${it.dispensed ? ' (already dispensed)' : ''}`);
}
