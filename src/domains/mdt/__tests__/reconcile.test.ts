/**
 * MDT medication harmonisation: the reconciliation engine and its safety
 * checks (src/domains/mdt/reconcile.ts, safetyRules.ts, drugLexicon.ts).
 */
import { describe, it, expect } from 'vitest';
import { reconcile, checkSafety, finalLines, approvalProblems, type CheckLine } from '../reconcile';
import { INTERACTION_RULES } from '../safetyRules';
import { resolveDrug, cleanName } from '../drugLexicon';
import { parseDose, frequencyCode, durationDays, sameDose } from '../medParse';
import type { CurrentMed } from '../currentMeds';
import type { Harmonisation, MdtPrescriptionLine } from '../records';

const ADULT: Harmonisation['basis'] = { allergies: [], ageYears: 45, weightKg: 70 };

const cur = (drug: string, dose?: string, route = 'oral', frequency?: string): CurrentMed => ({
  key: resolveDrug(drug).key, drug: resolveDrug(drug).known ? resolveDrug(drug).label : drug, dose, route, frequency,
  sources: [{ kind: 'prescription', id: 'rx1', label: 'Prescription 20 Nov 2026' }], conflicts: [],
});
let n = 0;
const rx = (action: MdtPrescriptionLine['action'], drug: string, dose?: string, route = 'oral', frequency?: string, extra: Partial<MdtPrescriptionLine> = {}): MdtPrescriptionLine =>
  ({ id: `m${++n}`, action, drug, dose, route, frequency, ...extra });
const line = (drug: string, action: CheckLine['action'] = 'start', dose = '1 tab', route = 'oral', frequency = 'od'): CheckLine =>
  ({ id: `l:${drug}`, action, drug, dose, route, frequency });
const flagIds = (fs: { id: string }[]) => fs.map(f => f.id);

describe('drug names', () => {
  it('maps brands and written forms to one generic key', () => {
    expect(resolveDrug('Tab. Augmentin 625mg').key).toBe('amoxicillin_clavulanate');
    expect(resolveDrug('amoxicillin/clavulanate').key).toBe('amoxicillin_clavulanate');
    expect(resolveDrug('Amoxicillin 500mg caps').key).toBe('amoxicillin');
    expect(resolveDrug('Inj Rocephin 1g').key).toBe('ceftriaxone');
    expect(resolveDrug('Flagyl').key).toBe('metronidazole');
    expect(resolveDrug('Septrin').key).toBe('cotrimoxazole');
    expect(resolveDrug('Clexane 40mg sc').key).toBe('enoxaparin');
    expect(resolveDrug('Voltaren gel').key).toBe('diclofenac');
    const u = resolveDrug('Herbal mixture X');
    expect(u.known).toBe(false);
    expect(u.key).toBe('unknown:herbal mixture x');
    expect(cleanName('Tab Paracetamol 1g PO')).toBe('paracetamol');
  });

  it('reads doses, frequencies and durations as written', () => {
    expect(parseDose('1g').mg).toBe(1000);
    expect(parseDose('500 mg').mg).toBe(500);
    expect(parseDose('15mg/kg').mgPerKg).toBe(15);
    expect(parseDose('10 units').units).toBe(10);
    expect(sameDose('1g', '1000mg')).toBe(true);
    expect(frequencyCode('8 hourly')).toBe('tds');
    expect(frequencyCode('twice daily')).toBe('bd');
    expect(frequencyCode('qds')).toBe('qds');
    expect(frequencyCode('when needed')).toBe('prn');
    expect(durationDays('x5/7')).toBe(5);
    expect(durationDays('2/52')).toBe(14);
    expect(durationDays('ongoing')).toBeUndefined();
  });
});

describe('reconcile: continue / start / stop / change', () => {
  const current = [cur('Paracetamol', '1g', 'oral', 'tds'), cur('Diclofenac', '50mg', 'oral', 'bd'), cur('Omeprazole', '20mg', 'oral', 'od')];
  const p = reconcile({
    current,
    mdt: [rx('change', 'Paracetamol', '1g', 'oral', 'qds'), rx('stop', 'Diclofenac'), rx('start', 'Amlodipine', '5mg', 'oral', 'od')],
    basis: ADULT, mdtLabel: 'Cardiology, Dr Eze',
  });
  const byDrug = Object.fromEntries(p.lines.map(l => [l.drug, l]));

  it('proposes a change with the values before, and flags the difference', () => {
    expect(byDrug.Paracetamol.action).toBe('change');
    expect(byDrug.Paracetamol.before).toMatchObject({ dose: '1g', frequency: 'tds' });
    expect(byDrug.Paracetamol.frequency).toBe('qds');
    expect(byDrug.Paracetamol.reason).toMatch(/frequency tds → qds/);
    expect(p.flags.find(f => f.kind === 'dose_difference')?.message).toMatch(/frequency tds → qds/);
  });

  it('stops what the MDT stopped, starts what it started, and continues the rest', () => {
    expect(byDrug.Diclofenac.action).toBe('stop');
    expect(byDrug.Amlodipine).toMatchObject({ action: 'start', sources: [] });
    expect(byDrug.Amlodipine.reason).toMatch(/Cardiology, Dr Eze/);
    expect(byDrug.Omeprazole.action).toBe('continue');
    expect(byDrug.Omeprazole.reason).toMatch(/not mentioned in the MDT review/);
    expect(byDrug.Omeprazole.sources[0].label).toBe('Prescription 20 Nov 2026');
  });

  it('an MDT stop for a medicine not on the list is a note, not a line', () => {
    const q = reconcile({ current: [], mdt: [rx('stop', 'Warfarin')], basis: ADULT });
    expect(q.lines).toHaveLength(0);
    expect(q.flags[0]).toMatchObject({ kind: 'unmatched', severity: 'info' });
  });

  it('"continue" with no dose keeps the current values', () => {
    const q = reconcile({ current: [cur('Amlodipine', '10mg', 'oral', 'od')], mdt: [rx('continue', 'Norvasc', undefined, '', undefined)], basis: ADULT });
    expect(q.lines[0]).toMatchObject({ action: 'continue', dose: '10mg', frequency: 'od' });
  });

  it('flags an unreadable scanned line', () => {
    const q = reconcile({ current: [], mdt: [rx('start', 'Cipro??', '500mg', 'oral', 'bd', { unreadable: true })], basis: ADULT });
    expect(q.flags.some(f => f.kind === 'unreadable' && f.severity === 'caution')).toBe(true);
  });
});

describe('duplicates', () => {
  it('same drug by another name: "start Augmentin" when already on co-amoxiclav is not started twice', () => {
    const p = reconcile({ current: [cur('Co-amoxiclav', '625mg', 'oral', 'bd')], mdt: [rx('start', 'Augmentin', '625mg', 'oral', 'bd')], basis: ADULT });
    expect(p.lines).toHaveLength(1);
    expect(p.lines[0].action).toBe('continue');
    expect(p.flags.find(f => f.kind === 'duplicate_drug')?.message).toMatch(/already on it/);
  });

  it('same drug, new dose: proposed as a change of the existing prescription', () => {
    const p = reconcile({ current: [cur('Co-amoxiclav', '625mg', 'oral', 'bd')], mdt: [rx('start', 'Augmentin', '1g', 'oral', 'bd')], basis: ADULT });
    expect(p.lines[0].action).toBe('change');
    expect(p.flags.find(f => f.kind === 'duplicate_drug')?.action).toMatch(/change of the existing prescription/);
  });

  it('same class: a second NSAID is a major duplication', () => {
    const p = reconcile({ current: [cur('Diclofenac', '50mg', 'oral', 'tds')], mdt: [rx('start', 'Ibuprofen', '400mg', 'oral', 'tds')], basis: ADULT });
    const dup = p.flags.find(f => f.kind === 'duplicate_class');
    expect(dup).toMatchObject({ severity: 'major', newWithMdt: true });
    expect(dup!.message).toMatch(/Two NSAID medicines: (Ibuprofen \+ Diclofenac|Diclofenac \+ Ibuprofen)\./);
  });

  it('two sources disagreeing on one medicine are flagged', () => {
    const c = cur('Metformin', '500mg', 'oral', 'bd');
    c.conflicts.push({ source: { kind: 'drug_history', label: 'Drug history (clerking) 2 Nov 2026' }, dose: '1g', frequency: 'bd' });
    const p = reconcile({ current: [c], mdt: [], basis: ADULT });
    expect(p.flags.find(f => f.id === 'duplicate_drug:sources:metformin')?.message).toMatch(/recorded differently/);
  });
});

describe('every interaction rule fires on an example', () => {
  const EXAMPLES: Record<string, string[]> = {
    anticoagulant_nsaid: ['Enoxaparin', 'Diclofenac'],
    anticoagulant_antiplatelet: ['Warfarin', 'Clopidogrel'],
    antiplatelet_nsaid: ['Aspirin', 'Ibuprofen'],
    warfarin_antimicrobial: ['Warfarin', 'Metronidazole'],
    warfarin_inducer: ['Warfarin', 'Carbamazepine'],
    triple_whammy: ['Ibuprofen', 'Lisinopril', 'Furosemide'],
    nsaid_raas: ['Diclofenac', 'Losartan'],
    nsaid_diuretic: ['Diclofenac', 'Hydrochlorothiazide'],
    aminoglycoside_loop: ['Gentamicin', 'Furosemide'],
    aminoglycoside_vancomycin: ['Gentamicin', 'Vancomycin'],
    aminoglycoside_nsaid: ['Gentamicin', 'Ketorolac'],
    dual_raas: ['Lisinopril', 'Losartan'],
    serotonergic_opioid_antidepressant: ['Tramadol', 'Fluoxetine'],
    antidepressant_maoi: ['Sertraline', 'Linezolid'],
    opioid_benzodiazepine: ['Morphine', 'Diazepam'],
    opioid_gabapentinoid: ['Morphine', 'Pregabalin'],
    ksparing_raas: ['Spironolactone', 'Lisinopril'],
    ksparing_ksupplement: ['Spironolactone', 'Slow-K'],
    raas_ksupplement: ['Losartan', 'Potassium chloride'],
    cotrimoxazole_potassium: ['Septrin', 'Lisinopril'],
    qt_combination: ['Ciprofloxacin', 'Ondansetron'],
    metformin_contrast: ['Metformin', 'Iodinated contrast'],
    steroid_hypoglycaemic: ['Prednisolone', 'Insulin'],
    hypoglycaemic_quinolone: ['Glibenclamide', 'Levofloxacin'],
    sulfonylurea_cotrimoxazole: ['Gliclazide', 'Co-trimoxazole'],
    steroid_nsaid: ['Dexamethasone', 'Diclofenac'],
    clopidogrel_ppi: ['Clopidogrel', 'Omeprazole'],
    methotrexate_cotrimoxazole: ['Methotrexate', 'Septrin'],
    methotrexate_nsaid: ['Methotrexate', 'Naproxen'],
    digoxin_amiodarone: ['Digoxin', 'Amiodarone'],
    digoxin_loop: ['Digoxin', 'Furosemide'],
    quinolone_theophylline: ['Ciprofloxacin', 'Aminophylline'],
    simvastatin_macrolide: ['Simvastatin', 'Clarithromycin'],
    simvastatin_amiodarone: ['Simvastatin', 'Amiodarone'],
    allopurinol_azathioprine: ['Allopurinol', 'Azathioprine'],
    nitrate_pde5: ['GTN', 'Sildenafil'],
    lithium_nsaid_raas_diuretic: ['Lithium', 'Ibuprofen'],
    vancomycin_piperacillin: ['Vancomycin', 'Tazocin'],
    atorvastatin_macrolide: ['Atorvastatin', 'Clarithromycin'],
    betalactam_overlap: ['Amoxicillin', 'Ceftriaxone'],
    betalactam_overlap_carbapenem: ['Ceftriaxone', 'Meropenem'],
    anaerobe_overlap: ['Metronidazole', 'Augmentin'],
    anaerobe_overlap_pair: ['Metronidazole', 'Clindamycin'],
    rifampicin_azole: ['Rifampicin', 'Fluconazole'],
    rifampicin_contraceptive: ['Rifampicin', 'Microgynon'],
    rifampicin_antiretroviral: ['Rifampicin', 'Dolutegravir'],
    rifampicin_tb: ['Rifampicin', 'Isoniazid'],
  };

  it('has an example for every rule', () => {
    expect(INTERACTION_RULES.map(r => r.id).filter(id => !EXAMPLES[id])).toEqual([]);
  });

  for (const rule of INTERACTION_RULES) {
    it(rule.id, () => {
      const drugs = EXAMPLES[rule.id];
      const flags = checkSafety(drugs.map(d => line(d)), ADULT);
      const f = flags.find(x => x.id.startsWith(`interaction:${rule.id}:`));
      expect(f, `${rule.id} with ${drugs.join(' + ')}: ${flagIds(flags).join(' | ')}`).toBeTruthy();
      expect(f!.severity).toBe(rule.severity);
      expect(f!.action).toBe(rule.action);
    });
  }

  it('the triple whammy replaces its pair warnings for the same drugs', () => {
    const flags = checkSafety([line('Ibuprofen'), line('Lisinopril'), line('Furosemide')], ADULT);
    expect(flags.some(f => f.id.startsWith('interaction:triple_whammy:'))).toBe(true);
    expect(flags.some(f => f.id.startsWith('interaction:nsaid_raas:'))).toBe(false);
    expect(flags.some(f => f.id.startsWith('interaction:nsaid_diuretic:'))).toBe(false);
  });

  it('a stopped medicine takes no part', () => {
    const flags = checkSafety([line('Warfarin', 'continue'), line('Diclofenac', 'stop')], ADULT);
    expect(flags.some(f => f.kind === 'interaction')).toBe(false);
  });

  it('a topical medicine takes no part in systemic interactions', () => {
    const flags = checkSafety([line('Warfarin', 'continue'), { ...line('Diclofenac gel'), route: 'topical' }], ADULT);
    expect(flags.some(f => f.kind === 'interaction')).toBe(false);
  });

  it('marks whether the MDT brought the problem in', () => {
    const p = reconcile({ current: [cur('Warfarin', '5mg', 'oral', 'od')], mdt: [rx('start', 'Flagyl', '400mg', 'oral', 'tds')], basis: ADULT });
    const f = p.flags.find(x => x.id.startsWith('interaction:warfarin_antimicrobial:'))!;
    expect(f).toMatchObject({ severity: 'major', newWithMdt: true });
    expect(f.message).toMatch(/Warfarin \+ Metronidazole/);
  });
});

describe('allergies, with class cross-reactivity', () => {
  const withAllergy = (allergies: string[], drugs: string[]) => checkSafety(drugs.map(d => line(d)), { ...ADULT, allergies }).filter(f => f.kind === 'allergy');

  it('penicillin allergy: a penicillin is contraindicated, a cephalosporin or carbapenem cross-reacts', () => {
    const fs = withAllergy(['Penicillin (rash)'], ['Augmentin', 'Ceftriaxone', 'Meropenem', 'Metronidazole']);
    expect(fs.find(f => f.lineIds[0] === 'l:Augmentin')?.severity).toBe('contraindicated');
    expect(fs.find(f => f.lineIds[0] === 'l:Ceftriaxone')).toMatchObject({ severity: 'caution' });
    expect(fs.find(f => f.lineIds[0] === 'l:Ceftriaxone')!.message).toMatch(/cross-react/);
    expect(fs.find(f => f.lineIds[0] === 'l:Meropenem')?.severity).toBe('caution');
    expect(fs.some(f => f.lineIds[0] === 'l:Metronidazole')).toBe(false);
  });

  it('allergy to one penicillin rules out the class', () => {
    const fs = withAllergy(['amoxicillin'], ['Cloxacillin']);
    expect(fs[0]).toMatchObject({ severity: 'contraindicated' });
  });

  it('sulfonamide allergy and co-trimoxazole', () => {
    expect(withAllergy(['Sulpha drugs'], ['Septrin'])[0]?.severity).toBe('contraindicated');
  });

  it('NSAID allergy: other NSAIDs and aspirin, not clopidogrel', () => {
    const fs = withAllergy(['Diclofenac'], ['Diclofenac', 'Ibuprofen', 'Aspirin', 'Clopidogrel']);
    expect(fs.filter(f => f.severity === 'contraindicated').map(f => f.lineIds[0]).sort()).toEqual(['l:Aspirin', 'l:Diclofenac', 'l:Ibuprofen']);
  });

  it('a topical medicine still counts for allergy', () => {
    // Silver sulfadiazine on a burn in a patient with a sulfonamide allergy.
    const fs = checkSafety([{ ...line('Flamazine cream'), route: 'topical' }], { ...ADULT, allergies: ['sulfa'] }).filter(f => f.kind === 'allergy');
    expect(fs[0]?.severity).toBe('contraindicated');
    const direct = checkSafety([{ ...line('Augmentin'), route: 'topical' }], { ...ADULT, allergies: ['penicillin'] }).filter(f => f.kind === 'allergy');
    expect(direct[0]?.severity).toBe('contraindicated');
  });
});

describe('kidney and liver', () => {
  it('eGFR bands', () => {
    const fs = checkSafety([line('Metformin', 'continue'), line('Ibuprofen'), line('Enoxaparin')], { ...ADULT, egfr: 25 });
    expect(fs.find(f => f.id === 'renal:l:Metformin')?.severity).toBe('contraindicated');
    expect(fs.find(f => f.id === 'renal:l:Ibuprofen')?.severity).toBe('major');
    expect(fs.find(f => f.id === 'renal:l:Enoxaparin')?.severity).toBe('major');
    const mid = checkSafety([line('Metformin', 'continue')], { ...ADULT, egfr: 40 });
    expect(mid.find(f => f.id === 'renal:l:Metformin')?.severity).toBe('caution');
    expect(checkSafety([line('Metformin', 'continue')], { ...ADULT, egfr: 80 }).some(f => f.kind === 'renal')).toBe(false);
  });

  it('liver concern', () => {
    const fs = checkSafety([line('Paracetamol')], { ...ADULT, hepaticConcern: 'ALT 210' });
    expect(fs.find(f => f.kind === 'hepatic')?.message).toMatch(/maximum 2 g a day/);
  });
});

describe('children: weight-based, never above the adult dose', () => {
  const CHILD = { allergies: [], ageYears: 6, weightKg: 20 };
  it('above the weight-based dose is major', () => {
    const fs = checkSafety([{ ...line('Paracetamol'), dose: '500mg' }], CHILD);
    const f = fs.find(x => x.kind === 'child_dose')!;
    expect(f.severity).toBe('major');
    expect(f.action).toMatch(/200–300 mg/);
  });
  it('above the adult dose is contraindicated', () => {
    const fs = checkSafety([{ ...line('Paracetamol'), dose: '1.5g' }], CHILD);
    expect(fs.find(x => x.kind === 'child_dose')?.severity).toBe('contraindicated');
  });
  it('a dose in range, or written per kg, passes', () => {
    expect(checkSafety([{ ...line('Paracetamol'), dose: '300mg' }], CHILD).some(x => x.kind === 'child_dose')).toBe(false);
    expect(checkSafety([{ ...line('Paracetamol'), dose: '15mg/kg' }], CHILD).some(x => x.kind === 'child_dose')).toBe(false);
  });
  it('a per-kg dose that works out above the adult dose is caught', () => {
    // 15 mg/kg × 80 kg = 1200 mg in a 15-year-old.
    const fs = checkSafety([{ ...line('Paracetamol'), dose: '15mg/kg' }], { allergies: [], ageYears: 15, weightKg: 80 });
    expect(fs.find(x => x.kind === 'child_dose')?.severity).toBe('contraindicated');
  });
  it('no weight: the check cannot be done, and says so', () => {
    const fs = checkSafety([line('Ibuprofen')], { allergies: [], ageYears: 4 });
    expect(fs.find(x => x.id === 'child_dose:no_weight')?.severity).toBe('caution');
  });
  it('adults are not checked against children’s doses', () => {
    expect(checkSafety([{ ...line('Paracetamol'), dose: '1g' }], ADULT).some(x => x.kind === 'child_dose')).toBe(false);
  });
});

describe('glucose', () => {
  it('a steroid started in a patient on metformin: interaction and monitoring note', () => {
    const p = reconcile({ current: [cur('Metformin', '500mg', 'oral', 'bd')], mdt: [rx('start', 'Prednisolone', '40mg', 'oral', 'od')], basis: ADULT });
    expect(p.flags.some(f => f.id.startsWith('interaction:steroid_hypoglycaemic:'))).toBe(true);
    expect(p.flags.find(f => f.kind === 'glucose')?.action).toMatch(/capillary glucose/);
  });
});

describe('the doctor’s decisions', () => {
  const p = reconcile({
    current: [cur('Paracetamol', '1g', 'oral', 'tds'), cur('Diclofenac', '50mg', 'oral', 'bd')],
    mdt: [rx('stop', 'Diclofenac'), rx('start', 'Amlodipine', '5mg', 'oral', 'od'), rx('change', 'Paracetamol', '1g', 'oral', 'qds')],
    basis: ADULT,
  });
  const id = (drug: string) => p.lines.find(l => l.drug === drug)!.id;

  it('every proposed change needs a decision', () => {
    expect(approvalProblems(p.lines, [])).toHaveLength(3);
  });

  it('reject a start: left out; reject a stop: continues as before; edit: the edited values', () => {
    const f = finalLines(p.lines, [
      { lineId: id('Amlodipine'), decision: 'rejected' },
      { lineId: id('Diclofenac'), decision: 'rejected' },
      { lineId: id('Paracetamol'), decision: 'edited', edited: { frequency: '6 hourly' } },
    ]);
    expect(f.some(x => x.drug === 'Amlodipine')).toBe(false);
    expect(f.find(x => x.drug === 'Diclofenac')).toMatchObject({ action: 'continue', dose: '50mg', frequency: 'bd' });
    expect(f.find(x => x.drug === 'Paracetamol')).toMatchObject({ action: 'change', frequency: '6 hourly', edited: true });
  });

  it('a line without a route cannot be approved', () => {
    const q = reconcile({ current: [], mdt: [rx('start', 'Amlodipine', '5mg', '', 'od')], basis: ADULT });
    expect(approvalProblems(q.lines, [{ lineId: q.lines[0].id, decision: 'accepted' }])).toEqual(['Amlodipine: give the route']);
  });
});
