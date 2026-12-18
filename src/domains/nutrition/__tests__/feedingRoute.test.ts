/**
 * Feeding route (by mouth, NG tube, PEG tube): the route rules, blended and
 * commercial-feed tube plans, the saved records and the PDF. Fictional patients.
 */
import { describe, it, expect } from 'vitest';
import { generateWeek, NO_EDITS, type PlannerForm } from '../mealPlan';
import { buildMealPlanPdfModel } from '../mealPlan/pdfModel';
import { buildPlannerPrefill } from '../mealPlan/patientPrefill';
import { buildAssessmentRecord } from '../services/assessmentService';
import { toNutritionPlanRecord } from '../planner/persist';
import {
  blendedDay, canBlend, feedingProblems, feedingRouteValue, feedingSections, feedingSummary, formulaProblems,
  restoreFeeding, textureForFeeding, tubeDayLines, tubeDayOf, tubeFeedOf,
} from '../planner/feeding';
import { exclusionsFor, resolveRestrictions } from '../planner/restrictions';
import { ACTIVE_PLANNER_CONFIG } from '../planner/config';
import { plannerCatalogue } from '../planner/catalogue';
import { createHash } from 'crypto';
import * as TF from '../data/tubeFeeding';
import { isTubeBlendable, TUBE_BLENDABLE, TUBE_FEEDING_SETTINGS } from '../data/tubeFeeding';
import type { FeedingInput } from '../engine/types';

const ADULT = { pregnant: false, lactating: false, dialysis: false, parenteralNutrition: false } as const;
const START = new Date(2026, 11, 19);
const form = (feeding: FeedingInput, over: Partial<PlannerForm> = {}): PlannerForm => ({
  patient: { ...ADULT, ageYears: 70, sex: 'male', weightKg: 65, heightCm: 175 },
  context: { setting: 'ward', majorWound: true, feeding }, goal: 'maintain', restrictions: {}, startDate: START, ...over,
});
const FEED = { product: 'Test feed', kcalPerMl: 1, proteinGPerMl: 0.04, waterMlPer100Ml: 84 };

describe('route rules', () => {
  it('a fine-bore NG takes a commercial feed only; wide-bore NG and PEG may blend', () => {
    expect(tubeFeedOf({ route: 'oral' })).toBeNull();
    expect(tubeFeedOf({ route: 'ng', ngBore: 'fine', tubeFeed: 'blended' })).toBe('formula');
    expect(tubeFeedOf({ route: 'ng', ngBore: 'wide' })).toBe('blended');
    expect(tubeFeedOf({ route: 'peg', tubeFeed: 'formula' })).toBe('formula');
    expect(canBlend({ route: 'ng', ngBore: 'fine' })).toBe(false);
    expect(canBlend({ route: 'peg' })).toBe(true);
  });

  it('by mouth, the texture follows chewing and swallowing', () => {
    expect(textureForFeeding({ route: 'oral' })).toBe('regular');
    expect(textureForFeeding({ route: 'oral', eating: 'chewing' })).toBe('soft');
    expect(textureForFeeding({ route: 'oral', eating: 'swallowing' })).toBe('pureed');
    expect(textureForFeeding({ route: 'peg' })).toBeNull();
  });

  it('an NG tube without its bore cannot be planned', () => {
    expect(feedingProblems({ route: 'ng' })[0]).toMatch(/wide bore/);
    expect(feedingProblems({ route: 'ng', ngBore: 'wide' })).toEqual([]);
    const r = generateWeek(form({ route: 'ng' }), NO_EDITS);
    expect(r.status).toBe('blocked');
  });

  it('maps to the assessment column and reads stored values back safely', () => {
    expect(feedingRouteValue({ route: 'oral' })).toBe('oral');
    expect(feedingRouteValue({ route: 'ng', ngBore: 'wide' })).toBe('enteral_ng');
    expect(feedingRouteValue({ route: 'peg' })).toBe('enteral_peg');
    expect(feedingRouteValue(undefined)).toBeUndefined();
    expect(restoreFeeding({ route: 'peg', tubeFeed: 'formula', junk: 1 })).toEqual({ route: 'peg', tubeFeed: 'formula' });
    expect(restoreFeeding({ route: 'iv' })).toBeUndefined();
    expect(restoreFeeding('peg')).toBeUndefined();
    expect(feedingSummary({ route: 'ng', ngBore: 'fine' })).toBe('NG tube, fine bore: commercial feed');
  });

  it('instructions: PEG care for a PEG, NG care for an NG, swallowing advice by mouth only when swallowing is hard', () => {
    const peg = feedingSections({ route: 'peg' }).map(s => s.heading);
    expect(peg).toContain('Caring for the PEG tube');
    expect(peg).not.toContain('Caring for the NG tube');
    expect(feedingSections({ route: 'ng', ngBore: 'wide' }).map(s => s.heading)).toContain('Caring for the NG tube');
    expect(feedingSections({ route: 'oral' })).toEqual([]);
    expect(feedingSections({ route: 'oral', eating: 'swallowing' }).map(s => s.heading)).toEqual(['Preparing pureed food', 'Swallowing difficulty']);
    expect(feedingSections({ route: 'oral', eating: 'chewing' }).map(s => s.heading)).toEqual(['Preparing soft food']);
    // The soft and pureed wording awaits sign-off; the confirmed tube wording is not marked draft.
    expect(feedingSections({ route: 'oral', eating: 'chewing' })[0].draft).toBe(!TF.ORAL_PREP_CONFIRMED);
    expect(feedingSections({ route: 'peg' }).some(s => s.draft)).toBe(false);
  });

  it('a commercial feed needs its label values', () => {
    expect(formulaProblems(null).length).toBe(2);
    expect(formulaProblems(FEED)).toEqual([]);
    expect(formulaProblems({ ...FEED, waterMlPer100Ml: 150 })[0]).toMatch(/between 1 and 100/);
  });
});

describe('blended food', () => {
  it('foods that do not blend smooth are left out of a tube plan', () => {
    const rr = resolveRestrictions({ feeding: { route: 'peg' } }, ACTIVE_PLANNER_CONFIG);
    expect(rr.tubeBlend).toBe(true);
    const cat = plannerCatalogue();
    const notBlendable = cat.list.find(c => !isTubeBlendable(c.id) && c.source.kind === 'food');
    expect(notBlendable).toBeTruthy();
    expect(exclusionsFor(notBlendable!, rr).map(e => e.text).join(' ')).toMatch(/feeding tube/);
    const blendable = cat.list.find(c => isTubeBlendable(c.id))!;
    expect(exclusionsFor(blendable, rr).map(e => e.text).join(' ')).not.toMatch(/feeding tube/);
    expect(resolveRestrictions({ feeding: { route: 'peg', tubeFeed: 'formula' } }, ACTIVE_PLANNER_CONFIG).tubeBlend).toBe(false);
  });

  for (const [name, feeding] of [['PEG', { route: 'peg' }], ['wide-bore NG', { route: 'ng', ngBore: 'wide' }]] as const) {
    it(`${name}: 7 days, every day passes, 6 equal feeds of at most ${TUBE_FEEDING_SETTINGS.maxFeedMl} mL`, () => {
      const r = generateWeek(form(feeding), NO_EDITS);
      expect(r.status).toBe('draft');
      if (r.status !== 'draft') return;
      expect(r.plan.days).toHaveLength(7);
      for (const d of r.plan.days) {
        for (const m of d.meals) for (const it of m.items) expect(isTubeBlendable(it.componentId)).toBe(true);
        const b = blendedDay(d, TUBE_BLENDABLE);
        expect(b.feeds).toHaveLength(6);
        expect(b.overMax).toBe(false);
        expect(b.perFeedMl).toBeLessThanOrEqual(TUBE_FEEDING_SETTINGS.maxFeedMl);
        expect(b.volumeMl).toBeGreaterThanOrEqual(b.foodGrams);
        expect(b.waterMl).toBeGreaterThanOrEqual(0);
      }
      const td = tubeDayOf(r.plan, r.plan.days[0])!;
      expect(td.kind).toBe('blended');
      expect(tubeDayLines(td)[0]).toMatch(/^Blend the day's food/);
    });
  }
});

describe('a high energy target', () => {
  it('when the day cannot fit into 6 feeds of 300 mL, the planner says so and points to a commercial feed', () => {
    const r = generateWeek(form({ route: 'peg' }, { patient: { ...ADULT, ageYears: 30, sex: 'male', weightKg: 95, heightCm: 190 } }), NO_EDITS);
    expect(r.status).toBe('infeasible');
    if (r.status !== 'infeasible') return;
    expect(r.engineTargets.energyKcal).toBeGreaterThan(1900);
    expect(JSON.stringify(r.conflicts)).toMatch(/use a commercial feed/);
  });
});

describe('commercial feed', () => {
  it('a fine-bore NG without the label values is blocked; with them, 6 feeds a day of the day\'s energy', () => {
    const blocked = generateWeek(form({ route: 'ng', ngBore: 'fine' }), NO_EDITS);
    expect(blocked.status).toBe('blocked');
    if (blocked.status === 'blocked') expect(blocked.reason).toMatch(/Commercial feed/);

    const r = generateWeek(form({ route: 'ng', ngBore: 'fine' }, { formula: FEED }), NO_EDITS);
    expect(r.status).toBe('draft');
    if (r.status !== 'draft') return;
    expect(r.plan.feedingProduct?.product).toBe('Test feed');
    const d = r.plan.days[0];
    const feeds = d.meals.filter(m => m.items.length);
    expect(feeds).toHaveLength(6);
    expect(new Set(feeds.map(m => m.items[0].amount.value)).size).toBe(1);
    const perFeed = feeds[0].items[0].amount.value;
    expect(perFeed % TUBE_FEEDING_SETTINGS.roundMl).toBe(0);
    expect(Math.abs(perFeed * 6 - r.plan.targets.energyKcal)).toBeLessThanOrEqual(6 * TUBE_FEEDING_SETTINGS.roundMl);
    const td = tubeDayOf(r.plan, d)!;
    expect(td.kind).toBe('formula');
    expect(tubeDayLines(td)[0]).toContain(`${perFeed} mL at each feed`);
    const over = perFeed > TUBE_FEEDING_SETTINGS.maxFeedMl;
    expect(tubeDayLines(td).some(l => /above 300 mL/.test(l))).toBe(over);
  });
});

describe('records and PDF', () => {
  it('the assessment records the route; the planner prefill brings it back', () => {
    const data = { patient: { id: 'p1', dateOfBirth: '1956-01-01', gender: 'male', registeredHospitalId: 'h1' },
      vitals: [{ id: 'v1', weight: 65, height: 175, recordedAt: '2026-12-01T08:00:00Z' }], measurements: [], labs: [] };
    const rec = buildAssessmentRecord(data, { context: { setting: 'ward', feeding: { route: 'peg' } } }, { assessedBy: 'u1' }, new Date('2026-12-18T10:00:00Z'));
    expect(rec.currentFeedingRoute).toBe('enteral_peg');
    const pre = buildPlannerPrefill({ now: new Date('2026-12-18T10:00:00Z'), patient: { id: 'p1', dateOfBirth: '1956-01-01', gender: 'male' },
      vitals: data.vitals, assessments: [{ id: rec.id, assessedAt: '2026-12-18T10:00:00Z', engine: rec.engine as never }] });
    expect(pre.context.feeding).toEqual({ route: 'peg' });
  });

  it('a saved tube plan is marked enteral, with the route in its restrictions', () => {
    const r = generateWeek(form({ route: 'peg' }), NO_EDITS);
    if (r.status !== 'draft') throw new Error(r.status);
    const rec = toNutritionPlanRecord(r.plan, r.request, { patientId: 'p1', createdBy: 'u1', now: START });
    expect(rec.enteralFeeding).toBe(true);
    expect(rec.mealFrequency).toBe(6);
    expect(rec.dietaryRestrictions).toContain('feeding: PEG tube: blended home food');
  });

  it('the PDF of a tube plan is a tube feeding plan with the feeds and PEG care', async () => {
    const r = generateWeek(form({ route: 'peg' }), NO_EDITS);
    if (r.status !== 'draft') throw new Error(r.status);
    const model = buildMealPlanPdfModel({ plan: r.plan, startDate: START, patient: { name: 'Test Patient' }, practice: { name: 'Test Clinic' } });
    expect(model.title).toBe('7-day tube feeding plan');
    expect(model.days[0].tube?.feeds).toMatch(/Feed 1 06:00/);
    expect(model.days[0].tube?.foods.length).toBeGreaterThan(0);
    expect(model.days[0].water).toBeFalsy();
    expect(model.feedingSections.map(s => s.heading)).toContain('Caring for the PEG tube');
    expect(model.feedingDraftNote).toBeNull();

    const f = generateWeek(form({ route: 'ng', ngBore: 'fine' }, { formula: FEED }), NO_EDITS);
    if (f.status !== 'draft') throw new Error(f.status);
    const fm = buildMealPlanPdfModel({ plan: f.plan, startDate: START, patient: { name: 'Test Patient' }, practice: { name: 'Test Clinic' } });
    expect(fm.shopping).toEqual([]);
    expect(fm.preparationNotes).toEqual([]);
    expect(JSON.stringify(fm.weekly)).toMatch(/as on the feed's label/);
    const { renderMealPlanPdf } = await import('../mealPlan/pdfRender');
    for (const m of [model, fm]) {
      const out = await renderMealPlanPdf(m);
      expect(out).toBeTruthy();
    }
  });
});

describe('owner-confirmed clinical content (18 Dec 2026)', () => {
  // Any change to the wording, the food list or the settings changes this hash.
  // Change them only with the owner's confirmation, then pin the new hash.
  const content = JSON.stringify([TF.TUBE_FEEDING_SETTINGS, TF.TUBE_BLENDABLE, TF.EATING_LABEL, TF.TEXTURE_FOR_EATING, TF.SWALLOWING_ADVICE,
    TF.BLENDED_PREPARATION, TF.NG_STRAINING, TF.PEG_CONSISTENCY, TF.FORMULA_PREPARATION, TF.GIVING_A_FEED, TF.NG_CARE, TF.PEG_CARE,
    TF.PEG_SITE_WARNINGS, TF.TUBE_WARNING_SIGNS]);
  it('is confirmed and unchanged', () => {
    expect(TF.OWNER_CONFIRMED).toBe(true);
    expect(createHash('sha256').update(content).digest('hex')).toBe('0c62194b99f2be185c3302e6f9403946a0151012a5fee4cd12c5577b4910b023');
  });
});
