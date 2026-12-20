/**
 * Conditions on the meal planner (owner's choices, 20 Dec 2026): cancer by an
 * engine stress factor, the evidence-based cancer food rules, diabetes,
 * kidney disease, heart failure / high BP and liver disease, prefilled from
 * the record. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import { generateWeek, NO_EDITS, type PlannerForm } from '../mealPlan';
import { applyConditions, automaticStress, conditionSources, conditionsFromPrefill, type PlanConditions } from '../mealPlan/conditions';
import { harrisBenedict } from '../engine/energy';
import { estimateProtein } from '../engine/protein';
import { catabolicStates } from '../engine/types';
import { resolveRestrictions } from '../planner/restrictions';
import { ACTIVE_PLANNER_CONFIG } from '../planner/config';
import { toPatientPlan } from '../planner/patientPlan';
import { CANCER_ADVICE, CANCER_FOOD_SAFETY_ADVICE } from '../data/cancerDiet';
import { SALT_RULES } from '../data/supplementProtocol';

const ADULT = { pregnant: false, lactating: false, dialysis: false, parenteralNutrition: false } as const;
const PATIENT = { ...ADULT, ageYears: 40, sex: 'male' as const, weightKg: 68, heightCm: 175 };
const START = new Date(2026, 11, 21);
const NONE: PlanConditions = { on: {}, mobility: 'out_of_bed', stressOverride: null };
const base = { context: { setting: 'ward' as const }, restrictions: {} };

const form = (c: PlanConditions, over: Partial<PlannerForm> = {}): PlannerForm => {
  const a = applyConditions(c, base);
  return { patient: PATIENT, context: a.context, goal: 'maintain', restrictions: a.restrictions, startDate: START,
    energyFactors: a.energyFactors, snacksPerDay: a.snacksPerDay, ...over };
};
const bee = () => (harrisBenedict(PATIENT).inputsUsed as { beeKcal: number }).beeKcal;

describe('prefill from the record', () => {
  it('ticks what the record says, and picks the cancer stress and food safety from the words used', () => {
    const c = conditionsFromPrefill({ malignancy: true, hypertension: true, cirrhosis: true, sickleCell: true }, { setting: 'ward', diabetes: true }, [
      { field: 'Cancer', value: 'Ca prostate on chemotherapy', source: 'problem list (active)' },
      { field: 'Liver cirrhosis / ascites', value: 'Cirrhosis with ascites', source: 'chronic conditions' },
    ]);
    expect(c.on).toMatchObject({ cancer: true, hypertension: true, liver: true, sickleCell: true, diabetes: true, ckd: false, sepsis: false });
    expect(c.cancerStress).toBe('cancer_treatment');
    expect(c.cancerFoodSafety).toBe(true);
    expect(c.ascites).toBe(true);
    const cachexia = conditionsFromPrefill({ malignancy: true }, {}, [{ field: 'Cancer', value: 'Metastatic cancer with cachexia', source: 'chronic conditions' }]);
    expect(cachexia.cancerStress).toBe('cancer_cachexia');
    expect(cachexia.cancerFoodSafety).toBe(false);
  });

  it('says where each tick came from', () => {
    const s = conditionSources([
      { field: 'Cancer', value: 'Ca breast', source: 'problem list (active)' },
      { field: 'Pressure sore', value: 'Sacral sore', source: 'wound monitor' },
      { field: 'Wound', value: 'Sacral sore', source: 'wound monitor' },
    ]);
    expect(s.cancer).toEqual(['problem list (active): Ca breast']);
    expect(s.wound).toEqual(['wound monitor: Sacral sore']);
  });
});

describe('metabolic load → engine energy and protein', () => {
  it('no conditions: the same energy as before (Harris–Benedict × out of bed 1.3, no stress)', () => {
    const r = generateWeek(form(NONE), NO_EDITS);
    expect(r.status).toBe('draft');
    if (r.status !== 'draft') return;
    expect(r.plan.targets.energyKcal).toBe(Math.round(bee() * 1.3));
  });

  it('cancer on treatment: × 1.2 on top of activity, and protein at the high end', () => {
    const c: PlanConditions = { ...NONE, on: { cancer: true }, cancerStress: 'cancer_treatment' };
    const a = applyConditions(c, base);
    expect(a.energyFactors).toEqual({ activity: 'out_of_bed', stress: 'cancer_treatment' });
    expect(catabolicStates(a.context)).toContain('cancer');
    const r = generateWeek(form(c), NO_EDITS);
    if (r.status !== 'draft') throw new Error(r.status);
    expect(r.plan.targets.energyKcal).toBe(Math.round(bee() * 1.3 * 1.2));
    expect(r.plan.targets.protein.min).toBe(Math.round(68 * 1.5));
  });

  it('bed-bound with cachexia: × 1.2 × 1.3', () => {
    const r = generateWeek(form({ ...NONE, mobility: 'bed_bound', on: { cancer: true }, cancerStress: 'cancer_cachexia' }), NO_EDITS);
    if (r.status !== 'draft') throw new Error(r.status);
    expect(r.plan.targets.energyKcal).toBe(Math.round(bee() * 1.2 * 1.3));
  });

  it('only the highest stress counts: sepsis with cancer uses sepsis, and says so', () => {
    const s = automaticStress({ ...NONE, on: { cancer: true, sepsis: true }, cancerStress: 'cancer_cachexia' });
    expect(s.key).toBe('major_sepsis');
    expect(s.reason).toMatch(/cancer ×1\.3 not added on top/);
  });

  it('the clinician can choose another stress factor', () => {
    const a = applyConditions({ ...NONE, on: { sepsis: true }, stressOverride: 'minor_surgery' }, base);
    expect(a.energyFactors.stress).toBe('minor_surgery');
    expect(a.stressReason).toBe('chosen by the clinician');
  });

  it('liver disease: protein 1.2–1.5 g/kg (ESPEN) and a late-evening snack', () => {
    const a = applyConditions({ ...NONE, on: { liver: true } }, base);
    expect(a.snacksPerDay).toBe(3);
    const p = estimateProtein({ patient: PATIENT, context: a.context })[0];
    expect(p.id).toBe('liver');
    expect(p.value).toEqual({ low: Math.round(68 * 1.2), high: Math.round(68 * 1.5) });
  });

  it('a weight-loss plan in cancer needs a clinician override', () => {
    const r = generateWeek(form({ ...NONE, on: { cancer: true } }, { goal: 'loss', targetWeightKg: 60 }), NO_EDITS);
    expect(r.status).toBe('blocked');
  });
});

describe('limits', () => {
  it('heart failure, kidney disease, high BP or ascites set the confirmed salt limit; a limit already set is kept', () => {
    for (const on of [{ heartFailure: true }, { ckd: true }, { hypertension: true }]) {
      expect(applyConditions({ ...NONE, on }, base).restrictions.sodiumMgMax).toBe(SALT_RULES.sodiumMgMax);
    }
    expect(applyConditions({ ...NONE, on: { liver: true } }, base).restrictions.sodiumMgMax).toBeUndefined();
    expect(applyConditions({ ...NONE, on: { liver: true }, ascites: true }, base).restrictions.sodiumMgMax).toBe(SALT_RULES.sodiumMgMax);
    expect(applyConditions({ ...NONE, on: { hypertension: true } }, { ...base, restrictions: { sodiumMgMax: 1500 } }).restrictions.sodiumMgMax).toBe(1500);
  });

  it('diabetes and kidney disease reach the optimiser; unticking removes them', () => {
    const on = applyConditions({ ...NONE, on: { diabetes: true, ckd: true, heartFailure: true } }, base);
    expect(on.restrictions).toMatchObject({ diabetes: true, ckd: {}, heartFailure: true });
    expect(on.context).toMatchObject({ diabetes: true, ckdNonDialysis: true });
    const off = applyConditions(NONE, { context: { setting: 'ward', diabetes: true, sepsis: true }, restrictions: { diabetes: true, ckd: {} } });
    expect(off.context.diabetes).toBeUndefined();
    expect(off.context.sepsis).toBeUndefined();
    expect(off.restrictions.diabetes).toBeUndefined();
    expect(off.restrictions.ckd).toBeUndefined();
  });
});

describe('cancer food rules', () => {
  it('always: no alcohol, processed meat or sugary drinks; on treatment: no raw, uncooked or street food', () => {
    const always = resolveRestrictions(applyConditions({ ...NONE, on: { cancer: true } }, base).restrictions, ACTIVE_PLANNER_CONFIG);
    expect([...always.excludedTags.keys()].sort()).toEqual(['alcohol', 'processed_meat', 'sugary_drink']);
    expect(always.excludedTags.get('processed_meat')?.category).toBe('cancer');
    const safety = resolveRestrictions(applyConditions({ ...NONE, on: { cancer: true }, cancerFoodSafety: true }, base).restrictions, ACTIVE_PLANNER_CONFIG);
    expect([...safety.excludedTags.keys()].sort()).toEqual(['alcohol', 'processed_meat', 'raw_vegetable', 'street_food', 'sugary_drink', 'uncooked']);
  });

  it('the week leaves those foods out and still meets the targets', () => {
    const r = generateWeek(form({ ...NONE, on: { cancer: true }, cancerStress: 'cancer_treatment', cancerFoodSafety: true }), NO_EDITS);
    if (r.status !== 'draft') throw new Error(r.status);
    const served = new Set(r.plan.days.flatMap(d => d.meals.flatMap(m => m.items.map(i => i.componentId))));
    for (const id of ['cabbage-raw', 'cucumber', 'carrot-raw', 'tomato-raw', 'coleslaw', 'abacha', 'suya', 'sausage-roll', 'tiger-nut', 'tiger-nut-milk', 'zobo', 'kunu']) {
      expect(served.has(id)).toBe(false);
    }
    expect(r.plan.weekly.averages.kcal).toBeGreaterThan(r.plan.targets.energyKcal * 0.95);
  });

  it('the patient advice carries the cancer lines', () => {
    const r = generateWeek(form({ ...NONE, on: { cancer: true }, cancerFoodSafety: true }), NO_EDITS);
    if (r.status !== 'draft') throw new Error(r.status);
    const tips = toPatientPlan(r.plan).tips;
    for (const t of [...CANCER_ADVICE, ...CANCER_FOOD_SAFETY_ADVICE]) expect(tips).toContain(t);
  });
});
