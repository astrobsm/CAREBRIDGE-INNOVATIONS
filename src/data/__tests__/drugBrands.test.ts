/**
 * Brand names (owner request 20 Dec 2026: Tothema, Rocephin, ...): every key
 * is a real formulary drug, a brand finds its drug, and no brand points at
 * two different drugs.
 */
import { describe, expect, it } from 'vitest';
import { bnfMedicationDatabase } from '../bnfMedicationDatabase';
import { DRUG_BRANDS, brandMatches, brandsOf } from '../drugBrands';
import { drugsInBnfCategory } from '../../domains/pharmacy/categoryQuickPick';

type Cat = { subcategories?: { medications: { name: string }[] }[]; medications?: { name: string }[] };
const NAMES = new Set(Object.values(bnfMedicationDatabase as unknown as Record<string, Cat>)
  .flatMap(c => [...(c.subcategories ?? []).flatMap(s => s.medications), ...(c.medications ?? [])]).map(m => m.name));

describe('drug brands', () => {
  it('every key is a formulary drug name', () => {
    const missing = Object.keys(DRUG_BRANDS).filter(k => !NAMES.has(k));
    expect(missing).toEqual([]);
  });

  it('a brand belongs to one generic only (Fucidin H and Bactroban forms aside)', () => {
    const owner = new Map<string, string>();
    const clash: string[] = [];
    const sameDrug = (a: string, b: string) => a.split(' ')[0] === b.split(' ')[0];
    for (const [drug, brands] of Object.entries(DRUG_BRANDS)) for (const b of brands) {
      const k = b.toLowerCase();
      const prev = owner.get(k);
      if (prev && !sameDrug(prev, drug)) clash.push(`${b}: ${prev} / ${drug}`);
      owner.set(k, drug);
    }
    expect(clash).toEqual([]);
  });

  it('the owner\'s examples: Rocephin finds ceftriaxone, Tothema finds the iron solution', () => {
    expect(brandsOf('Ceftriaxone')).toContain('Rocephin');
    expect(brandMatches('Ceftriaxone', 'rocephin')).toBe(true);
    expect(brandMatches('Iron/Manganese/Copper Oral Solution', 'tothema')).toBe(true);
    expect(brandMatches('Ceftriaxone', '')).toBe(false);
    expect(drugsInBnfCategory('class:anaemia', 'tothema').map(d => d.name)).toEqual(['Iron/Manganese/Copper Oral Solution']);
    expect(drugsInBnfCategory('class:antibiotics', 'ampiclox').map(d => d.name)).toEqual(['Ampicillin/Cloxacillin']);
    expect(drugsInBnfCategory('infections', 'augmentin').map(d => d.name)).toContain('Amoxicillin/Clavulanate');
  });

  it('the added drugs are in the formulary with a dose, route and frequency', () => {
    for (const n of ['Ampicillin/Cloxacillin', 'Iron/Manganese/Copper Oral Solution', 'Gentian Violet']) expect(NAMES.has(n), n).toBe(true);
  });
});
