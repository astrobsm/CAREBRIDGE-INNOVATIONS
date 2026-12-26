/**
 * Condition reviews, stage 2: the pressure sore and hand infection reviews,
 * and the owner's 26 Dec decisions (no NSAIDs in the diabetic foot review;
 * osteomyelitis acute / chronic asked directly). Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ProcedureModule, ReviewPatient, ReviewPhase } from '../types';
import { getModule } from '../registry';
import { planLines } from '../planBuilder';
import { adult, contextFor, planFor } from './fixtures';
import { CONDITION_DRUG_IDS } from '../condition/rx';
import { conditionReviewLinks } from '../condition/catalog';
import { NSAID_BLOCK_TEXT } from '../condition/shared';
import { DFU_MODULE_ID, diabeticFootUlcerReview as dfu, dfuDiagnoses } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';
import {
  PRESSURE_SORE_MODULE_ID, PS_SITES, pressureOsteoCode, pressureSoreDiagnoses, pressureSoreReview as ps, pressureUlcerCodes,
} from '../procedures/reconstruction/pressureSoreReview';
import { HAND_INFECTION_MODULE_ID, HAND_TYPES, handInfectionDiagnoses, handInfectionReview as hand, kanavelPositive, urgentSurgeryReason } from '../procedures/limb_hand_burns/handInfectionReview';
import { BNF_DRUG_DATABASE } from '../../../../data/bnfDrugDatabase';
import { decodeIcd } from '../../../../data/icd10cm/icd10cm';
import { ICD10CM_PACKED } from '../../../../data/icd10cm/icd10cm.data';

const PS = (x: string) => `${PRESSURE_SORE_MODULE_ID}.${x}`;
const H = (x: string) => `${HAND_INFECTION_MODULE_ID}.${x}`;
const D = (x: string) => `${DFU_MODULE_ID}.${x}`;
const codes = new Set(decodeIcd(ICD10CM_PACKED).map(e => e.code));

const plan = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p: ReviewPatient = adult()) => planFor(m, phase, a, p).plan;
const lines = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p?: ReviewPatient) => planLines(plan(m, a, phase, p)).map(l => l.line);
const has = (m: ProcedureModule, a: EncounterAnswers, re: RegExp, phase?: ReviewPhase, p?: ReviewPatient) => lines(m, a, phase, p).some(l => re.test(l.text));
/** The antibiotic prescriptions (paracetamol and VTE lines left out). */
const rxs = (m: ProcedureModule, a: EncounterAnswers, p?: ReviewPatient) => plan(m, a, 'wound_review', p).general
  .filter(g => g.heading === 'Antibiotic prophylaxis and infection').flatMap(g => g.items).filter(l => l.rx).map(l => l.rx!);
const ids = (m: ProcedureModule, a: EncounterAnswers, p?: ReviewPatient) => rxs(m, a, p).map(r => r.drugId);

/** A complete adult (58, male, 70 kg, creatinine 80 µmol/L), the shared condition inputs filled in. */
const shared = (F: (x: string) => string, setting = 'outpatient'): EncounterAnswers => ({
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal',
  [F('care_setting')]: setting, [F('antibiotic_allergy')]: 'none', [F('bleeding_risk')]: ['none'], [F('platelets')]: 250, [F('creatinine')]: 80,
});
const braden = (v: number): EncounterAnswers => Object.fromEntries(
  ['sensory_perception', 'moisture', 'activity', 'mobility', 'nutrition', 'friction_shear'].map(k => [`core.braden_${k}`, k === 'friction_shear' ? Math.min(v, 3) : v]));

const psFull: EncounterAnswers = {
  ...shared(PS, 'admitted'), [PS('site')]: 'sacral', [PS('side')]: 'midline', [PS('stage')]: 'stage_3',
  [PS('immobility_cause')]: 'frailty', [PS('surface')]: 'foam', [PS('turning')]: 'scheduled', [PS('sits')]: 'no',
  [PS('urine')]: 'continent', [PS('faeces')]: 'continent', [PS('recent_antibiotics')]: 'no', [PS('mrsa_risk')]: 'no',
};
const handFull: EncounterAnswers = {
  ...shared(H), [H('side')]: 'right', [H('type')]: 'cellulitis', [H('digits')]: ['palm'], [H('cause')]: 'puncture',
  [H('kanavel')]: ['none'], [H('pus')]: 'no', [H('joint')]: 'no', [H('mrsa_risk')]: 'no', 'core.diabetes': 'none',
};

describe('registration', () => {
  it('registers both reviews as condition modules and shows their chips', () => {
    expect(getModule(PRESSURE_SORE_MODULE_ID)?.condition?.chipLabel).toBe('Pressure sore');
    expect(getModule(HAND_INFECTION_MODULE_ID)?.condition?.chipLabel).toBe('Hand infection');
    const labels = conditionReviewLinks('P').map(l => l.label);
    expect(labels).toEqual(expect.arrayContaining(['Diabetic foot ulcer', 'Pressure sore', 'Hand infection']));
  });
  it('builds the shared plan: diagnosis, VTE, hydration, nutrition and paracetamol', () => {
    const headings = plan(ps, { ...psFull, ...braden(2) }).general.map(g => g.heading);
    for (const h of ['VTE prophylaxis', 'Hydration', 'Nutrition', 'Pressure care', 'Wound care and dressings']) expect(headings, h).toContain(h);
    expect(plan(ps, psFull).problems.some(p => p.code === 'L89.153')).toBe(true);
  });
});

describe('pressure sore: stage and site → ICD-10-CM L89', () => {
  it('codes by site, side and stage', () => {
    expect(pressureUlcerCodes('sacral', null, 'stage_4').codes).toEqual(['L89.154']);
    expect(pressureUlcerCodes('heel', 'left', 'dtpi').codes).toEqual(['L89.626']);
    expect(pressureUlcerCodes('ischial', 'right', 'unstageable').codes).toEqual(['L89.310']);
    expect(pressureUlcerCodes('trochanteric', 'bilateral', 'stage_2').codes).toEqual(['L89.212', 'L89.222']);
    expect(pressureUlcerCodes('lower_back', 'midline', 'stage_3').codes).toEqual(['L89.103']);
  });
  it('asks instead of guessing when stage, site or side is blank, and does not L89-code a mucosal injury', () => {
    expect(pressureUlcerCodes('sacral', null, null)).toEqual({ codes: [], missing: 'record the stage' });
    expect(pressureUlcerCodes('heel', null, 'stage_2').missing).toBe('record the side');
    expect(pressureUlcerCodes('', 'right', 'stage_2').missing).toBe('record the site');
    expect(pressureUlcerCodes('other', null, 'mucosal').codes).toEqual([]);
    const d = pressureSoreDiagnoses(contextFor(ps, 'wound_review', { [PS('site')]: 'heel', [PS('stage')]: 'stage_3' }));
    expect(d[0].code).toBeUndefined();
    expect(d[0].why).toMatch(/record the side/);
  });
  it('every code the review can produce exists in ICD-10-CM', () => {
    const all = new Set<string>();
    const stages = ['stage_1', 'stage_2', 'stage_3', 'stage_4', 'unstageable', 'dtpi'] as const;
    for (const s of PS_SITES) for (const side of ['right', 'left', 'midline', 'bilateral']) {
      for (const st of stages) for (const c of pressureUlcerCodes(s.value, side, st).codes) all.add(c);
      for (const k of ['acute', 'chronic', 'unknown'] as const) { const c = pressureOsteoCode(s.value, side, k).code; if (c) all.add(c); }
    }
    expect(all.size).toBeGreaterThan(60);
    for (const c of all) expect(codes.has(c), c).toBe(true);
  });
});

describe('osteomyelitis: acute or chronic is asked, not inferred', () => {
  it('pressure sore: codes by the answer and the site; Not known is M86.9; blank asks', () => {
    expect(pressureOsteoCode('trochanteric', 'right', 'acute').code).toBe('M86.151');
    expect(pressureOsteoCode('trochanteric', 'right', 'chronic').code).toBe('M86.651');
    expect(pressureOsteoCode('ischial', 'left', 'chronic').code).toBe('M86.68');
    expect(pressureOsteoCode('heel', 'left', 'unknown').code).toBe('M86.9');
    expect(pressureOsteoCode('heel', 'left', null).code).toBeNull();
    expect(pressureOsteoCode('sacral', null, null).code).toBe('M46.28');
    const osteo = { ...psFull, [PS('site')]: 'heel', [PS('side')]: 'left', [PS('stage')]: 'stage_4', [PS('bone_biopsy')]: 'positive' };
    const d = (x: EncounterAnswers) => pressureSoreDiagnoses(contextFor(ps, 'wound_review', x));
    expect(d(osteo)[1].code).toBeUndefined();
    expect(d(osteo)[1].why).toMatch(/acute or chronic/);
    expect(d({ ...osteo, [PS('osteo_type')]: 'chronic' })[1].code).toBe('M86.672');
    // A long-standing sore is not taken as chronic osteomyelitis.
    expect(d({ ...osteo, [PS('weeks')]: 30 })[1].code).toBeUndefined();
  });
  it('diabetic foot: codes by the answer, not the time to presentation', () => {
    const base = { [D('diabetes_type')]: 'type_2', [D('side')]: 'left', [D('region')]: 'forefoot', [D('ulcer_depth')]: 'bone', [D('xray')]: 'osteomyelitis', [D('presentation')]: 'over_4w' };
    const osteoCode = (a: EncounterAnswers) => dfuDiagnoses(contextFor(dfu, 'wound_review', a)).find(x => /Osteomyelitis/.test(x.problem));
    expect(osteoCode(base)?.code).toBeUndefined();
    expect(osteoCode(base)?.why).toMatch(/acute or chronic/);
    expect(osteoCode({ ...base, [D('osteo_type')]: 'acute' })?.code).toBe('M86.172');
    expect(osteoCode({ ...base, [D('osteo_type')]: 'chronic' })?.code).toBe('M86.672');
    expect(osteoCode({ ...base, [D('osteo_type')]: 'unknown' })?.code).toBe('M86.9');
    expect(codes.has('M86.9')).toBe(true);
  });
  it('hand: codes by the answer; Not known is M86.9; blank asks', () => {
    const d = (x: EncounterAnswers) => handInfectionDiagnoses(contextFor(hand, 'wound_review', { [H('side')]: 'right', [H('type')]: 'osteomyelitis', ...x }))[0];
    expect(d({}).code).toBeUndefined();
    expect(d({ [H('osteo_type')]: 'acute' }).code).toBe('M86.141');
    expect(d({ [H('osteo_type')]: 'chronic' }).code).toBe('M86.641');
    expect(d({ [H('osteo_type')]: 'unknown' }).code).toBe('M86.9');
  });
  it('carries the answer forward', () => {
    expect(dfu.carryForward).toContain(D('osteo_type'));
    expect(ps.carryForward).toContain(PS('osteo_type'));
    expect(hand.carryForward).toContain(H('osteo_type'));
  });
});

describe('pressure sore: Braden, surface and repositioning', () => {
  const stage2 = { ...psFull, [PS('stage')]: 'stage_2' };
  it('Braden 12 or less: active surface, 2-hourly turns on a foam mattress', () => {
    const t = lines(ps, { ...stage2, ...braden(2) });
    expect(t.some(l => /Active support surface/.test(l.text))).toBe(true);
    expect(t.some(l => /Reposition every 2 hours/.test(l.text))).toBe(true);
  });
  it('a deep stage needs an active surface whatever the Braden', () => {
    expect(has(ps, { ...psFull, ...braden(4) }, /Active support surface/)).toBe(true);
  });
  it('low risk on a reactive surface: 2–4 hourly', () => {
    const t = lines(ps, { ...stage2, ...braden(4) });
    expect(t.some(l => /High-specification reactive foam/.test(l.text))).toBe(true);
    expect(t.some(l => /Reposition every 2–4 hours/.test(l.text))).toBe(true);
  });
  it('a blank Braden is asked for, not taken as low risk', () => {
    expect(has(ps, stage2, /Complete the Braden score/)).toBe(true);
  });
  it('blank continence is asked for, not taken as continent', () => {
    const a = { ...psFull }; delete a[PS('urine')];
    expect(has(ps, a, /Record urinary and faecal continence/)).toBe(true);
  });
  it('floats the heels for a heel injury and keeps stockings off', () => {
    const heel = { ...psFull, [PS('site')]: 'heel', [PS('side')]: 'left', ...braden(2) };
    expect(has(ps, heel, /Float the heels/)).toBe(true);
    expect(has(ps, heel, /anti-embolism stockings/i)).toBe(false);
  });
  it('T6 or above: dysreflexia red flag; dysreflexia now is a caution', () => {
    const sci = { ...psFull, [PS('immobility_cause')]: 'sci', [PS('sci_level')]: 't6_above' };
    expect(has(ps, sci, /Autonomic dysreflexia/)).toBe(true);
    expect(plan(ps, { ...sci, [PS('dysreflexia_now')]: true }).cautions.some(c => /Autonomic dysreflexia now/.test(c))).toBe(true);
  });
  it('refers stage 4 or osteomyelitis to plastic surgery, and hands off to the flap review', () => {
    expect(has(ps, { ...psFull, [PS('stage')]: 'stage_4' }, /Plastic surgery/)).toBe(true);
    expect(has(ps, { ...psFull, [PS('stage')]: 'stage_2' }, /Plastic surgery/)).toBe(false);
    expect(ps.handoffs?.some(h => h.moduleId === 'pressure_sore_flap')).toBe(true);
  });
});

describe('pressure sore: infection', () => {
  it('no systemic antibiotic for a sore without spreading infection', () => {
    expect(ids(ps, psFull)).toEqual([]);
  });
  it('spreading infection: treatment-course antibiotics from the shared engine; systemic: sepsis bundle', () => {
    const spreading = { ...psFull, 'core.iwii_spreading': ['extending_erythema'] };
    expect(ids(ps, spreading).length).toBeGreaterThan(0);
    const systemic = { ...spreading, 'core.iwii.systemic': ['fever'] };
    expect(has(ps, systemic, /sepsis bundle/)).toBe(true);
    expect(ids(ps, systemic).length).toBeGreaterThan(0);
  });
  it('osteomyelitis alone: culture-directed, with microbiology', () => {
    expect(has(ps, { ...psFull, [PS('bone_biopsy')]: 'positive', [PS('osteo_type')]: 'chronic' }, /antibiotics by the bone biopsy culture/)).toBe(true);
  });
});

describe('hand infection: who needs surgery today', () => {
  const ctx = (x: EncounterAnswers) => contextFor(hand, 'wound_review', { ...handFull, ...x });
  it("Kanavel: pain on passive extension alone, or two signs", () => {
    expect(kanavelPositive(ctx({ [H('kanavel')]: ['passive_ext'] }))).toBe(true);
    expect(kanavelPositive(ctx({ [H('kanavel')]: ['fusiform'] }))).toBe(false);
    expect(kanavelPositive(ctx({ [H('kanavel')]: ['fusiform', 'flexed'] }))).toBe(true);
    expect(urgentSurgeryReason(ctx({ [H('kanavel')]: ['passive_ext'] }))).toMatch(/Kanavel/);
    expect(has(hand, { ...handFull, [H('kanavel')]: ['passive_ext'] }, /Same-day hand surgery/)).toBe(true);
  });
  it('deep space, joint, fight bite and undrained pus all go to theatre; necrotising is an emergency', () => {
    expect(urgentSurgeryReason(ctx({ [H('type')]: 'deep_space' }))).toBe('deep space infection');
    expect(urgentSurgeryReason(ctx({ [H('joint')]: 'yes' }))).toBe('possible septic arthritis');
    expect(urgentSurgeryReason(ctx({ [H('cause')]: 'human_bite' }))).toMatch(/fight bite/);
    expect(urgentSurgeryReason(ctx({ [H('pus')]: 'yes' }))).toBe('pus to drain');
    expect(urgentSurgeryReason(ctx({ [H('pus')]: 'yes', [H('drained')]: 'bedside' }))).toBeNull();
    expect(has(hand, { ...handFull, [H('xray')]: 'gas' }, /Emergency surgical debridement/)).toBe(true);
    expect(hand.emergencySurgery?.(ctx({ [H('type')]: 'necrotising' }))).toBeTruthy();
  });
  it('splints in the safe position and elevates', () => {
    const t = lines(hand, handFull);
    expect(t.some(l => /Elevate the hand/.test(l.text))).toBe(true);
    expect(t.some(l => /safe position/.test(l.text))).toBe(true);
  });
  it('asks for an X-ray and HbA1c when they are blank', () => {
    const a = { ...handFull }; delete a['core.diabetes'];
    expect(has(hand, a, /X-ray of the hand/)).toBe(true);
    expect(has(hand, a, /HbA1c/)).toBe(true);
  });
});

describe('hand infection: bites', () => {
  const dog = { ...handFull, [H('type')]: 'bite', [H('cause')]: 'dog', [H('digits')]: ['index'] };
  it('co-amoxiclav, the rabies / blood-borne-virus line, wash and leave open, tetanus asked', () => {
    expect(ids(hand, dog)).toEqual(['amoxicillin_clavulanate']);
    expect(has(hand, dog, /rabies risk assessment/)).toBe(true);
    expect(has(hand, dog, /leave the wound open/)).toBe(true);
    expect(rxs(hand, dog)[0].duration).toMatch(/3 days/);
  });
  it('the tetanus core section is part of the hand review', () => {
    expect(hand.includeCore?.wound_review).toContain('tetanus');
  });
  it('penicillin allergy: doxycycline + metronidazole; pregnant: microbiology', () => {
    const allergic = { ...dog, [H('antibiotic_allergy')]: 'penicillin_mild' };
    expect(ids(hand, allergic).sort()).toEqual(['doxycycline', 'metronidazole']);
    const preg = { ...allergic, 'core.pregnancy': 'pregnant' };
    const female = adult({ sex: 'female', ageYears: 30 });
    expect(ids(hand, preg, female)).toEqual([]);
    expect(has(hand, preg, /choose with microbiology/, 'wound_review', female)).toBe(true);
  });
  it('codes the bite as an external cause', () => {
    const d = handInfectionDiagnoses(contextFor(hand, 'wound_review', dog));
    expect(d.map(x => x.code)).toEqual(['L03.011', 'W54.0XXA']);
  });
});

describe('hand infection: antibiotic choice with allergy and kidneys', () => {
  it('outpatient cellulitis: cloxacillin; mild allergy: clindamycin; MRSA: + doxycycline', () => {
    expect(ids(hand, handFull)).toEqual(['cloxacillin']);
    expect(ids(hand, { ...handFull, [H('antibiotic_allergy')]: 'penicillin_mild' })).toEqual(['clindamycin']);
    expect(ids(hand, { ...handFull, [H('mrsa_risk')]: 'yes' })).toEqual(['cloxacillin', 'doxycycline']);
  });
  it('flexor sheath infection: IV; severe allergy in a diabetic: clindamycin + ciprofloxacin; MRSA: vancomycin', () => {
    const fts = { ...handFull, [H('type')]: 'flexor_tenosynovitis', [H('digits')]: ['middle'] };
    expect(ids(hand, fts)).toEqual(['cloxacillin']);
    expect(rxs(hand, fts)[0].route).toBe('IV');
    expect(rxs(hand, fts)[0].duration).toMatch(/10–14 days/);
    expect(ids(hand, { ...fts, 'core.diabetes': 'insulin', [H('antibiotic_allergy')]: 'betalactam_severe' })).toEqual(['clindamycin', 'ciprofloxacin']);
    expect(ids(hand, { ...fts, [H('mrsa_risk')]: 'yes' })).toEqual(['cloxacillin', 'vancomycin']);
  });
  it('blank allergy is asked before an antibiotic is chosen; blank MRSA risk is flagged', () => {
    const a = { ...handFull }; delete a[H('antibiotic_allergy')];
    expect(ids(hand, a)).toEqual([]);
    expect(has(hand, a, /Ask about antibiotic allergy/)).toBe(true);
    const b = { ...handFull }; delete b[H('mrsa_risk')];
    expect(has(hand, b, /Answer MRSA risk/)).toBe(true);
  });
  it('herpetic whitlow: aciclovir, twice daily below a clearance of 10, never incised', () => {
    const hw = { ...handFull, [H('type')]: 'herpetic_whitlow', [H('digits')]: ['index'] };
    expect(rxs(hand, hw).map(r => [r.drugId, r.frequency])).toEqual([['aciclovir', 'tds']]);
    expect(rxs(hand, { ...hw, [H('creatinine')]: 900 }).map(r => r.frequency)).toEqual(['bd']);
    expect(has(hand, hw, /Do not incise/)).toBe(true);
  });
  it('a drained abscess without cellulitis needs no antibiotic; chronic paronychia gets none by mouth', () => {
    expect(ids(hand, { ...handFull, [H('type')]: 'abscess', [H('pus')]: 'yes', [H('drained')]: 'bedside' })).toEqual([]);
    expect(ids(hand, { ...handFull, [H('type')]: 'paronychia_chronic', [H('digits')]: ['ring'] })).toEqual([]);
  });
  it('a child is dosed from the BNF for Children', () => {
    expect(ids(hand, handFull, adult({ ageYears: 9 }))).toEqual([]);
    expect(has(hand, handFull, /BNF for Children/, 'wound_review', adult({ ageYears: 9 }))).toBe(true);
  });
});

describe('hand infection: codes', () => {
  it('codes the common types', () => {
    const d = (x: EncounterAnswers) => handInfectionDiagnoses(contextFor(hand, 'wound_review', { ...handFull, ...x }))[0].code;
    expect(d({})).toBe('L03.113');
    expect(d({ [H('side')]: 'left' })).toBe('L03.114');
    expect(d({ [H('type')]: 'flexor_tenosynovitis' })).toBe('M65.141');
    expect(d({ [H('type')]: 'felon', [H('digits')]: ['thumb'] })).toBe('L03.011');
    expect(d({ [H('type')]: 'deep_space' })).toBe('L02.511');
    expect(d({ [H('type')]: 'herpetic_whitlow' })).toBe('B00.89');
  });
  it('asks for the hand or the digits rather than guessing', () => {
    const d = (x: EncounterAnswers) => handInfectionDiagnoses(contextFor(hand, 'wound_review', x))[0];
    expect(d({}).why).toMatch(/record the type/);
    expect(d({ [H('type')]: 'flexor_tenosynovitis' }).code).toBeUndefined();
    expect(d({ [H('type')]: 'cellulitis', [H('side')]: 'right' }).why).toMatch(/finger or hand/);
  });
  it('every code the review can produce exists in ICD-10-CM', () => {
    const all = new Set<string>();
    for (const t of HAND_TYPES) for (const side of ['right', 'left']) for (const digits of [['index'], ['palm']])
      for (const cause of ['dog', 'cat', 'human_bite', 'puncture']) for (const k of ['acute', 'chronic', 'unknown']) {
        const a = { [H('type')]: t.value, [H('side')]: side, [H('digits')]: digits, [H('cause')]: cause, [H('osteo_type')]: k };
        for (const x of handInfectionDiagnoses(contextFor(hand, 'wound_review', a))) if (x.code) all.add(x.code);
      }
    expect(all.size).toBeGreaterThan(15);
    for (const c of all) expect(codes.has(c), c).toBe(true);
  });
});

describe('the drugs are in the formulary with the routes suggested', () => {
  it('aciclovir is a condition-review drug and exists', () => {
    expect(CONDITION_DRUG_IDS).toContain('aciclovir');
    for (const id of CONDITION_DRUG_IDS) expect(BNF_DRUG_DATABASE.some(d => d.id === id), id).toBe(true);
  });
  it('every hand and pressure-sore suggestion is a formulation of that drug', () => {
    const scenarios: [ProcedureModule, EncounterAnswers][] = [
      [hand, handFull], [hand, { ...handFull, [H('antibiotic_allergy')]: 'penicillin_mild' }], [hand, { ...handFull, [H('mrsa_risk')]: 'yes' }],
      [hand, { ...handFull, [H('type')]: 'bite', [H('cause')]: 'cat', [H('digits')]: ['index'] }],
      [hand, { ...handFull, [H('type')]: 'bite', [H('cause')]: 'cat', [H('digits')]: ['index'], [H('antibiotic_allergy')]: 'penicillin_mild' }],
      [hand, { ...handFull, [H('type')]: 'deep_space', [H('cause')]: 'dog' }],
      [hand, { ...handFull, [H('type')]: 'deep_space', [H('cause')]: 'dog', [H('antibiotic_allergy')]: 'penicillin_mild' }],
      [hand, { ...handFull, [H('type')]: 'deep_space', 'core.diabetes': 'oral', [H('antibiotic_allergy')]: 'betalactam_severe', [H('mrsa_risk')]: 'yes' }],
      [hand, { ...handFull, [H('type')]: 'herpetic_whitlow', [H('digits')]: ['index'] }],
      [ps, { ...psFull, 'core.iwii_spreading': ['extending_erythema'] }],
      [ps, { ...psFull, 'core.iwii_spreading': ['extending_erythema'], 'core.iwii.systemic': ['fever'], [PS('antibiotic_allergy')]: 'betalactam_severe' }],
    ];
    let n = 0;
    for (const [m, a] of scenarios) for (const r of rxs(m, a)) {
      const drug = BNF_DRUG_DATABASE.find(d => d.id === r.drugId);
      expect(drug, r.drugId).toBeTruthy();
      expect(drug!.formulations.some(fm => fm.route === r.route), `${r.drugId} ${r.route}`).toBe(true);
      n++;
    }
    expect(n).toBeGreaterThan(12);
  });
});

describe('NSAIDs (owner decision 26 Dec)', () => {
  const dfuFull: EncounterAnswers = {
    ...shared(D), [D('diabetes_type')]: 'type_2', [D('side')]: 'right', [D('region')]: 'forefoot', [D('ulcer_depth')]: 'fat',
    [D('recent_antibiotics')]: 'no', [D('mrsa_risk')]: 'no', [D('pseudomonas_risk')]: 'no',
  };
  const blocked = (m: ProcedureModule, a: EncounterAnswers) => {
    const p = plan(m, a);
    const t = planLines(p).map(l => l.line);
    return { caution: p.cautions.includes(NSAID_BLOCK_TEXT), avoid: t.some(l => l.text === 'Avoid NSAIDs' && l.why === NSAID_BLOCK_TEXT), offered: t.some(l => /Add a regular NSAID/.test(l.text)) };
  };
  it('diabetic foot: never a regular NSAID, even with normal kidneys', () => {
    expect(blocked(dfu, dfuFull)).toEqual({ caution: true, avoid: true, offered: false });
  });
  it('pressure sore and hand infection: blocked when diabetes is recorded, offered otherwise', () => {
    expect(blocked(ps, { ...psFull, 'core.diabetes': 'oral' })).toEqual({ caution: true, avoid: true, offered: false });
    expect(blocked(hand, { ...handFull, 'core.diabetes': 'insulin' })).toEqual({ caution: true, avoid: true, offered: false });
    expect(blocked(ps, { ...psFull, 'core.diabetes': 'none' })).toEqual({ caution: false, avoid: false, offered: true });
    expect(blocked(hand, handFull)).toEqual({ caution: false, avoid: false, offered: true });
  });
});
