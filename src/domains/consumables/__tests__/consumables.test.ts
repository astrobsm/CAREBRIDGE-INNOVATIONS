/**
 * Consumable requests: the catalogue the picker reads, building and checking
 * a request, the pharmacy's ticks and the status, "patient to buy outside"
 * (consumables and medicines), the purchase list, the timeline, the
 * migration and the wiring.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { consumableCategories, getConsumableById, getConsumablesByCategory, pickableConsumables, searchConsumables, surgicalConsumables } from '../../../data/surgicalConsumables';
import {
  OTHER_ITEM_ID, defaultQuantityOf, quickQuantities, requestCategories, requestableItem, requestableItems, searchRequestable, unitText, variantFromQuery,
} from '../catalogue';
import {
  ConsumableRequestError, buildRequest, cancelRequest, lineLabel, matchesQueueFilter, mayMarkOutside, mayRequestConsumables, requestStatus,
  requestSummary, setLineDispensed, setLinesSourcing, toDispense, toDispenseCount,
} from '../requests';
import {
  consumableKey, consumableText, defaultTicked, linesByRequest, medicineKey, purchaseConsumables, purchaseText, selectPurchase,
} from '../purchaseList';
import { consumableTimelineItems } from '../timeline';
import type { ConsumableRequest } from '../types';
import { patientLines } from '../../medications/lines';
import { shoppingItems } from '../../medications/shoppingList';
import { SourcingError, setMedicineSourcing, toDispenseLines } from '../../medications/sourcing';
import { NOW, daysAgo, med, rx } from '../../medications/__tests__/fixtures';
import { buildPatientTimeline } from '../../patients/patientTimeline';
import { hubQuickActions } from '../../patients/patientHubLinks';

const DOCTOR = { id: 'dr1', role: 'consultant', name: 'Dr Okafor' };
const NURSE = { id: 'n1', role: 'nurse', name: 'Nurse Ada' };
const PHARMACIST = { id: 'ph1', role: 'pharmacist', name: 'Pharm Uche' };
const T = '2026-12-01T09:00:00.000Z';
const later = '2026-12-01T11:00:00.000Z';
const seq = () => { let n = 0; return () => `id${++n}`; };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const find = (name: string) => requestableItems().find(c => norm(c.name).includes(norm(name)));

describe('catalogue (one master list for billing, estimates and requests)', () => {
  it('ids are unique, every category has items, variants are never empty or repeated', () => {
    const ids = surgicalConsumables.map(c => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const cat of consumableCategories) expect(surgicalConsumables.some(c => c.category === cat.id), cat.id).toBe(true);
    for (const c of surgicalConsumables) {
      expect(consumableCategories.some(k => k.id === c.category), `${c.id} category`).toBe(true);
      if (c.variants) {
        expect(c.variants.length, c.id).toBeGreaterThan(0);
        expect(new Set(c.variants).size, c.id).toBe(c.variants.length);
      }
      if (c.supersededBy) expect(requestableItem(c.supersededBy), `${c.id} → ${c.supersededBy}`).toBeDefined();
      expect(c.unitPrice, c.id).toBeGreaterThan(0);
    }
  });

  it('keeps the billed items and their prices', () => {
    expect(getConsumableById('GEN-012')).toMatchObject({ name: 'IV Cannula 18G/20G/22G', unitPrice: 1500 });
    expect(getConsumableById('DRESS-011')).toMatchObject({ name: 'Hera Wound Gel', unitPrice: 3500 });
    expect(getConsumableById('DRESS-018')).toMatchObject({ unitPrice: 3000 });
    expect(getConsumableById('ANTI-007')).toMatchObject({ name: 'Wound Clex Solution', unitPrice: 2500 });
    // New items are provisional; existing ones are not.
    expect(getConsumableById('IV-001')?.priceToConfirm).toBe(true);
    expect(getConsumableById('GEN-012')?.priceToConfirm).toBeUndefined();
  });

  it("has the owner's named products, with their sizes", () => {
    expect(find('IV Cannula')?.variants).toEqual(expect.arrayContaining(['14G (orange)', '16G (grey)', '18G (green)', '20G (pink)', '22G (blue)', '24G (yellow)', '26G (violet)']));
    expect(find('Nasogastric Tube')?.variants).toEqual(['6 Fr', '8 Fr', '10 Fr', '12 Fr', '14 Fr', '16 Fr', '18 Fr']);
    expect(find('Syringe')?.variants).toEqual(expect.arrayContaining(['1 mL', '2 mL', '5 mL', '10 mL', '20 mL', '50 mL (Luer lock)']));
    expect(find('Hypodermic Needle')?.variants).toEqual(expect.arrayContaining(['18G (pink)', '21G (green)', '23G (blue)', '25G (orange)']));
    expect(find('Infusion Giving Set')).toBeDefined();
    expect(find('Soluset')?.variants?.length).toBeGreaterThan(0);
    expect(find('Hera Wound Gel')?.variants).toEqual(['Small tube', 'Big tube']);
    expect(find('Wound Care Honey Gauze')).toBeDefined();
    expect(find('Wound Clex Solution')).toBeDefined();
    expect(find('Wound Clex Spray')).toBeDefined();
    expect(find('Foley Catheter')?.variants?.length).toBe(10);
    expect(find('Crepe Bandage')?.variants?.length).toBe(4);
    expect(find('Sterile Surgical Gloves')?.variants).toContain('Size 7.5');
  });

  it('the picker leaves out superseded items and lists ward categories first, alphabetically within', () => {
    expect(requestableItem('GEN-012')).toBeUndefined();
    expect(requestableItem('DRESS-018')).toBeUndefined();
    expect(requestableItem('IV-001')?.name).toBe('IV Cannula');
    const cats = requestCategories();
    expect(cats[0].id).toBe('iv_access');
    expect(cats.every(c => c.items.length > 0)).toBe(true);
    const names = cats.find(c => c.id === 'tubes_catheters')!.items.map(i => i.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    // Every requestable item is in exactly one listed category.
    expect(cats.reduce((n, c) => n + c.items.length, 0)).toBe(requestableItems().length);
  });

  it('search matches every word, across names, uses and sizes; finds the size typed', () => {
    expect(searchRequestable('cannula')[0].id).toBe('IV-001');
    expect(searchRequestable('ng 12').map(c => c.id)).toContain('TUBE-001');
    expect(searchRequestable('soluset').map(c => c.id)).toEqual(['INF-002']);
    expect(searchRequestable('hera').map(c => c.id)).toEqual(['DRESS-011']);
    expect(searchRequestable('wound clex').map(c => c.id).sort()).toEqual(['ANTI-007', 'ANTI-008']);
    expect(searchRequestable('x')).toEqual(expect.any(Array));
    expect(searchRequestable('  ')).toEqual([]);
    expect(variantFromQuery(requestableItem('IV-001')!, 'cannula 20')).toBe('20G (pink)');
    expect(variantFromQuery(requestableItem('IV-001')!, 'cannula pink')).toBe('20G (pink)');
    expect(variantFromQuery(requestableItem('TUBE-001')!, 'ng 12')).toBe('12 Fr');
    expect(variantFromQuery(requestableItem('IV-001')!, 'cannula')).toBeUndefined();
  });

  it('quantities and units', () => {
    expect(defaultQuantityOf(requestableItem('SYR-003'))).toBe(10);
    expect(defaultQuantityOf(requestableItem('INF-001'))).toBe(1);
    expect(quickQuantities(requestableItem('IV-001'))).toEqual([1, 2, 5, 10]);
    expect(quickQuantities({ defaultQuantity: 4 })).toEqual([1, 2, 4, 5, 10]);
    expect(unitText(1, 'piece')).toBe('1 piece');
    expect(unitText(2, 'piece')).toBe('2 pieces');
    expect(unitText(3, 'box (100 pieces)')).toBe('3 boxes (100 pieces)');
    expect(unitText(2, 'pair')).toBe('2 pairs');
  });
});

/** The same request each call (fresh id sequence): three lines, ids id1..id3, request id4. */
const request = (extra: Partial<ConsumableRequest> = {}): ConsumableRequest => ({ ...buildRequest({
  patientId: 'p1', hospitalId: 'h1', admissionId: 'a1',
  lines: [
    { itemId: 'IV-001', variant: '20G (pink)', quantity: 2 },
    { itemId: 'INF-002', variant: '150 mL', quantity: 1, note: 'for the child' },
    { itemId: 'SYR-001', variant: '5 mL', quantity: 5 },
  ],
  notes: 'Before the 2 pm dressing',
}, NURSE, seq(), T), ...extra });

describe('building a request', () => {
  it('nurses and doctors request; every line goes to the in-hospital pharmacy', () => {
    const r = request();
    expect(r).toMatchObject({ patientId: 'p1', status: 'pending', requestedBy: 'n1', requestedByName: 'Nurse Ada', requestedByRole: 'nurse', notes: 'Before the 2 pm dressing', createdAt: T });
    expect(r.lines.map(l => [l.itemId, l.name, l.variant, l.quantity, l.unit, l.sourcing])).toEqual([
      ['IV-001', 'IV Cannula', '20G (pink)', 2, 'piece', 'in_hospital'],
      ['INF-002', 'Paediatric Burette Set (Soluset)', '150 mL', 1, 'piece', 'in_hospital'],
      ['SYR-001', 'Syringe', '5 mL', 5, 'piece', 'in_hospital'],
    ]);
    expect(new Set([r.id, ...r.lines.map(l => l.id)]).size).toBe(4);
    expect(mayRequestConsumables(DOCTOR)).toBe(true);
    expect(mayRequestConsumables({ id: 'x', role: 'house_officer' })).toBe(true);
    expect(mayRequestConsumables(PHARMACIST)).toBe(false);
    expect(() => buildRequest({ patientId: 'p1', lines: [{ itemId: 'IV-001', variant: '20G (pink)', quantity: 1 }] }, PHARMACIST, seq(), T)).toThrow(ConsumableRequestError);
  });

  it('the same item and size twice is one line with the quantities added', () => {
    const r = buildRequest({ patientId: 'p1', lines: [
      { itemId: 'SYR-003', variant: '23G (blue)', quantity: 10 }, { itemId: 'SYR-003', variant: '23G (blue)', quantity: 5, note: 'extra' },
      { itemId: 'SYR-003', variant: '21G (green)', quantity: 10 },
    ] }, DOCTOR, seq(), T);
    expect(r.lines.map(l => `${l.variant}:${l.quantity}:${l.note ?? ''}`)).toEqual(['23G (blue):15:extra', '21G (green):10:']);
  });

  it('refuses what the pharmacy could not act on', () => {
    const one = (line: Record<string, unknown>) => () => buildRequest({ patientId: 'p1', lines: [line as never] }, NURSE, seq(), T);
    expect(one({ itemId: 'NOPE', quantity: 1 })).toThrow('Choose an item from the list.');
    expect(one({ itemId: 'GEN-012', quantity: 1 })).toThrow('Choose an item from the list.'); // superseded: not offered
    expect(one({ itemId: 'IV-001', quantity: 1 })).toThrow('Choose the size of IV Cannula.');
    expect(one({ itemId: 'IV-001', variant: '19G', quantity: 1 })).toThrow('19G is not a size of IV Cannula.');
    expect(one({ itemId: 'INF-001', quantity: 0 })).toThrow(/whole-number quantity/);
    expect(one({ itemId: 'INF-001', quantity: 1.5 })).toThrow(/whole-number quantity/);
    expect(one({ itemId: 'INF-001', quantity: 900 })).toThrow(/too many/);
    expect(one({ itemId: OTHER_ITEM_ID, quantity: 1 })).toThrow('Type the name of the item.');
    expect(one({ itemId: 'INF-001', quantity: 1, note: 'x'.repeat(201) })).toThrow(/under 200/);
    expect(() => buildRequest({ patientId: 'p1', lines: [] }, NURSE, seq(), T)).toThrow('Add at least one item.');
  });

  it('an item typed in ("Other") is kept by name', () => {
    const r = buildRequest({ patientId: 'p1', lines: [{ itemId: OTHER_ITEM_ID, name: '  Ear   syringe ', quantity: 1 }] }, NURSE, seq(), T);
    expect(r.lines[0]).toMatchObject({ itemId: 'other', name: 'Ear syringe', unit: 'piece', variant: undefined });
  });
});

describe('the in-hospital pharmacy: ticks, status, outside lines', () => {
  it('ticking lines moves pending → partly dispensed → dispensed, and back', () => {
    const r = request();
    const [a, b, c] = r.lines.map(l => l.id);
    const r1 = setLineDispensed(r, a, true, PHARMACIST, later);
    expect(r1.status).toBe('partially_dispensed');
    expect(r1.lines[0]).toMatchObject({ dispensed: true, dispensedAt: later, dispensedBy: 'ph1', dispensedByName: 'Pharm Uche' });
    expect(toDispense(r1).map(l => l.id)).toEqual([b, c]);
    const r3 = setLineDispensed(setLineDispensed(r1, b, true, PHARMACIST, later), c, true, PHARMACIST, later);
    expect(r3.status).toBe('dispensed');
    const undo = setLineDispensed(r3, c, false, PHARMACIST, later);
    expect(undo.status).toBe('partially_dispensed');
    expect(undo.lines[2].dispensedAt).toBeUndefined();
    expect(setLineDispensed(r3, c, true, PHARMACIST, later)).toBe(r3);
  });

  it('a doctor marks lines "patient to buy outside": flagged, not counted, not dispensable; dispensed lines untouched', () => {
    const r = setLineDispensed(request(), request().lines[0].id, true, PHARMACIST, later);
    const ids = r.lines.map(l => l.id);
    expect(() => setLinesSourcing(r, ids, 'outside', NURSE, later)).toThrow('Only a doctor');
    expect(mayMarkOutside(NURSE)).toBe(false);
    const out = setLinesSourcing(r, ids.slice(0, 2), 'outside', DOCTOR, later);
    expect(out.lines.map(l => l.sourcing)).toEqual(['in_hospital', 'outside', 'in_hospital']); // the dispensed line stays
    expect(out.lines[1]).toMatchObject({ sourcingMarkedBy: 'dr1', sourcingMarkedByName: 'Dr Okafor', sourcingMarkedAt: later });
    expect(toDispense(out).map(l => l.name)).toEqual(['Syringe']);
    expect(toDispenseCount([request(), out])).toBe(3 + 1);
    expect(() => setLineDispensed(out, ids[1], true, PHARMACIST, later)).toThrow('the patient is buying it outside');
    // Syringe dispensed too: nothing left for the pharmacy.
    expect(setLineDispensed(out, ids[2], true, PHARMACIST, later).status).toBe('dispensed');
    // Everything outside: nothing for the pharmacy, the request is done.
    const allOut = setLinesSourcing(request(), request().lines.map(l => l.id), 'outside', DOCTOR, later);
    expect(allOut.status).toBe('dispensed');
    expect(toDispense(allOut)).toEqual([]);
    expect(setLinesSourcing(allOut, allOut.lines.map(l => l.id), 'outside', DOCTOR, later)).toBe(allOut);
  });

  it('cancelling keeps the request, needs a reason, and leaves nothing to dispense', () => {
    const r = request();
    expect(() => cancelRequest(r, '  ', NURSE, later)).toThrow('Give the reason');
    const c = cancelRequest(r, 'Requested twice', NURSE, later);
    expect(c).toMatchObject({ status: 'cancelled', cancelledBy: 'n1', cancelledReason: 'Requested twice', cancelledAt: later });
    expect(toDispense(c)).toEqual([]);
    expect(requestStatus(c)).toBe('cancelled');
    expect(() => setLineDispensed(c, c.lines[0].id, true, PHARMACIST, later)).toThrow('cancelled');
    expect(() => cancelRequest(c, 'again', NURSE, later)).toThrow('already cancelled');
  });

  it('queue filters', () => {
    const pending = request();
    const done = request().lines.reduce((r, l) => setLineDispensed(r, l.id, true, PHARMACIST, later), request());
    const cancelled = cancelRequest(request(), 'no longer needed', NURSE, later);
    const allOut = setLinesSourcing(request(), request().lines.map(l => l.id), 'outside', DOCTOR, later);
    const rs = [pending, done, cancelled, allOut];
    expect(rs.filter(r => matchesQueueFilter(r, 'to_dispense'))).toEqual([pending]);
    expect(rs.filter(r => matchesQueueFilter(r, 'dispensed'))).toEqual([done, allOut]);
    expect(rs.filter(r => matchesQueueFilter(r, 'cancelled'))).toEqual([cancelled]);
    expect(rs.filter(r => matchesQueueFilter(r, 'all'))).toHaveLength(4);
  });

  it('labels', () => {
    const r = request();
    expect(lineLabel(r.lines[0])).toBe('IV Cannula 20G (pink) × 2 pieces');
    expect(requestSummary(r, 2)).toBe('IV Cannula 20G (pink) × 2 pieces, Paediatric Burette Set (Soluset) 150 mL × 1 piece +1');
  });
});

describe('medicines bought outside (sourcing on the prescription line)', () => {
  const p = rx('r1', daysAgo(1), [
    med({ id: 'a', name: 'Ceftriaxone', dosage: '1 g', route: 'intravenous', frequency: '24 hourly', duration: '5 days', quantity: 5 }),
    med({ id: 'b', name: 'Paracetamol', dosage: '1 g', quantity: 20, isDispensed: true }),
    med({ id: 'c', name: 'Ibuprofen', dosage: '400 mg', withdrawnAt: daysAgo(0).toISOString() }),
  ]);
  it('only a doctor marks; dispensed and withdrawn lines unchanged; the pharmacy no longer counts it', () => {
    expect(() => setMedicineSourcing(p, ['a'], 'outside', NURSE, NOW)).toThrow(SourcingError);
    const next = setMedicineSourcing(p, ['a', 'b', 'c'], 'outside', DOCTOR, NOW);
    expect(next.medications.map(m => m.sourcing)).toEqual(['outside', undefined, undefined]);
    expect(next.medications[0]).toMatchObject({ sourcingMarkedBy: 'dr1', sourcingMarkedByName: 'Dr Okafor', sourcingMarkedAt: NOW.toISOString() });
    expect(toDispenseLines(p).map(m => m.id)).toEqual(['a']);
    expect(toDispenseLines(next)).toEqual([]);
    expect(setMedicineSourcing(next, ['a'], 'outside', DOCTOR, NOW)).toBe(next);
    expect(setMedicineSourcing(next, ['a'], 'in_hospital', DOCTOR, NOW).medications[0].sourcing).toBe('in_hospital');
    // The shopping list carries the line and the flag.
    const items = shoppingItems(patientLines([next], NOW).active);
    expect(items.find(i => i.name.startsWith('Ceftriaxone'))).toMatchObject({ prescriptionId: 'r1', lineRef: 'a', outside: true, dispensed: false });
  });
});

describe('the purchase list (out-of-hospital pharmacy)', () => {
  const meds = shoppingItems(patientLines([rx('r1', daysAgo(1), [
    med({ id: 'a', name: 'Ceftriaxone', dosage: '1 g', route: 'intravenous', frequency: '24 hourly', duration: '5 days', quantity: 5 }),
    med({ id: 'b', name: 'Paracetamol', dosage: '1 g', route: 'oral', frequency: '6 hourly', duration: '5 days', quantity: 20, isDispensed: true }),
  ])], NOW).active);
  const now = new Date('2026-12-01T12:00:00.000Z');
  const open = setLineDispensed(request(), request().lines[0].id, true, PHARMACIST, later);
  const done = request().lines.reduce((r, l) => setLineDispensed(r, l.id, true, PHARMACIST, later), { ...request(), id: 'done' });
  const old = { ...request(), id: 'old', createdAt: '2026-10-01T09:00:00.000Z' };
  const cancelled = { ...cancelRequest(request(), 'twice', NURSE, later), id: 'cx' };
  const cons = purchaseConsumables([open, done, old, cancelled], now);

  it('offers the open requests only (not cancelled, not fully dispensed, not older than 30 days)', () => {
    expect([...new Set(cons.map(c => c.requestId))]).toEqual([open.id]);
    expect(cons.map(c => [c.name, c.dispensed])).toEqual([['IV Cannula', true], ['Paediatric Burette Set (Soluset)', false], ['Syringe', false]]);
  });

  it('ticks everything not yet dispensed; the selection and the text follow the ticks', () => {
    const t = defaultTicked(meds, cons);
    expect(t.has(medicineKey(meds.find(m => m.name.startsWith('Ceftriaxone'))!))).toBe(true);
    expect(t.has(medicineKey(meds.find(m => m.name.startsWith('Paracetamol'))!))).toBe(false);
    expect(t.has(consumableKey(cons[0]))).toBe(false);
    expect(t.size).toBe(3);
    const sel = selectPurchase(meds, cons, t);
    expect(sel.medicines.map(m => m.name)).toEqual(['Ceftriaxone 1 g']);
    expect(consumableText(sel.consumables)).toEqual([
      '1. Paediatric Burette Set (Soluset) — 150 mL — Qty: 1 piece (for the child)',
      '2. Syringe — 5 mL — Qty: 5 pieces',
    ]);
    expect(purchaseText(sel.medicines, sel.consumables)).toEqual([
      'MEDICINES', '1. Ceftriaxone 1 g — IV, 24 hourly, for 5 days — Qty: 5',
      '', 'CONSUMABLES', '1. Paediatric Burette Set (Soluset) — 150 mL — Qty: 1 piece (for the child)', '2. Syringe — 5 mL — Qty: 5 pieces',
    ]);
    expect(purchaseText([], sel.consumables)[0]).toBe('CONSUMABLES');
    // Marking groups the undispensed lines by request.
    expect([...linesByRequest(cons)]).toEqual([[open.id, [open.lines[1].id, open.lines[2].id]]]);
  });
});

describe('timeline and hub', () => {
  it('a request is a timeline item with what, who and the pharmacy state', () => {
    const r = setLinesSourcing(request(), [request().lines[2].id], 'outside', DOCTOR, later);
    const [item] = consumableTimelineItems('p1', [r]);
    expect(item).toMatchObject({ kind: 'consumables', status: 'awaiting pharmacy', href: '/patients/p1?tab=medications' });
    expect(item.title).toBe('Consumables requested: IV Cannula 20G (pink) × 2 pieces, Paediatric Burette Set (Soluset) 150 mL × 1 piece, Syringe 5 mL × 5 pieces');
    expect(item.detail).toBe('By Nurse Ada · 1 item bought outside · Before the 2 pm dressing');
    const all = buildPatientTimeline({ patientId: 'p1', consumableRequests: [r] }, NOW);
    expect(all.map(i => i.kind)).toEqual(['consumables']);
  });

  it('the hub quick action opens the request sheet on the Medications tab', () => {
    expect(hubQuickActions('P').find(a => a.id === 'consumables')).toEqual({ id: 'consumables', label: 'Request consumables', href: '/patients/P?tab=medications&consumables=1' });
  });
});

describe('migration and wiring', () => {
  const root = resolve(__dirname, '../../../..');
  const read = (p: string) => readFileSync(resolve(root, p), 'utf8').replace(/\r\n/g, '\n');
  const sql = read('supabase/migrations/20261201120000_consumable_requests.sql');
  it('creates the table members-only / scoped, no client delete, anon nothing, with its checks', () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.consumable_requests/);
    expect(sql).toMatch(/lines\s+JSONB NOT NULL/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/public\.is_app_member\(\)/);
    expect(sql).toMatch(/public\.app_can_access_patient\(patient_id::text, hospital_id::text\)/);
    expect(sql).toMatch(/app_consumable_requests_no_delete ON public\.consumable_requests AS RESTRICTIVE FOR DELETE TO authenticated\n  USING \(false\)/);
    expect(sql).toMatch(/REVOKE ALL ON public\.consumable_requests FROM anon/);
    expect(sql).toMatch(/GRANT SELECT, INSERT, UPDATE ON public\.consumable_requests TO authenticated;/);
    expect(sql).not.toMatch(/USING \(true\)/);
    expect(sql).not.toMatch(/TO anon/);
    for (const s of ['pending', 'partially_dispensed', 'dispensed', 'cancelled']) expect(sql).toContain(`'${s}'`);
    expect(sql).toContain('@.sourcing == "in_hospital" || @.sourcing == "outside"');
    expect(read('supabase/manual/20261020100000_hospital_scoping.sql')).toMatch(/\('consumable_requests',\s+'patient',\s+'patient_id', 'hospital_id'/);
  });

  it('is wired into Dexie and the sync', () => {
    expect(read('src/database/db.ts')).toMatch(/this\.version\(104\)\.stores\(\{\n\s+consumableRequests: 'id, patientId/);
    const client = read('src/services/supabaseClient.ts');
    expect(client.match(/consumableRequests: 'consumable_requests'/g)).toHaveLength(2);
    const sync = read('src/services/cloudSyncService.ts');
    expect(sync).toContain("await pullTable(TABLES.consumableRequests, 'consumableRequests');");
    expect(sync).toContain("await pushTable('consumableRequests', TABLES.consumableRequests);");
  });
});

describe('Woundcare Gauze is Wound Care Honey Gauze (owner, 2026-12-01)', () => {
  const names = (list: { name: string }[]) => list.map(c => c.name).filter(n => /gauze/i.test(n) && /wound ?care/i.test(n));
  it('ward requests: one Honey Gauze item with Small and Big', () => {
    expect(names(requestableItems())).toEqual(['Wound Care Honey Gauze']);
    expect(requestableItem('DRESS-012')?.variants).toEqual(['Small', 'Big']);
  });
  it('billing and estimates: Honey Gauze by size at the old prices, no other wound-care gauze', () => {
    const sized = ['Wound Care Honey Gauze (Small)', 'Wound Care Honey Gauze (Big)'];
    expect(names(pickableConsumables())).toEqual(sized);
    expect(names(getConsumablesByCategory('dressings'))).toEqual(sized);
    expect(names(searchConsumables('gauze'))).toEqual(sized);
    expect(getConsumableById('DRESS-020')?.unitPrice).toBe(4000);
    expect(getConsumableById('DRESS-021')?.unitPrice).toBe(7000);
  });

  it('the billing pages pick from the list without retired items', () => {
    for (const f of ['src/domains/billing/pages/BillingPage.tsx', 'src/domains/billing/pages/SurgicalEstimatePage.tsx']) {
      expect(readFileSync(resolve(__dirname, '../../../..', f), 'utf8')).toContain('pickableConsumables');
    }
  });
});
