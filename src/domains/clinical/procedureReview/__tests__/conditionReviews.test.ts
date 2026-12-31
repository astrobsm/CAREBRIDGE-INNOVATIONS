/**
 * Condition reviews (stage 1: the shared base + the diabetic foot ulcer
 * review). Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ReviewPatient } from '../types';
import { getModule, PROCEDURE_MODULES } from '../registry';
import { planLines } from '../planBuilder';
import { adult, contextFor, planFor } from './fixtures';
import { enoxaparinProphylaxisDose } from '../condition/vte';
import { cockcroftGault, readConditionInputs, effectiveAllergy, type ConditionInputs } from '../condition/inputs';
import { conditionHydration } from '../condition/hydration';
import { conditionMeals } from '../condition/nutrition';
import { conditionAnalgesia } from '../condition/analgesia';
import { CONDITION_DRUG_IDS } from '../condition/rx';
import { CONDITION_REVIEWS, conditionReviewLinks } from '../condition/catalog';
import { liveSections } from '../condition/livePlan';
import { DFU_MODULE_ID, diabeticFootUlcerReview as dfu, dfuDiagnoses } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';
import { dfuAntibiotics, type DfuAntibioticInput } from '../procedures/limb_hand_burns/dfuAntibiotics';
import { flattenPlan } from '../../scribe/planItems';
import { BNF_DRUG_DATABASE } from '../../../../data/bnfDrugDatabase';
import { decodeIcd } from '../../../../data/icd10cm/icd10cm';
import { ICD10CM_PACKED } from '../../../../data/icd10cm/icd10cm.data';
import { hubModuleLinks } from '../../../patients/patientHubLinks';

const D = (x: string) => `${DFU_MODULE_ID}.${x}`;
const texts = (a: EncounterAnswers, p: ReviewPatient = adult()) => planLines(planFor(dfu, 'wound_review', a, p).plan).map(l => l.line);
const has = (a: EncounterAnswers, re: RegExp, p?: ReviewPatient) => texts(a, p).some(l => re.test(l.text));
const rxOf = (a: EncounterAnswers, p?: ReviewPatient) => texts(a, p).filter(l => l.rx).map(l => l.rx!);

/** A complete admitted adult: 70 kg, creatinine 80 µmol/L (clearance about 88 mL/min). */
const full: EncounterAnswers = {
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate',
  'core.caprini': ['malignancy', 'patient_confined_bed'], 'core.intake': 'normal',
  [D('care_setting')]: 'admitted', [D('antibiotic_allergy')]: 'none', [D('bleeding_risk')]: ['none'],
  [D('platelets')]: 250, [D('creatinine')]: 80,
  [D('recent_antibiotics')]: 'no', [D('mrsa_risk')]: 'no', [D('pseudomonas_risk')]: 'no',
  [D('diabetes_type')]: 'type_2', [D('side')]: 'right', [D('region')]: 'forefoot', [D('ulcer_depth')]: 'fat',
};

const inputs = (over: Partial<ConditionInputs> = {}): ConditionInputs => ({
  setting: 'admitted', reducedMobility: true, ageYears: 58, sex: 'male', weightKg: 70, heightCm: 175, bmi: 22.9,
  creatinineUmol: 80, crcl: 95, crclMissing: [], kidney: 'normal', heartFailure: false, liverDisease: false, pregnant: false,
  tempC: null, allergy: 'none', recordPenicillinAllergy: false, anticoagulated: false, bleeding: [], bleedingAnswered: true,
  platelets: 250, heparinBarred: false, intake: 'normal', fluidLimitMl: null, painPresent: true,
  feeding: null, tubeUnrecorded: false, parenteral: false, feedProduct: { product: '', kcalPerMl: null, proteinGPerMl: null, waterMlPer100Ml: null }, ...over,
});
const abx = (grade: DfuAntibioticInput['grade'], i: Partial<ConditionInputs> = {}, x: Partial<DfuAntibioticInput> = {}) => {
  const ctx = contextFor(dfu, 'wound_review', {});
  const c = dfuAntibiotics(ctx, inputs(i), { grade, recentAntibiotics: false, mrsaRisk: false, pseudomonasRisk: false, osteomyelitis: false, unanswered: [], ...x });
  const items = c?.general?.flatMap(g => g.items) ?? [];
  return { items, rx: items.filter(l => l.rx).map(l => l.rx!), ids: items.filter(l => l.rx).map(l => l.rx!.drugId) };
};

describe('registration and the patient chips', () => {
  it('registers the diabetic foot ulcer review as a condition module', () => {
    expect(getModule(DFU_MODULE_ID)?.condition?.chipLabel).toBe('Diabetic foot ulcer');
  });

  it('turns a chip on only when its module is built and registered as a condition review', () => {
    for (const c of CONDITION_REVIEWS) {
      expect(!!getModule(c.moduleId)?.condition, c.moduleId).toBe(c.built);
    }
    // Every registered condition module has a chip.
    for (const m of PROCEDURE_MODULES.filter(x => x.condition)) expect(CONDITION_REVIEWS.some(c => c.moduleId === m.id && c.built)).toBe(true);
  });

  it('shows all five built chips with the patient (stage 3 turned the tendon reviews on)', () => {
    const links = hubModuleLinks('pat 1/x');
    const dfuLink = links.find(l => l.label === 'Diabetic foot ulcer');
    expect(dfuLink?.href).toBe('/patients/pat%201%2Fx/procedure-review?module=diabetic_foot_ulcer_review&phase=wound_review');
    for (const label of ['Pressure sore', 'Hand infection', 'Tendon injury – upper limb', 'Tendon injury – lower limb']) expect(links.some(l => l.label === label), label).toBe(true);
    expect(conditionReviewLinks('P').length).toBe(CONDITION_REVIEWS.filter(c => c.built).length);
  });
});

describe('enoxaparin prophylaxis dose (weight and kidneys)', () => {
  it('gives no dose without a weight or a creatinine clearance', () => {
    expect(enoxaparinProphylaxisDose(null, 90)).toEqual({ missing: ['weight'] });
    expect('missing' in enoxaparinProphylaxisDose(70, null)).toBe(true);
  });
  it('bands by clearance first, then weight', () => {
    const d = (w: number, c: number) => { const r = enoxaparinProphylaxisDose(w, c); return 'missing' in r ? null : `${r.dose} ${r.frequency}`; };
    expect(d(70, 25)).toBe('20 mg od');
    expect(d(45, 90)).toBe('20 mg od');
    expect(d(70, 90)).toBe('40 mg od');
    expect(d(100, 90)).toBe('40 mg od');
    expect(d(120, 90)).toBe('40 mg bd');
    expect(d(160, 90)).toBe('60 mg bd');
  });
  it('computes Cockcroft–Gault from µmol/L', () => {
    expect(cockcroftGault(58, 70, 80, 'male')).toBe(88);
    expect(cockcroftGault(58, 70, 80, 'female')).toBe(75);
  });
});

describe('VTE prophylaxis in the review', () => {
  it('prescribes enoxaparin by weight and clearance for an admitted patient at risk, with IPC not stockings', () => {
    const rx = rxOf(full).find(r => r.drugId === 'enoxaparin');
    expect(rx).toMatchObject({ dose: '40 mg', frequency: 'od', route: 'SC' });
    expect(has(full, /Intermittent pneumatic compression.*no anti-embolism stockings/)).toBe(true);
  });
  it('drops to 20 mg once daily when the clearance is under 30', () => {
    expect(rxOf({ ...full, [D('creatinine')]: 300 }).find(r => r.drugId === 'enoxaparin')?.dose).toBe('20 mg');
  });
  it('gives no enoxaparin with active bleeding, low platelets or a heparin allergy', () => {
    for (const a of [
      { ...full, [D('bleeding_risk')]: ['active_bleeding'] },
      { ...full, [D('platelets')]: 40 },
      { ...full, [D('bleeding_risk')]: ['heparin_allergy'] },
    ]) {
      expect(rxOf(a).some(r => r.drugId === 'enoxaparin')).toBe(false);
      expect(has(a, /Intermittent pneumatic compression/)).toBe(true);
    }
  });
  it('asks instead of assuming: Caprini, bleeding risks, platelets, weight, care setting', () => {
    const no = (a: EncounterAnswers) => rxOf(a).some(r => r.drugId === 'enoxaparin');
    const { [D('bleeding_risk')]: _b, ...noBleed } = full;
    const { [D('platelets')]: _p, ...noPlt } = full;
    const { 'core.weight_kg': _w, ...noWeight } = full;
    const { [D('care_setting')]: _s, ...noSetting } = full;
    const { 'core.caprini': _c, ...noCaprini } = full;
    expect(no(noBleed)).toBe(false); expect(has(noBleed, /Record the bleeding risks/)).toBe(true);
    expect(no(noPlt)).toBe(false); expect(has(noPlt, /Platelet count before the first enoxaparin/)).toBe(true);
    expect(no(noWeight)).toBe(false); expect(has(noWeight, /Record the weight.*enoxaparin/)).toBe(true);
    expect(no(noSetting)).toBe(false); expect(has(noSetting, /Record the care setting/)).toBe(true);
    expect(no(noCaprini)).toBe(false); expect(has(noCaprini, /Complete the Caprini/)).toBe(true);
  });
  it('gives no pharmacological prophylaxis to an outpatient or a patient already anticoagulated', () => {
    expect(rxOf({ ...full, [D('care_setting')]: 'outpatient' }).some(r => r.drugId === 'enoxaparin')).toBe(false);
    expect(rxOf({ ...full, 'core.anticoagulant': ['apixaban'] }).some(r => r.drugId === 'enoxaparin')).toBe(false);
    expect(has({ ...full, 'core.anticoagulant': ['apixaban'] }, /Already anticoagulated/)).toBe(true);
  });
});

describe('antibiotics by IWGDF/IDSA grade, allergy and kidneys', () => {
  it('none for an uninfected ulcer', () => {
    expect(abx('1').items).toEqual([]);
  });
  it('mild: cloxacillin; co-amoxiclav after recent antibiotics; clindamycin with a penicillin allergy; doxycycline added for MRSA', () => {
    expect(abx('2').ids).toEqual(['cloxacillin']);
    expect(abx('2', {}, { recentAntibiotics: true }).ids).toEqual(['amoxicillin_clavulanate']);
    expect(abx('2', { allergy: 'penicillin_mild' }).ids).toEqual(['clindamycin']);
    expect(abx('2', {}, { mrsaRisk: true }).ids).toEqual(['cloxacillin', 'doxycycline']);
    expect(abx('2').rx[0]).toMatchObject({ route: 'oral', frequency: 'qds', dose: '500 mg' });
  });
  it('moderate: IV co-amoxiclav when admitted, oral as an outpatient, and asks for the setting when blank', () => {
    expect(abx('3').rx[0]).toMatchObject({ drugId: 'amoxicillin_clavulanate', dose: '1.2 g', route: 'IV', frequency: 'q8h' });
    expect(abx('3', { setting: 'outpatient' }).rx[0]).toMatchObject({ dose: '625 mg', route: 'oral', frequency: 'tds' });
    const blank = abx('3', { setting: null });
    expect(blank.rx).toEqual([]);
    expect(blank.items.some(l => /Record the care setting/.test(l.text))).toBe(true);
  });
  it('moderate with a severe beta-lactam allergy: clindamycin + ciprofloxacin, no beta-lactam', () => {
    expect(abx('3', { allergy: 'betalactam_severe' }).ids).toEqual(['clindamycin', 'ciprofloxacin']);
  });
  it('severe: ceftriaxone + metronidazole; meropenem after recent antibiotics or with Pseudomonas risk', () => {
    expect(abx('4').ids).toEqual(['ceftriaxone', 'metronidazole']);
    expect(abx('4', {}, { recentAntibiotics: true }).ids).toEqual(['meropenem']);
    expect(abx('4', {}, { pseudomonasRisk: true }).ids).toEqual(['meropenem']);
    expect(abx('4', { allergy: 'betalactam_severe' }).ids).toEqual(['ciprofloxacin', 'clindamycin']);
  });
  it('adjusts for the kidneys', () => {
    expect(abx('4', { crcl: 40 }, { recentAntibiotics: true }).rx[0]).toMatchObject({ dose: '1 g', frequency: 'q12h' });
    expect(abx('4', { crcl: 20 }, { recentAntibiotics: true }).rx[0]).toMatchObject({ dose: '500 mg', frequency: 'q12h' });
    expect(abx('3', { crcl: 20 }).rx[0]).toMatchObject({ drugId: 'amoxicillin_clavulanate', dose: '600 mg', frequency: 'q12h' });
    expect(abx('3', { crcl: 20, allergy: 'betalactam_severe' }).rx.find(r => r.drugId === 'ciprofloxacin')?.frequency).toBe('od');
    expect(abx('3', { crcl: null }).items[0].text).toMatch(/kidney function not known/);
  });
  it('doses vancomycin by weight for MRSA, and asks for a weight when there is none', () => {
    expect(abx('4', {}, { mrsaRisk: true }).rx.find(r => r.drugId === 'vancomycin')?.dose).toBe('1000 mg');
    const noWeight = abx('4', { weightKg: null }, { mrsaRisk: true });
    expect(noWeight.ids).not.toContain('vancomycin');
    expect(noWeight.items.some(l => /Weigh the patient to dose vancomycin/.test(l.text))).toBe(true);
  });
  it('avoids ciprofloxacin and doxycycline in pregnancy', () => {
    expect(abx('3', { pregnant: true, allergy: 'betalactam_severe' }).ids).toEqual(['clindamycin']);
    expect(abx('2', { pregnant: true }, { mrsaRisk: true }).ids).toEqual(['cloxacillin']);
  });
  it('suggests nothing until the allergy is asked, and treats a recorded penicillin allergy as severe', () => {
    const notAsked = abx('3', { allergy: 'not_asked' });
    expect(notAsked.rx).toEqual([]);
    expect(notAsked.items[0].text).toMatch(/Ask about antibiotic allergy/);
    expect(abx('4', { allergy: 'none', recordPenicillinAllergy: true }).ids).toEqual(['ciprofloxacin', 'clindamycin']);
    expect(effectiveAllergy(inputs({ allergy: 'not_asked', recordPenicillinAllergy: true }))).toBe('betalactam_severe');
  });
  it('gives no adult dose to a child', () => {
    expect(abx('3', { ageYears: 12 }).rx).toEqual([]);
  });
  it('gives a 6-week course for osteomyelitis whose bone is not removed', () => {
    expect(abx('3', {}, { osteomyelitis: true }).rx[0].duration).toMatch(/6 weeks/);
  });
  it('asks for blank antibiotic risk questions in the review', () => {
    const { [D('mrsa_risk')]: _m, ...a } = { ...full, [D('infection_grade')]: '3' };
    expect(has(a, /Answer MRSA risk/)).toBe(true);
  });
});

describe('hydration from the fluids engine', () => {
  const hyd = (a: EncounterAnswers, p: ReviewPatient = adult()) => {
    const ctx = contextFor(dfu, 'wound_review', a, p);
    return conditionHydration(ctx, readConditionInputs(ctx, DFU_MODULE_ID), dfu.condition!).general![0].items.map(l => l.text);
  };
  it('30 mL/kg/day for an adult, in cups', () => {
    expect(hyd(full)[0]).toMatch(/Drink about 2,100 mL a day \(about 8 cups/);
  });
  it('25 mL/kg/day with heart failure or kidney disease', () => {
    expect(hyd({ ...full, 'core.cardiac': ['heart_failure'] })[0]).toMatch(/1,750 mL/);
    expect(hyd({ ...full, 'core.renal': 'ckd_3' })[0]).toMatch(/1,750 mL/);
  });
  it('no figure without a weight', () => {
    const { 'core.weight_kg': _w, ...a } = full;
    expect(hyd(a)[0]).toMatch(/Weigh the patient/);
  });
  it("a doctor's limit replaces the figure; nil by mouth goes by drip; heavy exudate is measured", () => {
    expect(hyd({ ...full, [D('fluid_limit')]: 1500 })[0]).toMatch(/Fluid limit 1,500 mL/);
    expect(hyd({ ...full, [D('nil_by_mouth')]: true })[0]).toMatch(/maintenance fluids by drip, 2,100 mL/);
    expect(hyd({ ...full, 'core.wound_exudate': 'heavy' }).some(t => /weigh soiled dressings/.test(t))).toBe(true);
  });
});

describe('nutrition targets and the 7-day meal plan', () => {
  const meals = (a: EncounterAnswers, p: ReviewPatient = adult()) => {
    const ctx = contextFor(dfu, 'wound_review', a, p);
    return conditionMeals(ctx, readConditionInputs(ctx, DFU_MODULE_ID), dfu.condition!);
  };
  it('sets the wound targets and allows the plan for an adult with known kidney function, planned for diabetes', () => {
    const m = meals(full);
    expect(m.allowed).toBe(true);
    expect(m.kcal).toEqual([2100, 2450]);
    expect(m.diabetes).toBe(true);
  });
  it('withholds the plan when kidney function, weight or age is missing, in CKD 4–5, nil by mouth, or under 1 year', () => {
    const { 'core.renal': _r, ...noKidney } = full;
    const { 'core.weight_kg': _w, ...noWeight } = full;
    expect(meals(noKidney).allowed).toBe(false);
    expect(meals(noWeight).allowed).toBe(false);
    expect(meals({ ...full, 'core.renal': 'ckd_4_5' }).allowed).toBe(false);
    expect(meals({ ...full, [D('nil_by_mouth')]: true }).allowed).toBe(false);
    // Children from 1 year with a recorded weight, age and sex get a plan (owner 31 Dec 2026: child bands).
    expect(meals(full, adult({ ageYears: 12 })).allowed).toBe(true);
    expect(meals(full, adult({ ageYears: 0.5 })).allowed).toBe(false);
    expect(meals(full, adult({ ageYears: null })).allowed).toBe(false);
  });
});

describe('analgesia', () => {
  it('paracetamol by weight, a lower ceiling with liver disease, nothing without a weight', () => {
    expect(conditionAnalgesia(inputs())!.general![0].items[0].rx).toMatchObject({ drugId: 'paracetamol', dose: '1 g', frequency: 'qds' });
    expect(conditionAnalgesia(inputs({ weightKg: 40 }))!.general![0].items[0].rx).toMatchObject({ dose: '600 mg', frequency: 'qds' });
    expect(conditionAnalgesia(inputs({ liverDisease: true }))!.general![0].items[0].rx).toMatchObject({ dose: '1 g', frequency: 'tds' });
    expect(conditionAnalgesia(inputs({ weightKg: null }))!.general![0].items[0].rx).toBeUndefined();
    expect(conditionAnalgesia(inputs({ painPresent: false }))).toBeNull();
  });
});

describe('diagnosis codes (ICD-10-CM)', () => {
  const codes = new Set(decodeIcd(ICD10CM_PACKED).map(e => e.code));
  const dx = (a: EncounterAnswers) => dfuDiagnoses(contextFor(dfu, 'wound_review', a));
  it('codes the diabetes type and the ulcer by site, side and depth', () => {
    const d = dx(full);
    expect(d.filter(x => x.primary).map(x => x.code)).toEqual(['E11.621', 'L97.512']);
    expect(dx({ ...full, [D('diabetes_type')]: 'type_1', [D('region')]: 'hindfoot', [D('side')]: 'left', [D('ulcer_depth')]: 'bone' })
      .filter(x => x.primary).map(x => x.code)).toEqual(['E10.621', 'L97.426']);
  });
  it('leaves a code out, and asks, when an answer it needs is blank', () => {
    const { [D('diabetes_type')]: _t, [D('side')]: _s, ...a } = full;
    const d = dx(a);
    expect(d.filter(x => x.primary).every(x => !x.code)).toBe(true);
    expect(has(a, /record the type of diabetes/)).toBe(true);
  });
  it('adds gangrene, neuropathy, infection and osteomyelitis with their codes', () => {
    const d = dx({ ...full, [D('gangrene')]: 'dry_toe', [D('monofilament')]: 'lost', [D('infection_grade')]: '3', [D('xray')]: 'osteomyelitis', [D('osteo_type')]: 'chronic' });
    expect(d.map(x => x.code)).toEqual(['E11.621', 'L97.512', 'E11.52', 'E11.42', 'L03.115', 'M86.671']);
  });
  it('every code the review can produce exists in ICD-10-CM', () => {
    const all = new Set<string>();
    for (const t of ['type_1', 'type_2', 'other']) for (const side of ['right', 'left']) for (const region of ['forefoot', 'midfoot', 'hindfoot'])
      for (const depth of ['skin', 'fat', 'muscle', 'muscle_necrosis', 'bone', 'bone_necrosis', undefined]) for (const kind of ['acute', 'chronic', 'unknown']) {
        for (const x of dx({ [D('diabetes_type')]: t, [D('side')]: side, [D('region')]: region, ...(depth ? { [D('ulcer_depth')]: depth } : {}),
          [D('gangrene')]: 'wet_toe', [D('monofilament')]: 'lost', [D('infection_grade')]: '4', [D('bone_sample')]: 'positive', [D('osteo_type')]: kind })) {
          if (x.code) all.add(x.code);
        }
        for (const x of dx({ [D('diabetes_type')]: t, 'core.pvd': 'confirmed' })) if (x.code) all.add(x.code);
      }
    expect(all.size).toBeGreaterThan(40);
    for (const c of all) expect(codes.has(c), c).toBe(true);
  });
});

describe('the drugs are in the formulary with the routes suggested', () => {
  it('every condition-review drug id exists', () => {
    for (const id of CONDITION_DRUG_IDS) expect(BNF_DRUG_DATABASE.some(d => d.id === id), id).toBe(true);
  });
  it('every route the DFU engine suggests is a formulation of that drug', () => {
    const seen = [
      ...abx('2').rx, ...abx('2', { allergy: 'penicillin_mild' }, { mrsaRisk: true }).rx, ...abx('3').rx, ...abx('3', { setting: 'outpatient' }).rx,
      ...abx('3', { allergy: 'betalactam_severe' }).rx, ...abx('3', { allergy: 'betalactam_severe', setting: 'outpatient' }).rx,
      ...abx('4', {}, { mrsaRisk: true }).rx, ...abx('4', {}, { recentAntibiotics: true }).rx, ...abx('4', { allergy: 'betalactam_severe' }).rx,
      ...rxOf(full),
    ];
    expect(seen.length).toBeGreaterThan(10);
    for (const r of seen) {
      const d = BNF_DRUG_DATABASE.find(x => x.id === r.drugId)!;
      expect(d.formulations.some(fm => fm.route === r.route), `${r.drugId} ${r.route}`).toBe(true);
    }
  });
});

describe('the plan reaches the scribe and approval path', () => {
  it('builds every section of the owner list for a full review', () => {
    const a = { ...full, [D('infection_grade')]: '3' };
    const out = planFor(dfu, 'wound_review', a);
    const s = Object.fromEntries(liveSections(out).map(x => [x.id, x.lines.length]));
    for (const id of ['diagnosis', 'investigations', 'medicines', 'wound', 'meals', 'hydration', 'vte', 'referrals', 'monitoring', 'counselling']) {
      expect(s[id], id).toBeGreaterThan(0);
    }
    expect(out.plan.problems[0]).toMatchObject({ problem: 'Diabetic foot ulcer', code: 'E11.621, L97.512' });
  });
  it('prescription lines become medication items with the suggested dose', () => {
    const items = flattenPlan(planFor(dfu, 'wound_review', { ...full, [D('infection_grade')]: '3' }).plan);
    const meds = items.filter(i => i.rx);
    expect(meds.length).toBeGreaterThanOrEqual(3);
    for (const m of meds) expect(m.kind).toBe('medication');
    expect(meds.map(m => m.rx!.drugId)).toEqual(expect.arrayContaining(['enoxaparin', 'amoxicillin_clavulanate', 'paracetamol']));
  });
  it('asks the plan inputs in each condition phase, and Caprini at the wound review', () => {
    const ids = (ph: 'wound_review' | 'follow_up') => contextFor(dfu, ph, {}).module.sections[ph]!.flatMap(x => x.fields.map(f => f.id));
    expect(ids('wound_review')).toContain(D('care_setting'));
    expect(ids('follow_up')).toContain(D('care_setting'));
    expect(dfu.includeCore?.wound_review).toContain('vte');
  });
});
