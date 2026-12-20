/**
 * Drug classes in the "Filter by Category" select (owner request 20 Dec 2026):
 * analgesics, antibiotics, anticoagulants, antiplatelets, antifungals,
 * antivirals, vitamins and minerals, antiemetics and the rest.
 */
import { describe, expect, it } from 'vitest';
import { bnfMedicationDatabase } from '../../../data/bnfMedicationDatabase';
import { DRUG_CLASSES, inDrugClass } from '../../../data/drugClasses';
import { categoryFilterGroups, categoryFilterLabel, drugsInBnfCategory, groupBySubcategory } from '../categoryQuickPick';

type Cat = { subcategories?: { id: string; medications: { name: string }[] }[] };
const DB = bnfMedicationDatabase as unknown as Record<string, Cat>;
const names = (v: string) => drugsInBnfCategory(v).map(d => d.name);

describe('drug classes', () => {
  it('the select shows drug classes first, then the body systems', () => {
    const [classes, systems] = categoryFilterGroups();
    expect(classes.label).toBe('By drug class');
    expect(systems.label).toBe('By body system');
    const labels = classes.options.map(o => o.label);
    for (const l of ['Analgesics (pain relief)', 'Antibiotics', 'Anticoagulants', 'Antiplatelets', 'Antifungals', 'Antiemetics', 'Vitamins & minerals']) expect(labels).toContain(l);
    expect(labels.some(l => l.startsWith('Antivirals'))).toBe(true);
    expect(systems.options.map(o => o.value)).toContain('infections');
    expect(categoryFilterLabel('class:antibiotics')).toBe('Antibiotics');
    expect(categoryFilterLabel('infections')).toBe('Infections');
  });

  it('every class points at real subcategories and lists drugs', () => {
    for (const c of DRUG_CLASSES) {
      for (const s of c.from) expect(DB[s.cat]?.subcategories?.some(x => x.id === s.sub), `${c.id}: ${s.cat}/${s.sub}`).toBe(true);
      expect(names('class:' + c.id).length, c.id).toBeGreaterThan(0);
    }
  });

  it('every drug in the formulary is in at least one class (nothing is lost)', () => {
    const missing: string[] = [];
    for (const [cat, c] of Object.entries(DB)) for (const s of c.subcategories ?? []) for (const m of s.medications) {
      if (!DRUG_CLASSES.some(k => inDrugClass(k, cat, s.id, m.name))) missing.push(`${cat}/${s.id}/${m.name}`);
    }
    expect(missing).toEqual([]);
  });

  it('a named drug that is not in its subcategory is a typo', () => {
    for (const c of DRUG_CLASSES) for (const s of c.from) for (const n of [...(s.only ?? []), ...(s.except ?? [])]) {
      const sub = DB[s.cat]?.subcategories?.find(x => x.id === s.sub);
      expect(sub?.medications.some(m => m.name === n), `${c.id}: ${n} in ${s.sub}`).toBe(true);
    }
  });

  it('anticoagulants hold no antiplatelets or reversal agents; antiplatelets hold no anticoagulants', () => {
    const ac = names('class:anticoagulants');
    expect(ac).toEqual(expect.arrayContaining(['Enoxaparin', 'Warfarin', 'Rivaroxaban', 'Heparin (Unfractionated)']));
    for (const n of ['Aspirin', 'Clopidogrel', 'Ticagrelor', 'Protamine Sulphate', 'Protamine Sulfate', 'Vitamin K1', 'Idarucizumab']) expect(ac).not.toContain(n);
    const ap = names('class:antiplatelets');
    expect(ap).toEqual(expect.arrayContaining(['Aspirin', 'Clopidogrel', 'Ticagrelor']));
    for (const n of ['Warfarin', 'Enoxaparin']) expect(ap).not.toContain(n);
    expect(names('class:antidotes')).toEqual(expect.arrayContaining(['Protamine Sulfate', 'Idarucizumab']));
  });

  it('antibiotics cross chapters; the UTI list gives its antibiotics only', () => {
    const ab = names('class:antibiotics');
    expect(ab).toEqual(expect.arrayContaining(['Amoxicillin', 'Ceftriaxone', 'Nitrofurantoin (UTI)']));
    for (const n of ['Cranberry Extract', 'Potassium Citrate', 'Fluconazole', 'Aciclovir']) expect(ab).not.toContain(n);
    expect(names('class:antifungals')).toContain('Fluconazole');
    expect(names('class:antivirals')).toContain('Aciclovir');
    expect(names('class:antiemetics')).toContain('Ondansetron');
    expect(names('class:vitamins')).toContain('Vitamin C');
  });

  it('analgesics: paracetamol, opioids and NSAIDs, once each, each keeping its own chapter', () => {
    const an = drugsInBnfCategory('class:analgesics');
    expect(an.map(d => d.name)).toEqual(expect.arrayContaining(['Paracetamol', 'Morphine', 'Tramadol', 'Diclofenac']));
    expect(new Set(an.map(d => d.name.toLowerCase())).size).toBe(an.length);
    expect(an.find(d => d.name === 'Paracetamol')?.categoryId).toBe('cns');
    expect(drugsInBnfCategory('class:analgesics', 'tramadol').map(d => d.name)).toEqual(['Tramadol']);
  });

  it('groups keep same-id subcategories of two chapters apart', () => {
    const groups = groupBySubcategory(drugsInBnfCategory('class:cough_cold').concat(drugsInBnfCategory('class:ent')));
    expect(groups.filter(g => g.id === 'nasal_preparations').length).toBe(2);
  });
});
