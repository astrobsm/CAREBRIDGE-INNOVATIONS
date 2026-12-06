import { describe, it, expect } from 'vitest';
import { addLine, buildConsumablesPdf, consumablesPdfFileName, lineLabel, linesMissingSize, linesTotal, pdfRows, setLineSize, sizesFor, type ConsumableLine } from '../consumableList';
import { getConsumableById } from '../../../../data/surgicalConsumables';

const gloves = getConsumableById('GLOVE-001')!;
const crepe = getConsumableById('BAND-001')!;
const plain = { id: 'NO-SIZES-1', name: 'Hera Wound Gel', unitPrice: 3500 };

describe('sizes', () => {
  it('come from the catalogue', () => {
    expect(sizesFor('GLOVE-001')).toContain('Size 7.5');
    expect(sizesFor('BAND-001')).toEqual(expect.arrayContaining(['10 cm (4 inch)', '15 cm (6 inch)']));
    expect(sizesFor('GLOVE-005')).toEqual(['M', 'L', 'XL', 'XXL']);
    expect(sizesFor('nope')).toEqual([]);
  });
  it('an item without sizes is added once', () => {
    const a = addLine([], plain);
    expect(addLine(a, plain)).toBe(a);
    expect(a[0]).toEqual({ id: plain.id, name: plain.name, quantity: 1, unitPrice: 3500 });
  });
  it('gloves can be on the list in two sizes; a line waiting for its size is not doubled', () => {
    let l = addLine([], gloves);
    expect(l[0].size).toBe('');
    expect(addLine(l, gloves)).toBe(l);
    l = setLineSize(l, 0, 'Size 7.5');
    l = addLine(l, gloves);
    l = setLineSize(l, 1, 'Size 8.0');
    expect(l.map(lineLabel)).toEqual(['Sterile Surgical Gloves (Pair) — Size 7.5', 'Sterile Surgical Gloves (Pair) — Size 8.0']);
  });
  it('choosing a size already on the list merges the quantities', () => {
    let l: ConsumableLine[] = [{ id: gloves.id, name: gloves.name, quantity: 4, unitPrice: 800, size: 'Size 7.5' }, { id: gloves.id, name: gloves.name, quantity: 2, unitPrice: 800, size: '' }];
    l = setLineSize(l, 1, 'Size 7.5');
    expect(l).toHaveLength(1);
    expect(l[0].quantity).toBe(6);
  });
  it('lists the lines still needing a size; a typed size counts', () => {
    const l: ConsumableLine[] = [
      { id: crepe.id, name: crepe.name, quantity: 2, unitPrice: 1500, size: ' ' },
      { id: gloves.id, name: gloves.name, quantity: 1, unitPrice: 800, size: '6.5 (brown)' },
      { id: plain.id, name: plain.name, quantity: 1, unitPrice: 3500 },
    ];
    expect(linesMissingSize(l).map(x => x.id)).toEqual(['BAND-001']);
    expect(linesTotal(l)).toBe(7300);
  });
});

describe('the PDF', () => {
  const lines: ConsumableLine[] = [
    { id: gloves.id, name: gloves.name, quantity: 4, unitPrice: 800, size: 'Size 7.5' },
    { id: plain.id, name: plain.name, quantity: 1, unitPrice: 3500 },
  ];
  it('without cost: no prices anywhere, a column to tick', () => {
    const t = pdfRows(lines, false);
    expect(t.head).toEqual(['#', 'Item', 'Size', 'Qty', 'Prepared']);
    expect(t.body[0]).toEqual(['1', 'Sterile Surgical Gloves (Pair)', 'Size 7.5', '4', '']);
    expect(t.body[1][2]).toBe('—');
    expect(t.foot).toBeUndefined();
    expect(JSON.stringify(t)).not.toMatch(/N\d|800|3,500/);
  });
  it('with cost: unit price, line totals and the grand total', () => {
    const t = pdfRows(lines, true);
    expect(t.head).toEqual(['#', 'Item', 'Size', 'Qty', 'Unit price', 'Total']);
    expect(t.body[0].slice(4)).toEqual(['N800', 'N3,200']);
    expect(t.foot).toEqual(['', 'Total', '', '5', '', 'N6,700']);
  });
  it('builds a document either way, and names the file by kind', () => {
    for (const includeCost of [true, false]) {
      const doc = buildConsumablesPdf({ hospital: { name: 'Test Hospital' }, patient: { name: 'Ada Obi', hospitalNumber: 'H/1' }, procedure: 'Abdominoplasty', operationDate: '2026-12-08', lines, includeCost, now: new Date('2026-12-06T10:00:00Z') });
      expect(doc.getNumberOfPages()).toBe(1);
    }
    expect(consumablesPdfFileName('H/1', false, new Date('2026-12-06T10:00:00Z'))).toBe('Consumables_List_H1_20261206.pdf');
    expect(consumablesPdfFileName(undefined, true, new Date('2026-12-06T10:00:00Z'))).toBe('Consumables_BOM_patient_20261206.pdf');
  });
});
