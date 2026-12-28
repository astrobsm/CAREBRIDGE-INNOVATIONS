/**
 * Condition reviews, stage 5 (owner-confirmed 27 Dec 2026): the burns review and the
 * keloid / hypertrophic scar review. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ProcedureModule, ReviewPatient, ReviewPhase } from '../types';
import { getModule } from '../registry';
import { planLines } from '../planBuilder';
import { readReview } from '../engine';
import { adult, contextFor, planFor } from './fixtures';
import { CONDITION_DRUG_IDS } from '../condition/rx';
import { CONDITION_REVIEWS, conditionReviewLinks } from '../condition/catalog';
import { CONDITION_HANDOUT_MODULES, CONDITION_TEXT } from '../condition/handoutText';
import {
  BURNS_REVIEW_MODULE_ID, BURN_REGIONS, BURNS_REVIEW_IDS as BI, burnsReview as burns, burnDiagnoses, extentCode, resuscitating,
} from '../procedures/limb_hand_burns/burnsReview';
import {
  KELOID_REVIEW_MODULE_ID, keloidScarReview as keloid, keloidDiagnoses, triamcinoloneMaxMg,
} from '../procedures/oncology/keloidScarReview';
import { atlsBurnFluidPlan, isBurnFluidChild } from '../../../burns/services/atlsBurnFluids';
import { calculateBurnNutrition } from '../../../burns/services/burnScoringService';
import { BNF_DRUG_DATABASE } from '../../../../data/bnfDrugDatabase';
import { decodeIcd } from '../../../../data/icd10cm/icd10cm';
import { ICD10CM_PACKED } from '../../../../data/icd10cm/icd10cm.data';

const B = (x: string) => `${BURNS_REVIEW_MODULE_ID}.${x}`;
const K = (x: string) => `${KELOID_REVIEW_MODULE_ID}.${x}`;
const codes = new Set(decodeIcd(ICD10CM_PACKED).map(e => e.code));

const plan = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p: ReviewPatient = adult()) => planFor(m, phase, a, p).plan;
const lines = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p?: ReviewPatient) => planLines(plan(m, a, phase, p)).map(l => l.line);
const has = (m: ProcedureModule, a: EncounterAnswers, re: RegExp, phase?: ReviewPhase, p?: ReviewPatient) => lines(m, a, phase, p).some(l => re.test(l.text));
const ctx = (m: ProcedureModule, a: EncounterAnswers, p?: ReviewPatient, phase: ReviewPhase = 'wound_review') => contextFor(m, phase, a, p);
const scores = (m: ProcedureModule, a: EncounterAnswers, p: ReviewPatient = adult()) => readReview({ module: m, phase: 'wound_review', answers: a, patient: p, prior: [] }).scoreMap;

const shared = (F: (x: string) => string, setting = 'outpatient', weight = 70): EncounterAnswers => ({
  'core.weight_kg': weight, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal',
  'core.diabetes': 'none',
  [F('care_setting')]: setting, [F('antibiotic_allergy')]: 'none', [F('bleeding_risk')]: ['none'], [F('platelets')]: 250, [F('creatinine')]: 80,
});

/** A small flame burn of the right hand: 3% TBSA, partial thickness, outpatient. */
const smallBurn: EncounterAnswers = {
  ...shared(B), [BI.mechanism]: 'flame', [BI.tbsa]: 3, [BI.ft]: 0, [BI.deep]: 0, [BI.hours]: 6, [BI.inhalation]: 'none', [BI.special]: ['hands'],
  [B('areas_partial')]: ['hand_right'], [B('areas_full')]: ['none'], [B('wound_infection')]: 'none',
};
/** A major flame burn: 30% TBSA, 10% full thickness on the chest and left leg, admitted, 4 hours old. */
const majorBurn: EncounterAnswers = {
  ...shared(B, 'admitted'), [BI.mechanism]: 'flame', [BI.tbsa]: 30, [BI.ft]: 10, [BI.deep]: 5, [BI.hours]: 4, [BI.inhalation]: 'none', [BI.special]: ['none'],
  [B('areas_full')]: ['chest', 'leg_left'], [B('areas_partial')]: ['abdomen', 'arm_right'], [B('wound_infection')]: 'none',
};
/** An earlobe keloid after piercing, 3 cm, planned for a steroid series. */
const earKeloid: EncounterAnswers = {
  ...shared(K), [K('scar_kind')]: 'keloid', [K('months')]: 18, [K('site')]: 'earlobe', [K('cause')]: 'piercing', [K('size_cm')]: 3,
  [K('number')]: 'single', [K('previous')]: ['none'], [K('plan')]: 'steroid',
};

describe('registration', () => {
  it('registers both reviews as condition modules with chips, owner-confirmed', () => {
    expect(getModule(BURNS_REVIEW_MODULE_ID)?.condition?.chipLabel).toBe('Burns');
    expect(getModule(KELOID_REVIEW_MODULE_ID)?.condition?.chipLabel).toBe('Keloid / hypertrophic scar');
    expect(conditionReviewLinks('P').map(l => l.label)).toEqual(expect.arrayContaining(['Burns', 'Keloid / hypertrophic scar']));
    for (const id of [BURNS_REVIEW_MODULE_ID, KELOID_REVIEW_MODULE_ID]) expect(CONDITION_REVIEWS.find(c => c.moduleId === id)?.ownerConfirmed).toBe('2026-12-27');
  });
  it('builds the shared plan sections', () => {
    for (const [m, a] of [[burns, smallBurn], [burns, majorBurn], [keloid, earKeloid]] as const) {
      const headings = plan(m, a).general.map(g => g.heading);
      for (const h of ['VTE prophylaxis', 'Hydration', 'Nutrition']) expect(headings, `${m.id} ${h}`).toContain(h);
    }
  });
  it('has a handout in every language', () => {
    expect(CONDITION_HANDOUT_MODULES[BURNS_REVIEW_MODULE_ID]).toBe('burns');
    expect(CONDITION_HANDOUT_MODULES[KELOID_REVIEW_MODULE_ID]).toBe('keloid');
    for (const key of ['burns', 'keloid'] as const) {
      for (const l of ['en', 'pcm', 'ig', 'yo', 'ha'] as const) {
        const t = CONDITION_TEXT[key][l];
        expect(t.title && t.what, `${key} ${l}`).toBeTruthy();
        expect(t.care.length, `${key} ${l}`).toBe(CONDITION_TEXT[key].en.care.length);
        expect(t.danger.length, `${key} ${l}`).toBe(CONDITION_TEXT[key].en.danger.length);
      }
    }
  });
  it('every drug id it can suggest is in the formulary', () => {
    for (const id of CONDITION_DRUG_IDS) expect(BNF_DRUG_DATABASE.some(d => d.id === id), id).toBe(true);
  });
});

describe('burns: diagnosis codes', () => {
  it('every region × depth code it can produce exists (burn and corrosion)', () => {
    for (const r of BURN_REGIONS) for (const d of [1, 2, 3]) for (const corr of [0, 4]) for (const sex of ['male', 'female'] as const) {
      const c = r.code(d + corr, sex);
      expect(c && codes.has(c), `${r.value} ${d + corr} ${sex} → ${c}`).toBe(true);
    }
  });
  it('every extent code exists (T31 / T32)', () => {
    for (let t = 0; t <= 100; t += 5) for (let ft = 0; ft <= t; ft += 5) for (const corr of [false, true]) {
      const c = extentCode(t, ft, corr);
      expect(codes.has(c), c).toBe(true);
    }
    expect(extentCode(30, 10, false)).toBe('T31.31');
    expect(extentCode(5, 0, true)).toBe('T32.0');
  });
  it('every external cause code exists', () => {
    const mechs = ['flame', 'flash', 'contact', 'electrical_low', 'electrical_high'];
    const agents = ['drink', 'food', 'oil', 'bath', 'water', 'steam'];
    const got = [
      ...mechs.map(m => burnDiagnoses(ctx(burns, { ...smallBurn, [BI.mechanism]: m }))),
      ...agents.map(s => burnDiagnoses(ctx(burns, { ...smallBurn, [BI.mechanism]: 'scald', [B('scald_agent')]: s }))),
    ].flat().map(d => d.code).filter(Boolean) as string[];
    for (const c of got) expect(codes.has(c), c).toBe(true);
    expect(got).toEqual(expect.arrayContaining(['X08.8XXA', 'W86.8XXA', 'X10.2XXA', 'X12.XXXA']));
  });
  it('codes the regions by their deepest depth, and corrosion for a chemical burn', () => {
    const d = burnDiagnoses(ctx(burns, majorBurn)).map(x => x.code);
    expect(d).toEqual(expect.arrayContaining(['T21.31XA', 'T24.392A', 'T21.22XA', 'T22.291A', 'T31.31']));
    const chem = burnDiagnoses(ctx(burns, { ...smallBurn, [BI.mechanism]: 'chemical' })).map(x => x.code);
    expect(chem).toEqual(expect.arrayContaining(['T23.691A', 'T32.0']));
  });
  it('the genital region is not coded without the sex', () => {
    const a = { ...smallBurn, [B('areas_partial')]: ['genital'] };
    expect(burnDiagnoses(ctx(burns, a, adult({ sex: 'female' }))).map(x => x.code)).toContain('T21.27XA');
    const none = burnDiagnoses(ctx(burns, a, adult({ sex: null })));
    expect(none.some(x => /record the sex/.test(x.why ?? ''))).toBe(true);
    expect(none.some(x => x.code?.startsWith('T21.2'))).toBe(false);
  });
  it('asks for the depth areas and the %TBSA when blank', () => {
    const d = burnDiagnoses(ctx(burns, { ...smallBurn, [B('areas_partial')]: ['none'], [BI.tbsa]: undefined as never }));
    expect(d.some(x => /where each depth is/.test(x.why ?? ''))).toBe(true);
    expect(d.some(x => /total %TBSA/.test(x.why ?? ''))).toBe(true);
  });
});

describe('burns: the burns engines are reused', () => {
  it('the fluids equal what the burns page computes (atlsBurnFluidPlan)', () => {
    for (const [p, w] of [[adult(), 70], [adult({ ageYears: 6 }), 20], [adult({ ageYears: 12 }), 38]] as const) {
      const a = { ...majorBurn, 'core.weight_kg': w };
      const s = Object.values(scores(burns, a, p)).find(x => x.abbreviation === 'Fluids');
      const page = atlsBurnFluidPlan({ weightKg: w, tbsa: 30, isChild: isBurnFluidChild(p.ageYears, w) });
      expect(s?.total, `${p.ageYears} y`).toBe(page.total24h);
    }
  });
  it('ABSI is incomplete without the sex, never male by default', () => {
    const none = Object.values(scores(burns, majorBurn, adult({ sex: null }))).find(x => x.abbreviation === 'ABSI');
    expect(none?.total).toBeNull();
    expect(none?.incomplete).toEqual(expect.arrayContaining(['Sex (from the patient record)']));
    const m = Object.values(scores(burns, majorBurn, adult())).find(x => x.abbreviation === 'ABSI');
    const f = Object.values(scores(burns, majorBurn, adult({ sex: 'female' }))).find(x => x.abbreviation === 'ABSI');
    expect(typeof m?.total).toBe('number');
    expect((f?.total ?? 0) - (m?.total ?? 0)).toBe(1);
  });
  it('urine targets: adult 0.5, child 1 mL/kg/h', () => {
    expect(has(burns, majorBurn, /target 0\.5 mL\/kg\/h \(adult\)/)).toBe(true);
    expect(has(burns, { ...majorBurn, 'core.weight_kg': 20 }, /target 1 mL\/kg\/h \(child\)/, 'wound_review', adult({ ageYears: 6 }))).toBe(true);
  });
});

describe('burns: resuscitation, nutrition, dressings, infection', () => {
  it('a major burn under 48 hours replaces the drinking target', () => {
    expect(resuscitating(ctx(burns, majorBurn))).toBe(true);
    expect(resuscitating(ctx(burns, { ...majorBurn, [BI.hours]: 60 }))).toBe(false);
    expect(resuscitating(ctx(burns, smallBurn))).toBe(false);
    expect(has(burns, majorBurn, /Fluids now follow the burn resuscitation plan/)).toBe(true);
    expect(has(burns, smallBurn, /Fluids now follow the burn resuscitation plan/)).toBe(false);
  });
  it('a major burn gets Curreri energy and burn protein, and the meal plan waits for the dietitian', () => {
    const p = plan(burns, majorBurn);
    const kcal = calculateBurnNutrition(70, 30).caloricTarget;
    const text = p.general.find(g => g.heading === 'Nutrition')!.items.map(l => `${l.text} ${l.why ?? ''}`).join(' | ');
    expect(text).toMatch(new RegExp(String(kcal)));
    expect(text).toMatch(/Curreri/);
    expect(text).toMatch(/105–140 g/);
    expect(text).toMatch(/dietitian plans the feed/);
  });
  it('dressings by depth; silver sulfadiazine only for deep areas, with its checks', () => {
    expect(has(burns, smallBurn, /Partial-thickness areas: clean with water/)).toBe(true);
    expect(has(burns, smallBurn, /Silver sulfadiazine/)).toBe(false);
    const rx = planLines(plan(burns, majorBurn)).map(l => l.line).filter(l => l.rx).map(l => l.rx!.drugId);
    expect(rx).toContain('silver_sulfadiazine');
    expect(has(burns, majorBurn, /Sulfonamide allergy recorded: no silver sulfadiazine/, 'wound_review', adult({ allergies: ['Sulfonamides (Septrin)'] }))).toBe(true);
    expect(has(burns, majorBurn, /Under 2 months: no silver sulfadiazine/, 'wound_review', adult({ ageYears: 0, ageMonths: 1 }))).toBe(true);
    expect(has(burns, { ...majorBurn, 'core.pregnancy': 'pregnant' }, /avoid silver sulfadiazine near term/, 'wound_review', adult({ sex: 'female', ageYears: 28 }))).toBe(true);
  });
  it('no prophylactic antibiotics; treats an infection when present', () => {
    expect(burns.therapeuticAntibiotics?.(ctx(burns, smallBurn))).toBeNull();
    expect(has(burns, { ...smallBurn, [B('wound_infection')]: 'local' }, /burn wound cellulitis by the local antibiogram/)).toBe(true);
    expect(has(burns, { ...smallBurn, [B('wound_infection')]: 'invasive' }, /IV antibiotics now by the burns unit antibiogram/)).toBe(true);
    expect(has(burns, { ...smallBurn, [B('wound_infection')]: undefined as never }, /signs of burn wound infection/)).toBe(true);
  });
  it('electrical and chemical work-ups come from the burns module', () => {
    expect(has(burns, { ...smallBurn, [BI.mechanism]: 'electrical_high' }, /ECG on arrival, CK/)).toBe(true);
    expect(has(burns, { ...smallBurn, [BI.mechanism]: 'chemical' }, /[Ii]rrigat/)).toBe(true);
  });
  it('no stockings over burned legs; Caprini when admitted', () => {
    expect(burns.condition?.stockingsUnsafe?.(ctx(burns, majorBurn))).toMatch(/legs/);
    expect(burns.condition?.stockingsUnsafe?.(ctx(burns, smallBurn))).toBeNull();
    const vte = plan(burns, majorBurn).general.find(g => g.heading === 'VTE prophylaxis')!.items.map(l => l.text).join(' | ');
    expect(vte).toMatch(/Caprini/);
    expect(vte).not.toMatch(/anti-embolism stockings (?!.*not)/i);
  });
  it('hands the healed burn on to the keloid / scar review', () => {
    expect(burns.handoffs?.some(h => h.moduleId === KELOID_REVIEW_MODULE_ID && h.phases?.includes('follow_up'))).toBe(true);
  });
});

describe('keloid / hypertrophic scar', () => {
  it('codes L91.0 for both kinds, L73.0 for acne keloidalis, and asks when the kind is blank', () => {
    for (const c of ['L91.0', 'L73.0', 'L90.5']) expect(codes.has(c), c).toBe(true);
    expect(keloidDiagnoses(ctx(keloid, earKeloid)).map(d => d.code)).toEqual(['L91.0']);
    expect(keloidDiagnoses(ctx(keloid, { ...earKeloid, [K('scar_kind')]: 'hypertrophic' }))[0]).toMatchObject({ problem: 'Hypertrophic scar', code: 'L91.0' });
    expect(keloidDiagnoses(ctx(keloid, { ...earKeloid, [K('site')]: 'nape', [K('cause')]: 'acne' })).map(d => d.code)).toContain('L73.0');
    const blank = keloidDiagnoses(ctx(keloid, { ...earKeloid, [K('scar_kind')]: undefined as never }));
    expect(blank[0].code).toBeUndefined();
  });
  it('caps triamcinolone per session: adult 40 mg, child 1 mg/kg up to 40 mg, asks for the weight', () => {
    expect(triamcinoloneMaxMg(30, 80)).toMatchObject({ mg: 40 });
    expect(triamcinoloneMaxMg(30, null)).toMatchObject({ mg: 40 });
    expect(triamcinoloneMaxMg(8, 25)).toMatchObject({ mg: 25 });
    expect(triamcinoloneMaxMg(16, 55)).toMatchObject({ mg: 40 });
    expect(triamcinoloneMaxMg(8, null)).toHaveProperty('missing');
    expect(triamcinoloneMaxMg(null, 70)).toHaveProperty('missing');
    expect(has(keloid, earKeloid, /^Triamcinolone acetonide up to 40 mg into the scar \(intralesional\) once now .*repeat every 4–6 weeks/)).toBe(true);
    expect(has(keloid, { ...earKeloid, 'core.weight_kg': 25 }, /^Triamcinolone acetonide up to 25 mg /, 'wound_review', adult({ ageYears: 8 }))).toBe(true);
    expect(has(keloid, { ...earKeloid, 'core.weight_kg': undefined as never }, /Child: record the weight/, 'wound_review', adult({ ageYears: 8 }))).toBe(true);
  });
  it('tests before triamcinolone, with a pregnancy test for women 15–49', () => {
    expect(has(keloid, earKeloid, /Before the first injection: Full Blood Count \(FBC\), Mantoux Test, Fasting Blood Sugar \(FBS\)$/)).toBe(true);
    expect(has(keloid, earKeloid, /Pregnancy Test/, 'wound_review', adult({ sex: 'female', ageYears: 25 }))).toBe(true);
    expect(has(keloid, earKeloid, /Pregnancy Test/, 'wound_review', adult({ sex: 'female', ageYears: 60 }))).toBe(false);
    expect(has(keloid, earKeloid, /Record the sex and age: a pregnancy test/, 'wound_review', adult({ sex: null, ageYears: 25 }))).toBe(true);
  });
  it('pregnancy defers treatment; dark skin warns of lighter, thinner skin', () => {
    const preg = { ...earKeloid, 'core.pregnancy': 'pregnant' };
    expect(plan(keloid, preg, 'wound_review', adult({ sex: 'female', ageYears: 28 })).cautions.join(' ')).toMatch(/Pregnancy: defer elective keloid treatment/);
    expect(JSON.stringify(planFor(keloid, 'wound_review', { ...earKeloid, [K('fitzpatrick')]: 'VI' }).counselling)).toMatch(/lighten the skin and thin it/);
  });
  it('5-fluorouracil option and the radiotherapy referral criteria for a keloid', () => {
    expect(has(keloid, earKeloid, /Option: 5-fluorouracil/)).toBe(true);
    expect(has(keloid, earKeloid, /Refer for radiotherapy .*recurrent keloid after surgical excision/)).toBe(true);
  });
  it('excision alone is flagged: only with an adjuvant', () => {
    const f = readReview({ module: keloid, phase: 'wound_review', answers: { ...earKeloid, [K('plan')]: 'excision_alone' }, patient: adult(), prior: [] }).flags;
    expect(f.some(x => /add an adjuvant/.test(x.reason))).toBe(true);
  });
  it('a hypertrophic scar gets silicone and pressure first, revision only after maturation', () => {
    const h = { ...earKeloid, [K('scar_kind')]: 'hypertrophic', [K('plan')]: 'conservative' };
    expect(has(keloid, h, /Silicone gel or sheet over the scar at least 12 hours a day/)).toBe(true);
    expect(has(keloid, h, /revision .* only after the scar has matured/)).toBe(true);
    expect(has(keloid, h, /Refer for radiotherapy/)).toBe(false);
  });
  it('follow-up every 4–6 weeks; outpatient VTE wording', () => {
    expect(keloid.followUp?.wound_review?.[0].when).toBe('4–6 weeks');
    expect(has(keloid, earKeloid, /keep moving as usual/)).toBe(true);
  });
});
