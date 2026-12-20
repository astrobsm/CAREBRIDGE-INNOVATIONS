/**
 * The owner's rulings of 20 Dec 2026 on the three local products added in #194.
 * The prescribing list (bnfMedicationDatabase.ts) and the dose calculator must agree.
 */
import { describe, it, expect } from 'vitest';
import { drugRecord, suggestDose } from '..';
import { searchMedications } from '../../bnfMedicationDatabase';

const NOW = new Date(2026, 11, 20, 10, 0);
const listed = (name: string) => searchMedications(name).find(m => m.name === name);

describe('Ampiclox', () => {
  const r = drugRecord('Ampiclox')!;
  it('has no suggested children\'s dose on any route', () => {
    for (const route of r.routes) expect(route.child, route.route).toBeUndefined();
  });
  it('keeps the 1 g injection, max 4 g a day', () => {
    for (const name of ['intravenous', 'intramuscular']) {
      const route = r.routes.find(x => x.route === name)!;
      expect(route.options).toContain('1 g');
      expect(route.adult.maxDaily).toBe('4 g');
      expect(route.adult.note).toMatch(/1 g 6 hourly/);
    }
    expect(listed('Ampicillin/Cloxacillin')!.doses).toContain('1g injection');
    expect(suggestDose(r, 'oral', { ageYears: 40 }, { now: NOW })).toMatchObject({ status: 'ok', dose: '500 mg' });
  });
});

describe('Tothema', () => {
  it('is named Tothema on the prescribing list and offers no 8 hourly', () => {
    const m = listed('Tothema (Iron/Manganese/Copper)')!;
    expect(m.frequency).toEqual(['Once daily', '12 hourly']);
    expect(drugRecord('Tothema')!.routes[0].frequencies).toEqual(['12 hourly', 'Once daily']);
  });
  it('caps a child at 20 mL a day', () => {
    expect(drugRecord('Tothema')!.routes[0].child?.weight).toMatchObject({ perKgPerDay: 1, maxPerDay: 20 });
  });
});

describe('Gentian violet', () => {
  it('is 0.5% paint on intact skin only, in both lists', () => {
    const m = listed('Gentian Violet')!;
    expect(m.doses).toEqual(['0.5% paint']);
    expect(m.specialInstructions).toMatch(/^Intact skin only; not on open wounds, the mouth or mucous membranes/);
    const r = drugRecord('Gentian Violet')!;
    expect(r.routes[0].options).toEqual(['0.5% paint']);
    expect(r.instructions).toMatch(/intact skin only; not on open wounds, the mouth or mucous membranes/);
  });
});
