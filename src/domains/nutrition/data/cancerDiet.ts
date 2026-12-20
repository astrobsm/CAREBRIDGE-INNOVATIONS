/**
 * Food rules in cancer, for the meal planner. The owner chose the
 * evidence-based set on 20 Dec 2026:
 *   - always: no alcohol, limit processed meat and sugary drinks, no herbal
 *     or high-dose supplements;
 *   - on chemotherapy or with a low white count: food safety too.
 *
 * No food is proven to make an existing cancer grow, and ESPEN advises
 * AGAINST restrictive "anti-cancer" diets (they cause malnutrition), so
 * nothing else is removed. In a 7-day plan "limit" means the planner leaves
 * the item out; the patient advice says "limit".
 *
 * Sources (not yet checked line by line against the full texts):
 *   - World Cancer Research Fund / AICR. Diet, Nutrition, Physical Activity
 *     and Cancer: a Global Perspective (Third Expert Report), 2018.
 *   - Muscaritoli M, et al. ESPEN practical guideline: Clinical Nutrition in
 *     cancer. Clin Nutr. 2021;40:2898-2913.
 *   - Arends J, et al. Cancer cachexia in adult patients: ESMO Clinical
 *     Practice Guidelines. ESMO Open. 2021;6:100092.
 *   - US FDA / USDA. Food safety for people with cancer (food-safety advice
 *     for people with a weakened immune system).
 *
 * The owner approved these rules and this wording as listed on 20 Dec 2026
 * (mealPlanSignoff.test.ts pins the content: any change needs a new sign-off).
 */

import type { DietTag } from './plannerCatalogue';

// Owner signed off 20 Dec 2026 (mealPlanSignoff.test.ts pins the content).
export const OWNER_CONFIRMED = true;

export interface CancerFoodRule { tag: DietTag; why: string }

/** Left out of every cancer plan. */
export const CANCER_ALWAYS_AVOID: CancerFoodRule[] = [
  { tag: 'alcohol', why: 'cancer: no alcohol' },
  { tag: 'processed_meat', why: 'cancer: processed meat is limited' },
  { tag: 'sugary_drink', why: 'cancer: sugary drinks are limited' },
];

/** Also left out on chemotherapy or with a low white count (food safety). */
export const CANCER_FOOD_SAFETY_AVOID: CancerFoodRule[] = [
  { tag: 'raw_vegetable', why: 'cancer treatment / low white count: no raw salad or raw vegetables (cooked vegetables instead)' },
  { tag: 'uncooked', why: 'cancer treatment / low white count: nothing eaten uncooked (fresh tiger nuts, abacha garnish, raw drinks)' },
  { tag: 'street_food', why: 'cancer treatment / low white count: no street food' },
];

/** Advice printed with every cancer plan. */
export const CANCER_ADVICE: string[] = [
  'No alcohol (palm wine, beer, spirits).',
  'Limit processed meat (sausage, corned beef, hot dogs) and sugary drinks (soft drinks, zobo or kunu with sugar).',
  'No herbal mixtures, "cancer cure" products or high-dose vitamins unless the doctor prescribes them.',
  'Do not cut out whole food groups or follow a strict "anti-cancer" diet: eating enough matters most. Ask the team before any special diet.',
];

/** Added on chemotherapy or with a low white count. */
export const CANCER_FOOD_SAFETY_ADVICE: string[] = [
  'Wash hands with soap before preparing food and before eating.',
  'Cook eggs until the yolk is firm; cook meat, chicken and fish right through.',
  'Milk: boiled, or from a sealed packet or tin only.',
  'Fruit: wash it, then peel it (banana, orange, pawpaw, watermelon). No raw salads; cook vegetables.',
  'Eat food freshly cooked. Keep leftovers covered and cool, reheat until steaming hot, and do not keep them past one day.',
  'No street food, roadside drinks or food from open containers.',
  'Drink boiled or sealed bottled water.',
];
