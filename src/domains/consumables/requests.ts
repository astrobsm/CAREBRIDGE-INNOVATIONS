/**
 * Consumable requests: build, dispense, mark "patient to buy outside",
 * cancel. Pure; the service stores and syncs.
 *
 * Rules (owner 2026-12-01):
 *   - doctors and nurses request; anyone may view;
 *   - every request goes to the in-hospital pharmacy, which ticks each line
 *     dispensed;
 *   - only a doctor marks a line "patient to buy outside" (from the purchase
 *     list); the pharmacy sees it flagged and does not count it as to
 *     dispense; a line already dispensed is left as it is;
 *   - the status follows the lines: pending (none dispensed), partially
 *     dispensed, dispensed (nothing left for the pharmacy: every in-hospital
 *     line dispensed, the rest bought outside); cancelled stays cancelled;
 *   - nothing is deleted: a request is cancelled with a reason.
 */
import { canSign, type Actor } from '../clinical/clerking/lifecycle';
import type { SurgicalConsumable } from '../../data/surgicalConsumables';
import { OTHER_ITEM_ID, requestableItem, unitText } from './catalogue';
import type { ConsumableRequest, ConsumableRequestLine, ConsumableRequestStatus, ConsumableSourcing } from './types';

export class ConsumableRequestError extends Error {}

export const MAX_QUANTITY = 500;
export const MAX_NOTE = 200;

/** Doctors (the signing roles and the junior doctor roles) and nurses request consumables. */
const REQUEST_ROLES = ['doctor', 'medical_officer', 'house_officer', 'anaesthetist', 'nurse'];
export const mayRequestConsumables = (u?: Actor | null) => !!u?.role && (canSign(u) || REQUEST_ROLES.includes(String(u.role)));

/** Only a doctor marks a line "patient to buy outside". */
export const mayMarkOutside = (u?: Actor | null) => canSign(u);

export interface DraftLine {
  itemId: string;
  /** Only for an item typed in ('other'). */
  name?: string;
  variant?: string;
  quantity: number;
  note?: string;
}

export interface NewRequest {
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  lines: DraftLine[];
  notes?: string;
}

const clean = (s?: string) => (s ?? '').trim().replace(/\s+/g, ' ');

/** Check one draft line against the catalogue; returns the stored line's fields. */
export function checkLine(d: DraftLine, lookup: (id: string) => SurgicalConsumable | undefined = requestableItem):
  Omit<ConsumableRequestLine, 'id' | 'sourcing'> {
  const q = Number(d.quantity);
  const other = d.itemId === OTHER_ITEM_ID;
  const item = other ? undefined : lookup(d.itemId);
  if (!other && !item) throw new ConsumableRequestError('Choose an item from the list.');
  const name = other ? clean(d.name) : item!.name;
  if (!name) throw new ConsumableRequestError('Type the name of the item.');
  if (name.length > 120) throw new ConsumableRequestError('The item name is too long.');
  const variants = item?.variants ?? [];
  const variant = clean(d.variant) || undefined;
  if (variants.length && !variant) throw new ConsumableRequestError(`Choose the size of ${name}.`);
  if (variant && variants.length && !variants.includes(variant)) throw new ConsumableRequestError(`${variant} is not a size of ${name}.`);
  if (!Number.isInteger(q) || q < 1) throw new ConsumableRequestError(`Give a whole-number quantity for ${name}.`);
  if (q > MAX_QUANTITY) throw new ConsumableRequestError(`${q} is too many (at most ${MAX_QUANTITY}).`);
  const note = clean(d.note) || undefined;
  if (note && note.length > MAX_NOTE) throw new ConsumableRequestError(`Keep the note under ${MAX_NOTE} characters.`);
  return { itemId: other ? OTHER_ITEM_ID : item!.id, name, variant, quantity: q, unit: item?.unit ?? 'piece', note };
}

/** The status from the lines (cancelled stays cancelled). */
export function requestStatus(r: Pick<ConsumableRequest, 'lines' | 'status'>): ConsumableRequestStatus {
  if (r.status === 'cancelled') return 'cancelled';
  const inHouse = r.lines.filter(l => l.sourcing !== 'outside');
  const given = inHouse.filter(l => l.dispensed).length;
  if (given === inHouse.length) return 'dispensed';
  return given === 0 ? 'pending' : 'partially_dispensed';
}

/** Lines still for the in-hospital pharmacy to dispense (an outside line never counts). */
export const toDispense = (r: Pick<ConsumableRequest, 'lines' | 'status'>) =>
  r.status === 'cancelled' ? [] : r.lines.filter(l => l.sourcing !== 'outside' && !l.dispensed);

export type QueueFilter = 'to_dispense' | 'dispensed' | 'cancelled' | 'all';

/** The pharmacy queue's filters: "to dispense" is any request with a line still for the pharmacy. */
export function matchesQueueFilter(r: Pick<ConsumableRequest, 'lines' | 'status'>, f: QueueFilter): boolean {
  if (f === 'all') return true;
  if (f === 'cancelled') return r.status === 'cancelled';
  if (f === 'dispensed') return r.status === 'dispensed';
  return toDispense(r).length > 0;
}

/** The pharmacy queue's count: lines to dispense across the requests. */
export const toDispenseCount = (rs: Pick<ConsumableRequest, 'lines' | 'status'>[]) => rs.reduce((n, r) => n + toDispense(r).length, 0);

/** Every line goes to the in-hospital pharmacy; the same item and size twice is one line with the quantities added. */
export function buildRequest(n: NewRequest, by: Actor, newId: () => string, nowIso: string,
  lookup?: (id: string) => SurgicalConsumable | undefined): ConsumableRequest {
  if (!mayRequestConsumables(by)) throw new ConsumableRequestError('Only doctors and nurses can request consumables.');
  if (!n.patientId) throw new ConsumableRequestError('No patient.');
  if (!n.lines.length) throw new ConsumableRequestError('Add at least one item.');
  const lines: ConsumableRequestLine[] = [];
  for (const d of n.lines) {
    const c = checkLine(d, lookup);
    const same = lines.find(l => l.itemId === c.itemId && l.name.toLowerCase() === c.name.toLowerCase() && (l.variant ?? '') === (c.variant ?? ''));
    if (same) {
      same.quantity = Math.min(MAX_QUANTITY, same.quantity + c.quantity);
      if (c.note && c.note !== same.note) same.note = [same.note, c.note].filter(Boolean).join('; ');
      continue;
    }
    lines.push({ id: newId(), ...c, sourcing: 'in_hospital' });
  }
  const notes = clean(n.notes) || undefined;
  if (notes && notes.length > 500) throw new ConsumableRequestError('Keep the request note under 500 characters.');
  return {
    id: newId(), patientId: n.patientId, hospitalId: n.hospitalId || undefined, admissionId: n.admissionId || undefined,
    lines, status: 'pending', requestedBy: by.id, requestedByName: by.name || undefined, requestedByRole: by.role ? String(by.role) : undefined,
    notes, createdAt: nowIso, updatedAt: nowIso,
  };
}

/** The pharmacy ticks (or unticks) a line dispensed. */
export function setLineDispensed(r: ConsumableRequest, lineId: string, dispensed: boolean, by: Actor, nowIso: string): ConsumableRequest {
  if (r.status === 'cancelled') throw new ConsumableRequestError('This request was cancelled.');
  const line = r.lines.find(l => l.id === lineId);
  if (!line) throw new ConsumableRequestError('Item not found on the request.');
  if (dispensed && line.sourcing === 'outside') throw new ConsumableRequestError(`${line.name}: the patient is buying it outside.`);
  if (!!line.dispensed === dispensed) return r;
  const lines = r.lines.map(l => (l.id !== lineId ? l : dispensed
    ? { ...l, dispensed: true, dispensedAt: nowIso, dispensedBy: by.id, dispensedByName: by.name || undefined }
    : { ...l, dispensed: false, dispensedAt: undefined, dispensedBy: undefined, dispensedByName: undefined }));
  const next = { ...r, lines, updatedAt: nowIso };
  return { ...next, status: requestStatus(next) };
}

/**
 * A doctor marks these lines "patient to buy outside" (or back to the
 * in-hospital pharmacy). Dispensed lines are left as they are. Returns the
 * same object when nothing changed.
 */
export function setLinesSourcing(r: ConsumableRequest, lineIds: string[], sourcing: ConsumableSourcing, by: Actor, nowIso: string): ConsumableRequest {
  if (!mayMarkOutside(by)) throw new ConsumableRequestError('Only a doctor can mark an item as bought outside.');
  if (r.status === 'cancelled') return r;
  const ids = new Set(lineIds);
  let changed = false;
  const lines = r.lines.map(l => {
    if (!ids.has(l.id) || l.dispensed || l.sourcing === sourcing) return l;
    changed = true;
    return { ...l, sourcing, sourcingMarkedAt: nowIso, sourcingMarkedBy: by.id, sourcingMarkedByName: by.name || undefined };
  });
  if (!changed) return r;
  const next = { ...r, lines, updatedAt: nowIso };
  return { ...next, status: requestStatus(next) };
}

/** Cancel a request (never deleted). Lines already dispensed stay recorded. */
export function cancelRequest(r: ConsumableRequest, reason: string, by: Actor, nowIso: string): ConsumableRequest {
  if (!mayRequestConsumables(by)) throw new ConsumableRequestError('Only doctors and nurses can cancel a request.');
  if (r.status === 'cancelled') throw new ConsumableRequestError('This request is already cancelled.');
  const why = clean(reason);
  if (!why) throw new ConsumableRequestError('Give the reason for cancelling.');
  return { ...r, status: 'cancelled', cancelledAt: nowIso, cancelledBy: by.id, cancelledByName: by.name || undefined, cancelledReason: why, updatedAt: nowIso };
}

/** "IV Cannula 20G (pink) × 2 pieces". */
export const lineLabel = (l: Pick<ConsumableRequestLine, 'name' | 'variant' | 'quantity' | 'unit'>) =>
  `${l.name}${l.variant ? ` ${l.variant}` : ''} × ${unitText(l.quantity, l.unit)}`;

/** A short summary of a request: "IV Cannula 20G (pink) × 2 pieces, Syringe 5 mL × 5 pieces +3". */
export function requestSummary(r: Pick<ConsumableRequest, 'lines'>, max = 3): string {
  const shown = r.lines.slice(0, max).map(lineLabel).join(', ');
  return r.lines.length > max ? `${shown} +${r.lines.length - max}` : shown;
}
