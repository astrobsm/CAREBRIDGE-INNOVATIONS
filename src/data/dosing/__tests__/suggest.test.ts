/**
 * The dose suggestion (data/dosing/suggest.ts): adult, child, newborn;
 * weight-based doses rounded to practical amounts and capped; age bands;
 * category-specific use (rifampicin as an antibiotic add-on); kidney and
 * older-person notes; the over-the-maximum warning.
 */
import { describe, expect, it } from 'vitest';
import { dailyDoseWarning, drugRecord, suggestDose, weightDose, type PatientFacts } from '..';
import { calculateQuantity, categoryOfDrug, drugsInCategory, getFrequencyMultiplier, medicationCategories } from '../../prescribingCatalogue';

const NOW = new Date('2026-11-30T09:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const child = (years: number, kg?: number, weighedDaysAgo = 2): PatientFacts => ({ ageYears: years, ageDays: Math.round(years * 365.25), ...(kg ? { weightKg: kg, weightAt: daysAgo(weighedDaysAgo) } : {}) });
const adult = (years = 40, kg = 70): PatientFacts => ({ ageYears: years, weightKg: kg, weightAt: daysAgo(10) });
const rec = (n: string) => { const r = drugRecord(n); if (!r) throw new Error(`${n} missing`); return r; };
const s = (n: string, route: string, p: PatientFacts, category?: string) => suggestDose(rec(n), route, p, { now: NOW, category });

describe('paracetamol', () => {
  it('child with a recent weight: 15 mg/kg rounded to the nearest 25 mg, with the daily maximum shown', () => {
    const x = s('Paracetamol', 'oral', child(7, 22));
    expect(x.status).toBe('ok');
    expect(x.dose).toBe('325 mg');
    expect(x.frequency).toBe('6 hourly');
    expect(x.basis).toBe('Suggested for 7 y, 22 kg: 15 mg/kg = 330 mg → 325 mg (nearest practical); max 75 mg/kg/day (4 g a day, 1 g a dose)');
  });
  it('a heavy child is capped at 1 g a dose', () => {
    const x = s('Paracetamol', 'oral', child(12, 80));
    expect(x.dose).toBe('1 g');
    expect(x.basis).toMatch(/15 mg\/kg = 1\.2 g, capped at 1 g/);
  });
  it('child without a weight: the BNFc age band, and a prompt to weigh for a mg/kg dose', () => {
    const x = s('Paracetamol', 'oral', child(7));
    expect(x.status).toBe('ok');
    expect(x.dose).toBe('250 mg');
    expect(x.basis).toMatch(/by age band.*record a weight/);
  });
  it('an old weight is not used for a child', () => {
    const x = s('Paracetamol', 'oral', child(7, 22, 200));
    expect(x.dose).toBe('250 mg');
  });
  it('adult: the adult dose and its maximum', () => {
    const x = s('Paracetamol', 'oral', adult());
    expect(x).toMatchObject({ status: 'ok', dose: '1 g', frequency: '6 hourly', maxDailyText: 'Max 4 g a day' });
    expect(x.basis).toMatch(/^Adult dose/);
    expect(x.instructions).toMatch(/4 hours between doses/);
  });
  it('IV in an adult under 50 kg is 15 mg/kg', () => {
    expect(s('Paracetamol', 'intravenous', adult(30, 40)).dose).toBe('600 mg');
    expect(s('Paracetamol', 'intravenous', adult(30, 70)).dose).toBe('1 g');
  });
  it('newborns are never auto-dosed', () => {
    const x = s('Paracetamol', 'oral', { ageDays: 10, weightKg: 3.2, weightAt: daysAgo(1) });
    expect(x.status).toBe('neonate');
    expect(x.dose).toBeUndefined();
    expect(x.basis).toMatch(/neonatal formulary/);
  });
  it('age not recorded: the adult dose, flagged', () => {
    expect(s('Paracetamol', 'oral', {}).basis).toMatch(/age not recorded/);
  });
});

describe('antibiotics', () => {
  it('amoxicillin needs a weight for a child (no age-band guess)', () => {
    const x = s('Amoxicillin', 'oral', child(4));
    expect(x.status).toBe('needs_weight');
    expect(x.dose).toBeUndefined();
    expect(x.basis).toMatch(/Record a weight for a child's dose/);
    expect(s('Amoxicillin', 'oral', child(4, 16)).dose).toBe('250 mg');
    expect(s('Amoxicillin', 'oral', adult()).dose).toBe('500 mg');
  });
  it('flucloxacillin: 12.5 mg/kg for a child; empty-stomach instructions', () => {
    const x = s('Flucloxacillin', 'oral', child(2, 12));
    expect(x.dose).toBe('150 mg');
    expect(x.frequency).toBe('6 hourly');
    expect(x.instructions).toMatch(/empty stomach, 1 hour before or 2 hours after food/);
  });
  it('ceftriaxone: 50 mg/kg once daily in a child (max 4 g); 50 kg and over takes the adult dose', () => {
    const x = s('Ceftriaxone', 'intravenous', child(5, 18));
    expect(x).toMatchObject({ dose: '900 mg', frequency: 'Once daily' });
    expect(x.basis).toMatch(/max 80 mg\/kg\/day/);
    expect(s('Ceftriaxone', 'intravenous', child(14, 55)).dose).toBe('1 g');
  });
  it('gentamicin: 7 mg/kg once daily by weight, for adults and children', () => {
    expect(s('Gentamicin', 'intravenous', adult(40, 70))).toMatchObject({ dose: '500 mg', frequency: 'Once daily' });
    expect(s('Gentamicin', 'intravenous', adult(40, 120)).dose).toBe('560 mg');
    expect(s('Gentamicin', 'intravenous', child(6, 20)).dose).toBe('140 mg');
    expect(s('Gentamicin', 'intravenous', { ageYears: 40 }).basis).toMatch(/record a weight/);
  });
  it('rifampicin: the anti-TB dose by weight band; as an antibiotic, the add-on dose and "never alone"', () => {
    expect(s('Rifampicin', 'oral', adult(40, 45), 'antituberculosis').dose).toBe('450 mg');
    expect(s('Rifampicin', 'oral', adult(40, 60), 'antituberculosis').dose).toBe('600 mg');
    const x = s('Rifampicin', 'oral', adult(40, 60), 'antibiotics');
    expect(x).toMatchObject({ dose: '450 mg', frequency: '12 hourly' });
    expect(x.instructions).toMatch(/^Never alone/);
    expect(x.instructions).toMatch(/orange-red/);
    expect(x.instructions).toMatch(/contraceptives/);
  });
  it('metronidazole: anaerobic dose as an antibiotic, amoebic dose as an antiparasitic; no alcohol', () => {
    expect(s('Metronidazole', 'oral', adult()).dose).toBe('400 mg');
    expect(s('Metronidazole', 'oral', adult(), 'antiparasitics').dose).toBe('800 mg');
    expect(s('Metronidazole', 'oral', adult()).instructions).toMatch(/48 hours/);
  });
  it('doxycycline is not for children under 12', () => {
    expect(s('Doxycycline', 'oral', child(8, 25)).status).toBe('avoid');
  });
});

describe('ages, kidneys and older people', () => {
  it('ibuprofen: avoid under 3 months; kidney note when eGFR is low; older-person note', () => {
    const baby = s('Ibuprofen', 'oral', { ageDays: 60, weightKg: 5, weightAt: daysAgo(1) });
    expect(baby.status).toBe('avoid');
    expect(baby.basis).toMatch(/under 3 months/);
    expect(s('Ibuprofen', 'oral', { ...adult(), egfr: 25 }).notes.join(' ')).toMatch(/Kidneys \(eGFR 25\): Avoid if eGFR is under 30/);
    expect(s('Ibuprofen', 'oral', adult(78)).notes.join(' ')).toMatch(/Older person/);
    expect(s('Ibuprofen', 'oral', adult()).notes).toEqual([]);
  });
  it('a route with no children\'s dose says so', () => {
    expect(s('Pethidine', 'intramuscular', child(6, 20)).status).toBe('no_child_dose');
  });
});

describe('weight dose arithmetic', () => {
  it('per day divided by the doses a day, never rounded above a cap', () => {
    const w = weightDose({ unit: 'mg', perKgPerDay: 30, maxPerDose: 100, round: 25 }, 11, '8 hourly');
    expect(w.amount).toBe(100);
    expect(w.explain).toMatch(/30 mg\/kg\/day ÷ 3 = 110 mg, capped at 100 mg/);
    expect(weightDose({ unit: 'mg', perKg: 15, maxPerDose: 340, round: 25 }, 23, '6 hourly').amount).toBe(325);
  });
});

describe('over the maximum a day', () => {
  it('warns (does not block) when dose × doses a day is above the maximum', () => {
    const p = rec('Paracetamol');
    expect(dailyDoseWarning('1 g', '4 hourly', p, 'oral', adult())).toMatch(/1 g × 6 a day = 6 g: above the maximum of 4 g a day/);
    expect(dailyDoseWarning('1 g', '6 hourly', p, 'oral', adult())).toBeNull();
    expect(dailyDoseWarning('500 mg', '6 hourly', p, 'oral', child(7, 22))).toMatch(/75 mg\/kg\/day/);
    expect(dailyDoseWarning('1 g', 'PRN', p, 'oral', adult())).toBeNull();
    expect(dailyDoseWarning('3 g', '12 hourly', rec('Ceftriaxone'), 'intravenous', adult())).toMatch(/above the maximum of 4 g a day/);
  });
});

describe('the catalogue built from the dosing data', () => {
  it('every drug in every category has dosing for every route it lists', () => {
    for (const c of medicationCategories) for (const d of drugsInCategory(c.value)) {
      const r = drugRecord(d.name);
      expect(r, d.name).toBeTruthy();
      for (const route of d.routes) expect(r!.routes.some(x => x.route === route), `${d.name} ${route}`).toBe(true);
    }
  });
  it('rifampicin is under Antibiotics and Anti-TB; one record behind both', () => {
    expect(drugsInCategory('antibiotics').some(d => d.name === 'Rifampicin')).toBe(true);
    expect(drugsInCategory('antituberculosis').some(d => d.name === 'Rifampicin')).toBe(true);
    expect(categoryOfDrug('Rifampicin')).toBe('antituberculosis');
  });
  it('BNF typeahead picks resolve to a record by name, generic name or alias', () => {
    expect(drugRecord('Amoxicillin 500mg Capsules')?.name).toBe('Amoxicillin');
    expect(drugRecord('Augmentin')?.name).toBe('Amoxicillin-Clavulanate');
    expect(drugRecord('Some Brand', 'Rifampicin')?.name).toBe('Rifampicin');
    expect(drugRecord('Ceftriaxone Injection')?.name).toBe('Ceftriaxone');
    expect(drugRecord('Unknownium')).toBeUndefined();
  });
  it('doses a day read like the medication chart ("24 hourly" is once a day)', () => {
    expect(getFrequencyMultiplier('24 hourly')).toBe(1);
    expect(getFrequencyMultiplier('qid')).toBe(4);
    expect(getFrequencyMultiplier('8 hourly')).toBe(3);
    expect(calculateQuantity('Once daily', '1 week')).toBe(7);
  });
});
