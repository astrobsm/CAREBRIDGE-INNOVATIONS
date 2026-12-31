/**
 * The 7-day meal plan in every condition review (owner 30 Dec 2026): built
 * by the practice's one meal planner, limited by its condition rules ticked
 * from the review and the record, swap a food, draft until signing, and
 * signing saves and approves it as a Nutrition page meal plan.
 * Fictional patients only.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = vi.hoisted(() => ({ plans: [] as any[], saved: [] as any[], approved: [] as any[] }));

vi.mock('../../../../database/db', () => ({
  db: { nutritionPlans: { where: (f: string) => ({ equals: (v: unknown) => ({ toArray: async () => store.plans.filter(p => p[f] === v) }) }) } },
}));
vi.mock('../../../nutrition/planner/persist', async importOriginal => {
  const real = await importOriginal<typeof import('../../../nutrition/planner/persist')>();
  return {
    ...real,
    saveDraftMealPlan: vi.fn(async (plan: any, request: any, meta: any) => {
      const rec = { ...real.toNutritionPlanRecord(plan, request, meta), approvalStatus: 'draft' };
      store.saved.push(rec);
      return rec;
    }),
    approveMealPlan: vi.fn(async (plan: any, by: any) => { store.approved.push({ id: plan.id, by }); return { ...plan, approvalStatus: 'approved' }; }),
  };
});

import type { EncounterAnswers } from '../../data/encounterModel';
import { computeReview, toStored } from '../compute';
import { emptyCounselling } from '../consent';
import { adult, planFor } from './fixtures';
import { DFU_MODULE_ID, diabeticFootUlcerReview as dfu } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';
import { buildCarePlanSummary } from '../summaryPdf';
import { conditionMeals, NO_ORAL_PLAN } from '../condition/nutrition';
import { buildConditionHandout } from '../condition/handout';
import {
  CHILD_BANDS_CONFIRMED, CHILD_BANDS_NOTE, childAgeBasedKcal, childEnergyBand, CHOKING_AVOID_IDS, CHOKING_NOTE,
} from '../../../nutrition/engine/childEnergyBands';
import { readConditionInputs } from '../condition/inputs';
import { conditionMealPlan, conditionMealRun, mealAvoid, MEAL_AVOID_KEY, MEAL_PLAN_DRAFT_NOTE, withMealSwap, withoutMealSwaps } from '../condition/mealPlan';
import { sameMenu, saveReviewMealPlan } from '../reviewMealPlanRecord';
import type { ReviewPatient } from '../types';
import type { DayPlan } from '../../../../data/nigerianFoods';

const foodsOf = (days: DayPlan[]) => days.flatMap(d => [d.breakfast, d.midMorningSnack, d.lunch, d.afternoonSnack, d.dinner].flatMap(m => m.items));
const D = (x: string) => `${DFU_MODULE_ID}.${x}`;
const NOW = '2026-12-30T10:00:00.000Z';

/** A fictional 60-year-old woman with a diabetic forefoot ulcer. */
const answers: EncounterAnswers = {
  'core.wound_chronicity': 'chronic', 'core.wound_aetiology': 'diabetic', 'core.wound_site': 'Right heel', 'core.wound.duration': '2_6w',
  'core.wound_tissue': ['slough'], 'core.wound_exudate': 'light',
  'core.weight_kg': 62, 'core.height_cm': 160, 'core.renal': 'normal', 'core.anticoagulant': ['none'],
  'core.intake': 'reduced', 'core.glucose': 11, 'core.diabetes': 'oral', 'core.pregnancy': 'not_applicable',
  [D('care_setting')]: 'outpatient', [D('antibiotic_allergy')]: 'none', [D('bleeding_risk')]: ['none'],
  [D('platelets')]: 250, [D('creatinine')]: 70, [D('diabetes_type')]: 'type_2', [D('side')]: 'right', [D('region')]: 'forefoot',
  [D('ulcer_depth')]: 'fat', [D('infection_grade')]: '2', [D('monofilament')]: 'lost', [D('offloading')]: 'none',
};

function setup(a: EncounterAnswers = answers, patient: ReviewPatient = adult({ ageYears: 60, sex: 'female' }), status: 'draft' | 'signed' = 'draft') {
  const input = {
    module: dfu, phase: 'wound_review' as const, answers: a, patient, prior: [],
    counselling: emptyCounselling(), pdfPatient: { name: 'Test Patient', hospitalNumber: 'T-9' },
    clinician: { id: 'u1', name: 'Dr Test', role: 'consultant' }, now: NOW,
  };
  const c = computeReview(input);
  const stored = toStored(input, c, { status, version: 1, createdBy: 'u1', createdByName: 'Dr Test' });
  const meals = conditionMeals(c.context, readConditionInputs(c.context, dfu.id), dfu.condition!);
  return { c, stored, meals };
}

const pdfFor = (status: 'draft' | 'signed') => {
  const { c, stored, meals } = setup(answers, undefined, status);
  return buildCarePlanSummary({
    module: dfu, phase: 'wound_review', reading: c.reading, patient: { name: 'Test Patient', hospitalNumber: 'T-9' }, date: new Date(NOW),
    review: { ...stored, plan: c.plan, followUp: c.generated.followUp, dressingProtocol: null },
    meals, mealPlan: conditionMealPlan(meals),
  });
};

describe('the review meal plan follows the meal planner condition rules', () => {
  it('builds a full week for a diabetic adult with weight, age, sex and kidney function', () => {
    const { meals } = setup();
    expect(meals.allowed).toBe(true);
    expect(meals.diabetes).toBe(true);
    const run = conditionMealRun(meals)!;
    expect(run.days).toHaveLength(7);
    expect(run.aimKcal).toBe(Math.round((meals.kcal![0] + meals.kcal![1]) / 2));
    expect(run.plan.restrictions.diabetes).toBe(true);
    expect(run.weightKg).toBe(62);
  });

  it('heart failure and cancer in the record add the salt limit and the cancer food rules', () => {
    const { meals } = setup(answers, adult({ ageYears: 60, sex: 'female', comorbidities: ['heart failure', 'breast cancer'] }));
    expect(meals.restrictions?.heartFailure).toBe(true);
    expect(meals.restrictions?.sodiumMgMax).toBeGreaterThan(0);
    expect(meals.restrictions?.cancer).toBeTruthy();
    expect((meals.conditionNotes ?? []).length).toBeGreaterThan(0);
    const run = conditionMealRun(meals)!;
    expect(run.plan.restrictions.heartFailure).toBe(true);
  });

  it('a swapped food is left out of the re-planned week', () => {
    const first = conditionMealRun(setup().meals)!;
    const id = foodsOf(first.days).find(f => f.id)?.id;
    expect(id).toBeTruthy();
    const swapped = withMealSwap(answers, id!);
    expect(mealAvoid(swapped)).toEqual([id]);
    const again = conditionMealRun(setup(swapped).meals)!;
    expect(foodsOf(again.days).some(f => f.id === id)).toBe(false);
    expect(withoutMealSwaps(swapped)[MEAL_AVOID_KEY]).toBeUndefined();
  });

  it('no plan from assumed values: a missing weight is named, with the knee-height estimate offered', () => {
    const { 'core.weight_kg': _w, ...noWeight } = answers;
    void _w;
    const { meals } = setup(noWeight);
    expect(meals.allowed).toBe(false);
    expect(meals.withheld).toMatch(/record a weight/);
    expect(meals.withheld).toMatch(/knee height and MUAC/);
    expect(conditionMealRun(meals)).toBeNull();
  });

  it('a baby under 1 year gets no plan here (the paediatric dietitian plans the feeds)', () => {
    const { meals } = setup(answers, adult({ ageYears: 0.5, sex: 'male' }));
    expect(meals.allowed).toBe(false);
    expect(conditionMealRun(meals)).toBeNull();
  });
});

describe('draft until the review is signed', () => {
  const mealSection = (d: ReturnType<typeof buildCarePlanSummary>) => d.sections.find(s => /^7-day meal plan/.test(s.title ?? ''));

  it('the care plan summary says draft before signing and not after', () => {
    const draft = mealSection(pdfFor('draft'))!;
    expect(draft).toBeTruthy();
    expect(draft.table?.rows.length).toBeGreaterThan(0);
    expect(draft.body).toBe(MEAL_PLAN_DRAFT_NOTE);
    const signed = mealSection(pdfFor('signed'))!;
    expect(signed.body ?? '').not.toContain(MEAL_PLAN_DRAFT_NOTE);
  });
});

describe('signing saves the plan to the Nutrition page', () => {
  beforeEach(() => { store.plans = []; store.saved = []; store.approved = []; });

  const enc = (status: string) => ({ id: 'enc-1', patientId: 'p-1', hospitalId: 'h1', procedureReview: { status } }) as any;

  it('a consultant signing saves and approves the week', async () => {
    const run = conditionMealRun(setup().meals)!;
    const id = await saveReviewMealPlan(enc('signed'), run, { id: 'u1', name: 'Dr Test', role: 'consultant' });
    expect(id).toBeTruthy();
    expect(store.saved).toHaveLength(1);
    expect(store.saved[0].encounterId).toBe('enc-1');
    expect(store.saved[0].patientId).toBe('p-1');
    expect(store.approved).toEqual([{ id, by: { id: 'u1', name: 'Dr Test', role: 'consultant' } }]);
  });

  it('signing again with the same approved week saves nothing new', async () => {
    const run = conditionMealRun(setup().meals)!;
    const first = await saveReviewMealPlan(enc('signed'), run, { id: 'u1', name: 'Dr Test', role: 'consultant' });
    store.plans = [{ ...store.saved[0], approvalStatus: 'approved' }];
    const again = await saveReviewMealPlan(enc('signed'), run, { id: 'u1', name: 'Dr Test', role: 'consultant' });
    expect(again).toBe(first);
    expect(store.saved).toHaveLength(1);
  });

  it('an unsigned review saves nothing; a signer who may not approve leaves a draft', async () => {
    const run = conditionMealRun(setup().meals)!;
    expect(await saveReviewMealPlan(enc('pending_review'), run, { id: 'u2', role: 'nurse' })).toBeNull();
    expect(store.saved).toHaveLength(0);
    await saveReviewMealPlan(enc('signed'), run, { id: 'u3', name: 'Test Porter', role: 'porter' });
    expect(store.saved).toHaveLength(1);
    expect(store.approved).toHaveLength(0);
  });

  it('sameMenu compares the foods and amounts day by day', () => {
    const day = (food: string) => ({ mealPlans: [{ meals: [{ type: 'breakfast', foods: [{ name: food, portion: '1 cup' }] }] }] }) as any;
    expect(sameMenu(day('Pap'), day('Pap'))).toBe(true);
    expect(sameMenu(day('Pap'), day('Moi moi'))).toBe(false);
  });
});

describe('children (owner-confirmed 31 Dec: child bands, protein cap, choking rule)', () => {
  const boy7 = adult({ ageYears: 7, sex: 'male' });
  const kid = { ...answers, 'core.weight_kg': 22, 'core.height_cm': 120, 'core.diabetes': 'none', [D('diabetes_type')]: 'type_1' };

  it('the bands follow WHO/FAO/UNU 2004 by age and sex', () => {
    expect(childEnergyBand(0.5)).toBeNull();
    expect(childEnergyBand(2)!.label).toBe('1–3 years');
    expect(childEnergyBand(17.9)!.label).toBe('14–17 years');
    expect(childEnergyBand(18)).toBeNull();
    expect(childAgeBasedKcal(7, 'male', 22)).toBe(73 * 22);
    expect(childAgeBasedKcal(7, 'female', 22)).toBe(69 * 22);
    expect(childAgeBasedKcal(7, null, 22)).toBeNull();
  });

  it('a child with a recorded weight, age and sex gets a 7-day plan with child targets and the confirmed note', () => {
    expect(CHILD_BANDS_CONFIRMED).toBe(true);
    expect(CHILD_BANDS_NOTE).not.toMatch(/DRAFT/);
    const { meals } = setup(kid, boy7);
    expect(meals.allowed).toBe(true);
    expect(meals.child).toBe(true);
    expect(meals.kcal).toEqual([Math.round(73 * 22 * 1.1), Math.round(73 * 22 * 1.2)]);
    // Child 1.5–2.5 g/kg (33–55 g) capped at the adult wound range 1.25–1.5 g/kg for 22 kg.
    expect(meals.proteinG![1]).toBe(33);
    expect(meals.proteinG![0]).toBeLessThanOrEqual(33);
    expect(meals.why).toMatch(/capped at the adult wound range/);
    const run = conditionMealRun(meals)!;
    expect(run.days).toHaveLength(7);
    expect(run.childNote).toBe(CHILD_BANDS_NOTE); // 7 years: no choking note
    // No adult supplements in a child's plan.
    expect(run.plan.supplementsUsed).toBeFalsy();
  });

  it('a child protein target never exceeds the adult wound range, at any age band', () => {
    for (const [age, kg] of [[2, 12], [7, 22], [12, 40], [16, 55]] as const) {
      const m = setup({ ...kid, 'core.weight_kg': kg }, adult({ ageYears: age, sex: 'female' })).meals;
      expect(m.proteinG![1]).toBeLessThanOrEqual(Math.round(1.5 * kg));
    }
  });

  it('under 5: no whole nuts or hard raw pieces in the week, and the choking note', () => {
    const girl3 = adult({ ageYears: 3, sex: 'female' });
    const { meals } = setup({ ...kid, 'core.weight_kg': 16 }, girl3);
    expect(meals.allowed).toBe(true);
    expect(meals.chokingNote).toBe(CHOKING_NOTE);
    expect(meals.avoid).toEqual(expect.arrayContaining([...CHOKING_AVOID_IDS]));
    const run = conditionMealRun(meals)!;
    expect(run.days).toHaveLength(7);
    expect(run.childNote).toContain(CHOKING_NOTE);
    expect(run.childNote).toContain(CHILD_BANDS_NOTE);
    const ids = foodsOf(run.days).map(f => f.id);
    for (const bad of CHOKING_AVOID_IDS) expect(ids).not.toContain(bad);
    expect(CHOKING_NOTE).toMatch(/groundnuts/);
    expect(CHOKING_NOTE).toMatch(/grapes/);
  });

  it('a small toddler the planner cannot fit still carries the choking rule', () => {
    const m = setup({ ...kid, 'core.weight_kg': 12 }, adult({ ageYears: 2, sex: 'male' })).meals;
    expect(m.allowed).toBe(true);
    expect(m.chokingNote).toBe(CHOKING_NOTE);
    expect(m.avoid).toEqual(expect.arrayContaining([...CHOKING_AVOID_IDS]));
  });

  it('5 and over: no choking rule', () => {
    const m = setup(kid, boy7).meals;
    expect(m.chokingNote).toBeUndefined();
    expect(m.avoid ?? []).not.toContain('groundnut');
  });

  it('age not recorded: no plan, and the choking note is shown (age never assumed)', () => {
    const m = setup(kid, adult({ ageYears: null as unknown as number, sex: 'female' })).meals;
    expect(m.allowed).toBe(false);
    expect(m.withheld).toMatch(/record the age/);
    expect(m.withheld).toContain(CHOKING_NOTE);
    expect(m.chokingNote).toBe(CHOKING_NOTE);
  });

  it('under 1 year, no sex, or no weight: no plan, and the reason is named', () => {
    expect(setup(kid, adult({ ageYears: 0.5, sex: 'male' })).meals.withheld).toMatch(/under 1 year/);
    expect(setup(kid, adult({ ageYears: 7, sex: null })).meals.withheld).toMatch(/record the sex/);
    const { 'core.weight_kg': _w, ...noWeight } = kid;
    void _w;
    const m = setup(noWeight, boy7).meals;
    expect(m.allowed).toBe(false);
    expect(m.withheld).toMatch(/child's measured weight/);
    expect(m.withheld).not.toMatch(/knee height/);
  });
});

describe('feeding route (owner 31 Dec)', () => {
  it('nil by mouth with no tube, or parenteral nutrition: no oral plan', () => {
    expect(setup({ ...answers, [D('nil_by_mouth')]: 'yes' }).meals.withheld).toBe(NO_ORAL_PLAN);
    expect(setup({ ...answers, 'core.nutrition_support': 'parenteral' }).meals.withheld).toBe(NO_ORAL_PLAN);
  });

  it('tube feeding recorded without the tube: asks which tube', () => {
    const m = setup({ ...answers, 'core.nutrition_support': 'enteral' }).meals;
    expect(m.allowed).toBe(false);
    expect(m.withheld).toMatch(/say which tube/);
  });

  it('a PEG with blended home food: the tube feeding plan, from foods that blend smooth', () => {
    const { meals } = setup({ ...answers, [D('nil_by_mouth')]: 'yes', [D('feeding_route')]: 'peg', [D('tube_feed')]: 'blended' });
    expect(meals.allowed).toBe(true);
    expect(meals.feeding).toEqual({ route: 'peg', tubeFeed: 'blended' });
    const run = conditionMealRun(meals)!;
    expect(run.tube!.summary).toBe('PEG tube: blended home food');
    expect(run.tube!.dayLines).toHaveLength(7);
    expect(run.tube!.dayLines[0].join(' ')).toMatch(/Blend the day's food/);
    expect(run.tube!.sections.map(s => s.heading)).toContain('Caring for the PEG tube');
    expect(run.plan.restrictions.feeding).toEqual({ route: 'peg', tubeFeed: 'blended' });
  });

  it('a fine-bore NG: a commercial feed, volumes from the label values', () => {
    const fine = { ...answers, [D('feeding_route')]: 'ng_fine' };
    expect(setup(fine).meals.withheld).toMatch(/energy and protein per mL from the label/);
    const { meals } = setup({ ...fine, [D('feed_product')]: 'Test Feed', [D('feed_kcal_per_ml')]: 1, [D('feed_protein_per_ml')]: 0.04 });
    expect(meals.allowed).toBe(true);
    const run = conditionMealRun(meals)!;
    expect(run.tube!.summary).toBe('NG tube, fine bore: commercial feed');
    expect(run.tube!.dayLines[0][0]).toMatch(/^Test Feed: \d+ mL at each feed/);
    expect(run.days[0].totalKcal).toBeGreaterThan(0);
  });

  it('the PDF and the handout show the tube plan', () => {
    const a = { ...answers, [D('feeding_route')]: 'peg', [D('tube_feed')]: 'blended' };
    const { c, stored, meals } = setup(a);
    const mealPlan = conditionMealPlan(meals)!;
    const doc = buildCarePlanSummary({
      module: dfu, phase: 'wound_review', reading: c.reading, patient: { name: 'Test Patient', hospitalNumber: 'T-9' }, date: new Date(NOW),
      review: { ...stored, plan: c.plan, followUp: c.generated.followUp, dressingProtocol: null }, meals, mealPlan,
    });
    const sec = doc.sections.find(s => /^7-day meal plan: PEG tube/.test(s.title ?? ''))!;
    expect(sec.table!.headers).toEqual(['Day', 'What to give']);
    expect(sec.table!.rows[0][1]).toMatch(/Food to blend for the day/);
    expect(doc.sections.some(s => s.title === 'Tube feeding: Giving a feed')).toBe(true);
    const h = buildConditionHandout({
      moduleId: DFU_MODULE_ID, language: 'ig', plan: planFor(dfu, 'wound_review', a, adult({ ageYears: 60, sex: 'female' })).plan,
      cups: 8, dosesConfirmed: false, mealDays: mealPlan.days, mealTube: mealPlan.tube,
    })!;
    expect(h.sections.some(s => /^PEG tube: blended home food — /.test(s.title))).toBe(true);
    expect(h.notes).toContain('The tube feeding instructions are in English.');
  });
});

describe('child note stays after signing', () => {
  it('the PDF keeps the child bands note once signed, without the pre-signing line', () => {
    const kid = { ...answers, 'core.weight_kg': 30, 'core.height_cm': 135 };
    const { c, stored, meals } = setup(kid, adult({ ageYears: 10, sex: 'female' }), 'signed');
    const doc = buildCarePlanSummary({
      module: dfu, phase: 'wound_review', reading: c.reading, patient: { name: 'Test Patient', hospitalNumber: 'T-9' }, date: new Date(NOW),
      review: { ...stored, plan: c.plan, followUp: c.generated.followUp, dressingProtocol: null }, meals, mealPlan: conditionMealPlan(meals),
    });
    const sec = doc.sections.find(s => /^7-day meal plan/.test(s.title ?? ''))!;
    expect(sec.body).toBe(CHILD_BANDS_NOTE);
  });
});
