/**
 * Stage 5/6: the planner page's 7-day plan, shopping list, PDF model, scope
 * guards and patient prefill (src/domains/nutrition/mealPlan).
 */
import { describe, it, expect } from 'vitest';
import { writeFileSync, mkdirSync } from 'fs';
import { dirname } from 'path';
import {
  buildPlannerPrefill, generateWeek, swapItem, toggleDayLock, daySignature, NO_EDITS,
  shoppingList, recipeCards, proteinReductionNote, recipeIngredientsFor, itemFibreG, buildMealPlanPdfModel, mapAllergies,
  type PlannerForm,
} from '../mealPlan';
import { FOOD_COMPOSITION_ACKNOWLEDGEMENT } from '../data/foodSourceAcknowledgement';
import { REFER_MESSAGE } from '../engine/guards';
import { plannerCatalogue } from '../planner/catalogue';
import type { WeeklyMealPlan } from '../planner/types';

const ADULT = { pregnant: false, lactating: false, dialysis: false, parenteralNutrition: false } as const;
const START = new Date(2026, 10, 30); // Monday 30 November 2026

function form(over: Partial<PlannerForm> = {}): PlannerForm {
  return {
    patient: { ...ADULT, ageYears: 45, sex: 'male', weightKg: 70, heightCm: 172 },
    context: { setting: 'ward', majorWound: true },
    // The clinician plans protein at 1.5 g/kg (the engine's wound range is 1.5–2 g/kg).
    proteinG: 105,
    goal: 'maintain', restrictions: {}, startDate: START, ...over,
  };
}

function draft(f: PlannerForm, edits = NO_EDITS, prev?: WeeklyMealPlan) {
  const r = generateWeek(f, edits, prev);
  if (r.status !== 'draft') throw new Error(JSON.stringify(r).slice(0, 1500));
  return r;
}

const items = (p: WeeklyMealPlan) => p.days.flatMap(d => d.meals.flatMap(m => m.items));
const byId = plannerCatalogue().byId;

describe('7-day generator (engine targets → optimiser)', () => {
  const { plan, request } = draft(form());

  it('plans 7 days, each within ±5% of energy and at least the protein target', () => {
    expect(plan.days).toHaveLength(7);
    for (const d of plan.days) {
      expect(d.checks.failures, d.label).toEqual([]);
      expect(Math.abs(d.checks.energyPercentOfTarget - 100)).toBeLessThanOrEqual(5);
      expect(d.totals.proteinG).toBeGreaterThanOrEqual(d.protein.min - 0.05);
    }
    expect(request.targets.energyKcal).toBeGreaterThan(1200);
  });

  it('no two days are the same, and days carry dates', () => {
    expect(new Set(plan.days.map(daySignature)).size).toBe(7);
    expect(plan.days[0].label).toBe('Monday 30 Nov');
    expect(plan.days[6].label).toBe('Sunday 6 Dec');
  });

  it('every item has grams, household measure, kcal, protein, carbohydrate and fat', () => {
    for (const it of items(plan)) {
      expect(it.rawGrams ?? it.cookedGrams, it.name).not.toBeNull();
      expect((it.rawGrams ?? it.cookedGrams)!).toBeGreaterThan(0);
      expect(it.householdMeasure, it.name).toBeTruthy();
      for (const k of ['kcal', 'proteinG', 'carbohydrateG', 'fatG'] as const) expect(Number.isFinite(it[k]), `${it.name} ${k}`).toBe(true);
      expect(it.kcal).toBeGreaterThan(0);
    }
  });

  it('meals cover breakfast, mid-morning, lunch, afternoon and dinner', () => {
    const slots = new Set(plan.days[0].meals.map(m => m.slot));
    for (const s of ['breakfast', 'mid_morning', 'lunch', 'afternoon', 'dinner']) expect(slots.has(s as never), s).toBe(true);
  });

  it('recipe dishes list their raw ingredients scaled to the amount served', () => {
    const rec = items(plan).find(i => i.source.kind === 'recipe' && i.amount.unit === 'portion')!;
    const lines = recipeIngredientsFor(rec);
    expect(lines.length).toBeGreaterThan(0);
    const sum = lines.reduce((a, l) => a + l.grams, 0);
    expect(Math.abs(sum - rec.rawGrams!)).toBeLessThanOrEqual(lines.length); // per-line rounding only
  });

  it('fibre comes from the same catalogue values the optimiser used', () => {
    const egg = items(plan).find(i => i.componentId === 'egg-boiled');
    if (egg) expect(itemFibreG(egg)).toBeCloseTo(byId.get('egg-boiled')!.perVar.fibre * egg.amount.value, 1);
    expect(items(plan).some(i => (itemFibreG(i) ?? 0) > 0)).toBe(true);
  });
});

describe('engine targets for a major wound', () => {
  const r = generateWeek(form({ proteinG: null }));
  it('the engine plans the high end (2 g/kg); food alone cannot reach it, so the week is planned at the LOW end and says so', () => {
    expect(r.status).toBe('draft');
    if (r.status !== 'draft') return;
    expect(r.engineTargets.protein).toMatchObject({ planned: 140, low: 105, high: 140 });
    expect(r.proteinReduced).toMatchObject({ fromG: 140, toG: 105 });
    expect(r.plan.targets.protein.min).toBe(105);
    const note = proteinReductionNote(r.plan)!;
    expect(note).toBe('Protein target reduced to 105 g/day (1.5 g/kg) because food alone cannot reach 140 g/day (2 g/kg) on every day of this plan; consider an oral nutritional supplement.');
    expect(r.plan.targets.derivation[0]).toBe(note);
    for (const d of r.plan.days) expect(d.checks.failures).toEqual([]);
    const model = buildMealPlanPdfModel({ plan: r.plan, startDate: START, patient: { name: 'X' }, practice: { name: 'P' } });
    expect(model.adjustments).toEqual([note]);
    expect(model.targets.find(t => t[0] === 'Protein')![1]).toContain('reduced');
  });
  it('a protein the clinician set is never lowered', () => {
    const own = generateWeek(form({ proteinG: 140 }));
    expect(own.status).toBe('infeasible');
    if (own.status === 'infeasible') expect(own.conflicts[0].suggestions.length).toBeGreaterThan(0);
  });
});

describe('restrictions', () => {
  it('allergy exclusion: no fish, crayfish or egg anywhere in the week', () => {
    const { plan } = draft(form({ restrictions: { allergies: ['fish', 'shellfish', 'egg'] } }));
    for (const it of items(plan)) {
      const tags = byId.get(it.componentId)!.tags;
      expect(tags.has('fish') || tags.has('shellfish') || tags.has('egg'), it.name).toBe(false);
    }
  });

  it('diabetes: carbohydrate ≤ 45% of energy, no meal over 35% of the day\'s carbohydrate, no sugary items', () => {
    const { plan } = draft(form({ context: { setting: 'outpatient', diabetes: true }, patient: { ...ADULT, ageYears: 58, sex: 'female', weightKg: 80, heightCm: 160 } }));
    expect(plan.restrictions.diabetes).toBe(true);
    for (const d of plan.days) {
      expect((d.totals.carbohydrateG * 4) / d.totals.kcal).toBeLessThanOrEqual(0.45 * 1.05 + 0.01);
      for (const m of d.meals) expect(m.totals.carbohydrateG, `${d.label} ${m.label}`).toBeLessThanOrEqual(d.totals.carbohydrateG * 0.35 * 1.05 + 1);
    }
    for (const it of items(plan)) {
      const tags = byId.get(it.componentId)!.tags;
      expect(tags.has('added_sugar') || tags.has('sugary_drink'), it.name).toBe(false);
    }
  });
});

describe('swap, lock and re-solve', () => {
  const first = draft(form());
  it('a swapped item is gone from every unlocked day; a locked day is kept as it was', () => {
    const lunch = first.plan.days[2].meals.find(m => m.slot === 'lunch')!;
    const target = lunch.items[0].componentId;
    let edits = toggleDayLock(NO_EDITS, 1);
    edits = swapItem(edits, target);
    const second = draft(form(), edits, first.plan);
    expect(daySignature(second.plan.days[0])).toBe(daySignature(first.plan.days[0]));
    for (const d of second.plan.days.slice(1)) for (const m of d.meals) for (const it of m.items) expect(it.componentId).not.toBe(target);
    expect(second.plan.trace.relaxations.some(r => r.day === 1 && r.what.includes('locked'))).toBe(true);
    for (const d of second.plan.days) expect(d.checks.failures).toEqual([]);
  });
  it('a new seed offers a different week', () => {
    const other = draft(form(), { ...NO_EDITS, seed: 1 });
    expect(other.plan.days.map(daySignature)).not.toEqual(first.plan.days.map(daySignature));
  });
});

describe('scope guards: refer instead of a plan', () => {
  it('a child gets the referral message and no plan', () => {
    const r = generateWeek(form({ patient: { ...ADULT, ageYears: 12, sex: 'female', weightKg: 35, heightCm: 145 } }));
    expect(r.status).toBe('refer');
    if (r.status === 'refer') expect(r.message).toBe(REFER_MESSAGE);
    expect('plan' in r).toBe(false);
  });
  it('pregnancy and dialysis are referred too', () => {
    expect(generateWeek(form({ patient: { ...ADULT, ageYears: 30, sex: 'female', weightKg: 65, heightCm: 160, pregnant: true } })).status).toBe('refer');
    expect(generateWeek(form({ patient: { ...ADULT, ageYears: 60, sex: 'male', weightKg: 70, heightCm: 170, dialysis: true } })).status).toBe('refer');
  });
  it('missing weight and height: not computable, no plan', () => {
    const r = generateWeek(form({ patient: { ...ADULT, ageYears: 40, sex: 'male' } }));
    expect(r.status).toBe('not_computable');
  });
});

describe('shopping list', () => {
  const { plan } = draft(form());
  const list = shoppingList(plan);
  it('aggregates the week: recipe ingredients summed across every portion served', () => {
    let expected = 0;
    for (const d of plan.days) for (const m of d.meals) for (const it of m.items) {
      for (const ing of recipeIngredientsFor(it)) if (ing.key === '09_057') expected += ing.grams;
    }
    const cray = list.find(l => l.key === '09_057');
    if (expected > 0) expect(cray!.grams).toBe(Math.round(expected));
    expect(new Set(list.map(l => l.key)).size).toBe(list.length);
  });
  it('single foods are listed once with the week\'s total, pieces counted', () => {
    const eggs = items(plan).filter(i => i.componentId === 'egg-boiled');
    if (eggs.length) {
      const line = list.find(l => l.key === 'food:egg-boiled')!;
      expect(line.pieces).toBe(`${eggs.reduce((a, i) => a + i.amount.value, 0)} eggs`);
    }
    for (const l of list) expect(l.quantity).toMatch(/^\d+(\.\d+)? (g|kg)$/);
  });
  it('recipe cards give ingredients for one portion and the week\'s portion count', () => {
    const cards = recipeCards(plan);
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) { expect(c.perPortion.length).toBeGreaterThan(0); expect(c.portionsInWeek).toBeGreaterThan(0); }
  });
});

describe('PDF model (pure, before jsPDF)', () => {
  // Engine protein (no clinician value): the sample PDF shows the protein-reduction note.
  const { plan } = draft(form({ proteinG: null, restrictions: { allergies: ['groundnut'] } }));
  const model = buildMealPlanPdfModel({
    plan, startDate: START, now: new Date(2026, 10, 29),
    patient: { name: 'Ngozi Okafor', hospitalNumber: 'CB-0042', ageYears: 45, sex: 'female', weightKg: 70, heightCm: 172, diagnoses: ['Chronic leg ulcer'], allergies: ['Groundnut'] },
    practice: { name: 'Example Plastic Surgery Clinic, Enugu' }, clinician: { name: 'Dr A. Example', role: 'Plastic surgeon' },
  });
  it('carries the mandatory acknowledgement, the draft notice and a sign-off line', () => {
    expect(model.acknowledgement).toBe(FOOD_COMPOSITION_ACKNOWLEDGEMENT);
    expect(model.draftNotice).toBe(plan.notice);
    expect(model.decisionSupport).toMatch(/reviewed/i);
    expect(model.signOff.join(' ')).toMatch(/Signature/);
    expect(model.signOff[0]).toContain('Dr A. Example');
    expect(model.subtitle).toMatch(/^Draft for clinician review/);
    expect(model.approvedLine).toBeNull();
  });
  it('once a clinician approves: no draft wording anywhere, and who approved and when', () => {
    const approved = buildMealPlanPdfModel({
      plan, startDate: START, now: new Date(2026, 10, 29),
      patient: { name: 'Ngozi Okafor', hospitalNumber: 'CB-0042' }, practice: { name: 'Example Clinic' },
      clinician: { name: 'Dr A. Example' }, approval: { byName: 'Dr B. Fictional', role: 'senior_registrar', at: new Date(2026, 10, 29, 14, 5) },
    });
    expect(approved.subtitle).toMatch(/^Approved plan · /);
    expect(approved.draftNotice).toBe('');
    expect(approved.decisionSupport).toBe('');
    expect(approved.approvedLine).toBe('Approved by Dr B. Fictional (senior registrar) on 29 November 2026.');
    expect(approved.signOff[1]).toMatch(/approved by: Dr B\. Fictional \(senior registrar\) on 29 November 2026/);
    const printed = JSON.stringify({ ...approved, planWarnings: [], derivation: [], feedingSections: [], feedingDraftNote: null });
    expect(printed).not.toMatch(/Draft for clinician|decision-support software|Decision support only|Review before clinical use|______________________/);
    // The licence acknowledgement is always printed.
    expect(approved.acknowledgement).toBe(FOOD_COMPOSITION_ACKNOWLEDGEMENT);
    // The administrator account's role is not printed.
    const admin = buildMealPlanPdfModel({ plan, startDate: START, patient: { name: 'X' }, practice: { name: 'Y' }, approval: { byName: 'Dr Owner', role: 'super_admin', at: new Date(2026, 10, 29) } });
    expect(admin.approvedLine).toBe('Approved by Dr Owner on 29 November 2026.');
  });
  it('7 day tables: every row has amount, weight, household measure and nutrients; totals vs targets', () => {
    expect(model.days).toHaveLength(7);
    for (const d of model.days) {
      expect(d.targets.kcal).toBeGreaterThan(0);
      expect(d.percent.kcal).toBeGreaterThanOrEqual(95);
      const rowKcal = d.meals.flatMap(m => m.rows).reduce((a, r) => a + r.kcal, 0);
      expect(Math.abs(rowKcal - d.totals.kcal)).toBeLessThanOrEqual(d.meals.flatMap(m => m.rows).length);
      for (const r of d.meals.flatMap(m => m.rows)) {
        expect(r.grams).toMatch(/\d+ g/);
        expect(r.household).toBeTruthy();
        expect(r.quantity).toBeTruthy();
      }
    }
  });
  it('patient lines, targets, review date, shopping list and warning signs are present', () => {
    expect(model.patientLines).toContainEqual(['Hospital no.', 'CB-0042']);
    expect(model.targets[0][1]).toContain(String(plan.targets.energyKcal));
    expect(model.reviewLine).toContain('7 December 2026');
    expect(model.shopping.length).toBeGreaterThan(5);
    expect(model.warningSigns.length).toBeGreaterThanOrEqual(3);
    expect(model.fileName).toBe('Meal_plan_7_day_Ngozi_Okafor_2026-11-30.pdf');
  });
  it('Igbo names are optional', () => {
    const noIgbo = buildMealPlanPdfModel({ plan, startDate: START, patient: { name: 'X' }, practice: { name: 'P' }, igboLabels: false });
    const withIgbo = model.days.flatMap(d => d.meals.flatMap(m => m.rows.map(r => r.item))).join(' ');
    const without = noIgbo.days.flatMap(d => d.meals.flatMap(m => m.rows.map(r => r.item))).join(' ');
    expect(without.length).toBeLessThanOrEqual(withIgbo.length);
  });

  it('renders with jsPDF (and writes a sample when MEAL_PLAN_SAMPLE_PDF is set)', async () => {
    const { renderMealPlanPdf } = await import('../mealPlan/pdfRender');
    const doc = renderMealPlanPdf(model);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(9);
    const out = process.env.MEAL_PLAN_SAMPLE_PDF;
    if (out) {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, Buffer.from(doc.output('arraybuffer')));
    }
  });
});

describe('patient prefill', () => {
  const now = new Date('2026-11-29T10:00:00Z');
  const pre = buildPlannerPrefill({
    now,
    patient: {
      id: 'p1', firstName: 'Chidi', lastName: 'Eze', hospitalNumber: 'H-9', dateOfBirth: '1970-05-01', gender: 'male', phone: '0803',
      allergies: ['Penicillin', 'Crayfish', 'groundnut', 'Ugwu leaves'], chronicConditions: ['Type 2 diabetes mellitus', 'Hypertension'],
    },
    vitals: [
      { id: 'v1', weight: 81, height: 175, recordedAt: '2026-11-01T08:00:00Z' },
      { id: 'v2', weight: 79.5, recordedAt: '2026-11-20T08:00:00Z' },
    ],
    measurements: [],
    problems: [{ label: 'Diabetic foot ulcer, right', status: 'active' }, { label: 'Sepsis', status: 'resolved' }, { label: 'Not pregnant', status: 'active' }],
    burns: [{ tbsaPercentage: 12, timeOfInjury: '2026-11-25T00:00:00Z', createdAt: '2026-11-25T02:00:00Z' }],
    wounds: [{ status: 'healed', label: 'old graft site' }],
    assessments: [{ id: 'a1', assessedAt: '2026-11-21T09:00:00Z', mustScore: 2, bmi: 26 }],
  });
  it('demographics and the latest weight / height from vital signs', () => {
    expect(pre.display).toMatchObject({ name: 'Chidi Eze', hospitalNumber: 'H-9', ageYears: 56, sex: 'male' });
    expect(pre.patient.weightKg).toBe(79.5);
    expect(pre.patient.heightCm).toBe(175);
    expect(pre.sources.find(s => s.field === 'Weight')!.source).toContain('vital signs');
  });
  it('diagnoses: diabetes, wound and burns found; resolved and negated problems ignored', () => {
    expect(pre.context.diabetes).toBe(true);
    expect(pre.restrictions.diabetes).toBe(true);
    expect(pre.context.majorWound).toBe(true);
    expect(pre.context.burns).toEqual({ tbsaPercent: 12, postBurnDay: 5 });
    expect(pre.context.sepsis).toBeUndefined();
    expect(pre.patient.pregnant).toBe(false);
  });
  it('allergies: food ones mapped to tags, drugs set aside, unknown foods flagged', () => {
    expect(pre.restrictions.allergies).toEqual(['shellfish', 'groundnut']);
    expect(pre.allergies.notFood).toEqual(['Penicillin']);
    expect(pre.allergies.unmatched).toEqual(['Ugwu leaves']);
    expect(mapAllergies(['Egg', 'lactose intolerance', 'NKDA']).matched.map(m => m.tag)).toEqual(['egg', 'milk']);
  });
  it('the latest saved assessment is shown', () => {
    expect(pre.latestAssessment).toMatchObject({ id: 'a1', mustScore: 2, bmi: 26 });
  });
  it('a prefilled child is referred, not planned', () => {
    const child = buildPlannerPrefill({ now, patient: { id: 'c', dateOfBirth: '2016-01-01', gender: 'female' }, vitals: [{ weight: 30, height: 135, recordedAt: '2026-11-28' }] });
    const r = generateWeek({ patient: child.patient, context: child.context, goal: 'maintain', restrictions: child.restrictions });
    expect(r.status).toBe('refer');
  });
});
