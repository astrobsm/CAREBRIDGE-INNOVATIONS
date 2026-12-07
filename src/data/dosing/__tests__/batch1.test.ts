/**
 * Dosing batch 1 (Dec 2026): the medicines added from the formulary's list of
 * drugs with no dosing (docs/dosing-review/batch-1.md). Each is picked up by
 * suggestDose for an adult; a child gets a dose only where one was entered
 * (with its cap), and a blank dose where none was — never the adult dose.
 * Patients are fictional.
 */
import { describe, expect, it } from 'vitest';
import { drugRecord, suggestDose, type PatientFacts } from '..';
import { bnfCategoryOptions, drugsInBnfCategory, quickPickFill } from '../../../domains/pharmacy/categoryQuickPick';

const NOW = new Date('2026-12-07T09:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const adult = (kg = 70, years = 40): PatientFacts => ({ ageYears: years, weightKg: kg, weightAt: daysAgo(10) });
const child = (years: number, kg?: number): PatientFacts => ({ ageYears: years, ageDays: Math.round(years * 365.25), ...(kg ? { weightKg: kg, weightAt: daysAgo(2) } : {}) });
const rec = (n: string) => { const r = drugRecord(n); if (!r) throw new Error(`${n} has no dosing record`); return r; };
const s = (n: string, route: string, p: PatientFacts) => suggestDose(rec(n), route, p, { now: NOW });

/** [record name, route, the adult dose for a fictional 40-year-old of 70 kg]. */
const ADULT: Array<[string, string, string]> = [
  ['Oxycodone', 'oral', '5 mg'],
  ['Buprenorphine', 'sublingual', '200 micrograms'],
  ['Nalbuphine', 'intravenous', '10 mg'],
  ['Nalbuphine', 'intramuscular', '10 mg'],
  ['Nalbuphine', 'subcutaneous', '10 mg'],
  ['Tapentadol', 'oral', '50 mg'],
  ['Ketoprofen', 'oral', '50 mg'],
  ['Ketoprofen', 'intramuscular', '100 mg'],
  ['Indometacin', 'oral', '25 mg'],
  ['Indometacin', 'rectal', '100 mg'],
  ['Dexketoprofen', 'oral', '25 mg'],
  ['Dexketoprofen', 'intravenous', '50 mg'],
  ['Dexketoprofen', 'intramuscular', '50 mg'],
  ['Parecoxib', 'intravenous', '40 mg'],
  ['Parecoxib', 'intramuscular', '40 mg'],
  ['Cefazolin', 'intravenous', '2 g'],
  ['Cefoxitin', 'intravenous', '2 g'],
  ['Cefaclor', 'oral', '250 mg'],
  ['Procaine Benzylpenicillin', 'intramuscular', '1.2 g (1.2 million units)'],
  ['Minocycline', 'oral', '100 mg'],
  ['Teicoplanin', 'intravenous', '400 mg'],
  ['Dalteparin', 'subcutaneous', '5000 units'],
  ['Tinzaparin', 'subcutaneous', '3500 units'],
  ['Prasugrel', 'oral', '10 mg'],
  ['Nebivolol', 'oral', '5 mg'],
  ['Lercanidipine', 'oral', '10 mg'],
  ['Clonidine', 'oral', '50 micrograms'],
  ['Prazosin', 'oral', '500 micrograms'],
  ['Pravastatin', 'oral', '40 mg'],
  ['Ezetimibe', 'oral', '10 mg'],
  ['Repaglinide', 'oral', '500 micrograms'],
  ['Saxagliptin', 'oral', '5 mg'],
  ['Alogliptin', 'oral', '25 mg'],
  ['Canagliflozin', 'oral', '100 mg'],
  ['Glucagon', 'subcutaneous', '1 mg'],
  ['Glucagon', 'intramuscular', '1 mg'],
  ['Glucagon', 'intravenous', '1 mg'],
  ['Droperidol', 'intravenous', '625 micrograms'],
  ['Magnesium Hydroxide', 'oral', '30 mL'],
  ['Sodium Picosulfate', 'oral', '5 mg'],
  ['Sodium Citrate Micro-enema', 'rectal', '1 enema (5 mL)'],
  ['Plasma-Lyte 148', 'intravenous', '1000 mL'],
  ['Rocuronium', 'intravenous', '40 mg'],
  ['Vecuronium', 'intravenous', '7 mg'],
  ['Sugammadex', 'intravenous', '140 mg'],
  ['Ropivacaine', 'infiltration', '200 mg'],
  ['Levobupivacaine', 'infiltration', '140 mg'],
  ['Calcium Chloride', 'intravenous', '10 mL of 10% (6.8 mmol)'],
  ['Hyoscine Hydrobromide', 'intramuscular', '200 micrograms'],
  ['Hyoscine Hydrobromide', 'subcutaneous', '200 micrograms'],
  ['Temazepam', 'oral', '10 mg'],
  ['Sodium Chloride 0.9% Irrigation', 'topical', '1 application (irrigate the wound)'],
  ['Betamethasone-Fusidic Acid Cream', 'topical', 'Apply thinly'],
  ['Hydrocortisone-Miconazole Cream', 'topical', 'Apply thinly'],
  ['Hydrocortisone-Clotrimazole Cream', 'topical', 'Apply thinly'],
];

/** [record name, route, child, expected dose] — including the cap. */
const CHILD: Array<[string, string, PatientFacts, string]> = [
  ['Cefazolin', 'intravenous', child(8, 25), '750 mg'],
  ['Cefazolin', 'intravenous', child(15, 80), '2 g'],
  ['Cefoxitin', 'intravenous', child(6, 20), '800 mg'],
  ['Cefoxitin', 'intravenous', child(14, 60), '2 g'],
  ['Cefaclor', 'oral', child(0.5), '62.5 mg'],
  ['Cefaclor', 'oral', child(3), '125 mg'],
  ['Cefaclor', 'oral', child(8), '250 mg'],
  ['Procaine Benzylpenicillin', 'intramuscular', child(1, 10), '500 mg'],
  ['Procaine Benzylpenicillin', 'intramuscular', child(9, 30), '1.2 g'],
  ['Minocycline', 'oral', child(13), '100 mg'],
  ['Glucagon', 'intramuscular', child(5, 18), '500 micrograms'],
  ['Glucagon', 'intramuscular', child(10, 30), '1 mg'],
  ['Glucagon', 'intramuscular', child(5), '500 micrograms'],
  ['Droperidol', 'intravenous', child(6, 20), '400 micrograms'],
  ['Droperidol', 'intravenous', child(14, 70), '1,250 micrograms'],
  ['Sodium Citrate Micro-enema', 'rectal', child(5), '1 enema (5 mL)'],
  ['Plasma-Lyte 148', 'intravenous', child(6, 20), '200 mL'],
  ['Plasma-Lyte 148', 'intravenous', child(15, 60), '500 mL'],
  ['Rocuronium', 'intravenous', child(6, 20), '12 mg'],
  ['Rocuronium', 'intravenous', child(15, 170), '100 mg'],
  ['Sugammadex', 'intravenous', child(9, 30), '60 mg'],
  ['Sugammadex', 'intravenous', child(15, 210), '400 mg'],
  ['Calcium Chloride', 'intravenous', child(6, 20), '4 mL'],
  ['Calcium Chloride', 'intravenous', child(14, 60), '10 mL'],
  ['Sodium Chloride 0.9% Irrigation', 'topical', child(5), '1 application (irrigate the wound)'],
  ['Hydrocortisone-Miconazole Cream', 'topical', child(2), 'Apply thinly'],
  ['Hydrocortisone-Clotrimazole Cream', 'topical', child(2), 'Apply thinly'],
];

/** Records with no children's dose for this route (or not for children): a child gets a blank dose. */
const NO_CHILD: Array<[string, string]> = [
  ['Oxycodone', 'oral'], ['Buprenorphine', 'sublingual'], ['Nalbuphine', 'intravenous'], ['Tapentadol', 'oral'],
  ['Ketoprofen', 'oral'], ['Ketoprofen', 'intramuscular'], ['Indometacin', 'oral'], ['Indometacin', 'rectal'],
  ['Dexketoprofen', 'oral'], ['Dexketoprofen', 'intravenous'], ['Parecoxib', 'intravenous'], ['Teicoplanin', 'intravenous'],
  ['Dalteparin', 'subcutaneous'], ['Tinzaparin', 'subcutaneous'], ['Prasugrel', 'oral'], ['Nebivolol', 'oral'],
  ['Lercanidipine', 'oral'], ['Clonidine', 'oral'], ['Prazosin', 'oral'], ['Pravastatin', 'oral'], ['Ezetimibe', 'oral'],
  ['Repaglinide', 'oral'], ['Saxagliptin', 'oral'], ['Alogliptin', 'oral'], ['Canagliflozin', 'oral'],
  ['Magnesium Hydroxide', 'oral'], ['Sodium Picosulfate', 'oral'], ['Vecuronium', 'intravenous'],
  ['Ropivacaine', 'infiltration'], ['Levobupivacaine', 'infiltration'], ['Hyoscine Hydrobromide', 'intramuscular'],
  ['Temazepam', 'oral'], ['Betamethasone-Fusidic Acid Cream', 'topical'],
];

describe('batch 1: adults', () => {
  it.each(ADULT)('%s (%s): the adult dose is suggested', (name, route, dose) => {
    const x = s(name, route, adult());
    expect(x.status).toBe('ok');
    expect(x.dose).toBe(dose);
    expect(x.frequency).toBeTruthy();
  });

  it('cefazolin: 3 g from 120 kg', () => {
    expect(s('Cefazolin', 'intravenous', adult(130)).dose).toBe('3 g');
  });
  it('prasugrel: 5 mg under 60 kg', () => {
    expect(s('Prasugrel', 'oral', adult(55)).dose).toBe('5 mg');
  });
  it('ropivacaine and levobupivacaine never suggest more than their single-dose maximum', () => {
    expect(s('Ropivacaine', 'infiltration', adult(110)).dose).toBe('200 mg');
    expect(s('Levobupivacaine', 'infiltration', adult(110)).dose).toBe('150 mg');
  });
  it('teicoplanin: 6 mg/kg, capped at 800 mg a dose; "6 mg/kg" when no weight is recorded', () => {
    expect(s('Teicoplanin', 'intravenous', adult(140)).dose).toBe('800 mg');
    expect(s('Teicoplanin', 'intravenous', { ageYears: 40 }).dose).toBe('6 mg/kg');
  });
  it('one peri-operative rule for every SGLT2 inhibitor: stop at least 3 days before surgery', () => {
    for (const n of ['Canagliflozin', 'Empagliflozin', 'Dapagliflozin']) {
      expect(rec(n).instructions, n).toMatch(/Stop at least 3 days before surgery/);
      expect(rec(n).instructions, n).not.toMatch(/Stop 3 days before major surgery/);
      expect(s(n, 'oral', adult()).notes.join(' '), n).toMatch(/CPOC/);
    }
  });
  it('the anaesthesia caps are labelled as practice caps', () => {
    for (const n of ['Rocuronium', 'Vecuronium', 'Sugammadex']) {
      expect(s(n, 'intravenous', adult()).notes.join(' '), n).toMatch(/practice cap, not a BNF figure/);
    }
    expect(s('Sugammadex', 'intravenous', adult()).notes.join(' ')).toMatch(/actual body weight/);
  });
  it('kidney notes show when the eGFR is low', () => {
    const x = suggestDose(rec('Alogliptin'), 'oral', { ...adult(), egfr: 40 }, { now: NOW });
    expect(x.notes.join(' ')).toMatch(/12\.5 mg/);
  });
});

describe('batch 1: children', () => {
  it.each(CHILD)('%s (%s): child dose, capped', (name, route, p, dose) => {
    const x = s(name, route, p);
    expect(x.status).toBe('ok');
    expect(x.dose).toBe(dose);
  });

  it.each(NO_CHILD)('%s (%s): no child dose entered, so a child gets none (never the adult dose)', (name, route) => {
    const x = s(name, route, child(8, 25));
    expect(['no_child_dose', 'avoid']).toContain(x.status);
    expect(x.dose).toBeUndefined();
  });

  it('age limits: minocycline under 12, droperidol under 2, the micro-enema under 3', () => {
    expect(s('Minocycline', 'oral', child(10, 30)).status).toBe('avoid');
    expect(s('Droperidol', 'intravenous', child(1, 10)).status).toBe('avoid');
    expect(s('Sodium Citrate Micro-enema', 'rectal', child(2)).status).toBe('avoid');
  });
});

describe('batch 1: the formulary lines are picked up by the pharmacy quick-pick', () => {
  const lines = bnfCategoryOptions().flatMap(c => drugsInBnfCategory(c.value));
  const line = (name: string) => {
    const m = lines.find(l => l.name === name);
    if (!m) throw new Error(`${name} is not in the formulary`);
    return m;
  };
  /** Formulary names (as listed) now covered by a record, new or by alias. */
  const COVERED = [
    'Magnesium Hydroxide', 'Sodium Picosulfate', 'Microlax Enema', 'Lercanidipine', 'Prazosin', 'Prazosin (BPH)', 'Clonidine', 'Nebivolol',
    'Dalteparin', 'Tinzaparin', 'Prasugrel', 'Pravastatin', 'Ezetimibe', 'Indomethacin', 'Ketoprofen', 'Oxycodone',
    'Buprenorphine', 'Nalbuphine', 'Tapentadol', 'Temazepam', 'Temazepam Premed', 'Procaine Penicillin', 'Cefazolin', 'Cefaclor', 'Cefoxitin',
    'Minocycline', 'Teicoplanin', 'Regular Insulin', 'Biphasic Isophane 30/70', 'Repaglinide', 'Saxagliptin', 'Alogliptin', 'Canagliflozin',
    'Glucagon', 'Calcium Chloride', 'Calcium Chloride 10%', 'Plasmalyte', 'Dexketoprofen', 'Parecoxib', 'Fluticasone Propionate Nasal Spray',
    'Zinc/Castor Oil Cream', 'Hydrocortisone/Miconazole', 'Hydrocortisone/Clotrimazole', 'Betamethasone/Fusidic Acid', 'Normal Saline Irrigation',
    'Levobupivacaine', 'Ropivacaine', 'Rocuronium', 'Vecuronium', 'Sugammadex', 'Droperidol', 'Hyoscine Hydrobromide',
  ];

  it.each(COVERED)('%s: an adult gets a dose', name => {
    const f = quickPickFill(line(name), adult(), { now: NOW });
    expect(f.status).toBe('ok');
    expect(f.dosage).not.toBe('');
  });

  it('Indomethacin (Tocolytic) is not dosed from the NSAID record: blank, with the obstetric note', () => {
    const m = line('Indomethacin (Tocolytic)');
    expect(drugRecord(m.name, m.genericName)).toBeUndefined();
    const f = quickPickFill(m, adult(30), { now: NOW });
    expect(f.dosage).toBe('');
    expect(f.basis).toBe('Obstetric dosing — prescribe per obstetric protocol.');
    // The analgesic lines still get the NSAID dose.
    expect(quickPickFill(line('Indomethacin'), adult(), { now: NOW }).dosage).toBe('25 mg');
  });

  it('minocycline on the acne list is blank (acne dosing differs); on the infections list it gets 100 mg', () => {
    const acne = lines.find(l => l.name === 'Minocycline' && l.categoryId === 'skin')!;
    const infection = lines.find(l => l.name === 'Minocycline' && l.categoryId === 'infections')!;
    const a = quickPickFill(acne, adult(), { now: NOW });
    expect(a.dosage).toBe('');
    expect(a.basis).toMatch(/Acne dosing differs/);
    expect(quickPickFill(infection, adult(), { now: NOW }).dosage).toBe('100 mg');
  });

  it('Temazepam Premed keeps the shared record, with the premedication note', () => {
    const f = quickPickFill(line('Temazepam Premed'), adult(), { now: NOW });
    expect(f.dosage).toBe('10 mg');
    expect(f.notes.join(' ')).toMatch(/Premedication: 10–20 mg 1 hour before surgery/);
  });

  it('a child picked a drug with no child dose gets a blank dose, not the adult one', () => {
    for (const name of ['Oxycodone', 'Dalteparin', 'Nebivolol', 'Temazepam Premed']) {
      const f = quickPickFill(line(name), child(8, 25), { now: NOW });
      expect(f.dosage, name).toBe('');
    }
  });
});
