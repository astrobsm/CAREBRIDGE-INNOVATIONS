/**
 * Saving and reopening shopping checklists.
 *
 * A checklist is kept on the device first (Dexie shoppingChecklists) and then
 * sent to the cloud (shopping_checklists) like every other clinical record; if
 * the device is offline the regular sync sends it later. The PDF export is
 * unchanged and does not need a saved checklist.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import type {
  ConsumableItem, SelectedItem, ShoppingChecklistLine, ShoppingChecklistPurpose,
  ShoppingChecklistRecord, ShoppingChecklistStatus,
} from './types';

/** What the page hands over to save. */
export interface ShoppingChecklistInput {
  /** Set when updating a checklist that was already saved. */
  id?: string;
  patientId: string;
  hospitalId?: string;
  patientName: string;
  hospitalNumber?: string;
  purpose: ShoppingChecklistPurpose;
  procedureName?: string;
  items: SelectedItem[];
  notes?: string;
  status: ShoppingChecklistStatus;
}

export interface ChecklistAuthor {
  id: string;
  name?: string;
}

/** The selected items as saved lines: only items with a quantity, in the order chosen. */
export function toChecklistLines(items: SelectedItem[]): ShoppingChecklistLine[] {
  return items
    .filter(s => s && s.item && Number.isFinite(s.quantity) && s.quantity > 0)
    .map(s => {
      const line: ShoppingChecklistLine = {
        itemId: s.item.id,
        name: s.item.name,
        category: s.item.category,
        unit: s.item.unit,
        quantity: s.quantity,
      };
      if (s.selectedVariant) line.variant = s.selectedVariant;
      return line;
    });
}

/**
 * Saved lines back into the page's selection. A line whose item is still in
 * the catalogue uses the catalogue item (so its variants can be changed); one
 * that has since left the catalogue is rebuilt from the snapshot.
 */
export function selectionFromLines(lines: ShoppingChecklistLine[] | undefined, catalogue: ConsumableItem[]): Record<string, SelectedItem> {
  const byId = new Map(catalogue.map(i => [i.id, i]));
  const out: Record<string, SelectedItem> = {};
  for (const l of lines ?? []) {
    if (!l || !l.itemId || !(l.quantity > 0)) continue;
    const item: ConsumableItem = byId.get(l.itemId) ?? {
      id: l.itemId, name: l.name, category: l.category, unit: l.unit, defaultQuantity: l.quantity,
    };
    out[l.itemId] = { item, quantity: l.quantity, selectedVariant: l.variant };
  }
  return out;
}

/**
 * The record to store. Pure: an update keeps the original id, author and
 * creation time and only moves updatedAt.
 */
export function buildChecklistRecord(
  input: ShoppingChecklistInput,
  author: ChecklistAuthor,
  prev: ShoppingChecklistRecord | undefined,
  now: Date = new Date(),
  newId: () => string = uuidv4,
): ShoppingChecklistRecord {
  if (!input.patientId) throw new Error('Choose a registered patient before saving');
  const items = toChecklistLines(input.items);
  if (items.length === 0) throw new Error('Select at least one item');
  const ts = now.toISOString();
  const clean = (s?: string) => (s && s.trim() ? s.trim() : undefined);
  return {
    id: prev?.id ?? input.id ?? newId(),
    patientId: input.patientId,
    hospitalId: input.hospitalId || prev?.hospitalId || undefined,
    patientName: input.patientName.trim(),
    hospitalNumber: clean(input.hospitalNumber),
    purpose: input.purpose,
    procedureName: clean(input.procedureName),
    items,
    notes: clean(input.notes),
    status: input.status,
    createdBy: prev?.createdBy ?? author.id,
    createdByName: prev?.createdByName ?? author.name,
    createdAt: prev?.createdAt ?? ts,
    updatedAt: ts,
  };
}

/** Save (or update) a checklist on the device, then send it to the cloud. */
export async function saveShoppingChecklist(input: ShoppingChecklistInput, author: ChecklistAuthor): Promise<ShoppingChecklistRecord> {
  const prev = input.id ? await db.shoppingChecklists.get(input.id) : undefined;
  const row = buildChecklistRecord(input, author, prev);
  await db.shoppingChecklists.put(row);
  await syncRecord('shoppingChecklists', row as unknown as Record<string, unknown>);
  return row;
}

/** The patient's saved checklists, newest first. */
export async function patientChecklists(patientId: string): Promise<ShoppingChecklistRecord[]> {
  const rows = await db.shoppingChecklists.where('patientId').equals(patientId).toArray();
  return rows.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
}
