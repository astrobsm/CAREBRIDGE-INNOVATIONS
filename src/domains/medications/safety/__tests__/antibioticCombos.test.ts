/**
 * Antimicrobial combinations (owner 30 Dec 2026, DRAFT): duplicates, toxic
 * pairs, interactions, wrong for the infection; protocol combinations from the
 * condition reviews shown as notes. Fictional patients and values only.
 */
import { describe, expect, it } from 'vitest';
import type { Investigation } from '../../../../types';
import { abxFacts, isAbxFlag, type AbxFactsInput } from '../antibioticRules';
import {
  ANTIBIOTIC_COMBOS_CONFIRMED, comboFitFlags, comboFlags, gradeCombos, isComboFlag, protocolCombinations, protocolFor, type ComboLine,
} from '../antibioticCombos';
import { resultFlagBase } from '../resultRules';
import { needsOverride, prescribeSafety, emptyDraft } from '../../prescribe';
import { DRUG_BY_KEY, resolveDrug } from '../../../mdt/drugLexicon';
import { resolveSafetyDrug } from '../drugRules';
import { checkSafety } from '../../../mdt/reconcile';
import type { RxLine } from '../../lines';

const H = 3_600_000;
const DAY = 24 * H;
const NOW = new Date('2026-12-30T10:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
let seq = 0;
const inv = (at: string, rows: Array<[string, string, string?]>, name = 'Results'): Investigation => ({
  id: `inv-cmb-${++seq}`, patientId: 'pt-fictional-cmb', name, status: 'completed', createdAt: at, completedAt: at,
  results: rows.map(([parameter, value, unit]) => ({ parameter, value, ...(unit ? { unit } : {}), resultDate: at })),
} as unknown as Investigation);
const facts = (over: Partial<AbxFactsInput> = {}) => abxFacts({ investigations: [], temperatures: [], recordText: '', ageYears: 45, sex: 'male', ...over }, NOW);
const L = (name: string, route = 'IV', extra: Partial<ComboLine> = {}): ComboLine => ({ lineId: `cur:${name.toLowerCase().replace(/\W+/g, '-')}`, name, route, ...extra });
const of = (flags: ReturnType<typeof comboFlags>, re: RegExp) => flags.filter(f => re.test(f.id));

describe('the drug lexicon knows the new medicines', () => {
  it('resolves contraceptives, antiretrovirals, IV calcium, TB drugs and trimethoprim', () => {
    expect(resolveDrug('Microgynon 30').classes).toContain('hormonal_contraceptive');
    expect(resolveDrug('Jadelle implant').classes).toContain('hormonal_contraceptive');
    expect(resolveDrug('TLD').key).toBe('tenofovir_lamivudine_dolutegravir');
    expect(resolveDrug('Dolutegravir 50 mg').classes).toContain('antiretroviral');
    expect(resolveDrug('Calcium gluconate 10%').classes).toContain('calcium_iv');
    expect(resolveDrug('Ringer\'s lactate').classes).toContain('calcium_iv');
    expect(resolveDrug('Isoniazid 300 mg').key).toBe('isoniazid');
    expect(resolveDrug('Trimethoprim 200 mg').key).toBe('trimethoprim');
    expect(resolveDrug('Trimethoprim-sulfamethoxazole').key).toBe('cotrimoxazole');
    expect(resolveDrug('Teicoplanin').classes).toContain('glycopeptide');
  });
  it('the prescribing safety screen reads the same drugs (no second copy)', () => {
    expect(resolveSafetyDrug('Isoniazid').classes).toContain('antitubercular');
    expect(resolveSafetyDrug('Trimethoprim').key).toBe('trimethoprim');
    expect(resolveSafetyDrug('Ketoconazole').classes).toContain('azole');
  });
});

describe('protocol combinations come from the condition reviews', () => {
  it('derives the reviews\' own regimens', () => {
    const all = protocolCombinations();
    expect(all.length).toBeGreaterThan(3);
    for (const p of all) for (const k of p.keys) expect(DRUG_BY_KEY[k], k).toBeDefined();
    // Necrotising infection: ceftriaxone + metronidazole + clindamycin (against toxin).
    const nec = protocolFor(['ceftriaxone', 'metronidazole', 'clindamycin']);
    expect(nec?.source).toMatch(/Necrotising|Cellulitis|Hand/);
    // Severe beta-lactam allergy: ciprofloxacin in place of ceftriaxone (the abdominal wound review uses the same pair).
    expect(protocolFor(['ciprofloxacin', 'metronidazole'])).toBeDefined();
    expect(protocolFor(['ceftriaxone', 'metronidazole'])).toBeDefined();
    // Not a review regimen.
    expect(protocolFor(['gentamicin', 'vancomycin'])).toBeUndefined();
    expect(protocolFor(['amoxicillin_clavulanate', 'meropenem'])).toBeUndefined();
  });

  it('only drugs a review gives together count (owner 31 Dec 2026); alternatives are checked normally', () => {
    // Cellulitis by mouth: cloxacillin, or co-amoxiclav for the face, or clindamycin with a penicillin allergy — never together.
    expect(protocolFor(['cloxacillin', 'amoxicillin_clavulanate'])).toBeUndefined();
    expect(protocolFor(['cloxacillin', 'clindamycin'])).toBeUndefined();
    expect(protocolFor(['amoxicillin_clavulanate', 'clindamycin'])).toBeUndefined();
    // Every protocol set is one regimen of one engine call, so no set holds two penicillins offered as alternatives.
    for (const p of protocolCombinations()) {
      expect(p.keys.filter(k => ['cloxacillin', 'flucloxacillin', 'amoxicillin_clavulanate'].includes(k)).length, p.keys.join('+')).toBeLessThan(2);
    }
    // Given together anyway: the duplicate is a normal finding, not a protocol note.
    const flags = comboFlags([L('Cloxacillin', 'oral'), L('Co-amoxiclav', 'oral')], facts());
    expect(flags.length).toBeGreaterThan(0);
    expect(flags.every(f => !/^Protocol combination/.test(f.message))).toBe(true);
    // The cellulitis / necrotising red-flag regimen given together stays a protocol combination.
    const red = comboFlags([L('Ceftriaxone'), L('Metronidazole'), L('Clindamycin')], facts());
    expect(red.some(f => /^Protocol combination/.test(f.message))).toBe(true);
    expect(red.every(f => f.severity === 'info' || !/^Protocol combination/.test(f.message))).toBe(true);
  });

  it('shows a protocol combination as a note: no warning, no reason needed', () => {
    const flags = comboFlags([L('Ceftriaxone'), L('Metronidazole'), L('Clindamycin')], facts());
    expect(flags.length).toBeGreaterThan(0);
    for (const f of flags) {
      expect(f.severity).toBe('info');
      expect(f.message).toMatch(/^Protocol combination: /);
      expect(needsOverride(f)).toBe(false);
    }
  });
});

describe('duplicate cover (amber, a reason to continue)', () => {
  it('two beta-lactams', () => {
    const f = of(comboFlags([L('Amoxicillin', 'oral'), L('Cefuroxime', 'oral')], facts()), /betalactam_overlap/);
    expect(f).toHaveLength(2);
    expect(f.every(x => x.severity === 'caution' && needsOverride(x))).toBe(true);
  });
  it('double anaerobic cover: metronidazole with co-amoxiclav, pip-taz or a carbapenem', () => {
    for (const other of ['Co-amoxiclav', 'Piperacillin-tazobactam', 'Meropenem']) {
      const f = of(comboFlags([L('Metronidazole'), L(other)], facts()), /anaerobe_overlap/);
      expect(f.length, other).toBe(2);
      expect(f[0].severity).toBe('caution');
    }
  });
  it('two quinolones and two macrolides', () => {
    expect(of(comboFlags([L('Ciprofloxacin', 'oral'), L('Levofloxacin', 'oral')], facts({ investigations: [inv(ago(1), [['QTc', '410', 'ms']], 'ECG')] })), /duplicate-quinolone/).length).toBe(2);
    expect(of(comboFlags([L('Azithromycin', 'oral'), L('Clarithromycin', 'oral')], facts()), /duplicate-macrolide/).length).toBe(2);
  });
});

describe('toxic pairs', () => {
  it('vancomycin + gentamicin: red without a level in 7 days, amber with one', () => {
    const lines = [L('Vancomycin'), L('Gentamicin')];
    const red = of(comboFlags(lines, facts()), /aminoglycoside_vancomycin/);
    expect(red[0].severity).toBe('major');
    expect(red[0].message).toMatch(/No vancomycin or aminoglycoside level/);
    const amber = of(comboFlags(lines, facts({ investigations: [inv(ago(2), [['Vancomycin trough level', '12', 'mg/L']])] })), /aminoglycoside_vancomycin/);
    expect(amber[0].severity).toBe('caution');
  });
  it('vancomycin + piperacillin-tazobactam: amber (kidney)', () => {
    const f = of(comboFlags([L('Vancomycin'), L('Tazocin')], facts()), /vancomycin_piperacillin/);
    expect(f[0].severity).toBe('caution');
    expect(f[0].message).toMatch(/kidney/i);
  });
  it('QT pair: red when the QTc is unknown or long, amber when a recent QTc is normal', () => {
    const lines = [L('Clarithromycin', 'oral'), L('Ondansetron')];
    expect(of(comboFlags(lines, facts()), /qt_combination/)[0].severity).toBe('major');
    expect(of(comboFlags(lines, facts({ investigations: [inv(ago(3), [['QTc', '420', 'ms']], 'ECG')] })), /qt_combination/)[0].severity).toBe('caution');
    expect(of(comboFlags(lines, facts({ investigations: [inv(ago(3), [['QTc', '480', 'ms']], 'ECG')] })), /qt_combination/)[0].severity).toBe('major');
    // Sex not recorded: the lower limit (450 ms) is used, never assumed.
    expect(of(comboFlags(lines, facts({ sex: null, investigations: [inv(ago(3), [['QTc', '460', 'ms']], 'ECG')] })), /qt_combination/)[0].severity).toBe('major');
    expect(of(comboFlags(lines, facts({ sex: 'female', investigations: [inv(ago(3), [['QTc', '460', 'ms']], 'ECG')] })), /qt_combination/)[0].severity).toBe('caution');
    // An old QTc does not count.
    expect(of(comboFlags(lines, facts({ investigations: [inv(ago(40), [['QTc', '420', 'ms']], 'ECG')] })), /qt_combination/)[0].severity).toBe('major');
  });
  it('linezolid + an SSRI: red', () => {
    const f = of(comboFlags([L('Linezolid', 'oral'), L('Sertraline', 'oral')], facts()), /antidepressant_maoi/);
    expect(f[0].severity).toBe('major');
  });
  it('a medicine with no antimicrobial is not a combination finding', () => {
    expect(comboFlags([L('Ibuprofen', 'oral'), L('Diclofenac', 'oral')], facts())).toEqual([]);
  });
});

describe('interactions (amber unless the shared engine already rates them major)', () => {
  it('rifampicin with a contraceptive pill, an antiretroviral, an azole', () => {
    expect(of(comboFlags([L('Rifampicin', 'oral'), L('Microgynon', 'oral')], facts()), /rifampicin_contraceptive/)[0].severity).toBe('caution');
    expect(of(comboFlags([L('Rifampicin', 'oral'), L('Dolutegravir', 'oral')], facts()), /rifampicin_antiretroviral/)[0].action).toMatch(/twice daily/);
    expect(of(comboFlags([L('Rifampicin', 'oral'), L('Fluconazole', 'oral')], facts()), /rifampicin_azole/)[0].severity).toBe('caution');
  });
  it('rifampicin with isoniazid is the usual TB combination: a liver note', () => {
    const f = of(comboFlags([L('Rifampicin', 'oral'), L('Isoniazid', 'oral')], facts()), /rifampicin_tb/);
    expect(f[0].severity).toBe('info');
  });
  it('clarithromycin with atorvastatin; trimethoprim with an ACE inhibitor; trimethoprim with methotrexate', () => {
    expect(of(comboFlags([L('Clarithromycin', 'oral'), L('Atorvastatin', 'oral')], facts()), /atorvastatin_macrolide/)[0].severity).toBe('caution');
    expect(of(comboFlags([L('Trimethoprim', 'oral'), L('Lisinopril', 'oral')], facts()), /cotrimoxazole_potassium/)[0].message).toMatch(/Hyperkalaemia/);
    expect(of(comboFlags([L('Trimethoprim', 'oral'), L('Methotrexate', 'oral')], facts()), /methotrexate_cotrimoxazole/)).toHaveLength(2);
  });
  it('warfarin with metronidazole stays red (the shared engine rates it major)', () => {
    const f = of(comboFlags([L('Warfarin', 'oral'), L('Metronidazole', 'oral')], facts()), /warfarin_antimicrobial/);
    expect(f[0].severity).toBe('major');
    expect(f.map(x => x.lineIds[0]).sort()).toEqual(['cur:metronidazole', 'cur:warfarin']);
  });
});

describe('one finding per line, saved once', () => {
  it('ids carry the medicines, not the screen, so a reason saved on the tab holds on the chart', () => {
    const tab = comboFlags([L('Amoxicillin', 'oral'), L('Cefuroxime', 'oral')], facts());
    const chart = comboFlags([
      { lineId: 'mar:row-1', name: 'Amoxicillin', route: 'oral' },
      { lineId: 'mar:row-2', name: 'Cefuroxime', route: 'oral' },
    ], facts());
    expect(tab.map(f => resultFlagBase(f.id)).sort()).toEqual(chart.map(f => resultFlagBase(f.id)).sort());
    for (const f of tab) {
      expect(f.kind).toBe('lab_result');
      expect(isComboFlag(f)).toBe(true);
      expect(isAbxFlag(f)).toBe(true);
    }
  });
  it('a stronger finding for the same medicines asks again', () => {
    const lines = [L('Vancomycin'), L('Gentamicin')];
    const amber = comboFlags(lines, facts({ investigations: [inv(ago(2), [['Gentamicin level', '1.2', 'mg/L']])] }));
    const red = comboFlags(lines, facts());
    expect(resultFlagBase(amber[0].id)).not.toBe(resultFlagBase(red[0].id));
  });
});

describe('wrong for the infection', () => {
  it('no anaerobic cover for Fournier\'s gangrene, a bite, a necrotising infection or a diabetic foot', () => {
    for (const recordText of ['Fournier\'s gangrene', 'Dog bite, left hand', 'Necrotising fasciitis', 'Infected diabetic foot ulcer']) {
      const f = comboFitFlags([L('Ceftriaxone'), L('Gentamicin')], facts({ recordText }));
      expect(f.some(x => /No anaerobic cover/.test(x.message)), recordText).toBe(true);
    }
    expect(comboFitFlags([L('Ceftriaxone'), L('Metronidazole')], facts({ recordText: 'Fournier\'s gangrene' }))).toEqual([]);
    // By the indication recorded on the line.
    expect(comboFitFlags([L('Cefuroxime', 'oral', { indication: 'dfu_soft_tissue' })], facts()).length).toBe(1);
  });
  it('a child: BNF for Children wording, no adult dose', () => {
    const f = comboFitFlags([L('Ceftriaxone')], facts({ ageYears: 6, recordText: 'Dog bite' }));
    expect(f[0].action).toMatch(/BNF for Children/);
    expect(f[0].action).not.toMatch(/\d+\s*(mg|g)\b/);
  });
  it('MRSA grown in the last 30 days and none of the antibiotics covers it', () => {
    const culture = inv(ago(3), [['Organism(s) isolated', 'MRSA (methicillin-resistant Staphylococcus aureus)'], ['Sensitive to', 'Vancomycin, Doxycycline'], ['Resistant to', 'Cloxacillin']], 'Wound swab MCS');
    const f = comboFitFlags([L('Ceftriaxone'), L('Metronidazole')], facts({ investigations: [culture] }));
    expect(f.some(x => /grew MRSA/.test(x.message))).toBe(true);
    expect(comboFitFlags([L('Ceftriaxone'), L('Vancomycin')], facts({ investigations: [culture] })).some(x => /MRSA/.test(x.message))).toBe(false);
    // An old culture does not count.
    const old = inv(ago(45), [['Organism(s) isolated', 'MRSA'], ['Sensitive to', 'Vancomycin']], 'Wound swab MCS');
    expect(comboFitFlags([L('Ceftriaxone'), L('Metronidazole')], facts({ investigations: [old] })).some(x => /MRSA/.test(x.message))).toBe(false);
  });
  it('every antibiotic by mouth when sepsis is recorded', () => {
    const f = comboFitFlags([L('Amoxicillin', 'oral'), L('Metronidazole', 'oral')], facts({ recordText: 'Sepsis, source unknown' }));
    expect(f.some(x => /by mouth/.test(x.message))).toBe(true);
    expect(comboFitFlags([L('Ceftriaxone', 'IV'), L('Metronidazole', 'oral')], facts({ recordText: 'Sepsis' })).some(x => /by mouth/.test(x.message))).toBe(false);
    // The route not recorded is not assumed to be by mouth.
    expect(comboFitFlags([{ lineId: 'cur:x', name: 'Amoxicillin' }], facts({ recordText: 'Sepsis' })).some(x => /by mouth/.test(x.message))).toBe(false);
  });
  it('ceftriaxone with IV calcium in a newborn: red; date of birth missing: amber; older: nothing', () => {
    const lines = [L('Ceftriaxone'), L('Calcium gluconate')];
    const newborn = comboFitFlags(lines, facts({ ageYears: 0, dateOfBirth: ago(10) }));
    expect(newborn[0].severity).toBe('major');
    expect(newborn[0].action).toMatch(/cefotaxime/);
    expect(comboFitFlags(lines, facts({ ageYears: null }))[0].severity).toBe('caution');
    expect(comboFitFlags(lines, facts({ ageYears: 0, dateOfBirth: ago(200), dobEstimated: true }))[0].severity).toBe('caution');
    expect(comboFitFlags(lines, facts({ ageYears: 0, dateOfBirth: ago(40) }))).toEqual([]);
    expect(comboFitFlags([L('Ceftriaxone'), L('Calcium gluconate', 'oral')], facts({ ageYears: 0, dateOfBirth: ago(10) }))).toEqual([]);
    // The app's own route words.
    expect(comboFitFlags([L('Ceftriaxone', 'intravenous'), L('Calcium gluconate', 'central intravenous')], facts({ ageYears: 0, dateOfBirth: ago(10) }))[0].severity).toBe('major');
    expect(comboFitFlags([L('Amoxicillin', 'nasogastric'), L('Metronidazole', 'rectal')], facts({ recordText: 'Sepsis' })).some(x => /by mouth/.test(x.message))).toBe(true);
    expect(comboFitFlags([L('Amoxicillin', 'oral'), L('Gentamicin', 'intramuscular')], facts({ recordText: 'Sepsis' })).some(x => /by mouth/.test(x.message))).toBe(false);
  });
});

describe('the prescription form', () => {
  const cur = (key: string, name: string, route = 'IV') => ({ key, startedAt: new Date(ago(1)), med: { name, route, dosage: '1 g', frequency: 'daily' } } as unknown as RxLine);
  it('grades the new line\'s combination and asks for the reason, amber included', () => {
    const d = { ...emptyDraft('d1'), name: 'Metronidazole', route: 'intravenous' as const };
    const lines: ComboLine[] = [{ lineId: 'cur:k1', name: 'Co-amoxiclav', route: 'IV' }, { lineId: 'new:d1', name: 'Metronidazole', route: 'IV' }];
    const flags = gradeCombos(prescribeSafety([d], [cur('k1', 'Co-amoxiclav')], { allergies: [] }), lines, facts());
    const f = flags.find(x => /anaerobe_overlap/.test(x.id))!;
    expect(f.abxCombo).toBe(true);
    expect(f.severity).toBe('caution');
    expect(needsOverride(f)).toBe(true);
  });
  it('leaves a medicine pair with no antimicrobial as it was', () => {
    const flags = checkSafety([
      { id: 'a', action: 'continue', drug: 'Ibuprofen' }, { id: 'b', action: 'start', drug: 'Warfarin' },
    ], { allergies: [] });
    const graded = gradeCombos(flags, [{ lineId: 'a', name: 'Ibuprofen' }, { lineId: 'b', name: 'Warfarin' }], facts());
    expect(graded).toEqual(flags);
  });
});

describe('draft status', () => {
  it('the combination rules are owner-confirmed (31 Dec 2026)', () => {
    expect(ANTIBIOTIC_COMBOS_CONFIRMED).toBe(true);
  });
});
