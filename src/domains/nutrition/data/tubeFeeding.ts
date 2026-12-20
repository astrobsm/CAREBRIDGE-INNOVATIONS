/**
 * Feeding by tube (NG, PEG) and the oral texture rules: the clinical content
 * the planner prints. The owner chose (18 Dec 2026):
 *
 *   - NG, wide bore (Ryle's 14 Fr or larger): strained, thin blended home
 *     food; NG, fine bore (12 Fr or smaller): commercial feed only;
 *   - PEG: smooth blended home food by default, or a commercial feed;
 *   - tube feeds: 6 bolus feeds a day, every 3 hours from 06:00 to 21:00,
 *     by syringe or gravity, at most 300 mL a feed, 30 mL water flush before
 *     and after every feed and every medicine, extra water as flushes up to
 *     the fluid target, sitting up at least 30–45° during and for 30–60
 *     minutes after each feed;
 *   - eating by mouth: the texture follows chewing and swallowing.
 *
 * The wording below, the blendable food list, the settings and the
 * finished-feed energy density were confirmed by the owner on 18 Dec 2026.
 * feedingRoute.test.ts pins them: a change needs the owner's confirmation
 * again, then a new pinned hash.
 */

import type { TextureLevel } from './plannerCatalogue';

export const OWNER_CONFIRMED = true;

// ── Settings ────────────────────────────────────────────────────────────────

export const TUBE_FEEDING_SETTINGS = {
  /** Bolus feed times (owner: 6 a day, every 3 hours from 06:00 to 21:00). */
  feedTimes: ['06:00', '09:00', '12:00', '15:00', '18:00', '21:00'] as const,
  /** Largest single feed, mL (owner). */
  maxFeedMl: 300,
  /** Water flush before and after every feed and every medicine, mL (owner). */
  flushMl: 30,
  /** Energy per mL a finished blended feed is made up to (working figure, owner to confirm). */
  blendedKcalPerMl: 1.0,
  /** Blended feed: hours at room temperature before what is left is thrown away; hours in a fridge. */
  roomTemperatureHours: 2,
  fridgeHours: 24,
  /** Feeds are rounded to this many mL. */
  roundMl: 10,
} as const;

// ── Foods that can go through a tube ────────────────────────────────────────

/**
 * Planner components that blend smooth enough for a tube, with what to do
 * first. Anything not listed is left out of a blended tube plan: swallows
 * (eba, akpu, pounded yam, amala, semovita) turn to glue, fried foods, raw
 * salads, whole nuts, oranges, bread and bony soups do not blend smooth.
 */
export const TUBE_BLENDABLE: Record<string, string | null> = {
  // breakfast and porridges
  'pap-plain': null,
  'akamu-fortified': null,
  'oat-porridge': 'cook until very soft',
  'moi-moi': null,
  'okpa': null,
  // staples and one-pot dishes
  'rice-boiled': 'cook until very soft',
  'yam-boiled': null,
  'plantain-boiled': null,
  'beans-porridge': 'cook until very soft',
  'yam-pottage': null,
  'white-rice-stew': 'remove any bones',
  'jollof-rice': 'cook until very soft',
  'gbegiri': null,
  // protein
  'egg-boiled': 'cook through (hard-boiled)',
  'tilapia-grilled': 'remove every bone and the skin',
  'catfish-grilled': 'remove every bone and the skin',
  'sardine-canned': 'remove the backbone',
  'beef-stewed': 'cook until very soft; remove gristle',
  'goat-stewed': 'cook until very soft; remove bones and gristle',
  'chicken-boiled': 'remove the bones and the skin',
  'liver-stewed': null,
  'pork-stewed': 'cook until very soft; remove bones and gristle',
  'beans-boiled': 'cook until very soft',
  // dairy, fats
  'milk': null,
  'yoghurt': null,
  'milk-powder': 'stir into the feed',
  'groundnut-paste': null,
  'palm-oil': null,
  // vegetables and fruit
  'greens-boiled': 'cook until soft',
  'pawpaw': 'remove the seeds and skin',
  'banana': 'peeled',
  'watermelon': 'remove the seeds and rind',
  // drinks
  'tiger-nut-milk': null,
  'kunu': null,
};

export const isTubeBlendable = (componentId: string): boolean =>
  Object.prototype.hasOwnProperty.call(TUBE_BLENDABLE, componentId);

// ── Eating by mouth ─────────────────────────────────────────────────────────

export type EatingAbility = 'normal' | 'chewing' | 'swallowing';

export const EATING_LABEL: Record<EatingAbility, string> = {
  normal: 'Eats normally',
  chewing: 'Difficulty chewing (no teeth, weak, tired)',
  swallowing: 'Difficulty swallowing (coughs or chokes on food or drink)',
};

/** The texture the plan starts from; the clinician can still change it. */
export const TEXTURE_FOR_EATING: Record<EatingAbility, TextureLevel> = {
  normal: 'regular',
  chewing: 'soft',
  swallowing: 'pureed',
};

/**
 * Preparing food by mouth for chewing or swallowing difficulty. Added 18 Dec
 * 2026; the owner approved the soft, pureed and swallowing wording as listed
 * on 20 Dec 2026 (oralPrepUlcerSignoff.test.ts pins it).
 */
// Owner signed off 20 Dec 2026 (oralPrepUlcerSignoff.test.ts pins the content).
export const ORAL_PREP_CONFIRMED = true;

export const SOFT_FOOD_PREPARATION: string[] = [
  'Cook food until it is soft enough to mash with a fork. Boil or stew rather than fry or roast.',
  'Cut meat, chicken and fish into small pieces (about 1.5 cm), and remove every bone and the skin.',
  'Keep food moist with stew, sauce, soup or milk. Avoid hard, dry, crunchy or chewy foods (nuts, chin chin, toasted bread, tough meat, corn on the cob).',
  'Swallows such as eba, fufu and pounded yam: make them softer than usual and serve in small balls with plenty of soup.',
];

export const PUREED_FOOD_PREPARATION: string[] = [
  'Cook the food soft, then blend it until completely smooth, with no lumps, like thick pap. It should hold its shape on a spoon and not run off.',
  'Blend each dish on its own with a little stew, soup, milk or water, so the meal keeps its taste and colour. Strain out any seeds, skins, bones or bits.',
  'No mixed textures: no soup with pieces in it, no cereal in thin milk, no rice grains, no swallows (eba, fufu, pounded yam), no nuts or groundnut pieces.',
  'Make it fresh, or keep it covered in a fridge for up to 24 hours and reheat until steaming hot, then cool before serving.',
];

export const SWALLOWING_ADVICE: string[] = [
  'Arrange a swallow assessment (speech and language therapist, or the clinician) before giving food or drink by mouth.',
  'Until then: sit fully upright to eat, give pureed food in small spoonfuls, slowly, and stay with the patient.',
  'Stop if the patient coughs, chokes, sounds wet or gurgly, or becomes breathless, and tell the clinician: tube feeding may be safer.',
];

// ── Preparing a feed ────────────────────────────────────────────────────────

export const BLENDED_PREPARATION: string[] = [
  'Wash your hands, and wash the blender, sieve, cup and syringe with soap and clean water before every feed.',
  'Cook the day\'s foods (the list for the day) soft and well done. Remove all bones, fish skin, shells, seeds and tough gristle before blending.',
  `With a fridge: blend all of the day's food with boiled and cooled water until completely smooth, and make it up to the day's volume. Keep it covered in the fridge (no more than ${TUBE_FEEDING_SETTINGS.fridgeHours} hours) and warm one feed's amount at a time.`,
  'Without a fridge: keep the cooked food covered. For each feed, take one feed\'s share of each food (the grams in the list), reheat it until steaming hot, let it cool, then blend it with boiled water and make it up to one feed\'s volume.',
  'Give the feed at room or body temperature, never hot: test a drop on the inside of your wrist.',
  `A blended feed may stay at room temperature for no more than ${TUBE_FEEDING_SETTINGS.roomTemperatureHours} hours; throw away what is left.`,
];

export const NG_STRAINING: string =
  'NG tube: pour the blended feed through a fine sieve or clean cloth, blend what stays behind with a little of the water and strain again. It should be as thin as thin pap and flow easily through the syringe tip.';

export const PEG_CONSISTENCY: string =
  'PEG tube: the feed should be smooth and pourable, like thin yoghurt or pap. Strain it if any lumps remain.';

export const FORMULA_PREPARATION: string[] = [
  'Check the expiry date. Shake the pack. For a powder, mix exactly as the label says, with boiled and cooled water.',
  'Once opened (or made up), cover the feed and keep it in a fridge; use it within 24 hours or sooner if the label says so.',
  'Wash your hands, and wash the cup and syringe with soap and clean water before every feed.',
];

// ── Giving a feed ───────────────────────────────────────────────────────────

export const GIVING_A_FEED: string[] = [
  'Sit the patient up at least 30–45° (head and shoulders raised) during the feed and for 30–60 minutes after it.',
  `Flush the tube with ${TUBE_FEEDING_SETTINGS.flushMl} mL of clean water (boiled and cooled) before the feed.`,
  'Give the feed slowly with a 50 mL or 60 mL syringe, letting it run in by gravity or pushing gently, over about 15–20 minutes. Never force it; if it will not flow, stop and flush.',
  `Flush with ${TUBE_FEEDING_SETTINGS.flushMl} mL of water after the feed, then close the tube.`,
  'Give the extra water shown for each feed as flushes after the feed.',
  `Medicines: give each one separately, as a liquid where possible. Crush tablets only if the doctor or pharmacist agrees (never slow-release or coated tablets). Flush with ${TUBE_FEEDING_SETTINGS.flushMl} mL of water before and after the medicines, and 10 mL between two medicines.`,
  'On the first day of tube feeding, give about half of each feed and build up to the full amount over 1–2 days if there is no vomiting, bloating or diarrhoea.',
  'Stop the feed if the patient coughs, chokes, vomits, becomes breathless or the tummy swells and becomes hard. Sit them up and call the nurse or doctor.',
  'Clean the mouth, teeth, gums and tongue at least twice a day and moisten the lips, even when nothing is taken by mouth.',
  'Write down each feed, flush and medicine, and any vomiting, diarrhoea or constipation. Weigh the patient once a week.',
];

// ── Caring for the tube ─────────────────────────────────────────────────────

export const NG_CARE: string[] = [
  'Before every feed and every medicine: check the mark on the tube at the nostril is where it was recorded, and where pH paper is available, that fluid drawn back is acidic (pH 5.5 or less). If the mark has moved, or the patient coughs, chokes or is breathless, do not feed: call the nurse or doctor.',
  'Keep the tube taped securely to the nose and cheek. Clean the nostril every day with a damp cloth and move the tape a little so the tube does not press on the same spot; look for redness or sores.',
  'If the tube comes out, do not push it back in at home: bring the patient to the clinic.',
  'Fine-bore tubes block easily: flush as shown, and never put blended food through a fine-bore tube.',
  'Change the tube when the doctor plans, as its packaging says.',
];

export const PEG_CARE: string[] = [
  'Every day: wash your hands, clean around the tube with clean water and a little soap (or saline) and gauze, from the tube outwards, and dry the skin completely. No creams or powders unless prescribed.',
  'Check every day that the number on the tube at the skin is the same as recorded. The outer disc should sit close to the skin without pressing on it (about 2–5 mm gap).',
  'Once the site has healed (about 2 weeks, when the clinician says so): turn the tube one full circle once a day after cleaning, and once a week loosen the outer disc, push the tube in 2–3 cm, pull it back gently until you feel resistance, and refasten the disc at the recorded number. Do not do this for a tube that goes into the small bowel or is stitched in place: ask the clinic.',
  'After healing, a dressing is not needed unless the site leaks; then use a thin keyhole gauze and change it when damp.',
  'Keep the tube closed when not in use and tape it to the tummy so it is not pulled.',
  `Flush with ${TUBE_FEEDING_SETTINGS.flushMl} mL of water at least once a day, even on a day the tube is not used.`,
  'If the tube is blocked: flush with warm water using gentle push and pull on the syringe. Never push anything sharp into the tube. If it stays blocked, contact the clinic.',
  'If the tube comes out: cover the hole with clean gauze and come to the hospital at once, bringing the tube. The hole can start to close within a few hours.',
  'Showers are fine once the site has healed; dry the site well afterwards.',
];

export const PEG_SITE_WARNINGS: string[] = [
  'redness spreading around the tube, swelling, pus, a bad smell or bleeding at the site',
  'feed or stomach fluid leaking around the tube',
  'pain at the site during feeds (stop the feed)',
  'the number at the skin has changed, or the tube can no longer be turned',
];

export const TUBE_WARNING_SIGNS: string[] = [
  'vomiting, coughing or choking during feeds, or breathlessness',
  'fever',
  'a swollen, hard or painful tummy',
  'diarrhoea more than 3 times a day for 2 days, or no stool for 3 days',
  'much less urine than usual, or dark urine',
  'weight loss',
];
