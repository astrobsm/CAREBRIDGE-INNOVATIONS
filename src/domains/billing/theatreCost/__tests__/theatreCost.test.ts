import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { surgicalConsumables, pickableConsumables, getConsumableById } from '../../../../data/surgicalConsumables';
import { billableConsumables, EMPTY_OVERRIDES } from '../../../owner-signoff/overrides';
import { emptyStructuredNote, emptyDrain } from '../../../surgery/structuredNote/types';
import type { Invoice, PostOperativeNote } from '../../../../types';
import {
  THEATRE_COST_WORDING_CONFIRMED, SUTURE_MAP, DRESSING_MAP, DRAIN_MAP, CATHETER_IDS, STAPLE_IDS,
  itemsFromNote, suggestLines, quantityFor, upsertTheatreLine, removeTheatreLine, theatreTotal,
  theatreInvoiceId, theatreLineId, lineProblem, withTotals, type TheatreBillContext, type ConfirmedLine,
} from '../theatreCost';

// Fictional operation only.
const SURGERY = 'surg-test-001';
const ctx: TheatreBillContext = {
  surgeryId: SURGERY, patientId: 'pt-test-001', hospitalId: 'hosp-test', procedureName: 'Test excision',
  userId: 'user-test', now: new Date('2026-12-30T10:00:00Z'),
};
const priceList = billableConsumables(pickableConsumables(), EMPTY_OVERRIDES);

function note(fields: Record<string, unknown>, extra: Partial<PostOperativeNote> = {}): Pick<PostOperativeNote, 'structuredNote' | 'medications'> {
  const s = emptyStructuredNote();
  s.note = { ...s.note, ...(fields as Record<string, never>) };
  return { structuredNote: s, medications: [], ...extra };
}

const line = (over: Partial<ConfirmedLine> = {}): ConfirmedLine => ({
  key: 'suture:nylon:3-0', kind: 'suture', consumableId: 'SUT-004', description: 'Nylon 2-0/3-0 — 3-0', unit: 'pack', quantity: 2, unitPrice: 2500, ...over,
});

describe('theatre consumables: reading the note', () => {
  it('lists nothing for an empty note', () => {
    expect(itemsFromNote(note({}))).toEqual([]);
  });

  it('reads suture, staples, dressings, drains, catheter and implant; never drugs (pharmacy bills them)', () => {
    const n = note({
      sutureMaterial: 'NYLON', sutureSize: '3-0', closureMethods: ['SKIN_SUTURES', 'STAPLES'],
      dressingTypes: ['PARAFFIN_GAUZE', 'NONE'], catheterPresent: true, catheterType: '16 Fr Foley',
      implantPlaced: true, implantDetails: 'Test plate', antibioticDrug: 'Ceftriaxone', antibioticDose: '1 g',
    }, { medications: [{ name: 'Ceftriaxone', dose: '1 g', route: 'IV', frequency: 'daily', duration: '3 days', indication: 'x' }] });
    n.structuredNote!.drains = [
      { ...emptyDrain(), drainType: 'REDIVAC', sizeFr: '12' },
      { ...emptyDrain(), drainType: 'REDIVAC', sizeFr: '12' },
      { ...emptyDrain(), drainType: 'PENROSE' },
    ];
    const items = itemsFromNote(n);
    expect(items.map(i => i.kind)).toEqual(['suture', 'staples', 'dressing', 'drain', 'drain', 'catheter', 'implant']);
    const redivac = items.find(i => i.key === 'drain:redivac:12')!;
    expect(redivac.noteCount).toBe(2);
    // The note's medicines and antibiotic are not suggested (owner, 31 Dec 2026).
    expect(items.filter(i => i.kind === 'drug')).toHaveLength(0);
  });

  it('keeps the same key for the same note item (no duplicate lines later)', () => {
    const a = itemsFromNote(note({ sutureMaterial: 'VICRYL', sutureSize: '2-0' }));
    const b = itemsFromNote(note({ sutureMaterial: 'VICRYL', sutureSize: '2-0' }));
    expect(a[0].key).toBe(b[0].key);
  });

  it('skips "Other" with nothing written', () => {
    expect(itemsFromNote(note({ sutureMaterial: 'OTHER', dressingTypes: ['OTHER'] }))).toEqual([]);
  });
});

describe('theatre consumables: pricing', () => {
  it('every mapped price-list id exists and is billable', () => {
    const ids = [...Object.values(SUTURE_MAP), ...Object.values(DRESSING_MAP), ...Object.values(DRAIN_MAP), CATHETER_IDS, STAPLE_IDS].flat();
    for (const id of ids) {
      expect(getConsumableById(id), id).toBeTruthy();
      expect(priceList.some(c => c.id === id), `${id} billable`).toBe(true);
    }
  });

  it('pre-chooses a single match and leaves an ambiguous one for staff', () => {
    const [nylon] = suggestLines(itemsFromNote(note({ sutureMaterial: 'NYLON' })), priceList);
    expect(nylon.chosen?.id).toBe('SUT-004');
    expect(nylon.quantity).toBeNull(); // the note never says how many packs
    const [vicryl] = suggestLines(itemsFromNote(note({ sutureMaterial: 'VICRYL' })), priceList);
    expect(vicryl.candidates.map(c => c.id)).toEqual(['SUT-001', 'SUT-002']);
    expect(vicryl.chosen).toBeNull();
    expect(vicryl.priceMissing).toBe(false);
  });

  it('takes the drain count as the quantity only in a countable unit', () => {
    const n = note({});
    n.structuredNote!.drains = [{ ...emptyDrain(), drainType: 'CORRUGATED' }, { ...emptyDrain(), drainType: 'CORRUGATED' }];
    const [d] = suggestLines(itemsFromNote(n), priceList);
    expect(d.chosen?.id).toBe('DRAIN-002');
    expect(d.quantity).toBe(2);
  });

  it('never converts a count into a pack (gauze is priced per pack of 100)', () => {
    const item = { key: 'x', kind: 'dressing' as const, noteText: 'x', size: null, noteCount: 3, candidateIds: [], searchText: null };
    expect(quantityFor(item, { id: 'GEN-001', name: 'Gauze', unit: 'pack (100 pieces)', unitPrice: 5000, priceToConfirm: false, category: 'general' })).toBeNull();
    expect(quantityFor(item, { id: 'DRAIN-002', name: 'Drain', unit: 'piece', unitPrice: 2000, priceToConfirm: false, category: 'drains' })).toBe(3);
  });

  it('marks implants as price missing; a VTE drug is not suggested', () => {
    const lines = suggestLines(itemsFromNote(note({ implantPlaced: true, implantDetails: 'Test plate', vteDrug: 'Testoparin' })), priceList);
    expect(lines.map(l => l.priceMissing)).toEqual([true]);
  });

  it('uses the owner-confirmed price', () => {
    const confirmed = billableConsumables(pickableConsumables(), { ...EMPTY_OVERRIDES, prices: { 'SUT-004': 2750 } });
    const [nylon] = suggestLines(itemsFromNote(note({ sutureMaterial: 'NYLON' })), confirmed);
    expect(nylon.chosen?.unitPrice).toBe(2750);
  });

  it('price list is the app\'s own list', () => {
    expect(priceList.length).toBeGreaterThan(0);
    expect(priceList.length).toBeLessThanOrEqual(surgicalConsumables.length);
  });
});

describe('theatre consumables: the bill', () => {
  it('nothing is on a bill until staff confirm a line', () => {
    expect(theatreTotal(undefined, SURGERY)).toEqual({ total: 0, lines: 0 });
  });

  it('creates the operation\'s bill on the first confirmed line', () => {
    const inv = upsertTheatreLine(undefined, ctx, line());
    expect(inv.id).toBe(theatreInvoiceId(SURGERY));
    expect(inv.items).toHaveLength(1);
    expect(inv.items[0].id).toBe(theatreLineId(SURGERY, 'suture:nylon:3-0'));
    expect(inv.totalAmount).toBe(5000);
    expect(inv.total).toBe(5000);
    expect(inv.status).toBe('pending');
    expect(theatreTotal(inv, SURGERY)).toEqual({ total: 5000, lines: 1 });
  });

  it('confirming the same item twice updates the line, never duplicates it', () => {
    const once = upsertTheatreLine(undefined, ctx, line());
    const twice = upsertTheatreLine(once, ctx, line({ quantity: 3 }));
    expect(twice.items).toHaveLength(1);
    expect(twice.items[0].quantity).toBe(3);
    expect(twice.totalAmount).toBe(7500);
  });

  it('keeps other lines and labels a hand-entered price', () => {
    const a = upsertTheatreLine(undefined, ctx, line());
    const b = upsertTheatreLine(a, ctx, line({ key: 'implant:test-plate', kind: 'implant', consumableId: null, description: 'Test plate', unit: 'piece', quantity: 1, unitPrice: 40000 }));
    expect(b.items).toHaveLength(2);
    expect(b.items[1].description).toContain('price entered by staff');
    expect(b.totalAmount).toBe(45000);
  });

  it('bills drugs as medication', () => {
    const inv = upsertTheatreLine(undefined, ctx, line({ key: 'drug:x', kind: 'drug', consumableId: null, description: 'Testmycin', unit: 'vial', quantity: 2, unitPrice: 1000 }));
    expect(inv.items[0].category).toBe('medication');
  });

  it('refuses a line with no quantity or no price', () => {
    expect(lineProblem({ quantity: 0, unitPrice: 100, description: 'x', unit: 'piece' })).toMatch(/quantity/);
    expect(lineProblem({ quantity: NaN, unitPrice: 100, description: 'x', unit: 'piece' })).toMatch(/quantity/);
    expect(lineProblem({ quantity: 1, unitPrice: 0, description: 'x', unit: 'piece' })).toMatch(/price/);
    expect(lineProblem({ quantity: 1, unitPrice: 10, description: ' ', unit: 'piece' })).toMatch(/what the item/);
    expect(lineProblem({ quantity: 1, unitPrice: 10, description: 'x', unit: '' })).toMatch(/unit/);
    expect(() => upsertTheatreLine(undefined, ctx, line({ quantity: 0 }))).toThrow();
  });

  it('refuses a cancelled bill', () => {
    const inv = { ...upsertTheatreLine(undefined, ctx, line()), status: 'cancelled' as const };
    expect(() => upsertTheatreLine(inv, ctx, line({ key: 'other' }))).toThrow(/cancelled/);
  });

  it('a paid bill that gains a line becomes part-paid', () => {
    const inv: Invoice = { ...upsertTheatreLine(undefined, ctx, line()), paidAmount: 5000, status: 'paid' };
    const more = upsertTheatreLine(inv, ctx, line({ key: 'staples', kind: 'staples', consumableId: 'SUT-008', description: 'Skin Staples', unit: 'box (35 staples)', quantity: 1, unitPrice: 12000 }));
    expect(more.status).toBe('partial');
    expect(more.balance).toBe(12000);
    expect(withTotals({ ...more, paidAmount: 17000 }, ctx.now).status).toBe('paid');
  });

  it('takes a line off the bill', () => {
    const a = upsertTheatreLine(undefined, ctx, line());
    const b = removeTheatreLine(a, SURGERY, 'suture:nylon:3-0', ctx.now);
    expect(b.items).toHaveLength(0);
    expect(b.totalAmount).toBe(0);
  });

  it('counts only this operation\'s lines in the total', () => {
    const inv = upsertTheatreLine(undefined, ctx, line());
    const mixed: Invoice = { ...inv, items: [...inv.items, { id: 'manual-1', description: 'Other', category: 'other', quantity: 1, unitPrice: 999, amount: 999 }] };
    expect(theatreTotal(mixed, SURGERY)).toEqual({ total: 5000, lines: 1 });
  });
});

describe('theatre consumables: wording', () => {
  it('is owner-confirmed (31 Dec 2026): no Draft badge', () => {
    expect(THEATRE_COST_WORDING_CONFIRMED).toBe(true);
    const ui = readFileSync('src/domains/billing/theatreCost/TheatreConsumablesPanel.tsx', 'utf8');
    expect(ui).toContain('TheatreCostDraftBadge');
    expect(ui).not.toMatch(/\bClaude\b|\bAI\b/);
  });

  it('the theatre report carries the confirmed total', () => {
    const pdf = readFileSync('src/utils/postOpNotePdfGenerator.ts', 'utf8');
    expect(pdf).toContain('Theatre Consumables Cost');
    const page = readFileSync('src/domains/surgery/pages/PostOperativeNotePage.tsx', 'utf8');
    expect(page).toContain('theatreCost: { ...cost');
  });
});
