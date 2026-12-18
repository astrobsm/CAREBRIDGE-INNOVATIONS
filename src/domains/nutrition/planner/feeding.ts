/**
 * How the patient takes food — by mouth, NG tube or PEG tube — and what that
 * means for the plan (owner's rules, data/tubeFeeding.ts):
 *
 *   by mouth   the texture follows chewing and swallowing;
 *   NG, wide   strained, thin blended home food (or a commercial feed);
 *   NG, fine   a commercial feed only;
 *   PEG        smooth blended home food (or a commercial feed).
 *
 * Blended feeds come from the ordinary optimiser, limited to foods that blend
 * smooth (TUBE_BLENDABLE) and to a day's food that fits into the feeds;
 * blendedDay() then blends the day's food to a set energy per mL and shares
 * it equally between the 6 feeds (meals are too uneven to be feeds). A commercial feed is a direct
 * regimen (formulaWeek) built as an ordinary plan, one product item per
 * feed, so the screen, the PDF and saving handle it as they do any plan.
 *
 * Pure: no database, no UI.
 */

import {
  BLENDED_PREPARATION, EATING_LABEL, FORMULA_PREPARATION, GIVING_A_FEED, NG_CARE, NG_STRAINING, PEG_CARE, PEG_CONSISTENCY,
  ORAL_PREP_CONFIRMED, PEG_SITE_WARNINGS, PUREED_FOOD_PREPARATION, SOFT_FOOD_PREPARATION, SWALLOWING_ADVICE, TEXTURE_FOR_EATING, TUBE_BLENDABLE, TUBE_FEEDING_SETTINGS, TUBE_WARNING_SIGNS, isTubeBlendable,
  type EatingAbility,
} from '../data/tubeFeeding';
import type { FeedingRoute } from '../types';
import type { FeedingInput } from '../engine/types';
import { DRAFT_NOTICE, ACTIVE_PLANNER_CONFIG } from './config';
import { plannerCatalogue } from './catalogue';
import { massPerVar } from './solve';
import { ACTIVE_NUTRITION_CONFIG } from '../engine/config';
import type {
  MealPlanRequest, MealSlot, NutrientTotals, PlanDay, PlanItem, PlanMeal, TextureLevel, WeeklyMealPlan,
} from './types';

export type { EatingAbility };
export type { FeedingInput };
export type FeedingRouteKind = FeedingInput['route'];
export type NgBore = NonNullable<FeedingInput['ngBore']>;
export type TubeFeedKind = NonNullable<FeedingInput['tubeFeed']>;

/** A commercial feed, values from the label. */
export interface FormulaProduct {
  product: string;
  kcalPerMl: number;
  proteinGPerMl: number;
  /** mL of water per 100 mL of feed, from the label; null when not given. */
  waterMlPer100Ml: number | null;
}

export const ROUTE_LABEL: Record<FeedingRouteKind, string> = { oral: 'By mouth', ng: 'NG tube', peg: 'PEG tube' };

export const isTube = (f: FeedingInput | null | undefined): boolean => f?.route === 'ng' || f?.route === 'peg';

/** What goes through the tube: null when eating by mouth. A fine-bore NG takes a commercial feed only. */
export function tubeFeedOf(f: FeedingInput | null | undefined): TubeFeedKind | null {
  if (!f || !isTube(f)) return null;
  if (f.route === 'ng' && f.ngBore === 'fine') return 'formula';
  return f.tubeFeed ?? 'blended';
}

/** Blended home food may be chosen (wide-bore NG, PEG). */
export const canBlend = (f: FeedingInput | null | undefined): boolean =>
  !!f && (f.route === 'peg' || (f.route === 'ng' && f.ngBore === 'wide'));

/** The texture the plan starts from by mouth; null for a tube. */
export function textureForFeeding(f: FeedingInput | null | undefined): TextureLevel | null {
  if (!f || f.route !== 'oral') return null;
  return TEXTURE_FOR_EATING[f.eating ?? 'normal'];
}

/** What still has to be said before planning, in plain words. */
export function feedingProblems(f: FeedingInput | null | undefined): string[] {
  if (!f) return [];
  if (f.route === 'ng' && !f.ngBore) return ['Say whether the NG tube is wide bore (14 Fr or larger) or fine bore (12 Fr or smaller).'];
  return [];
}

/** The value for nutrition_assessments.current_feeding_route. */
export function feedingRouteValue(f: FeedingInput | null | undefined): FeedingRoute | undefined {
  if (!f) return undefined;
  return f.route === 'oral' ? 'oral' : f.route === 'ng' ? 'enteral_ng' : 'enteral_peg';
}

/** "PEG tube, blended home food" … for the screen, the PDF and the saved plan. */
export function feedingSummary(f: FeedingInput | null | undefined): string {
  if (!f) return 'not recorded';
  if (f.route === 'oral') return `By mouth: ${EATING_LABEL[f.eating ?? 'normal'].toLowerCase()}`;
  const bore = f.route === 'ng' ? (f.ngBore === 'fine' ? ', fine bore' : f.ngBore === 'wide' ? ', wide bore' : '') : '';
  const feed = tubeFeedOf(f) === 'formula' ? 'commercial feed' : 'blended home food';
  return `${ROUTE_LABEL[f.route]}${bore}: ${feed}`;
}

/** A stored value read back, checked. */
export function restoreFeeding(v: unknown): FeedingInput | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (o.route !== 'oral' && o.route !== 'ng' && o.route !== 'peg') return undefined;
  const out: FeedingInput = { route: o.route };
  if (o.eating === 'normal' || o.eating === 'chewing' || o.eating === 'swallowing') out.eating = o.eating;
  if (o.ngBore === 'wide' || o.ngBore === 'fine') out.ngBore = o.ngBore;
  if (o.tubeFeed === 'blended' || o.tubeFeed === 'formula') out.tubeFeed = o.tubeFeed;
  return out;
}

// ── Blended feeds ───────────────────────────────────────────────────────────

/** Meal slots in time order: a commercial feed's 6 feeds use them. */
const FEED_SLOTS: MealSlot[] = ['breakfast', 'mid_morning', 'lunch', 'afternoon', 'dinner', 'evening'];

/** A component that may go through a tube (blended plans). */
export { isTubeBlendable };

const roundTo = (v: number, step: number) => Math.round(v / step) * step;

/**
 * The food's weight going into the blender, g (≈ mL): its cooked weight (a
 * food's raw weight), else the same estimate the solver caps (water plus the
 * macronutrients); null when the component is not in the catalogue.
 */
function blendGrams(it: PlanItem): number | null {
  if (it.cookedGrams !== null) return it.cookedGrams;
  if (it.source.kind === 'food' && it.rawGrams !== null) return it.rawGrams;
  const c = plannerCatalogue().byId.get(it.componentId);
  return c ? massPerVar(c) * (it.amount.value / c.varStep) : null;
}

export interface BlendFood {
  name: string;
  /** The day's amount, as planned ("½ × 1 plate", "2 eggs", "150 g"). */
  amount: string;
  /** The day's weight, g; null when not known. */
  grams: number | null;
  /** One feed's share (a sixth), g; null when not known. */
  perFeedGrams: number | null;
  /** What to do first ("remove every bone and the skin"). */
  note: string | null;
}

export interface BlendedDay {
  foods: BlendFood[];
  kcal: number;
  proteinG: number;
  /** Weight of the day's food, g (estimated for dishes without a cooked weight). */
  foodGrams: number;
  /** Water to blend the day's food with, mL (boiled and cooled); a sixth of it for one feed. */
  waterMl: number;
  waterPerFeedMl: number;
  /** The day's finished blend, mL, and one feed. */
  volumeMl: number;
  perFeedMl: number;
  feeds: { feed: number; time: string; volumeMl: number }[];
  overMax: boolean;
}

/**
 * A blended tube day: the day's foods blended with water up to
 * TUBE_FEEDING_SETTINGS.blendedKcalPerMl (or the food's own weight when that
 * is more), shared equally between the feeds. A feed's share of each food is
 * given too, for making each feed fresh.
 */
export function blendedDay(day: PlanDay, notes: Record<string, string | null>): BlendedDay {
  const s = TUBE_FEEDING_SETTINGS;
  const n = s.feedTimes.length;
  const items = day.meals.flatMap(m => m.items);
  // The same food on two meals is one line on the shopping-and-blending list.
  const byId = new Map<string, { it: PlanItem; grams: number | null; count: number }>();
  for (const it of items) {
    const g = blendGrams(it);
    const prev = byId.get(it.componentId);
    if (prev) { prev.grams = prev.grams === null || g === null ? null : prev.grams + g; prev.count++; }
    else byId.set(it.componentId, { it, grams: g, count: 1 });
  }
  const foods: BlendFood[] = [...byId.values()].map(({ it, grams, count }) => ({
    name: it.name,
    amount: count === 1 ? it.amount.label : grams !== null ? `${Math.round(grams)} g` : `${count} servings`,
    grams: grams === null ? null : Math.round(grams),
    perFeedGrams: grams === null ? null : Math.max(1, Math.round(grams / n)),
    note: notes[it.componentId] ?? null,
  }));
  const kcal = Math.round(day.totals.kcal);
  const foodGrams = Math.round(foods.reduce((a, f) => a + (f.grams ?? 0), 0));
  const volumeMl = Math.max(roundTo(kcal / s.blendedKcalPerMl, s.roundMl * n), roundTo(foodGrams, s.roundMl * n));
  const waterMl = Math.max(0, roundTo(volumeMl - foodGrams, s.roundMl));
  const perFeedMl = Math.round(volumeMl / n);
  return {
    foods, kcal, proteinG: day.totals.proteinG, foodGrams, waterMl,
    waterPerFeedMl: roundTo(waterMl / n, 5),
    volumeMl, perFeedMl,
    feeds: s.feedTimes.map((time, i) => ({ feed: i + 1, time, volumeMl: perFeedMl })),
    overMax: perFeedMl > s.maxFeedMl,
  };
}

export interface FluidSummary {
  /** Water in the food and feeds, mL. Null when a commercial feed's water is not on the label. */
  feedWaterMl: number | null;
  blendingWaterMl: number;
  flushMl: number;
  /** Extra water to reach the low end of the fluid target, mL/day, and per feed. */
  extraMl: number;
  extraPerFeedMl: number;
  totalMl: number | null;
  target: { low: number; high: number } | null;
  /** True when the flushes and blending water already pass a fluid restriction. */
  overRestriction: boolean;
}

/** The day's fluid by tube: food or feed water, blending water, flushes, and the extra water needed. */
export function tubeFluid(feedWaterMl: number | null, blendingWaterMl: number, feeds: number,
  target: { low: number; high: number } | null | undefined, restrictionMl?: number | null): FluidSummary {
  const s = TUBE_FEEDING_SETTINGS;
  const flushMl = feeds * 2 * s.flushMl;
  const known = feedWaterMl === null ? null : feedWaterMl + blendingWaterMl + flushMl;
  const limit = restrictionMl && restrictionMl > 0 ? restrictionMl : null;
  const goal = target ? (limit ? Math.min(limit, target.low) : target.low) : null;
  const extraMl = known !== null && goal !== null ? Math.max(0, roundTo(goal - known, s.roundMl)) : 0;
  const extraPerFeedMl = feeds ? roundTo(extraMl / feeds, s.roundMl) : 0;
  const totalMl = known === null ? null : known + extraPerFeedMl * feeds;
  return {
    feedWaterMl, blendingWaterMl, flushMl, extraMl, extraPerFeedMl, totalMl,
    target: target ?? null,
    overRestriction: limit !== null && known !== null && known > limit,
  };
}

/** The blended day's fluid. */
export function blendedDayFluid(day: PlanDay, blend: BlendedDay, target: { low: number; high: number } | null | undefined, restrictionMl?: number | null): FluidSummary {
  return tubeFluid(Math.round(day.totals.waterMl), blend.waterMl, blend.feeds.length, target, restrictionMl);
}

// ── A commercial feed ───────────────────────────────────────────────────────

const zeroTotals = (): NutrientTotals => ({
  kcal: 0, proteinG: 0, carbohydrateG: 0, fatG: 0, fibreG: 0, waterMl: 0, sodiumMg: 0, potassiumMg: 0, phosphorusMg: 0, micronutrients: {}, lowerBound: [],
});

const r1 = (v: number) => Math.round(v * 10) / 10;

export function formulaProblems(p: Partial<FormulaProduct> | null | undefined): string[] {
  const out: string[] = [];
  if (!p || !(Number(p.kcalPerMl) > 0)) out.push('Enter the feed\'s energy per mL from the label (e.g. 1.0 kcal/mL).');
  if (!p || !(Number(p.proteinGPerMl) >= 0) || p.proteinGPerMl === undefined) out.push('Enter the feed\'s protein per mL from the label (e.g. 0.04 g/mL).');
  if (p && p.waterMlPer100Ml != null && !(p.waterMlPer100Ml > 0 && p.waterMlPer100Ml <= 100)) out.push('Water per 100 mL must be between 1 and 100.');
  return out;
}

/**
 * The week on a commercial feed: each day's energy target (refeeding steps
 * included) divided into the 6 feeds, rounded to 10 mL. Protein is what the
 * feed gives; the day check says when that is short of the target.
 */
export function formulaWeek(request: MealPlanRequest, product: FormulaProduct, now = new Date()): WeeklyMealPlan {
  const s = TUBE_FEEDING_SETTINGS;
  const T = request.targets;
  const days = Math.max(1, Math.min(7, Math.round(request.structure?.days ?? 7)));
  const labels = request.structure?.dayLabels ?? [];
  const tol = ACTIVE_PLANNER_CONFIG.energyTolerance.value;
  const planDays: PlanDay[] = Array.from({ length: days }, (_, i) => {
    const kcalTarget = T.energyByDay?.[i] ?? T.energyKcal;
    const protein = T.proteinByDay?.[i] ?? T.protein;
    const perFeed = Math.max(s.roundMl, roundTo(kcalTarget / product.kcalPerMl / FEED_SLOTS.length, s.roundMl));
    const meals: PlanMeal[] = FEED_SLOTS.map((slot, f) => {
      const kcal = Math.round(perFeed * product.kcalPerMl);
      const proteinG = r1(perFeed * product.proteinGPerMl);
      const waterMl = product.waterMlPer100Ml != null ? Math.round(perFeed * product.waterMlPer100Ml / 100) : 0;
      const item: PlanItem = {
        componentId: 'enteral', name: product.product || 'Commercial feed', igboName: '', role: 'enteral',
        amount: { value: perFeed, unit: 'mL', label: `${perFeed} mL` },
        rawGrams: null, cookedGrams: null, weightNote: 'product label values', householdMeasure: `${perFeed} mL (measure with the syringe or a marked jug)`,
        kcal, proteinG, carbohydrateG: 0, fatG: 0, micronutrients: {}, lowerBound: [], pendingVerification: false,
        source: { kind: 'product', ref: product.product || 'Commercial feed' },
      };
      return {
        slot, label: `Feed ${f + 1}`, time: s.feedTimes[f], energyShare: 1 / FEED_SLOTS.length, mainDish: null, proteinSource: null,
        items: [item], totals: { ...zeroTotals(), kcal, proteinG, waterMl },
      };
    });
    const totals: NutrientTotals = {
      ...zeroTotals(),
      kcal: meals.reduce((a, m) => a + m.totals.kcal, 0),
      proteinG: r1(meals.reduce((a, m) => a + m.totals.proteinG, 0)),
      waterMl: meals.reduce((a, m) => a + m.totals.waterMl, 0),
    };
    const energyPct = Math.round(totals.kcal / kcalTarget * 100);
    const proteinPct = protein.min > 0 ? Math.round(totals.proteinG / protein.min * 100) : 100;
    const failures: string[] = [];
    if (Math.abs(totals.kcal - kcalTarget) > kcalTarget * tol) failures.push(`Energy ${totals.kcal} kcal is outside ±${Math.round(tol * 100)}% of ${kcalTarget} kcal.`);
    if (totals.proteinG < protein.min) failures.push(`Protein ${totals.proteinG} g is below the ${protein.min} g target: a higher-protein feed or added protein is needed.`);
    if (perFeed > s.maxFeedMl) failures.push(`Each feed is ${perFeed} mL, above ${s.maxFeedMl} mL: use a more concentrated feed, or the clinician may add a feed.`);
    return {
      day: i + 1, label: labels[i] ?? `Day ${i + 1}`, energyTargetKcal: kcalTarget, protein, meals, totals,
      drinkingWaterMl: 0,
      checks: {
        energyWithinTolerance: Math.abs(totals.kcal - kcalTarget) <= kcalTarget * tol, energyPercentOfTarget: energyPct,
        proteinMet: totals.proteinG >= protein.min, proteinPercentOfTarget: proteinPct,
        restrictionsMet: true, portionsWithinLimits: perFeed <= s.maxFeedMl, failures,
      },
      solve: { attempts: 0, outcome: 'milp', roundingBrokeTolerance: false, ms: { menu: 0, solve: 0, rounding: 0, repair: 0, total: 0 } },
    };
  });
  const avg = (k: 'kcal' | 'proteinG' | 'waterMl') => r1(planDays.reduce((a, d) => a + d.totals[k], 0) / planDays.length);
  const averages: NutrientTotals = { ...zeroTotals(), kcal: Math.round(avg('kcal')), proteinG: avg('proteinG'), waterMl: avg('waterMl') };
  const pe = (x: number, t: number) => (t > 0 ? Math.round(x / t * 100) : 0);
  return {
    status: 'draft', notice: DRAFT_NOTICE, generatedAt: now.toISOString(),
    targets: T, restrictions: request.restrictions ?? {},
    structure: { days, snacksPerDay: 3, energySplit: { breakfast: 1 / 6, lunch: 1 / 6, dinner: 1 / 6, snacks: 3 / 6 } },
    goal: { direction: request.goal?.direction ?? 'maintain', text: [], projectedKgPerWeek: null, trajectory: [], refeeding: request.goal?.refeeding ? { level: request.goal.refeeding.level, days: request.goal.refeeding.schedule.length } : null },
    relevantNutrients: [],
    days: planDays,
    weekly: {
      days, averages,
      vsTargets: {
        energyPercent: pe(averages.kcal, T.energyKcal), proteinPercent: pe(averages.proteinG, T.protein.min),
        carbohydratePercentEnergy: 0, fatPercentEnergy: 0, proteinPercentEnergy: averages.kcal ? Math.round(averages.proteinG * 4 / averages.kcal * 100) : 0,
      },
    },
    supplementsUsed: true,
    feedingProduct: product,
    warnings: [`Commercial feed: ${product.product || 'product'} at ${product.kcalPerMl} kcal/mL and ${product.proteinGPerMl} g protein/mL (label values entered by the clinician).`],
    assumptions: [],
    trace: {
      plannerVersion: ACTIVE_PLANNER_CONFIG.version, engineConfigVersion: ACTIVE_NUTRITION_CONFIG.version,
      datasetVersion: 'product label', validationStatus: 'label values entered by the clinician',
      constraints: [], relaxations: [], solverInputs: [], timings: { totalMs: 0, perDayMs: [], maxDayMs: 0 }, excluded: [], seed: 0,
    },
  };
}

/** The fluid of a commercial-feed day. */
export function formulaDayFluid(day: PlanDay, product: FormulaProduct, target: { low: number; high: number } | null | undefined, restrictionMl?: number | null): FluidSummary {
  const feeds = day.meals.filter(m => m.items.length).length;
  return tubeFluid(product.waterMlPer100Ml != null ? Math.round(day.totals.waterMl) : null, 0, feeds, target, restrictionMl);
}

// ── What the screen and the PDF print ───────────────────────────────────────

export interface FeedingSection { heading: string; lines: string[]; /** Wording still awaiting clinical sign-off. */ draft?: boolean }

/** The instructions for this route, in order. Empty for eating normally by mouth. */
export function feedingSections(f: FeedingInput | null | undefined): FeedingSection[] {
  if (!f) return [];
  if (f.route === 'oral') {
    const draft = !ORAL_PREP_CONFIRMED;
    if (f.eating === 'chewing') return [{ heading: 'Preparing soft food', lines: SOFT_FOOD_PREPARATION, draft }];
    if (f.eating === 'swallowing') return [{ heading: 'Preparing pureed food', lines: PUREED_FOOD_PREPARATION, draft }, { heading: 'Swallowing difficulty', lines: SWALLOWING_ADVICE }];
    return [];
  }
  const kind = tubeFeedOf(f);
  const out: FeedingSection[] = [];
  out.push(kind === 'formula'
    ? { heading: 'Preparing the feed', lines: FORMULA_PREPARATION }
    : { heading: 'Preparing the blended feed', lines: [...BLENDED_PREPARATION, f.route === 'ng' ? NG_STRAINING : PEG_CONSISTENCY] });
  out.push({ heading: 'Giving a feed', lines: GIVING_A_FEED });
  out.push(f.route === 'ng'
    ? { heading: 'Caring for the NG tube', lines: NG_CARE }
    : { heading: 'Caring for the PEG tube', lines: PEG_CARE });
  out.push({
    heading: 'Contact the clinic the same day if there is',
    lines: [...TUBE_WARNING_SIGNS, ...(f.route === 'peg' ? PEG_SITE_WARNINGS : [])],
  });
  return out;
}

export type TubeDay =
  | { kind: 'blended'; blend: BlendedDay; fluid: FluidSummary }
  | { kind: 'formula'; product: FormulaProduct; perFeedMl: number; feeds: { feed: number; time: string; volumeMl: number }[]; fluid: FluidSummary };

/** One day of a tube plan, for the screen and the PDF; null when the plan is not a tube plan. */
export function tubeDayOf(plan: WeeklyMealPlan, day: PlanDay): TubeDay | null {
  const f = plan.restrictions.feeding;
  const kind = tubeFeedOf(f);
  if (!kind) return null;
  const restriction = plan.restrictions.fluidMlMax ?? null;
  if (kind === 'formula') {
    const product = plan.feedingProduct;
    if (!product) return null;
    const feeds = day.meals.filter(m => m.items.length).map((m, i) => ({ feed: i + 1, time: m.time, volumeMl: m.items[0].amount.value }));
    return { kind, product, perFeedMl: feeds[0]?.volumeMl ?? 0, feeds, fluid: formulaDayFluid(day, product, plan.targets.fluidMl, restriction) };
  }
  const blend = blendedDay(day, TUBE_BLENDABLE);
  return { kind, blend, fluid: blendedDayFluid(day, blend, plan.targets.fluidMl, restriction) };
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-GB');

/** The fluid line: what the feeds give, and the extra water to add. */
export function fluidText(fl: FluidSummary): string {
  const parts: string[] = [];
  if (fl.feedWaterMl === null) parts.push(`Flushes ${n0(fl.flushMl)} mL a day. The feed's own water is not counted: enter its water per 100 mL from the label`);
  else parts.push(`Fluid from the feeds, blending water and flushes: about ${n0(fl.totalMl! - fl.extraPerFeedMl * TUBE_FEEDING_SETTINGS.feedTimes.length)} mL a day`);
  if (fl.target) parts.push(`target ${n0(fl.target.low)}–${n0(fl.target.high)} mL`);
  let text = parts.join('; ') + '.';
  if (fl.extraPerFeedMl > 0) text += ` Give an extra ${n0(fl.extraPerFeedMl)} mL of water after each feed (${n0(fl.extraPerFeedMl * TUBE_FEEDING_SETTINGS.feedTimes.length)} mL a day).`;
  if (fl.overRestriction) text += ' The flushes and blending water already pass the fluid restriction: review the restriction or the flush volumes.';
  return text;
}

/** The day's instructions, as lines (PDF and screen). */
export function tubeDayLines(t: TubeDay): string[] {
  const times = (t.kind === 'blended' ? t.blend.feeds : t.feeds).map(x => x.time).join(', ');
  if (t.kind === 'formula') {
    return [
      `${t.product.product || 'Commercial feed'}: ${t.perFeedMl} mL at each feed (${times}): ${n0(t.perFeedMl * t.feeds.length)} mL a day.`,
      fluidText(t.fluid),
      ...(t.perFeedMl > TUBE_FEEDING_SETTINGS.maxFeedMl
        ? [`Each feed is ${t.perFeedMl} mL, above ${TUBE_FEEDING_SETTINGS.maxFeedMl} mL: the clinician may add a feed or use a more concentrated feed.`] : []),
    ];
  }
  const b = t.blend;
  const lines = [
    `Blend the day's food with boiled water and make it up to ${n0(b.volumeMl)} mL (about ${n0(b.waterMl)} mL of water). Give ${b.perFeedMl} mL at each feed (${times}).`,
    fluidText(t.fluid),
  ];
  if (b.overMax) lines.push(`Each feed is ${b.perFeedMl} mL, above ${TUBE_FEEDING_SETTINGS.maxFeedMl} mL: the clinician may add a feed or use a commercial feed.`);
  return lines;
}
