/**
 * Preparation and shopping from a finished plan: the ingredient grams of each
 * recipe portion served, each item's fibre (from the planner catalogue, the
 * same per-unit values the optimiser used), and the week's shopping list.
 *
 * Only lookups and sums: grams × portions, added up. No nutrient is
 * recalculated. Weights are EDIBLE raw grams (as the recipes and WAFCT give
 * them): buy extra for peel, bone, shell and waste.
 */

import { CORE_FOOD_TABLE } from '../data/foods';
import { SEED_HOUSEHOLD_MEASURES } from '../data/householdMeasures';
import { UNRESOLVED } from '../data/recipes';
import { getRecipe, round } from '../services/foodRepository';
import { fmtCount, plannerCatalogue } from '../planner/catalogue';
import type { PlanItem, WeeklyMealPlan } from '../planner/types';

export interface IngredientLine {
  /** Key for the shopping list: the WAFCT code, or the intended local ingredient. */
  key: string;
  name: string;
  /** The WAFCT food that stands in for it, when the local ingredient is not in WAFCT. */
  standIn?: string;
  grams: number;
  note?: string;
}

/** Variable units of an item (what the catalogue's per-unit values are per). */
function varUnits(item: PlanItem): number | null {
  const c = plannerCatalogue().byId.get(item.componentId);
  if (!c) return null;
  return c.unitKind === 'portion' ? item.amount.value / c.varStep : item.amount.value;
}

/** Fibre of an item, g (null when the table has no value, or for supplements). */
export function itemFibreG(item: PlanItem): number | null {
  const c = plannerCatalogue().byId.get(item.componentId);
  const n = varUnits(item);
  if (!c || n === null || c.unknown.includes('fibre')) return null;
  return round(c.perVar.fibre * n, 1);
}

function ingredientName(code: string, extra: { substituteFor?: { intended: string }; note?: string }): { key: string; name: string; standIn?: string } {
  if (extra.substituteFor) {
    const food = CORE_FOOD_TABLE.byCode.get(code);
    return { key: `local:${extra.substituteFor.intended}`, name: extra.substituteFor.intended, standIn: food?.name };
  }
  if (code === UNRESOLVED) {
    const name = (extra.note ?? 'Local ingredient').split(':')[0].trim();
    return { key: `local:${name}`, name };
  }
  const food = CORE_FOOD_TABLE.byCode.get(code);
  return { key: code, name: food?.name ?? code };
}

/** Ingredients (raw edible grams) for the amount of a recipe dish in the plan; [] for single foods. */
export function recipeIngredientsFor(item: PlanItem): IngredientLine[] {
  if (item.source.kind !== 'recipe' || item.amount.unit !== 'portion') return [];
  const recipe = getRecipe(item.source.ref);
  if (!recipe) return [];
  const portions = item.amount.value;
  return recipe.ingredients.map(ing => {
    const n = ingredientName(ing.foodCode, ing);
    return { ...n, grams: round(ing.rawGrams * portions), ...(ing.note && ing.foodCode !== UNRESOLVED ? { note: ing.note } : {}) };
  });
}

export interface ShoppingLine {
  key: string;
  name: string;
  standIn?: string;
  /** Edible raw grams for the week; null for items counted in pieces only. */
  grams: number | null;
  /** "1.25 kg", "350 g". */
  quantity: string;
  /** Pieces to buy (eggs, oranges, slices of bread), when the plan counts them. */
  pieces?: string;
  /** Market or household measure, when one is defined for this food. */
  marketUnit?: string;
  /** Where the weight came from (raw or cooked). */
  basis: 'raw' | 'cooked';
  usedIn: string[];
}

export function formatWeight(g: number): string {
  if (g >= 1000) return `${round(g / 1000, 2)} kg`;
  return `${round(g)} g`;
}

const LARGE_MEASURE = new Map<string, { name: string; grams: number }[]>();
for (const m of SEED_HOUSEHOLD_MEASURES) {
  // Market measures defined for a WAFCT code (derica, mudu) or a food code.
  if (!/^\d\d_\d\d\d$/.test(m.appliesTo) || !/^(derica|mudu)-/.test(m.id)) continue;
  const list = LARGE_MEASURE.get(m.appliesTo) ?? [];
  list.push({ name: m.localName ?? m.name, grams: m.grams });
  LARGE_MEASURE.set(m.appliesTo, list);
}

/** WAFCT tap water (drinks are made up with it). */
const TAP_WATER = '12_019';

/** Cooked catalogue foods whose raw weight is bought by a raw-grain market measure. */
const RAW_MARKET_CODE: Record<string, string> = { 'rice-boiled': '01_036', 'beans-boiled': '03_027' };

function marketUnitFor(code: string, grams: number): string | undefined {
  const ms = (LARGE_MEASURE.get(code) ?? []).filter(m => m.grams >= 50).sort((a, b) => b.grams - a.grams);
  const m = ms.find(x => grams >= x.grams * 0.75) ?? ms[ms.length - 1];
  if (!m) return undefined;
  const n = Math.round((grams / m.grams) * 4) / 4;
  return n > 0 ? `about ${fmtCount(n)} × ${m.name} (${m.grams} g)` : undefined;
}

/**
 * The week's shopping list: single foods by their raw (or, when no yield is
 * published, cooked) weight; recipe dishes broken into their ingredients.
 * Supplements are left out (bought as prescribed).
 */
export function shoppingList(plan: WeeklyMealPlan): ShoppingLine[] {
  const acc = new Map<string, { name: string; standIn?: string; grams: number; pieces: number; pieceLabel?: string; basis: 'raw' | 'cooked'; code?: string; usedIn: Set<string> }>();
  const add = (key: string, init: { name: string; standIn?: string; basis: 'raw' | 'cooked'; code?: string }, grams: number, usedIn: string, pieces = 0, pieceLabel?: string) => {
    const a = acc.get(key) ?? { ...init, grams: 0, pieces: 0, pieceLabel, usedIn: new Set<string>() };
    a.grams += grams; a.pieces += pieces; a.usedIn.add(usedIn);
    if (pieceLabel) a.pieceLabel = pieceLabel;
    acc.set(key, a);
  };
  const cat = plannerCatalogue().byId;
  for (const d of plan.days) for (const m of d.meals) for (const it of m.items) {
    if (it.source.kind === 'product') continue;
    if (it.source.kind === 'recipe') {
      for (const ing of recipeIngredientsFor(it)) {
        if (ing.key === TAP_WATER) continue; // drinks are made up with water: nothing to buy
        add(ing.key, { name: ing.name, standIn: ing.standIn, basis: 'raw', code: ing.key.includes(':') ? undefined : ing.key }, ing.grams, it.name);
      }
      continue;
    }
    const c = cat.get(it.componentId);
    const raw = it.rawGrams;
    const grams = raw ?? it.cookedGrams ?? 0;
    const basis: 'raw' | 'cooked' = raw !== null ? 'raw' : 'cooked';
    const piece = c?.spec.unit.kind === 'piece' ? c.spec.unit : null;
    const name = basis === 'raw' && raw !== it.cookedGrams ? `${it.name}: weight before cooking` : it.name;
    add(`food:${it.componentId}`, { name, basis, code: RAW_MARKET_CODE[it.componentId] ?? it.source.ref }, grams, it.name, piece ? it.amount.value : 0, piece ? `${piece.singular}|${piece.plural}` : undefined);
  }
  return [...acc.entries()].map(([key, a]) => ({
    key, name: a.name, ...(a.standIn ? { standIn: a.standIn } : {}),
    grams: round(a.grams), quantity: formatWeight(a.grams),
    ...(a.pieces ? { pieces: `${round(a.pieces)} ${(a.pieceLabel ?? 'piece|pieces').split('|')[round(a.pieces) === 1 ? 0 : 1]}` } : {}),
    ...(a.code && marketUnitFor(a.code, a.grams) ? { marketUnit: marketUnitFor(a.code, a.grams) } : {}),
    basis: a.basis, usedIn: [...a.usedIn].sort(),
  })).filter(l => (l.grams ?? 0) > 0 || l.pieces)
    .sort((x, y) => (y.grams ?? 0) - (x.grams ?? 0));
}

export interface RecipeCard {
  id: string;
  name: string;
  igboName: string;
  portionLabel: string;
  /** Portions served across the week. */
  portionsInWeek: number;
  perPortion: IngredientLine[];
  pendingVerification: boolean;
}

/** The recipes the week uses, with ingredient grams per ONE portion (for the cook). */
export function recipeCards(plan: WeeklyMealPlan): RecipeCard[] {
  const by = new Map<string, RecipeCard>();
  for (const d of plan.days) for (const m of d.meals) for (const it of m.items) {
    if (it.source.kind !== 'recipe' || it.amount.unit !== 'portion') continue;
    const r = getRecipe(it.source.ref);
    if (!r) continue;
    const card = by.get(r.id) ?? {
      id: r.id, name: it.name, igboName: it.igboName, portionLabel: r.portionLabel, portionsInWeek: 0,
      perPortion: recipeIngredientsFor({ ...it, amount: { ...it.amount, value: 1 } }),
      pendingVerification: r.verificationStatus !== 'verified',
    };
    card.portionsInWeek = round(card.portionsInWeek + it.amount.value, 2);
    by.set(r.id, card);
  }
  return [...by.values()].sort((a, b) => b.portionsInWeek - a.portionsInWeek);
}
