import { describe, it, expect } from 'vitest';
import { patientLines } from '../lines';
import { quantityOf, shoppingItems, shoppingText } from '../shoppingList';
import { NOW, daysAgo, med, rx } from './fixtures';

describe('medicines to buy', () => {
  const prescriptions = [
    rx('r1', daysAgo(1), [
      med({ id: 'a', name: 'Rifampicin', dosage: '300 mg', route: 'oral', frequency: '12 hourly', duration: '10 days', quantity: 20 }),
      med({ id: 'b', name: 'Paracetamol', dosage: '1 g', route: 'oral', frequency: '6 hourly', duration: '5 days', quantity: 0 }),
      med({ id: 'c', name: 'Ceftriaxone', dosage: '1 g', route: 'intravenous', frequency: '24 hourly', duration: '5 days', quantity: 5, isDispensed: true }),
      med({ id: 'd', name: 'Tramadol', dosage: '50 mg', route: 'oral', frequency: '8 hourly', duration: '5 days', quantity: 15, heldAt: daysAgo(0).toISOString() }),
      med({ id: 'e', name: 'Ibuprofen', dosage: '400 mg', route: 'oral', frequency: '8 hourly', duration: '5 days', quantity: 15, withdrawnAt: daysAgo(0).toISOString(), withdrawnReason: 'Dose changed' }),
      med({ id: 'f', name: 'Apixaban', dosage: '2.5 mg', route: 'oral', frequency: '12 hourly', duration: '', quantity: 0 }),
    ]),
  ];

  it('one line per current medicine with dose, directions and quantity; held and withdrawn left out', () => {
    const items = shoppingItems(patientLines(prescriptions, NOW).active);
    // Alphabetical, like the Current medications list.
    expect(items.map(i => i.name)).toEqual(['Apixaban 2.5 mg', 'Ceftriaxone 1 g', 'Paracetamol 1 g', 'Rifampicin 300 mg']);
    const text = shoppingText(items);
    expect(text[0]).toBe('1. Apixaban 2.5 mg — oral, 12 hourly — Qty: as directed');
    expect(text[1]).toBe('2. Ceftriaxone 1 g — IV, 24 hourly, for 5 days — Qty: 5 (already dispensed)');
    // No quantity written: worked out from frequency and duration (4 a day for 5 days).
    expect(text[2]).toBe('3. Paracetamol 1 g — oral, 6 hourly, for 5 days — Qty: 20');
    expect(text[3]).toBe('4. Rifampicin 300 mg — oral, 12 hourly, for 10 days — Qty: 20');
  });

  it('quantity falls back sensibly', () => {
    expect(quantityOf({ quantity: 12, frequency: 'bd', duration: '30 days' })).toBe('12');
    expect(quantityOf({ quantity: 0, frequency: '8 hourly', duration: '7 days' })).toBe('21');
    expect(quantityOf({ quantity: 0, frequency: '', duration: '' })).toBe('as directed');
  });
});
