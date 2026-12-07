/**
 * Dosing batch 2 (Dec 2026): the next medicines added from the formulary's
 * list of drugs with no dosing (docs/dosing-review/batch-2.md). Each is picked
 * up by suggestDose for an adult; a child gets a dose only where one was
 * entered (with its cap), and a blank dose where none was — never the adult
 * dose. Patients are fictional.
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
  ['Hydromorphone', 'oral', '1.3 mg'],
  ['Capsaicin Cream', 'topical', 'Apply sparingly'],
  ['Diclofenac Gel', 'topical', '2–4 g (rub in)'],
  ['Diclofenac Gel 2.32%', 'topical', '2–4 g (rub in)'],
  ['Ibuprofen Gel', 'topical', '1 application (rub in)'],
  ['Tedizolid', 'oral', '200 mg'],
  ['Tedizolid', 'intravenous', '200 mg'],
  ['Tigecycline', 'intravenous', '50 mg'],
  ['Fidaxomicin', 'oral', '200 mg'],
  ['Oxytetracycline', 'oral', '500 mg'],
  ['Cefoperazone-Sulbactam', 'intravenous', '2 g'],
  ['Cefoperazone-Sulbactam', 'intramuscular', '2 g'],
  ['Caspofungin', 'intravenous', '50 mg'],
  ['Artesunate-Mefloquine', 'oral', '2 tablets (200/440 mg)'],
  ['Biktarvy', 'oral', '1 tablet (50/200/25 mg)'],
  ['Triumeq', 'oral', '1 tablet (50/600/300 mg)'],
  ['Delstrigo', 'oral', '1 tablet (100/300/300 mg)'],
  ['Abacavir', 'oral', '600 mg'],
  ['Emtricitabine', 'oral', '200 mg'],
  ['Rilpivirine', 'oral', '25 mg'],
  ['Entecavir', 'oral', '0.5 mg'],
  ['Eplerenone', 'oral', '25 mg'],
  ['Nicorandil', 'oral', '10 mg'],
  ['Ivabradine', 'oral', '5 mg'],
  ['Ranolazine', 'oral', '375 mg'],
  ['Terazosin', 'oral', '1 mg'],
  ['Cilostazol', 'oral', '100 mg'],
  ['Dipyridamole-Aspirin MR', 'oral', '1 capsule (200/25 mg)'],
  ['Idarucizumab', 'intravenous', '5 g'],
  ['Ertugliflozin', 'oral', '5 mg'],
  ['Nateglinide', 'oral', '60 mg'],
  ['Liothyronine', 'oral', '10 micrograms'],
  ['Glucagon Nasal Powder', 'intranasal', '3 mg (1 device)'],
  ['Thiopental', 'intravenous', '100 mg'],
  ['Etomidate', 'intravenous', '21 mg'],
  ['Cisatracurium', 'intravenous', '10.5 mg'],
  ['Neostigmine-Glycopyrronium', 'intravenous', '1.4 mL'],
  ['Methylthioninium Chloride', 'intravenous', '70 mg'],
  ['Solifenacin', 'oral', '5 mg'],
  ['Mirabegron', 'oral', '50 mg'],
  ['Mebeverine', 'oral', '135 mg'],
  ['Dicycloverine', 'oral', '10 mg'],
  ['Procyclidine', 'oral', '2.5 mg'],
  ['Procyclidine', 'intramuscular', '5 mg'],
  ['Melatonin', 'oral', '2 mg'],
  ['Oxcarbazepine', 'oral', '300 mg'],
  ['Lacosamide', 'oral', '50 mg'],
  ['Lacosamide', 'intravenous', '50 mg'],
  ['Bilastine', 'oral', '20 mg'],
  ['Rupatadine', 'oral', '10 mg'],
  ['Mometasone Nasal Spray', 'nasal', '2 sprays (100 micrograms) each nostril'],
  ['Mometasone Nasal Spray', 'intranasal', '2 sprays (100 micrograms) each nostril'],
  ['Azelastine Nasal Spray', 'nasal', '1 spray (140 micrograms) each nostril'],
  ['Benzydamine Mouthwash', 'oral', '15 mL (rinse and spit)'],
  ['Ferric Maltol', 'oral', '30 mg'],
  ['Ferric Derisomaltose', 'intravenous', '1 g'],
  ['Proprietary Emollient', 'topical', '1 application'],
  ['Clobetasone Butyrate', 'topical', 'Apply thinly'],
  ['Betamethasone Dipropionate Cream', 'topical', 'Apply thinly'],
  ['Retapamulin', 'topical', '1 application'],
  ['Polyhexanide Wound Solution', 'topical', '1 application (cleanse the wound)'],
  ['Collagenase Ointment', 'topical', '1 application (2 mm layer to the wound bed)'],
];

/** [record name, route, child, expected dose] — including the cap. */
const CHILD: Array<[string, string, PatientFacts, string]> = [
  ['Oxytetracycline', 'oral', child(13), '250 mg'],
  ['Artesunate-Mefloquine', 'oral', child(1, 8), '1 tablet (25/55 mg)'],
  ['Artesunate-Mefloquine', 'oral', child(3, 14), '2 tablets (25/55 mg)'],
  ['Artesunate-Mefloquine', 'oral', child(8, 25), '1 tablet (100/220 mg)'],
  ['Artesunate-Mefloquine', 'oral', child(12, 40), '2 tablets (200/440 mg)'],
  ['Glucagon Nasal Powder', 'intranasal', child(6), '3 mg (1 device)'],
  ['Etomidate', 'intravenous', child(8, 25), '7.5 mg'],
  ['Etomidate', 'intravenous', child(15, 250), '60 mg'],
  ['Cisatracurium', 'intravenous', child(6, 20), '3 mg'],
  ['Cisatracurium', 'intravenous', child(15, 120), '15 mg'],
  ['Neostigmine-Glycopyrronium', 'intravenous', child(8, 25), '0.5 mL'],
  ['Neostigmine-Glycopyrronium', 'intravenous', child(15, 120), '2 mL'],
  ['Bilastine', 'oral', child(8), '10 mg'],
  ['Bilastine', 'oral', child(13), '20 mg'],
  ['Rupatadine', 'oral', child(13), '10 mg'],
  ['Mometasone Nasal Spray', 'nasal', child(5), '1 spray (50 micrograms) each nostril'],
  ['Mometasone Nasal Spray', 'nasal', child(13), '2 sprays (100 micrograms) each nostril'],
  ['Azelastine Nasal Spray', 'nasal', child(7), '1 spray (140 micrograms) each nostril'],
  ['Benzydamine Mouthwash', 'oral', child(14), '15 mL (rinse and spit)'],
  ['Proprietary Emollient', 'topical', child(1), '1 application'],
  ['Clobetasone Butyrate', 'topical', child(3), 'Apply thinly'],
  ['Retapamulin', 'topical', child(2), '1 application'],
  ['Polyhexanide Wound Solution', 'topical', child(2), '1 application (cleanse the wound)'],
];

/** Records with no children's dose for this route: a child gets a blank dose. */
const NO_CHILD: Array<[string, string]> = [
  ['Hydromorphone', 'oral'], ['Capsaicin Cream', 'topical'], ['Diclofenac Gel', 'topical'], ['Diclofenac Gel 2.32%', 'topical'],
  ['Ibuprofen Gel', 'topical'], ['Tedizolid', 'oral'], ['Tigecycline', 'intravenous'], ['Fidaxomicin', 'oral'],
  ['Cefoperazone-Sulbactam', 'intravenous'], ['Caspofungin', 'intravenous'], ['Biktarvy', 'oral'], ['Triumeq', 'oral'],
  ['Delstrigo', 'oral'], ['Abacavir', 'oral'], ['Emtricitabine', 'oral'], ['Rilpivirine', 'oral'], ['Entecavir', 'oral'],
  ['Eplerenone', 'oral'], ['Nicorandil', 'oral'], ['Ivabradine', 'oral'], ['Ranolazine', 'oral'], ['Terazosin', 'oral'],
  ['Cilostazol', 'oral'], ['Dipyridamole-Aspirin MR', 'oral'], ['Idarucizumab', 'intravenous'], ['Ertugliflozin', 'oral'],
  ['Nateglinide', 'oral'], ['Liothyronine', 'oral'], ['Thiopental', 'intravenous'], ['Methylthioninium Chloride', 'intravenous'],
  ['Solifenacin', 'oral'], ['Mirabegron', 'oral'], ['Mebeverine', 'oral'], ['Dicycloverine', 'oral'], ['Procyclidine', 'oral'],
  ['Procyclidine', 'intramuscular'], ['Melatonin', 'oral'], ['Oxcarbazepine', 'oral'], ['Lacosamide', 'oral'],
  ['Ferric Maltol', 'oral'], ['Ferric Derisomaltose', 'intravenous'], ['Betamethasone Dipropionate Cream', 'topical'],
  ['Collagenase Ointment', 'topical'],
];

describe('batch 2: adults', () => {
  it.each(ADULT)('%s (%s): the adult dose is suggested', (name, route, dose) => {
    const x = s(name, route, adult());
    expect(x.status).toBe('ok');
    expect(x.dose).toBe(dose);
    expect(x.frequency).toBeTruthy();
  });

  it('weight-based anaesthesia and IV iron doses stop at their caps', () => {
    expect(s('Etomidate', 'intravenous', adult(250)).dose).toBe('60 mg');
    expect(s('Cisatracurium', 'intravenous', adult(130)).dose).toBe('15 mg');
    expect(s('Neostigmine-Glycopyrronium', 'intravenous', adult(130)).dose).toBe('2 mL');
    expect(s('Methylthioninium Chloride', 'intravenous', adult(130)).dose).toBe('100 mg');
    expect(s('Ferric Derisomaltose', 'intravenous', adult(40)).dose).toBe('800 mg');
  });
  it('the practice caps are labelled as practice caps', () => {
    for (const [n, route] of [['Cisatracurium', 'intravenous'], ['Methylthioninium Chloride', 'intravenous'], ['Ferric Derisomaltose', 'intravenous']]) {
      expect(s(n, route, adult()).notes.join(' '), n).toMatch(/practice cap, not a BNF figure/);
    }
  });
  it('cefoperazone-sulbactam says the 1:1 product', () => {
    expect(s('Cefoperazone-Sulbactam', 'intravenous', adult()).notes.join(' ')).toMatch(/1:1 product/);
  });
  it('ertugliflozin follows the SGLT2 rule: stop at least 4 days before surgery, CPOC as the alternative', () => {
    expect(rec('Ertugliflozin').instructions).toMatch(/Stop at least 4 days before surgery/);
    expect(s('Ertugliflozin', 'oral', adult()).notes.join(' ')).toMatch(/CPOC/);
  });
  it('kidney notes show when the eGFR is low', () => {
    const x = suggestDose(rec('Mirabegron'), 'oral', { ...adult(), egfr: 20 }, { now: NOW });
    expect(x.notes.join(' ')).toMatch(/25 mg/);
  });
});

describe('batch 2: children', () => {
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

  it('age limits', () => {
    expect(s('Oxytetracycline', 'oral', child(10, 30)).status).toBe('avoid');
    expect(s('Tigecycline', 'intravenous', child(15, 50)).status).toBe('avoid');
    expect(s('Glucagon Nasal Powder', 'intranasal', child(3)).status).toBe('avoid');
    expect(s('Bilastine', 'oral', child(5)).status).toBe('avoid');
    expect(s('Rupatadine', 'oral', child(10)).status).toBe('avoid');
    expect(s('Azelastine Nasal Spray', 'nasal', child(5)).status).toBe('avoid');
    expect(s('Benzydamine Mouthwash', 'oral', child(10)).status).toBe('avoid');
    expect(s('Retapamulin', 'topical', child(0.5)).status).toBe('avoid');
    expect(s('Clobetasone Butyrate', 'topical', child(0.5)).status).toBe('avoid');
  });
});

describe('batch 2: the formulary lines are picked up by the pharmacy quick-pick', () => {
  const lines = bnfCategoryOptions().flatMap(c => drugsInBnfCategory(c.value));
  const line = (name: string) => {
    const m = lines.find(l => l.name === name);
    if (!m) throw new Error(`${name} is not in the formulary`);
    return m;
  };
  /** Formulary names (as listed) now covered by a record, new or by alias. */
  const COVERED = [
    'Hydromorphone', 'Capsaicin Cream', 'Capsaicin Cream 0.025%', 'Capsaicin Cream 0.075%', 'Diclofenac Topical Gel', 'Diclofenac Gel 1%',
    'Diclofenac Gel 2.32%', 'Ibuprofen Gel 5%', 'Ibuprofen Gel 10%', 'Tedizolid', 'Tigecycline', 'Fidaxomicin', 'Oxytetracycline',
    'Cefoperazone/Sulbactam', 'Caspofungin', 'Artesunate/Mefloquine', 'Biktarvy', 'Triumeq', 'Delstrigo', 'Abacavir', 'Emtricitabine',
    'Rilpivirine', 'Entecavir', 'Eplerenone', 'Nicorandil', 'Ivabradine', 'Ranolazine', 'Terazosin', 'Terazosin (BPH)', 'Cilostazol',
    'Dipyridamole/Aspirin', 'Idarucizumab', 'Ertugliflozin', 'Nateglinide', 'Liothyronine', 'Glucagon Nasal', 'Thiopental', 'Etomidate',
    'Cisatracurium', 'Neostigmine/Glycopyrronium', 'Methylene Blue', 'Solifenacin', 'Mirabegron', 'Mebeverine', 'Dicyclomine',
    'Procyclidine', 'Melatonin', 'Oxcarbazepine', 'Lacosamide', 'Bilastine', 'Rupatadine', 'Mometasone Nasal', 'Mometasone Nasal Spray',
    'Azelastine Nasal', 'Azelastine Nasal Spray', 'Benzydamine Mouthwash/Spray', 'Ferric Maltol', 'Ferric Derisomaltose',
    'Iron Isomaltoside 1000', 'Yellow Soft Paraffin', 'Cetomacrogol Cream', 'Diprobase', 'Doublebase', 'Hydromol', 'Epaderm', 'Cetraben',
    'E45', 'Aveeno', 'Clobetasone Butyrate 0.05%', 'Betamethasone Valerate 0.025%', 'Betamethasone Dipropionate 0.05%',
    'Retapamulin Ointment', 'Polyhexanide Solution', 'Collagenase Ointment',
  ];

  it.each(COVERED)('%s: an adult gets a dose', name => {
    const f = quickPickFill(line(name), adult(), { now: NOW });
    expect(f.status).toBe('ok');
    expect(f.dosage).not.toBe('');
  });

  it('Eplerenone (Aldosteronism) is not dosed from the heart-failure record: blank, with a note', () => {
    const m = line('Eplerenone (Aldosteronism)');
    expect(drugRecord(m.name, m.genericName)).toBeUndefined();
    const f = quickPickFill(m, adult(), { now: NOW });
    expect(f.dosage).toBe('');
    expect(f.basis).toMatch(/Primary aldosteronism dosing differs/);
    expect(quickPickFill(line('Eplerenone'), adult(), { now: NOW }).dosage).toBe('25 mg');
  });

  it('lines that would get a wrong dose stay unlinked', () => {
    for (const name of ['Capsaicin Patch 8%', 'Azelastine Eye Drops', 'Azelastine/Fluticasone Nasal Spray', 'Diclofenac Patch',
      'Bictegravir', 'Solifenacin/Mirabegron', 'Ertugliflozin/Sitagliptin', 'Cefoperazone']) {
      const m = line(name);
      expect(quickPickFill(m, adult(), { now: NOW }).dosage, name).toBe('');
    }
  });

  it('a child picked a drug with no child dose gets a blank dose, not the adult one', () => {
    for (const name of ['Hydromorphone', 'Thiopental', 'Eplerenone', 'Biktarvy', 'Diclofenac Gel 1%']) {
      const f = quickPickFill(line(name), child(8, 25), { now: NOW });
      expect(f.dosage, name).toBe('');
    }
  });
});
