/**
 * The purchase list for an out-of-hospital pharmacy: the patient's current
 * medicines (src/domains/medications/shoppingList.ts) and the consumables
 * still open on their requests, each ticked unless already dispensed by the
 * in-hospital pharmacy. The doctor unticks what the patient need not buy,
 * then downloads or shares it (shoppingListPdf.ts). Pure.
 */
import type { ShoppingItem } from '../medications/shoppingList';
import { shoppingText } from '../medications/shoppingList';
import { unitText } from './catalogue';
import type { ConsumableRequest } from './types';

/** How long a request stays on the purchase list (days). */
export const OPEN_REQUEST_DAYS = 30;

export interface PurchaseConsumable {
  requestId: string;
  lineId: string;
  name: string;
  variant?: string;
  quantity: number;
  unit: string;
  note?: string;
  dispensed: boolean;
  outside: boolean;
  requestedByName?: string;
}

/**
 * The consumable lines to offer: every line of a request that is not
 * cancelled, made in the last OPEN_REQUEST_DAYS, and still has a line not
 * dispensed (a fully dispensed request has nothing to buy). Newest first.
 */
export function purchaseConsumables(requests: ConsumableRequest[], now: Date = new Date()): PurchaseConsumable[] {
  const since = now.getTime() - OPEN_REQUEST_DAYS * 86_400_000;
  return requests
    .filter(r => r.status !== 'cancelled' && new Date(r.createdAt).getTime() >= since && r.lines.some(l => !l.dispensed))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap(r => r.lines.map(l => ({
      requestId: r.id, lineId: l.id, name: l.name, variant: l.variant, quantity: l.quantity, unit: l.unit, note: l.note,
      dispensed: !!l.dispensed, outside: l.sourcing === 'outside', requestedByName: r.requestedByName,
    })));
}

/** The key the purchase sheet ticks by. */
export const medicineKey = (m: Pick<ShoppingItem, 'prescriptionId' | 'lineRef'>) => `m:${m.prescriptionId}|${m.lineRef}`;
export const consumableKey = (c: Pick<PurchaseConsumable, 'requestId' | 'lineId'>) => `c:${c.requestId}|${c.lineId}`;

/** Ticked by default: everything not yet dispensed. */
export function defaultTicked(medicines: ShoppingItem[], consumables: PurchaseConsumable[]): Set<string> {
  return new Set([
    ...medicines.filter(m => !m.dispensed).map(medicineKey),
    ...consumables.filter(c => !c.dispensed).map(consumableKey),
  ]);
}

export function selectPurchase(medicines: ShoppingItem[], consumables: PurchaseConsumable[], ticked: Set<string>) {
  return {
    medicines: medicines.filter(m => ticked.has(medicineKey(m))),
    consumables: consumables.filter(c => ticked.has(consumableKey(c))),
  };
}

/** One line per consumable, numbered: "1. IV Cannula — 20G (pink) — Qty: 2 pieces (for the left hand)". */
export function consumableText(items: PurchaseConsumable[]): string[] {
  return items.map((c, i) => `${i + 1}. ${c.name}${c.variant ? ` — ${c.variant}` : ''} — Qty: ${unitText(c.quantity, c.unit)}${c.note ? ` (${c.note})` : ''}`);
}

/** The whole list as plain text (WhatsApp / SMS), with a heading per section that has items. */
export function purchaseText(medicines: ShoppingItem[], consumables: PurchaseConsumable[]): string[] {
  const out: string[] = [];
  if (medicines.length) out.push('MEDICINES', ...shoppingText(medicines));
  if (consumables.length) { if (out.length) out.push(''); out.push('CONSUMABLES', ...consumableText(consumables)); }
  return out;
}

/** The consumable lines grouped by request, for marking them "patient to buy outside". */
export function linesByRequest(items: Pick<PurchaseConsumable, 'requestId' | 'lineId' | 'dispensed'>[]): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const c of items) if (!c.dispensed) m.set(c.requestId, [...(m.get(c.requestId) ?? []), c.lineId]);
  return m;
}
