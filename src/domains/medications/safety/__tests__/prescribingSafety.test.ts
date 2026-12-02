import { describe, expect, it } from 'vitest';
import type { Patient } from '../../../../types';
import {
  applicableItems, confirmProfile, patientFacts, prefillFromRecord, prescribingAlertsText, profileAlerts, profileComplete, recordAnswers, SAFETY_ITEMS,
  type AnswerInput, type PrescribingSafetyProfile, type SafetyItemId,
} from '../safetyItems';
import { DRUG_SAFETY_RULES, resolveSafetyDrug, screenFlags, screenMedications, type ScreenMed } from '../drugRules';
import { findingId, gateProblems, gateReady, screenOverrides } from '../gate';
import { buildPrescription, needsOverride } from '../../prescribe';

const NOW = new Date(2026, 11, 2, 10, 0);
const DR = { id: 'dr1', name: 'Dr Okafor' };

const patient = (p: Partial<Patient> = {}): Partial<Patient> => ({
  id: 'p1', gender: 'male', dateOfBirth: new Date(1980, 0, 1), allergies: [], chronicConditions: [], ...p,
});

/** A complete profile: every applicable item "No" (or the first non-yes option), then the overrides given. */
function profileFor(p: Partial<Patient>, over: Partial<Record<SafetyItemId, AnswerInput>> = {}): PrescribingSafetyProfile {
  const f = patientFacts(p as Patient, NOW);
  const answers: Partial<Record<SafetyItemId, AnswerInput>> = {};
  for (const i of applicableItems(f)) answers[i.id] = { answer: i.options.includes('no') ? 'no' : i.options[1] };
  return recordAnswers(null, { ...answers, ...over }, DR, NOW);
}

const meds = (...names: Array<string | [string, string]>): ScreenMed[] =>
  names.map((n, i) => (Array.isArray(n) ? { key: `m${i}`, name: n[0], route: n[1] } : { key: `m${i}`, name: n, route: 'oral' }));

const screen1 = (prof: PrescribingSafetyProfile, name: string | [string, string], p: Partial<Patient> = patient()) =>
  screenMedications(prof, meds(name), p, NOW).meds[0];

describe('drug matching', () => {
  it('resolves generics and Nigerian brands', () => {
    expect(resolveSafetyDrug('Tab. Augmentin 625mg').key).toBe('amoxicillin_clavulanate');
    expect(resolveSafetyDrug('Septrin 960mg').classes).toContain('sulfonamide');
    expect(resolveSafetyDrug('Fansidar').key).toBe('sulfadoxine_pyrimethamine');
    expect(resolveSafetyDrug('SP').key).toBe('sulfadoxine_pyrimethamine');
    expect(resolveSafetyDrug('Buscopan 20mg').classes).toContain('anticholinergic');
    expect(resolveSafetyDrug('Ponstan').classes).toContain('nsaid');
    expect(resolveSafetyDrug('Ampiclox 500mg caps').classes).toContain('penicillin');
    expect(resolveSafetyDrug('Ciprotab').classes).toContain('quinolone');
    expect(resolveSafetyDrug('Dapsone 100mg').key).toBe('dapsone');
  });

  it('matches whole names only, never inside another word', () => {
    // "sp" is an exact-name alias only; "inh" is whole-word only.
    expect(resolveSafetyDrug('Aspirin').key).toBe('aspirin_antiplatelet');
    expect(resolveSafetyDrug('Spironolactone').key).toBe('spironolactone');
    expect(resolveSafetyDrug('Cinhaler').known).toBe(false);
    expect(resolveSafetyDrug('Diclofenac gel').key).toBe('diclofenac');
    expect(resolveSafetyDrug('Ketamine').known).toBe(false);
    expect(resolveSafetyDrug('Formoterol fumarate').known).toBe(false);
  });

  it('adds the non-antibiotic sulphonamide class without changing the MDT lexicon', () => {
    expect(resolveSafetyDrug('Lasix').classes).toEqual(expect.arrayContaining(['loop', 'sulfonamide_nonantibiotic']));
    expect(resolveSafetyDrug('Lasix').classes).not.toContain('sulfonamide');
  });

  it('every rule names a real checklist item', () => {
    const ids = new Set(SAFETY_ITEMS.map(i => i.id));
    for (const r of DRUG_SAFETY_RULES) expect(ids.has(r.item)).toBe(true);
  });
});

describe('G6PD', () => {
  it('Yes: oxidant drugs contraindicated, sulphonamides and quinolones caution', () => {
    const prof = profileFor(patient(), { g6pd: { answer: 'yes' } });
    for (const d of ['Primaquine', 'Dapsone', 'Nitrofurantoin', 'Rasburicase', 'Methylene blue', 'Chloramphenicol', 'Sulfasalazine', 'Nalidixic acid', 'Tafenoquine']) {
      expect(screen1(prof, d).status, d).toBe('contraindicated');
    }
    expect(screen1(prof, 'Dapsone').findings[0].reason).toMatch(/haemolysis/);
    expect(screen1(prof, 'Co-trimoxazole').status).toBe('caution');
    expect(screen1(prof, ['Silver sulfadiazine cream', 'topical']).status).toBe('caution');
    expect(screen1(prof, 'Ciprofloxacin').status).toBe('caution');
    expect(screen1(prof, 'Aspirin').status).toBe('caution');
    expect(screen1(prof, 'Paracetamol').status).toBe('clear');
  });

  it('Not tested: a caution to test before an oxidant drug', () => {
    const prof = profileFor(patient(), { g6pd: { answer: 'not_tested' } });
    const r = screen1(prof, 'Primaquine');
    expect(r.status).toBe('caution');
    expect(r.findings[0]).toMatchObject({ itemId: 'g6pd', uncertain: true });
    expect(r.findings[0].reason).toMatch(/test G6PD before an oxidant drug/);
    expect(screen1(prof, 'Ciprofloxacin').status).toBe('clear');
  });
});

describe('sulphonamide allergy', () => {
  const prof = profileFor(patient(), { allergy_sulfonamide: { answer: 'yes' } });
  it('sulphonamide antibiotics, SP and silver sulfadiazine are contraindicated', () => {
    for (const d of ['Septrin', 'Sulfadiazine', 'Fansidar', 'Sulfasalazine']) expect(screen1(prof, d).status, d).toBe('contraindicated');
    expect(screen1(prof, ['Silver sulfadiazine', 'topical']).status).toBe('contraindicated');
  });
  it('dapsone and non-antibiotic sulphonamides are caution only, with the low cross-reactivity note', () => {
    expect(screen1(prof, 'Dapsone').status).toBe('caution');
    for (const d of ['Furosemide', 'Hydrochlorothiazide', 'Glibenclamide', 'Celecoxib', 'Acetazolamide']) {
      const r = screen1(prof, d);
      expect(r.status, d).toBe('caution');
      expect(r.findings[0].reason).toMatch(/Cross-reactivity is low/);
    }
  });
});

describe('peptic ulcer disease', () => {
  const prof = profileFor(patient(), { peptic_ulcer: { answer: 'yes' } });
  it('NSAIDs and aspirin are contraindicated, with a PPI suggestion', () => {
    for (const d of ['Ibuprofen', 'Diclofenac', 'Naproxen', 'Piroxicam', 'Ketorolac', 'Meloxicam', 'Aspirin']) {
      const r = screen1(prof, d);
      expect(r.status, d).toBe('contraindicated');
      expect(r.findings[0].suggest, d).toMatch(/PPI/);
    }
  });
  it('celecoxib, steroids, anticoagulants, bisphosphonates, iron are caution', () => {
    for (const d of ['Celecoxib', 'Prednisolone', 'Enoxaparin', 'Clopidogrel', 'Alendronic acid', 'Ferrous sulphate']) expect(screen1(prof, d).status, d).toBe('caution');
  });
  it('says when a PPI is already on the prescription', () => {
    const r = screenMedications(prof, meds('Diclofenac', 'Omeprazole'), patient(), NOW).meds[0];
    expect(r.findings[0].suggest).toMatch(/A PPI is on this prescription/);
  });
  it('a topical NSAID is not a systemic risk', () => {
    expect(screen1(prof, ['Diclofenac gel', 'topical']).status).toBe('clear');
  });
});

describe('penicillin and cephalosporin allergy', () => {
  it('penicillins contraindicated; cephalosporins and carbapenems caution (cross-reactivity)', () => {
    const prof = profileFor(patient(), { allergy_penicillin: { answer: 'yes' } });
    for (const d of ['Amoxicillin', 'Augmentin', 'Ampiclox', 'Flucloxacillin', 'Tazocin', 'Benzylpenicillin', 'Ampicillin']) expect(screen1(prof, d).status, d).toBe('contraindicated');
    expect(screen1(prof, 'Amoxicillin').findings[0].suggest).toMatch(/Non-penicillin/);
    const cef = screen1(prof, 'Ceftriaxone');
    expect(cef.status).toBe('caution');
    expect(cef.findings[0].reason).toMatch(/cross-reactivity/);
    expect(screen1(prof, 'Meropenem').status).toBe('caution');
    expect(screen1(prof, 'Clindamycin').status).toBe('clear');
  });
  it('cephalosporin allergy: cephalosporins contraindicated, penicillins caution', () => {
    const prof = profileFor(patient(), { allergy_cephalosporin: { answer: 'yes' } });
    expect(screen1(prof, 'Rocephin').status).toBe('contraindicated');
    expect(screen1(prof, 'Amoxicillin').status).toBe('caution');
  });
});

describe('other conditions', () => {
  const p = patient();
  it('asthma: propranolol contraindicated, NSAIDs caution', () => {
    const prof = profileFor(p, { asthma: { answer: 'yes' } });
    expect(screen1(prof, 'Propranolol').status).toBe('contraindicated');
    expect(screen1(prof, 'Bisoprolol').status).toBe('caution');
    expect(screen1(prof, 'Ibuprofen').status).toBe('caution');
  });
  it('kidney, liver, heart, epilepsy, myasthenia, QT, glaucoma', () => {
    expect(screen1(profileFor(p, { renal: { answer: 'yes' } }), 'Gentamicin').status).toBe('caution');
    expect(screen1(profileFor(p, { renal: { answer: 'yes' } }), 'Metformin').status).toBe('caution');
    expect(screen1(profileFor(p, { liver: { answer: 'yes' } }), 'Paracetamol').findings[0].reason).toMatch(/2 g/);
    expect(screen1(profileFor(p, { liver: { answer: 'yes' } }), 'Methotrexate').status).toBe('contraindicated');
    expect(screen1(profileFor(p, { heart_failure: { answer: 'yes' } }), 'Verapamil').status).toBe('contraindicated');
    expect(screen1(profileFor(p, { ihd: { answer: 'yes' } }), 'Diclofenac').status).toBe('contraindicated');
    expect(screen1(profileFor(p, { ihd: { answer: 'yes' } }), 'Ibuprofen').status).toBe('caution');
    expect(screen1(profileFor(p, { epilepsy: { answer: 'yes' } }), 'Tramadol').status).toBe('caution');
    expect(screen1(profileFor(p, { myasthenia: { answer: 'yes' } }), 'Gentamicin').status).toBe('contraindicated');
    expect(screen1(profileFor(p, { long_qt: { answer: 'yes' } }), 'Ondansetron').status).toBe('caution');
    expect(screen1(profileFor(p, { glaucoma: { answer: 'yes' } }), 'Buscopan').status).toBe('caution');
    expect(screen1(profileFor(p, { sickle_cell: { answer: 'yes' } }), 'Pethidine').status).toBe('caution');
  });
  it('bleeding risk: an IM injection is a caution, whatever the drug', () => {
    const prof = profileFor(p, { bleeding: { answer: 'yes' } });
    expect(screen1(prof, ['Ceftriaxone', 'intramuscular']).status).toBe('caution');
    expect(screen1(prof, ['Ceftriaxone', 'intravenous']).status).toBe('clear');
  });
  it('opioid: true allergy contraindicated, intolerance caution', () => {
    expect(screen1(profileFor(p, { allergy_opioid: { answer: 'yes' } }), 'Morphine').status).toBe('contraindicated');
    expect(screen1(profileFor(p, { allergy_opioid: { answer: 'intolerance' } }), 'Morphine').status).toBe('caution');
  });
  it('other allergy (free text) uses the drug and its class', () => {
    const prof = profileFor(p, { allergy_other: { answer: 'yes', detail: 'Metronidazole - rash' } });
    expect(screen1(prof, 'Flagyl').status).toBe('contraindicated');
  });
  it('an unknown drug is unscreened', () => {
    expect(screen1(profileFor(p), 'Zzzmab').status).toBe('unscreened');
  });
});

describe('pregnancy and breastfeeding', () => {
  it('are asked only of females aged 12–55', () => {
    const has = (pp: Partial<Patient>) => applicableItems(patientFacts(pp as Patient, NOW)).some(i => i.id === 'pregnancy');
    expect(has(patient({ gender: 'female', dateOfBirth: new Date(1996, 0, 1) }))).toBe(true);
    expect(has(patient({ gender: 'male', dateOfBirth: new Date(1996, 0, 1) }))).toBe(false);
    expect(has(patient({ gender: 'female', dateOfBirth: new Date(2018, 0, 1) }))).toBe(false);
    expect(has(patient({ gender: 'female', dateOfBirth: new Date(1960, 0, 1) }))).toBe(false);
    expect(applicableItems(patientFacts(patient({ gender: 'female', dateOfBirth: new Date(1996, 0, 1) }) as Patient, NOW)).some(i => i.id === 'breastfeeding')).toBe(true);
  });
  it('Yes: warfarin contraindicated; Possible: a caution to test first', () => {
    const woman = patient({ gender: 'female', dateOfBirth: new Date(1996, 0, 1) });
    expect(screen1(profileFor(woman, { pregnancy: { answer: 'yes' } }), 'Warfarin', woman).status).toBe('contraindicated');
    expect(screen1(profileFor(woman, { pregnancy: { answer: 'yes' } }), 'Doxycycline', woman).status).toBe('contraindicated');
    const possible = screen1(profileFor(woman, { pregnancy: { answer: 'possible' } }), 'Warfarin', woman);
    expect(possible.status).toBe('caution');
    expect(possible.findings[0].reason).toMatch(/pregnancy test/);
  });
  it('a pregnancy answer is ignored for a man', () => {
    const man = patient();
    const prof = recordAnswers(profileFor(man), { pregnancy: { answer: 'yes' } }, DR, NOW);
    expect(screen1(prof, 'Warfarin', man).status).toBe('clear');
  });
});

describe('profile completeness', () => {
  it('needs every applicable item; Not known / Not tested count as answered', () => {
    const p = patient();
    const f = patientFacts(p as Patient, NOW);
    expect(profileComplete(null, f)).toBe(false);
    const prof = profileFor(p, { g6pd: { answer: 'not_tested' }, asthma: { answer: 'unknown' } });
    expect(profileComplete(prof, f)).toBe(true);
    const missingOne = { ...prof, answers: { ...prof.answers } };
    delete missingOne.answers.peptic_ulcer;
    expect(profileComplete(missingOne, f)).toBe(false);
    expect(screenMedications(missingOne, meds('Paracetamol'), p, NOW).profileComplete).toBe(false);
  });
  it('"Other allergy: Yes" needs the agent typed', () => {
    const p = patient();
    expect(profileComplete(profileFor(p, { allergy_other: { answer: 'yes' } }), patientFacts(p as Patient, NOW))).toBe(false);
    expect(profileComplete(profileFor(p, { allergy_other: { answer: 'yes', detail: 'Tinidazole' } }), patientFacts(p as Patient, NOW))).toBe(true);
  });
  it('keeps a history of every change and stamps the confirmation', () => {
    const p = patient();
    const a = profileFor(p);
    const b = recordAnswers(a, { g6pd: { answer: 'yes' } }, { id: 'dr2', name: 'Dr B' }, new Date(NOW.getTime() + 1000));
    expect(b.history.at(-1)).toMatchObject({ itemId: 'g6pd', answer: 'yes', previous: 'no', by: 'dr2' });
    expect(b.answers.g6pd).toMatchObject({ answer: 'yes', by: 'dr2' });
    expect(b.answers.asthma?.by).toBe('dr1');
    expect(b.lastConfirmedAt).toBeUndefined();
    const c = confirmProfile(b, DR, NOW);
    expect(c.lastConfirmedAt).toBe(NOW.toISOString());
    expect(() => recordAnswers(a, { pregnancy: { answer: 'not_tested' } }, DR, NOW)).toThrow();
  });
});

describe('pre-fill from the patient record', () => {
  it('offers Yes from the allergy list and conditions, marked unconfirmed and not counted as answered', () => {
    const p = patient({ allergies: ['Penicillin (rash)', 'Sulpha drugs', 'Tinidazole'], chronicConditions: ['Peptic ulcer disease', 'Asthma', 'CKD stage 3'], genotype: 'SS',
      comorbidities: [{ condition: 'G6PD deficiency', currentlyManaged: false }] });
    const f = patientFacts(p as Patient, NOW);
    const pre = prefillFromRecord(p, f);
    expect(pre.allergy_penicillin?.answer).toBe('yes');
    expect(pre.allergy_sulfonamide?.answer).toBe('yes');
    expect(pre.peptic_ulcer?.answer).toBe('yes');
    expect(pre.asthma?.answer).toBe('yes');
    expect(pre.renal?.answer).toBe('yes');
    expect(pre.g6pd?.answer).toBe('yes');
    expect(pre.sickle_cell?.source).toMatch(/SS/);
    expect(pre.allergy_other?.detail).toBe('Tinidazole');
    expect(pre.allergy_nsaid).toBeUndefined();
    // Not a completed check:
    expect(profileComplete(null, f)).toBe(false);
    // …but the screen already warns, marked "from the record".
    const r = screenMedications(null, meds('Amoxicillin'), p, NOW);
    expect(r.profileComplete).toBe(false);
    expect(r.meds[0]).toMatchObject({ status: 'contraindicated' });
    expect(r.meds[0].findings[0].fromRecord).toBe(true);
  });
  it('ignores "Nil" / "NKDA"', () => {
    expect(prefillFromRecord(patient({ allergies: ['NKDA', 'Nil known'] }))).toEqual({});
  });
});

describe('the gate and the override', () => {
  const p = patient();
  const prof = profileFor(p, { g6pd: { answer: 'yes' }, peptic_ulcer: { answer: 'yes' } });
  const result = screenMedications(prof, meds('Dapsone', 'Prednisolone'), p, NOW);
  const dap = result.meds[0];
  const pred = result.meds[1];
  const dapId = findingId(dap, dap.findings[0]);
  const predId = findingId(pred, pred.findings[0]);

  it('needs the check, the confirmation, a reason for the contraindication and a tick for the caution', () => {
    expect(gateProblems({ result: screenMedications(null, [], p, NOW), confirmed: true, reasons: {}, acknowledged: [] })[0]).toMatch(/Complete the prescribing safety check/);
    expect(gateProblems({ result, confirmed: false, reasons: {}, acknowledged: [] })[0]).toMatch(/confirmed/);
    const probs = gateProblems({ result, confirmed: true, reasons: {}, acknowledged: [] });
    expect(probs.some(x => /Dapsone: contraindicated/.test(x))).toBe(true);
    expect(probs.some(x => /Prednisolone: tick/.test(x))).toBe(true);
    expect(gateReady({ result, confirmed: true, reasons: { [dapId]: 'short' }, acknowledged: [predId] })).toBe(false);
    expect(gateReady({ result, confirmed: true, reasons: { [dapId]: 'Leprosy, specialist advice, Hb monitored' }, acknowledged: [predId] })).toBe(true);
  });

  it('writes the override on the line: reason, who, when, the finding', () => {
    const o = screenOverrides('m0', result, { [dapId]: 'Leprosy, specialist advice, Hb monitored' }, { id: 'dr1', name: 'Dr Okafor', role: 'surgeon' }, NOW);
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ kind: 'prescribing_safety', severity: 'contraindicated', reason: 'Leprosy, specialist advice, Hb monitored', byId: 'dr1', byName: 'Dr Okafor', at: NOW.toISOString() });
    expect(o[0].message).toMatch(/Dapsone: G6PD/);
    expect(screenOverrides('m1', result, {}, { id: 'dr1' }, NOW)).toEqual([]);
  });

  it('as SafetyFlags, a contraindication needs a typed reason in the prescribe form and is refused without one', () => {
    const flags = screenFlags(screenMedications(prof, [{ key: 'new:d1', name: 'Dapsone', route: 'oral' }], p, NOW));
    expect(flags[0]).toMatchObject({ kind: 'prescribing_safety', severity: 'contraindicated', lineIds: ['new:d1'] });
    expect(needsOverride(flags[0])).toBe(true);
    const base = {
      drafts: [{ id: 'd1', category: '', name: 'Dapsone', dosage: '100mg', frequency: 'daily', route: 'oral' as const, duration: '7 days', quantity: 7 }],
      patientId: 'p1', hospitalId: 'h1', prescriber: { id: 'dr1', role: 'surgeon', name: 'Dr Okafor' }, flags, now: NOW, newId: () => 'rx1',
    };
    expect(() => buildPrescription({ ...base, reasons: {} })).toThrow(/reason/);
    const rx = buildPrescription({ ...base, reasons: { [flags[0].id]: 'Leprosy, specialist advice' } });
    expect(rx.medications[0].safetyOverrides?.[0]).toMatchObject({ kind: 'prescribing_safety', reason: 'Leprosy, specialist advice' });
  });
});

describe('alerts', () => {
  it('lists the positives, and the uncertain ones apart', () => {
    const p = patient();
    const prof = profileFor(p, { g6pd: { answer: 'yes' }, allergy_sulfonamide: { answer: 'yes' }, peptic_ulcer: { answer: 'yes' } });
    expect(profileAlerts(prof, patientFacts(p as Patient, NOW)).map(a => a.text)).toEqual(['Sulpha allergy', 'G6PD deficient', 'Peptic ulcer disease']);
    const nt = profileFor(p, { g6pd: { answer: 'not_tested' } });
    expect(profileAlerts(nt, patientFacts(p as Patient, NOW))).toEqual([{ id: 'g6pd', text: 'G6PD not tested', uncertain: true }]);
    expect(prescribingAlertsText({ ...p, prescribingSafety: prof } as Patient, NOW)).toBe('Sulpha allergy · G6PD deficient · Peptic ulcer disease');
    expect(prescribingAlertsText(p as Patient, NOW)).toBe('safety check not complete');
  });
  it('elderly (75+) is worked out from the date of birth, never asked', () => {
    const old = patient({ dateOfBirth: new Date(1940, 0, 1) });
    const f = patientFacts(old as Patient, NOW);
    expect(applicableItems(f).some(i => i.id === 'elderly')).toBe(false);
    expect(profileAlerts(profileFor(old), f).map(a => a.text)).toContain('Aged 75+');
  });
});
