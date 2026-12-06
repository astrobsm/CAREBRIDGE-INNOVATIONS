/**
 * The pharmacy's category quick-pick (domains/pharmacy/categoryQuickPick.ts):
 * category → drugs, the autofill of a picked drug from the shared dosing
 * engine, a child's weight-based dose with its cap, no adult dose for a child
 * when the formulary has no children's dose, and what is said when the age or
 * weight is missing.
 */
import { describe, expect, it } from 'vitest';
import {
  NOT_IN_DOSING_LIST, NO_CHILD_DOSE, bnfCategoryOptions, chipDoseText, drugsInBnfCategory, groupBySubcategory,
  lineDoseBasis, pdfWeightText, quickPickFill, type QuickPickDrug,
} from '../categoryQuickPick';
import type { PatientFacts } from '../../../data/dosing';

const NOW = new Date('2026-12-06T09:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const child = (years: number, kg?: number): PatientFacts => ({ ageYears: years, ageDays: Math.round(years * 365.25), ...(kg ? { weightKg: kg, weightAt: daysAgo(2) } : {}) });
const adult = (years = 40, kg?: number): PatientFacts => ({ ageYears: years, ageDays: Math.round(years * 365.25), ...(kg ? { weightKg: kg, weightAt: daysAgo(5) } : {}) });

const find = (name: string): QuickPickDrug => {
  for (const c of bnfCategoryOptions()) {
    const d = drugsInBnfCategory(c.value).find(m => m.name === name);
    if (d) return d;
  }
  throw new Error(`${name} not in the formulary`);
};

describe('category → drugs', () => {
  it('lists the categories the "Filter by Category" select shows', () => {
    const opts = bnfCategoryOptions();
    expect(opts[0]).toEqual({ value: 'gastrointestinal', label: 'Gastro-intestinal System' });
    expect(opts.map(o => o.value)).toContain('infections');
  });

  it('gives the drugs of the chosen category only, once each, with their subcategory', () => {
    const gi = drugsInBnfCategory('gastrointestinal');
    expect(gi.length).toBeGreaterThan(20);
    expect(gi.every(d => d.categoryId === 'gastrointestinal' && d.categoryName === 'Gastro-intestinal System')).toBe(true);
    expect(gi.map(d => d.name)).toContain('Omeprazole');
    expect(gi.map(d => d.name)).not.toContain('Amoxicillin');
    expect(new Set(gi.map(d => d.name.toLowerCase())).size).toBe(gi.length);
    expect(gi.find(d => d.name === 'Omeprazole')?.subcategoryName).toBe('Antacids & Antisecretory Drugs');
  });

  it('narrows by a search within the category (name, generic name or subcategory)', () => {
    expect(drugsInBnfCategory('gastrointestinal', 'prazole').map(d => d.name)).toEqual(expect.arrayContaining(['Omeprazole', 'Pantoprazole', 'Esomeprazole']));
    expect(drugsInBnfCategory('gastrointestinal', 'amoxicillin')).toEqual([]);
    expect(drugsInBnfCategory('gastrointestinal', 'antacids & antisecretory').length).toBeGreaterThan(5);
  });

  it('an unknown or empty category gives no drugs', () => {
    expect(drugsInBnfCategory('')).toEqual([]);
    expect(drugsInBnfCategory('nope')).toEqual([]);
  });

  it('groups the drugs under their subcategory, in order', () => {
    const groups = groupBySubcategory(drugsInBnfCategory('gastrointestinal'));
    expect(groups[0].name).toBe('Antacids & Antisecretory Drugs');
    expect(groups[0].drugs[0].name).toBe('Omeprazole');
  });
});

describe('the autofill of a picked drug', () => {
  it('adult: the formulary adult dose, how often, route, course and quantity', () => {
    const f = quickPickFill(find('Amoxicillin'), adult(40, 70), { now: NOW });
    expect(f).toMatchObject({ name: 'Amoxicillin', route: 'oral', dosage: '500 mg', frequency: '8 hourly', duration: '5 days', quantity: 15, status: 'ok', assumption: null });
    expect(f.instructions).toMatch(/with or without food/);
    expect(chipDoseText(f)).toBe('500 mg 8 hourly');
  });

  it('a drug whose formulary route is not in the dosing data starts on the dosing data\'s route', () => {
    const f = quickPickFill(find('Omeprazole'), adult(40, 70), { now: NOW });
    expect(f.route).toBe('oral');
    expect(f.dosage).toBe('20 mg');
  });

  it('older person: the elderly note from the formulary', () => {
    const f = quickPickFill(find('Ibuprofen'), adult(80, 60), { now: NOW });
    expect(f.notes.some(n => /^Older person:/.test(n))).toBe(true);
  });

  it('renal: the kidney note when the eGFR is low, and the adjustment when no eGFR is on record', () => {
    expect(quickPickFill(find('Amoxicillin'), { ...adult(50, 70), egfr: 20 }, { now: NOW }).notes.some(n => /^Kidneys \(eGFR 20\)/.test(n))).toBe(true);
    expect(quickPickFill(find('Amoxicillin'), adult(50, 70), { now: NOW }).notes.some(n => /^Kidneys \(no eGFR on record\)/.test(n))).toBe(true);
  });
});

describe('a child\'s weight-based dose', () => {
  it('mg/kg × the recorded weight, with the basis and the weight kept', () => {
    const f = quickPickFill(find('Amoxicillin'), child(5, 18), { now: NOW });
    expect(f.dosage).toBe('275 mg'); // 15 mg/kg × 18 kg = 270 mg → nearest 25 mg
    expect(f.basis).toMatch(/15 mg\/kg = 270 mg/);
    expect(f.basis).toMatch(/18 kg/);
    expect(f.weightKg).toBe(18);
    expect(f.assumption).toBeNull();
  });

  it('is capped at the maximum dose', () => {
    const f = quickPickFill(find('Amoxicillin'), child(14, 90), { now: NOW });
    expect(f.dosage).toBe('1 g');
    expect(f.basis).toMatch(/capped at 1 g/);
  });
});

describe('no children\'s dose in the formulary', () => {
  it('a child gets a blank dose with "enter it yourself", never the adult dose', () => {
    const adultDose = quickPickFill(find('Ranitidine'), adult(40, 70), { now: NOW });
    expect(adultDose.dosage).not.toBe('');
    const f = quickPickFill(find('Ranitidine'), child(6, 20), { now: NOW });
    expect(f.status).toBe('no_child_dose');
    expect(f.dosage).toBe('');
    expect(f.frequency).toBe('');
    expect(f.basis.startsWith(NO_CHILD_DOSE)).toBe(true);
    expect(chipDoseText(f)).toBe('no child dose');
  });

  it('a drug not in the dosing data: blank for a child (no child dose) and for an adult (choose the strength)', () => {
    const d = find('Bismuth Subsalicylate');
    const k = quickPickFill(d, child(6, 20), { now: NOW });
    expect(k).toMatchObject({ dosage: '', status: 'no_child_dose', basis: NO_CHILD_DOSE });
    const a = quickPickFill(d, adult(40, 70), { now: NOW });
    expect(a).toMatchObject({ dosage: '', status: 'not_in_dosing_list', basis: NOT_IN_DOSING_LIST, name: 'Bismuth Subsalicylate' });
  });
});

describe('missing age or weight', () => {
  it('no weight, adult: the adult dose, and says the weight was not recorded', () => {
    const f = quickPickFill(find('Amoxicillin'), adult(40), { now: NOW });
    expect(f.dosage).toBe('500 mg');
    expect(f.assumption).toBe('Weight not recorded — adult dose shown, check.');
  });

  it('no age and no weight: the adult dose, said to be assumed', () => {
    const f = quickPickFill(find('Amoxicillin'), {}, { now: NOW });
    expect(f.dosage).toBe('500 mg');
    expect(f.assumption).toBe('Age and weight not recorded — adult dose shown, check.');
    expect(f.basis).toMatch(/age not recorded/);
  });

  it('no age, weight known', () => {
    expect(quickPickFill(find('Amoxicillin'), { weightKg: 70 }, { now: NOW }).assumption).toBe('Age not recorded — adult dose shown, check.');
  });

  it('a child with no weight: no mg/kg dose, asks for a weight', () => {
    const f = quickPickFill(find('Amoxicillin'), child(5), { now: NOW });
    expect(f.dosage).toBe('');
    expect(f.status).toBe('needs_weight');
    expect(f.assumption).toBe('Weight not recorded — record a weight for the child\'s dose.');
    expect(chipDoseText(f)).toBe('needs weight');
  });

  it('a child with no weight but an age band: the age-band dose, said to be by age', () => {
    const f = quickPickFill(find('Paracetamol'), child(5), { now: NOW });
    expect(f.dosage).toBe('240 mg');
    expect(f.assumption).toMatch(/^Weight not recorded — dose by age band/);
  });
});

describe('the basis kept on the line and the PDF weight', () => {
  it('kept only while the dose is the suggested one', () => {
    const fill = { dosage: '275 mg', basis: 'Suggested for 5 y, 18 kg: 15 mg/kg = 270 mg' };
    expect(lineDoseBasis(fill, '275 mg')).toBe(fill.basis);
    expect(lineDoseBasis(fill, '300 mg')).toBeUndefined();
    expect(lineDoseBasis({ dosage: '', basis: NO_CHILD_DOSE }, '250 mg')).toBeUndefined();
    expect(lineDoseBasis(null, '250 mg')).toBeUndefined();
  });

  it('the weight the doses used, else the latest recorded, else not recorded', () => {
    expect(pdfWeightText([{}, { dosingWeightKg: 18 }], { weightKg: 20 })).toBe('Weight used for dosing: 18 kg');
    expect(pdfWeightText([{}], { weightKg: 64, weightAt: '2026-12-03T10:00:00Z' })).toBe('Weight: 64 kg (recorded 3 Dec 2026)');
    expect(pdfWeightText([], {})).toBe('Weight: not recorded');
  });
});
