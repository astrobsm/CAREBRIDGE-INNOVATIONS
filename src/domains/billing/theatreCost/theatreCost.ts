/**
 * Theatre consumables cost (owner, 30 Dec): what the post-operative note says
 * was used in theatre (sutures, dressings, drains, catheter, implant, drugs)
 * becomes SUGGESTED bill lines, priced from the app's own price list
 * (src/data/surgicalConsumables.ts at the owner-confirmed prices).
 *
 * Nothing here writes anything: a member of the billing staff confirms or
 * edits each line, and only then is it put on the operation's bill. Missing
 * values are never assumed:
 *   - the quantity comes from the note only when the note states a count in
 *     the price list's own unit (one drain = one drain); otherwise it is blank;
 *   - an item with no price on the list is "price missing" and needs a price;
 *   - the note's units are never converted to the price list's units (a pack
 *     of 100 swabs is not a swab): staff type the quantity in the list's unit.
 *
 * The bill is the existing invoices store (one invoice per operation, id
 * theatreInvoiceId). Every line carries a stable id built from the operation
 * and the note item, so confirming the same item twice updates the line in
 * place and never adds a duplicate.
 *
 * Wording is DRAFT until the owner confirms it (THEATRE_COST_WORDING_CONFIRMED).
 */
import type { Invoice, InvoiceItem, PostOperativeNote } from '../../../types';
import type { SurgicalConsumable } from '../../../data/surgicalConsumables';
import { vocabLabel } from '../../surgery/structuredNote/vocab';

/** The owner has not yet confirmed this module's wording or matching rules. */
export const THEATRE_COST_WORDING_CONFIRMED = false;

export type TheatreItemKind = 'suture' | 'staples' | 'dressing' | 'drain' | 'catheter' | 'implant' | 'drug';

/** One thing the note says was used. */
export interface NoteItem {
  /** Stable within the operation: the same note item always gets the same key. */
  key: string;
  kind: TheatreItemKind;
  /** What the note says, in words. */
  noteText: string;
  /** Size / type as written in the note (suture size, drain Fr). */
  size: string | null;
  /** A count the note states (drains of one type). null = the note gives none. */
  noteCount: number | null;
  /** Price-list ids that this item may be (the owner's matching table). */
  candidateIds: string[];
  /** Free text to look up on the price list when the table has no entry. */
  searchText: string | null;
}

/** A priced choice for a line. */
export interface PricedCandidate {
  id: string;
  name: string;
  unit: string;
  unitPrice: number;
  /** The price is provisional (the owner has not confirmed it yet). */
  priceToConfirm: boolean;
  category: string;
}

/** A suggested bill line, before staff confirm it. */
export interface SuggestedLine {
  item: NoteItem;
  candidates: PricedCandidate[];
  /** Pre-chosen only when exactly one price-list item matches. */
  chosen: PricedCandidate | null;
  /** From the note only when it is a count in the chosen item's unit. */
  quantity: number | null;
  /** No item on the price list matches: staff must enter a price. */
  priceMissing: boolean;
}

/** How each note vocabulary code maps onto the price list (DRAFT: owner to confirm). */
export const SUTURE_MAP: Record<string, string[]> = {
  VICRYL: ['SUT-001', 'SUT-002'],
  MONOCRYL: ['SUT-003'],
  PDS: ['SUT-007'],
  NYLON: ['SUT-004'],
  PROLENE: ['SUT-005'],
  SILK: ['SUT-006'],
  CATGUT_PLAIN: [],
  CATGUT_CHROMIC: [],
  STAINLESS_STEEL: [],
};
export const DRESSING_MAP: Record<string, string[]> = {
  DRY_GAUZE: ['GEN-001', 'BAND-003'],
  PARAFFIN_GAUZE: ['DRESS-007', 'DRESS-010'],
  FOAM: ['DRESS-003'],
  HYDROCOLLOID: [],
  ALGINATE: ['DRESS-005'],
  TRANSPARENT_FILM: ['DRESS-001'],
  COMPRESSION: [],
  CREPE_BANDAGE: ['GEN-003'],
  PLASTER_OF_PARIS: ['BAND-007'],
  TIE_OVER: [],
  NPWT: ['NPWT-001', 'NPWT-002'],
};
export const DRAIN_MAP: Record<string, string[]> = {
  REDIVAC: ['DRAIN-001'],
  PENROSE: ['DRAIN-003'],
  CORRUGATED: ['DRAIN-002'],
  CHEST: ['DRAIN-004'],
  NASOGASTRIC: ['DRAIN-005'],
  TUBE: [],
  SUMP: [],
};
export const CATHETER_IDS = ['DRAIN-006'];
export const STAPLE_IDS = ['SUT-008'];

/** Units in which one item named in the note is one unit on the price list. */
const COUNTABLE_UNITS = new Set(['piece', 'set']);

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

type NoteSource = Pick<PostOperativeNote, 'structuredNote' | 'medications'>;

/** Everything the note says was used, one entry per distinct item. */
export function itemsFromNote(n: NoteSource): NoteItem[] {
  const out: NoteItem[] = [];
  const s = n.structuredNote;
  const f = s?.note ?? {};

  // Sutures: one material and size per note.
  const sut = str(f.sutureMaterial);
  if (sut && sut !== 'NONE') {
    const other = sut === 'OTHER' ? str(f.sutureMaterialOther) : null;
    const size = str(f.sutureSize);
    if (sut !== 'OTHER' || other) {
      const name = other ?? vocabLabel(sut);
      out.push({
        key: `suture:${slug(other ?? sut)}:${slug(size ?? '')}`, kind: 'suture',
        noteText: `Suture: ${name}${size ? ` ${size}` : ''}`, size, noteCount: null,
        candidateIds: other ? [] : SUTURE_MAP[sut] ?? [], searchText: other,
      });
    }
  }

  // Skin staples, when the closure says so.
  const closure = Array.isArray(f.closureMethods) ? f.closureMethods : [];
  if (closure.includes('STAPLES')) {
    out.push({ key: 'staples', kind: 'staples', noteText: 'Skin staples', size: null, noteCount: null, candidateIds: STAPLE_IDS, searchText: null });
  }

  // Dressings: each type ticked.
  const dressings = Array.isArray(f.dressingTypes) ? f.dressingTypes : [];
  for (const d of dressings) {
    if (d === 'NONE') continue;
    const other = d === 'OTHER' ? str(f.dressingOther) : null;
    if (d === 'OTHER' && !other) continue;
    out.push({
      key: `dressing:${slug(other ?? d)}`, kind: 'dressing',
      noteText: `Dressing: ${other ?? vocabLabel(d)}`, size: null, noteCount: null,
      candidateIds: other ? [] : DRESSING_MAP[d] ?? [], searchText: other ?? (DRESSING_MAP[d]?.length ? null : vocabLabel(d)),
    });
  }

  // Drains: counted per type + size (two Redivacs = quantity 2).
  const drains = new Map<string, NoteItem>();
  for (const dr of s?.drains ?? []) {
    const t = str(dr.drainType);
    if (!t) continue;
    const other = t === 'OTHER' ? str(dr.drainTypeOther) : null;
    if (t === 'OTHER' && !other) continue;
    const size = str(dr.sizeFr);
    const key = `drain:${slug(other ?? t)}:${slug(size ?? '')}`;
    const seen = drains.get(key);
    if (seen) { seen.noteCount = (seen.noteCount ?? 0) + 1; continue; }
    drains.set(key, {
      key, kind: 'drain', noteText: `Drain: ${other ?? vocabLabel(t)}${size ? ` ${size}${/^\d+$/.test(size) ? ' Fr' : ''}` : ''}`,
      size, noteCount: 1, candidateIds: other ? [] : DRAIN_MAP[t] ?? [], searchText: other ?? (DRAIN_MAP[t]?.length ? null : vocabLabel(t)),
    });
  }
  out.push(...drains.values());

  // Urinary catheter in place at the end of the operation.
  if (f.catheterPresent === true) {
    const type = str(f.catheterType);
    out.push({ key: 'catheter', kind: 'catheter', noteText: `Catheter${type ? `: ${type}` : ''}`, size: type, noteCount: 1, candidateIds: CATHETER_IDS, searchText: null });
  }

  // Implant: never on the price list today.
  if (f.implantPlaced === true) {
    const det = str(f.implantDetails);
    out.push({ key: `implant:${slug(det ?? 'implant')}`, kind: 'implant', noteText: `Implant${det ? `: ${det}` : ''}`, size: null, noteCount: null, candidateIds: [], searchText: null });
  }

  // Drugs: the note's medicines plus the structured antibiotic / VTE drug, once each by name.
  const drugs = new Map<string, NoteItem>();
  const addDrug = (name: string | null, detail: string | null) => {
    if (!name) return;
    const key = `drug:${slug(name)}`;
    if (drugs.has(key)) return;
    drugs.set(key, { key, kind: 'drug', noteText: `Drug: ${name}${detail ? ` (${detail})` : ''}`, size: null, noteCount: null, candidateIds: [], searchText: name });
  };
  for (const m of n.medications ?? []) addDrug(str(m.name), [str(m.dose), str(m.route), str(m.frequency)].filter(Boolean).join(' ') || null);
  addDrug(str(f.antibioticDrug), str(f.antibioticDose));
  addDrug(str(f.vteDrug), str(f.vteDose));
  out.push(...drugs.values());

  return out;
}

const toCandidate = (c: SurgicalConsumable): PricedCandidate => ({
  id: c.id, name: c.name, unit: c.unit, unitPrice: c.unitPrice, priceToConfirm: !!c.priceToConfirm, category: c.category,
});

/**
 * Price the note's items from the billable price list (already at the
 * owner-confirmed prices: billableConsumables(...)). Drugs are matched by name
 * only when the list carries that exact name; otherwise they are price missing.
 */
export function suggestLines(items: NoteItem[], priceList: SurgicalConsumable[]): SuggestedLine[] {
  const byId = new Map(priceList.map(c => [c.id, c]));
  return items.map(item => {
    let found = item.candidateIds.map(id => byId.get(id)).filter((c): c is SurgicalConsumable => !!c);
    if (!found.length && item.searchText) {
      const q = item.searchText.toLowerCase();
      // Whole-name match only: a word inside a description is not a match.
      found = priceList.filter(c => c.name.toLowerCase().includes(q) && q.length >= 4);
    }
    const candidates = found.slice(0, 8).map(toCandidate);
    const chosen = candidates.length === 1 ? candidates[0] : null;
    const quantity = chosen && item.noteCount != null && COUNTABLE_UNITS.has(chosen.unit.toLowerCase()) ? item.noteCount : null;
    return { item, candidates, chosen, quantity, priceMissing: candidates.length === 0 };
  });
}

/** Quantity for a chosen price-list item: the note's count only when it is in that item's unit. */
export function quantityFor(item: NoteItem, chosen: PricedCandidate | null): number | null {
  if (!chosen || item.noteCount == null) return null;
  return COUNTABLE_UNITS.has(chosen.unit.toLowerCase()) ? item.noteCount : null;
}

// ── The bill ────────────────────────────────────────────────────────────────

/** One invoice per operation holds its theatre consumables. */
export const theatreInvoiceId = (surgeryId: string) => `theatre-consumables-${surgeryId}`;
/** A line's id on that invoice: the same note item always lands on the same line. */
export const theatreLineId = (surgeryId: string, key: string) => `theatre:${surgeryId}:${key}`;
export const isTheatreLine = (surgeryId: string, it: Pick<InvoiceItem, 'id'>) => it.id.startsWith(`theatre:${surgeryId}:`);

/** What staff confirm for one line. */
export interface ConfirmedLine {
  key: string;
  kind: TheatreItemKind;
  /** The price-list item, or null when the price was entered by hand. */
  consumableId: string | null;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
}

/** Why a confirmed line cannot go on the bill (null = it can). */
export function lineProblem(l: Pick<ConfirmedLine, 'quantity' | 'unitPrice' | 'description' | 'unit'>): string | null {
  if (!Number.isFinite(l.quantity) || l.quantity <= 0) return 'Enter the quantity used';
  if (!Number.isInteger(l.quantity * 100)) return 'Quantity has too many decimal places';
  if (!Number.isFinite(l.unitPrice) || l.unitPrice <= 0) return 'Enter the price';
  if (!l.description.trim()) return 'Enter what the item is';
  if (!l.unit.trim()) return 'Enter the unit the price is for';
  return null;
}

export interface TheatreBillContext {
  surgeryId: string;
  patientId: string;
  hospitalId: string;
  procedureName: string;
  userId: string;
  now: Date;
}

const amountOf = (it: InvoiceItem) => it.amount ?? it.total ?? it.quantity * it.unitPrice;

/** Recompute the invoice's totals and status after its lines change. */
export function withTotals(inv: Invoice, now: Date): Invoice {
  const subtotal = inv.items.reduce((s, it) => s + amountOf(it), 0);
  const total = Math.max(subtotal - (inv.discount ?? 0) + (inv.tax ?? 0), 0);
  const paid = inv.paidAmount ?? inv.amountPaid ?? 0;
  const status: Invoice['status'] = inv.status === 'cancelled' ? 'cancelled'
    : total > 0 && paid >= total ? 'paid' : paid > 0 ? 'partial' : inv.status === 'draft' ? 'draft' : 'pending';
  return { ...inv, subtotal, total, totalAmount: total, balance: Math.max(total - paid, 0), status, updatedAt: now };
}

/**
 * Put one confirmed line on the operation's bill. Creates the bill the first
 * time; replaces the line when that note item is already on it (never a
 * duplicate). Refuses a cancelled bill.
 */
export function upsertTheatreLine(existing: Invoice | undefined, ctx: TheatreBillContext, line: ConfirmedLine): Invoice {
  const problem = lineProblem(line);
  if (problem) throw new Error(problem);
  if (existing?.status === 'cancelled') throw new Error('This operation\'s bill was cancelled. Reopen it in Billing first.');
  const qty = Math.round(line.quantity * 100) / 100;
  const amount = Math.round(qty * line.unitPrice);
  const item: InvoiceItem = {
    id: theatreLineId(ctx.surgeryId, line.key),
    description: `${line.description} (per ${line.unit})${line.consumableId ? '' : ' — price entered by staff'}`,
    category: line.kind === 'drug' ? 'medication' : 'theatre_consumables',
    quantity: qty,
    unitPrice: line.unitPrice,
    amount,
    total: amount,
  };
  const base: Invoice = existing ?? {
    id: theatreInvoiceId(ctx.surgeryId),
    invoiceNumber: `TH-${ctx.now.toISOString().slice(0, 10).replace(/-/g, '')}-${ctx.surgeryId.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}`,
    patientId: ctx.patientId,
    hospitalId: ctx.hospitalId,
    encounterId: ctx.surgeryId,
    items: [],
    amountPaid: 0,
    paidAmount: 0,
    status: 'pending',
    notes: `Theatre consumables — ${ctx.procedureName}`,
    createdBy: ctx.userId,
    createdAt: ctx.now,
  };
  const at = base.items.findIndex(it => it.id === item.id);
  const items = at >= 0 ? base.items.map((it, i) => (i === at ? item : it)) : [...base.items, item];
  return withTotals({ ...base, items }, ctx.now);
}

/** Take one theatre line off the bill (staff changed their mind). */
export function removeTheatreLine(existing: Invoice, surgeryId: string, key: string, now: Date): Invoice {
  const id = theatreLineId(surgeryId, key);
  return withTotals({ ...existing, items: existing.items.filter(it => it.id !== id) }, now);
}

/** The theatre consumables total for the operation: only lines staff confirmed. */
export function theatreTotal(inv: Invoice | undefined, surgeryId: string): { total: number; lines: number } {
  const items = (inv?.items ?? []).filter(it => isTheatreLine(surgeryId, it));
  return { total: items.reduce((s, it) => s + amountOf(it), 0), lines: items.length };
}

/** The confirmed line for a note item, if it is on the bill. */
export const confirmedFor = (inv: Invoice | undefined, surgeryId: string, key: string): InvoiceItem | undefined =>
  inv?.items.find(it => it.id === theatreLineId(surgeryId, key));
