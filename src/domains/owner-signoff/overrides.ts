/**
 * The owner's submitted prices and fees, applied over the catalogues. Pure.
 *
 *   price:<consumable id>   a confirmed consumable price -> unitPrice; an item
 *                           with a provisional price (priceToConfirm) is billed
 *                           at that provisional price, tagged "price to
 *                           confirm" in the pickers, until the owner confirms
 *                           it (owner's decision, 3 Dec 2026).
 *   fee:<procedure id>      a confirmed surgeon's fee -> defaultFee (the range
 *                           widened to include it); "not offered" hides the
 *                           procedure from the billing and estimate pickers.
 *
 * Only SUBMITTED answers count (see appliedAnswer). The live copy the pages
 * read is kept by ./overrideStore.
 */
import type { SurgicalConsumable } from '../../data/surgicalConsumables';
import type { SurgicalProcedure } from '../../data/surgicalFees';
import { appliedAnswer } from './answers';
import type { OwnerSignoffAnswer } from './types';

export interface SignoffOverrides {
  /** Consumable id -> confirmed unit price (₦). */
  prices: Record<string, number>;
  /** Procedure id -> confirmed surgeon's fee (₦). */
  fees: Record<string, number>;
  /** Procedure ids the practice does not offer. */
  notOffered: Record<string, true>;
}

export const EMPTY_OVERRIDES: SignoffOverrides = Object.freeze({ prices: {}, fees: {}, notOffered: {} }) as SignoffOverrides;

export function buildOverrides(answers: Iterable<OwnerSignoffAnswer>): SignoffOverrides {
  const o: SignoffOverrides = { prices: {}, fees: {}, notOffered: {} };
  for (const rec of answers) {
    const a = appliedAnswer(rec);
    if (!a) continue;
    const [kind, ...rest] = rec.itemId.split(':');
    const id = rest.join(':');
    if (!id || id.startsWith('unmatched')) continue;
    if (kind === 'price' && a.kind === 'price' && a.value) o.prices[id] = a.value;
    if (kind === 'fee' && a.kind === 'price' && a.value) o.fees[id] = a.value;
    if (kind === 'fee' && a.kind === 'not_offered') o.notOffered[id] = true;
  }
  return o;
}

// ── Consumables ─────────────────────────────────────────────────────────────

/** The item with the owner's confirmed price (unchanged when there is none). */
export function effectiveConsumable<T extends SurgicalConsumable>(c: T, o: SignoffOverrides): T {
  const p = o.prices[c.id];
  return p === undefined ? c : { ...c, unitPrice: p, priceToConfirm: false };
}

/**
 * May the item go on a bill or estimate? Not when it is billed by size (or per
 * piece) through other items. A provisional price is billable: the picker tags
 * it "price to confirm" (effectiveConsumable keeps priceToConfirm true until
 * the owner confirms the price).
 */
export const isBillableConsumable = (c: SurgicalConsumable, _o: SignoffOverrides) =>
  !c.hiddenFromBilling;

/** The billing / estimate picker's consumables, at the confirmed prices. */
export const billableConsumables = (list: SurgicalConsumable[], o: SignoffOverrides): SurgicalConsumable[] =>
  list.filter(c => isBillableConsumable(c, o)).map(c => effectiveConsumable(c, o));

/** The unit price to bill for a consumable: the confirmed one, else the catalogue's. */
export function getEffectivePrice(c: Pick<SurgicalConsumable, 'id' | 'unitPrice'>, o: SignoffOverrides): number {
  return o.prices[c.id] ?? c.unitPrice;
}

// ── Procedures ──────────────────────────────────────────────────────────────

/** The procedure with the owner's confirmed fee (default fee; range widened to include it). */
export function effectiveProcedure<T extends SurgicalProcedure>(p: T, o: SignoffOverrides): T {
  const fee = o.fees[p.id];
  if (fee === undefined) return p;
  return { ...p, defaultFee: fee, minFee: Math.min(p.minFee, fee), maxFee: Math.max(p.maxFee, fee), feeToConfirm: false };
}

export const isOffered = (p: Pick<SurgicalProcedure, 'id'>, o: SignoffOverrides) => !o.notOffered[p.id];

/** The billing / estimate picker's procedures: those offered, at the confirmed fees. */
export const offeredProcedures = <T extends SurgicalProcedure>(list: T[], o: SignoffOverrides): T[] =>
  list.filter(p => isOffered(p, o)).map(p => effectiveProcedure(p, o));

/** The surgeon's fee for a procedure: the confirmed one, else the catalogue default. */
export function getEffectiveFee(p: Pick<SurgicalProcedure, 'id' | 'defaultFee'>, o: SignoffOverrides): number {
  return o.fees[p.id] ?? p.defaultFee;
}
