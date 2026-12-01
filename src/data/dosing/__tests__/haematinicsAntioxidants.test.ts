/**
 * The Haematinics and Antioxidants categories: Tothema and the iron, folate,
 * B12 and erythropoietin products under Haematinics; vitamins C and E, zinc,
 * selenium, NAC, alpha-lipoic acid and CoQ10 under Antioxidants.
 */
import { describe, it, expect } from 'vitest';
import { drugRecord, recordsInCategory, suggestDose } from '..';
import { categoryLabel, categoryOfDrug, drugsInCategory } from '../../prescribingCatalogue';

const NOW = new Date(2026, 11, 1, 10, 0);

describe('Haematinics', () => {
  it('lists Tothema with the iron products, folic acid, B12 and erythropoietin', () => {
    const names = recordsInCategory('haematinics').map(r => r.name);
    expect(names).toEqual(expect.arrayContaining([
      'Tothema', 'Ferrous Sulphate', 'Ferrous Fumarate', 'Ferrous Gluconate', 'Iron and Folic Acid', 'Iron Polymaltose', 'Haematinic Combination',
      'Iron Sucrose', 'Iron Dextran', 'Ferric Carboxymaltose', 'Folic Acid', 'Vitamin B12', 'Erythropoietin (Epoetin Alfa)',
    ]));
    expect(categoryLabel('haematinics')).toMatch(/Haematinics/);
    expect(drugsInCategory('haematinics').length).toBe(names.length);
  });

  it('Tothema: 1 ampoule 12 hourly for adults; 1 mL/kg/day for a child, capped', () => {
    const r = drugRecord("Tot'hema")!;
    expect(r.name).toBe('Tothema');
    expect(categoryOfDrug('Tothema')).toBe('haematinics');
    const adult = suggestDose(r, 'oral', { ageYears: 40 }, { now: NOW });
    expect(adult).toMatchObject({ status: 'ok', dose: '1 ampoule (10 mL)', frequency: '12 hourly', duration: '3 months' });
    const child = suggestDose(r, 'oral', { ageYears: 4, weightKg: 16, weightAt: NOW }, { now: NOW });
    expect(child.status).toBe('ok');
    expect(child.dose).toMatch(/^8 mL/); // 16 kg x 1 mL/kg/day / 2 doses
    const big = suggestDose(r, 'oral', { ageYears: 12, weightKg: 60, weightAt: NOW }, { now: NOW });
    expect(big.dose).toMatch(/^10 mL/); // 20 mL a day cap / 2
  });

  it('brands resolve to their records', () => {
    expect(drugRecord('Ranferon-12')?.name).toBe('Haematinic Combination');
    expect(drugRecord('Feroglobin B12')?.name).toBe('Haematinic Combination');
    expect(drugRecord('Maltofer')?.name).toBe('Iron Polymaltose');
    expect(drugRecord('Venofer')?.name).toBe('Iron Sucrose');
    expect(drugRecord('Eprex')?.name).toBe('Erythropoietin (Epoetin Alfa)');
    expect(categoryOfDrug('Ferrous Sulphate')).toBe('haematinics');
  });
});

describe('Antioxidants', () => {
  it('lists the antioxidants', () => {
    const names = recordsInCategory('antioxidants').map(r => r.name);
    expect(names).toEqual(expect.arrayContaining([
      'Vitamin C', 'Vitamin E', 'Zinc Sulphate', 'Selenium', 'Acetylcysteine', 'Alpha-Lipoic Acid', 'Coenzyme Q10', 'Antioxidant Multivitamin (A, C, E, Zinc, Selenium)',
    ]));
  });

  it('oral NAC 600 mg once daily under Antioxidants (not the IV paracetamol-overdose regimen)', () => {
    const r = drugRecord('N-Acetylcysteine')!;
    const oral = r.routes.find(x => x.route === 'oral')!;
    expect(oral.byCategory?.antioxidants).toBeTruthy();
    expect(r.routes.find(x => x.route === 'intravenous')!.byCategory?.antioxidants).toBeUndefined();
    expect(suggestDose(r, 'oral', { ageYears: 50 }, { now: NOW, category: 'antioxidants' })).toMatchObject({ status: 'ok', dose: '600 mg', frequency: 'Once daily' });
  });

  it('selenium stays under the 400 microgram upper limit', () => {
    expect(drugRecord('Selenium')!.routes[0].adult.maxDaily).toBe('400 micrograms');
  });
});
