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
import { adult } from './fixtures';
import { DFU_MODULE_ID, diabeticFootUlcerReview as dfu } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';
import { buildCarePlanSummary } from '../summaryPdf';
import { conditionMeals } from '../condition/nutrition';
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

  it('a child gets no plan here (the paediatric dietitian plans it)', () => {
    const { meals } = setup(answers, adult({ ageYears: 9, sex: 'male' }));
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
