/**
 * Saving and reopening shopping checklists: the stored record, the round trip
 * back into the page's selection, and save/update through the device store
 * and the cloud sync. Fictional patients only.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const { store, synced } = vi.hoisted(() => ({
  store: new Map<string, any>(),
  synced: [] as Array<{ table: string; row: any }>,
}));

vi.mock('../../../database', () => ({
  db: {
    shoppingChecklists: {
      get: async (id: string) => structuredClone(store.get(id)),
      put: async (r: any) => { store.set(r.id, structuredClone(r)); return r.id; },
      where: (field: string) => ({
        equals: (v: string) => ({ toArray: async () => [...store.values()].filter(x => x[field] === v).map(x => structuredClone(x)) }),
      }),
    },
  },
}));
vi.mock('../../../services/cloudSyncService', () => ({
  syncRecord: vi.fn(async (table: string, row: any) => { synced.push({ table, row: structuredClone(row) }); }),
}));

import {
  buildChecklistRecord, patientChecklists, saveShoppingChecklist, selectionFromLines, toChecklistLines,
  type ShoppingChecklistInput,
} from '../checklistStore';
import { consumableItems } from '../data/consumables';
import type { ConsumableItem, SelectedItem } from '../types';

const gauze: ConsumableItem = { id: 'tst-gauze', name: 'Test gauze', category: 'dressings_bandages', defaultQuantity: 5, unit: 'packs' };
const gloves: ConsumableItem = { id: 'tst-gloves', name: 'Test gloves', category: 'gloves_protection', variants: ['7.0', '7.5'], defaultQuantity: 4, unit: 'pairs' };

const sel = (item: ConsumableItem, quantity: number, selectedVariant?: string): SelectedItem => ({ item, quantity, selectedVariant });

const input = (o: Partial<ShoppingChecklistInput> = {}): ShoppingChecklistInput => ({
  patientId: 'pt-test-ada',
  hospitalId: 'hosp-test',
  patientName: 'Ada Testpatient',
  hospitalNumber: 'TEST 0042',
  purpose: 'wound_dressing',
  procedureName: '  Dressing change  ',
  items: [sel(gauze, 6), sel(gloves, 2, '7.5')],
  notes: '',
  status: 'draft',
  ...o,
});

const AUTHOR = { id: 'u-test', name: 'Dr Test Clinician' };

beforeEach(() => { store.clear(); synced.length = 0; });

describe('the stored checklist', () => {
  it('snapshots each item with its quantity and variant', () => {
    expect(toChecklistLines([sel(gauze, 6), sel(gloves, 2, '7.5')])).toEqual([
      { itemId: 'tst-gauze', name: 'Test gauze', category: 'dressings_bandages', unit: 'packs', quantity: 6 },
      { itemId: 'tst-gloves', name: 'Test gloves', category: 'gloves_protection', unit: 'pairs', quantity: 2, variant: '7.5' },
    ]);
  });

  it('leaves out items with no quantity', () => {
    expect(toChecklistLines([sel(gauze, 0), sel(gloves, 1)]).map(l => l.itemId)).toEqual(['tst-gloves']);
  });

  it('builds a new record with ISO timestamps and trimmed text', () => {
    const now = new Date('2026-12-11T09:30:00Z');
    const r = buildChecklistRecord(input(), AUTHOR, undefined, now, () => 'sc-1');
    expect(r).toMatchObject({
      id: 'sc-1', patientId: 'pt-test-ada', hospitalId: 'hosp-test', patientName: 'Ada Testpatient',
      hospitalNumber: 'TEST 0042', purpose: 'wound_dressing', procedureName: 'Dressing change', status: 'draft',
      createdBy: 'u-test', createdByName: 'Dr Test Clinician',
      createdAt: '2026-12-11T09:30:00.000Z', updatedAt: '2026-12-11T09:30:00.000Z',
    });
    expect(r.notes).toBeUndefined();
    expect(r.items).toHaveLength(2);
  });

  it('an update keeps the id, author and creation time', () => {
    const first = buildChecklistRecord(input(), AUTHOR, undefined, new Date('2026-12-11T09:30:00Z'), () => 'sc-1');
    const later = buildChecklistRecord(input({ id: 'sc-1', status: 'finalised' }), { id: 'u-other' }, first, new Date('2026-12-11T11:00:00Z'));
    expect(later.id).toBe('sc-1');
    expect(later.createdBy).toBe('u-test');
    expect(later.createdAt).toBe('2026-12-11T09:30:00.000Z');
    expect(later.updatedAt).toBe('2026-12-11T11:00:00.000Z');
    expect(later.status).toBe('finalised');
  });

  it('refuses a checklist with no patient or no items', () => {
    expect(() => buildChecklistRecord(input({ patientId: '' }), AUTHOR, undefined)).toThrow(/patient/);
    expect(() => buildChecklistRecord(input({ items: [] }), AUTHOR, undefined)).toThrow(/item/);
  });
});

describe('reopening a saved checklist', () => {
  it('uses the catalogue item when it is still there, else rebuilds it from the snapshot', () => {
    const real = consumableItems[0];
    const lines = [
      { itemId: real.id, name: 'old name', category: real.category, unit: real.unit, quantity: 3 },
      { itemId: 'tst-gone', name: 'Retired item', category: 'miscellaneous' as const, unit: 'pcs', quantity: 2, variant: 'large' },
    ];
    const s = selectionFromLines(lines, consumableItems);
    expect(s[real.id].item).toBe(real);
    expect(s[real.id].quantity).toBe(3);
    expect(s['tst-gone']).toEqual({
      item: { id: 'tst-gone', name: 'Retired item', category: 'miscellaneous', unit: 'pcs', defaultQuantity: 2 },
      quantity: 2, selectedVariant: 'large',
    });
  });

  it('round-trips: selection -> lines -> selection', () => {
    const items = [sel(gauze, 6), sel(gloves, 2, '7.5')];
    const back = selectionFromLines(toChecklistLines(items), [gauze, gloves]);
    expect(Object.values(back)).toEqual(items);
  });

  it('copes with missing or broken lines', () => {
    expect(selectionFromLines(undefined, consumableItems)).toEqual({});
    expect(selectionFromLines([{ itemId: 'x', name: 'x', category: 'miscellaneous', unit: 'pcs', quantity: 0 }], [])).toEqual({});
  });
});

describe('saving', () => {
  it('writes to the device and sends the same row to the cloud', async () => {
    const r = await saveShoppingChecklist(input(), AUTHOR);
    expect(store.get(r.id)).toEqual(r);
    expect(synced).toEqual([{ table: 'shoppingChecklists', row: r }]);
  });

  it('saving again with the id updates the same checklist', async () => {
    const r1 = await saveShoppingChecklist(input(), AUTHOR);
    const r2 = await saveShoppingChecklist(input({ id: r1.id, items: [sel(gauze, 10)], status: 'finalised' }), AUTHOR);
    expect(r2.id).toBe(r1.id);
    expect(store.size).toBe(1);
    expect(store.get(r1.id).items).toEqual([{ itemId: 'tst-gauze', name: 'Test gauze', category: 'dressings_bandages', unit: 'packs', quantity: 10 }]);
    expect(store.get(r1.id).createdAt).toBe(r1.createdAt);
  });

  it('lists the patient\'s checklists newest first, and no one else\'s', async () => {
    store.set('a', { id: 'a', patientId: 'pt-test-ada', updatedAt: '2026-12-01T00:00:00.000Z' });
    store.set('b', { id: 'b', patientId: 'pt-test-ada', updatedAt: '2026-12-10T00:00:00.000Z' });
    store.set('c', { id: 'c', patientId: 'pt-test-bola', updatedAt: '2026-12-11T00:00:00.000Z' });
    expect((await patientChecklists('pt-test-ada')).map(r => r.id)).toEqual(['b', 'a']);
  });
});

describe('the page and the sync are wired', () => {
  const read = (p: string) => readFileSync(resolve(__dirname, '../../../..', p), 'utf8');

  it('the page saves and reopens ?id=', () => {
    const page = read('src/domains/shopping-checklist/pages/ShoppingChecklistPage.tsx');
    expect(page).toMatch(/saveShoppingChecklist\(/);
    expect(page).toMatch(/searchParams\.get\('id'\)/);
    expect(page).toMatch(/db\.shoppingChecklists\.get\(/);
  });

  it('every field of a saved checklist has a column in the cloud table', () => {
    const sql = read('supabase/migrations/20261217100000_shopping_checklists.sql');
    const body = sql.slice(sql.indexOf('CREATE TABLE IF NOT EXISTS public.shopping_checklists'));
    const columns = new Set([...body.slice(0, body.indexOf(');')).matchAll(/^\s+([a-z_]+)\s+[A-Z]/gm)].map(m => m[1]));
    const r = buildChecklistRecord(input({ notes: 'Bring extra gauze' }), AUTHOR, undefined);
    const keys = Object.keys(r).map(k => k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`));
    expect(keys.filter(k => !columns.has(k))).toEqual([]);
    expect(keys.length).toBe(14);
  });

  it('the table is a Dexie store, synced, and classified for hospital scoping', () => {
    expect(read('src/database/db.ts')).toMatch(/shoppingChecklists: 'id, patientId, hospitalId, status, createdAt, updatedAt'/);
    expect(read('src/services/supabaseClient.ts').match(/shoppingChecklists: 'shopping_checklists'/g)).toHaveLength(2);
    const sync = read('src/services/cloudSyncService.ts');
    expect(sync).toMatch(/pullTable\(TABLES\.shoppingChecklists, 'shoppingChecklists'\)/);
    expect(sync).toMatch(/pushTable\('shoppingChecklists', TABLES\.shoppingChecklists\)/);
    expect(read('supabase/manual/20261020100000_hospital_scoping.sql')).toMatch(/\('shopping_checklists',\s+'patient',\s+'patient_id', 'hospital_id'/);
  });
});
