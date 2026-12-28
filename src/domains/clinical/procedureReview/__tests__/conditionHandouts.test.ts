/**
 * Patient handouts for the five condition reviews: every condition in every
 * language, medicines / fluids / clot prevention / meal plan from the plan
 * only, nothing guessed when it is missing, and every letter in the embedded
 * font. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import { getModule } from '../registry';
import { adult, contextFor, planFor } from './fixtures';
import { CONDITION_REVIEWS } from '../condition/catalog';
import {
  buildConditionHandout, conditionHandoutKey, durationText, handoutCups, handoutMedicines, medicineLine, plainQty,
} from '../condition/handout';
import { CONDITION_HANDOUT_MODULES, CONDITION_HANDOUT_WORDING_CONFIRMED, CONDITION_TEXT, SHARED_TEXT } from '../condition/handoutText';
import { HANDOUT_LANGUAGES, type HandoutLanguage } from '../../../wounds/sickleUlcer/draft';
import { HANDOUT_FONT_COVERS } from '../../../wounds/sickleUlcer/fonts/notoSansSubset';
import { handoutFileName, handoutPdfText, renderHandoutPdf } from '../../../wounds/sickleUlcer/handoutPdf';
import { conditionMealPlan } from '../../components/procedureReview/ConditionMealPlan';
import { conditionMeals } from '../condition/nutrition';
import { readConditionInputs } from '../condition/inputs';
import { filterPlan } from '../../scribe/approval';
import { DFU_MODULE_ID } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';
import { TENDON_UL_MODULE_ID } from '../procedures/limb_hand_burns/tendonInjuryUpperLimbReview';
import { TENDON_LL_MODULE_ID } from '../procedures/limb_hand_burns/tendonInjuryLowerLimbReview';

const LANGS = HANDOUT_LANGUAGES.map(l => l.id) as HandoutLanguage[];
const D = (x: string) => `${DFU_MODULE_ID}.${x}`;
const U = (x: string) => `${TENDON_UL_MODULE_ID}.${x}`;
const LL = (x: string) => `${TENDON_LL_MODULE_ID}.${x}`;

/** Admitted adult with a right forefoot diabetic foot ulcer (enoxaparin + leg pumps). */
const dfu: EncounterAnswers = {
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate',
  'core.caprini': ['malignancy', 'patient_confined_bed'], 'core.intake': 'normal',
  [D('care_setting')]: 'admitted', [D('antibiotic_allergy')]: 'none', [D('bleeding_risk')]: ['none'],
  [D('platelets')]: 250, [D('creatinine')]: 80,
  [D('recent_antibiotics')]: 'no', [D('mrsa_risk')]: 'no', [D('pseudomonas_risk')]: 'no',
  [D('diabetes_type')]: 'type_2', [D('side')]: 'right', [D('region')]: 'forefoot', [D('ulcer_depth')]: 'fat',
};
const sharedTendon = (F: (x: string) => string): EncounterAnswers => ({
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal',
  'core.diabetes': 'none',
  [F('care_setting')]: 'outpatient', [F('antibiotic_allergy')]: 'none', [F('bleeding_risk')]: ['none'], [F('platelets')]: 250, [F('creatinine')]: 80,
});
/** A dog bite cutting the right index flexor in zone II: co-amoxiclav for 3 days. */
const ulBite: EncounterAnswers = {
  ...sharedTendon(U), [U('side')]: 'right', [U('tendon')]: 'flexor', [U('digits')]: ['index'], [U('flexor_zone')]: 'II',
  [U('injury_type')]: 'open', [U('mechanism')]: 'bite', [U('hours')]: 6, [U('extent')]: 'complete',
  [U('sensation')]: 'normal', [U('perfusion')]: 'normal', [U('xray')]: 'normal',
};
/** A closed Achilles rupture, outpatient in a boot: enoxaparin while immobilised. */
const llBoot: EncounterAnswers = {
  ...sharedTendon(LL), [LL('side')]: 'right', [LL('tendon')]: 'achilles', [LL('injury_type')]: 'closed', [LL('closed_cause')]: 'sport',
  [LL('days')]: 2, [LL('extent')]: 'complete', [LL('achilles_tests')]: ['simmonds', 'gap'], [LL('gap_mm')]: 6,
  [LL('risk_factors')]: ['none'], [LL('activity')]: 'moderate', [LL('achilles_choice')]: 'functional', 'core.caprini': ['immobilizing_cast'],
};

const out = (moduleId: string, a: EncounterAnswers) => planFor(getModule(moduleId)!, 'wound_review', a, adult());
const handout = (moduleId: string, a: EncounterAnswers, lang: HandoutLanguage = 'en', over: Partial<Parameters<typeof buildConditionHandout>[0]> = {}) =>
  buildConditionHandout({ moduleId, language: lang, plan: out(moduleId, a).plan, cups: 8, dosesConfirmed: false, ...over })!;
const text = (h: NonNullable<ReturnType<typeof buildConditionHandout>>) =>
  [h.title, h.intro, ...h.sections.flatMap(s => [s.title, s.lead ?? '', ...s.bullets]), h.chartTitle, ...h.dayLabels, h.contact, h.nextVisit].join('\n');

describe('every condition review has a handout in every language', () => {
  it('maps exactly the five catalogue reviews', () => {
    expect(Object.keys(CONDITION_HANDOUT_MODULES).sort()).toEqual(CONDITION_REVIEWS.map(c => c.moduleId).sort());
    expect(conditionHandoutKey('sickle_cell_ulcer_review')).toBeNull();
  });
  it('builds for each condition in each language, even with no answers', () => {
    for (const id of Object.keys(CONDITION_HANDOUT_MODULES)) {
      for (const l of LANGS) {
        const h = buildConditionHandout({ moduleId: id, language: l, plan: out(id, {}).plan, cups: null, dosesConfirmed: false })!;
        expect(h.title, `${id} ${l}`).toBe(CONDITION_TEXT[CONDITION_HANDOUT_MODULES[id]][l].title);
        expect(h.sections[0].bullets[0]).toBe(CONDITION_TEXT[CONDITION_HANDOUT_MODULES[id]][l].what);
        const draft = !CONDITION_HANDOUT_WORDING_CONFIRMED[CONDITION_HANDOUT_MODULES[id]];
        expect(h.notes.includes('Draft wording: check it before giving it to the patient.'), `${id} ${l}`).toBe(draft);
        // Translations always keep the fluent-speaker check, confirmed English wording or not.
        if (l !== 'en') expect(h.notes).toContain('Have a fluent speaker check this before use.');
      }
    }
  });
  it('every language has the same shape as English', () => {
    for (const [key, byLang] of Object.entries(CONDITION_TEXT)) {
      for (const l of LANGS) {
        expect(byLang[l].care.length, `${key} ${l} care`).toBe(byLang.en.care.length);
        expect(byLang[l].danger.length, `${key} ${l} danger`).toBe(byLang.en.danger.length);
      }
    }
    for (const l of LANGS) {
      expect(Object.keys(SHARED_TEXT[l].freq).sort()).toEqual(Object.keys(SHARED_TEXT.en.freq).sort());
      expect(Object.keys(SHARED_TEXT[l].route).sort()).toEqual(Object.keys(SHARED_TEXT.en.route).sort());
    }
  });
  it('never names the patient', () => {
    const h = buildConditionHandout({ moduleId: DFU_MODULE_ID, language: 'en', plan: out(DFU_MODULE_ID, dfu).plan, cups: 8, dosesConfirmed: true })!;
    expect(text(h)).not.toMatch(/Test Patient|Ade Example/);
  });
});

describe('medicines come from the plan', () => {
  it('lists the plan prescriptions with what they are for; doses only when checked', () => {
    const p = out(TENDON_UL_MODULE_ID, ulBite).plan;
    const meds = handoutMedicines(p, 'tendon_upper');
    expect(meds.map(m => m.drugId)).toContain('amoxicillin_clavulanate');
    const co = meds.find(m => m.drugId === 'amoxicillin_clavulanate')!;
    expect(co.purpose).toBe('prevent_infection');
    expect(medicineLine(co, 'en', false)).toBe('Co-amoxiclav: to stop the wound getting infected.');
    expect(medicineLine(co, 'en', true)).toBe('Co-amoxiclav 625 mg, by mouth, 3 times a day, for 3 days: to stop the wound getting infected.');
    const noDose = text(handout(TENDON_UL_MODULE_ID, ulBite));
    expect(noDose).not.toMatch(/625 mg/);
    expect(handout(TENDON_UL_MODULE_ID, ulBite).notes).toContain('No medicine doses: the clinician has not confirmed them.');
    expect(text(handout(TENDON_UL_MODULE_ID, ulBite, 'en', { dosesConfirmed: true }))).toMatch(/Co-amoxiclav 625 mg, by mouth/);
  });
  it('treats an infection in the infection reviews', () => {
    const meds = handoutMedicines(out(DFU_MODULE_ID, dfu).plan, 'dfu');
    // The diabetic wound support set (owner 27 Dec) is there to help healing.
    expect(meds.filter(m => m.drugId !== 'paracetamol' && m.drugId !== 'enoxaparin' && m.purpose !== 'healing').every(m => m.purpose === 'infection')).toBe(true);
    expect(meds.filter(m => m.purpose === 'healing').map(m => m.drugId)).toEqual(['vitamin_a', 'ascorbic_acid', 'astyfer', 'pentoxifylline', 'neurovite_forte']);
  });
  it('leaves out a line the clinician unticked', () => {
    const p = out(TENDON_UL_MODULE_ID, ulBite).plan;
    const g = p.general.findIndex(x => x.items.some(l => l.rx?.drugId === 'amoxicillin_clavulanate'));
    const i = p.general[g].items.findIndex(l => l.rx?.drugId === 'amoxicillin_clavulanate');
    const shown = filterPlan(p, new Set([`g${g}|${i}`]));
    // Routine lines are removed by the untick; an urgent one stays (filterPlan's rule).
    const kept = p.general[g].items[i].priority === 'urgent';
    expect(handoutMedicines(shown, 'tendon_upper').some(m => m.drugId === 'amoxicillin_clavulanate')).toBe(kept);
  });
  it('translates how often and how long, and never guesses an unusual duration', () => {
    expect(durationText('5 days', 'yo')).toBe('fún ọjọ́ 5');
    expect(durationText('1–2 weeks', 'ha')).toBe('na mako 1–2');
    expect(durationText('the time in the cast or boot', 'ig')).toBe(SHARED_TEXT.ig.untilStop);
    expect(durationText(undefined, 'en')).toBeNull();
  });
});

describe('fluids, clots and meals: from the plan, never guessed', () => {
  it('cups from a doctor limit first, then the target; none when nil by mouth or no figure', () => {
    expect(handoutCups({ fluidLimitMl: 1500, targetMlPerDay: 2100, intake: 'normal' })).toBe(6);
    expect(handoutCups({ fluidLimitMl: null, targetMlPerDay: 2100, intake: 'normal' })).toBe(8);
    expect(handoutCups({ fluidLimitMl: null, targetMlPerDay: null, intake: 'normal' })).toBeNull();
    expect(handoutCups({ fluidLimitMl: null, targetMlPerDay: 2100, intake: 'nil' })).toBeNull();
  });
  it('prints the cups, or the "amount your doctor told you" line', () => {
    expect(text(handout(DFU_MODULE_ID, dfu, 'en', { cups: 8 }))).toMatch(/Drink 8 cups of water/);
    const none = handout(DFU_MODULE_ID, dfu, 'en', { cups: null });
    expect(text(none)).toMatch(/Drink the amount your doctor told you\./);
    expect(none.chartCups).toBeNull();
  });
  it('adds the clot section only with enoxaparin or leg pumps in the plan', () => {
    const d = text(handout(DFU_MODULE_ID, dfu));
    expect(d).toMatch(/Stopping blood clots/);
    expect(d).toMatch(/injection to stop blood clots/);
    expect(d).toMatch(/leg pumps/);
    const boot = text(handout(TENDON_LL_MODULE_ID, llBoot));
    expect(boot).toMatch(/injection to stop blood clots/);
    expect(boot).not.toMatch(/leg pumps/);
    const bite = text(handout(TENDON_UL_MODULE_ID, ulBite));
    expect(bite).not.toMatch(/Stopping blood clots/);
  });
  it('adds the meal plan pages only when the clinician built them', () => {
    const days = dfuMealDays();
    const without = handout(DFU_MODULE_ID, dfu);
    expect(without.sections.some(s => s.newPage)).toBe(false);
    const withMeals = handout(DFU_MODULE_ID, dfu, 'ig', { mealDays: days });
    const first = withMeals.sections.findIndex(s => s.newPage);
    expect(first).toBeGreaterThan(0);
    expect(withMeals.sections[first].title).toMatch(/^Atụmatụ nri gị maka ụbọchị 7 — Ụbọchị 1$/);
    expect(withMeals.sections.slice(first, first + 7)).toHaveLength(7);
    expect(withMeals.sections[first].bullets[0]).toMatch(/^Nri ụtụtụ: /);
    expect(withMeals.sections.at(-1)!.title).toBe(SHARED_TEXT.ig.shoppingTitle);
    expect(withMeals.sections.flatMap(s => s.bullets).join('\n')).not.toMatch(/\((\d+ g) — \1\)/);
  });

  it('prints an amount once when there is no household measure', () => {
    expect(plainQty('100 g — 100 g')).toBe('100 g');
    expect(plainQty('135 g — about 2 × serving spoon of cooked rice (70 g each)')).toBe('135 g — about 2 × serving spoon of cooked rice (70 g each)');
    expect(plainQty('1 wrap')).toBe('1 wrap');
  });
});

/** The 7-day meal plan the clinician would build for the DFU patient. */
function dfuMealDays() {
  const ctx = contextFor(getModule(DFU_MODULE_ID)!, 'wound_review', dfu, adult());
  const meals = conditionMeals(ctx, readConditionInputs(ctx, DFU_MODULE_ID), getModule(DFU_MODULE_ID)!.condition!);
  expect(meals.allowed).toBe(true);
  return conditionMealPlan(meals)!.days;
}

describe('the PDF', () => {
  it('every letter of every condition text is in the embedded font', () => {
    const all: string[] = [];
    for (const byLang of Object.values(CONDITION_TEXT)) for (const l of LANGS) all.push(byLang[l].title, byLang[l].what, ...byLang[l].care, ...byLang[l].danger);
    for (const l of LANGS) {
      const s = SHARED_TEXT[l];
      all.push(s.whatTitle, s.careTitle, s.drinkTitle, s.clotTitle, s.clotInjection, s.clotPumps, s.clotMove, s.mealTitle, s.mealNote, s.shoppingTitle,
        ...Object.values(s.meals), ...Object.values(s.purpose), ...Object.values(s.route), ...Object.values(s.freq), s.forDays, s.forWeeks, s.untilStop);
    }
    const missing = new Set<string>();
    for (const c of all.join('\n').normalize('NFC')) if (!HANDOUT_FONT_COVERS.test(c)) missing.add(c);
    expect([...missing]).toEqual([]);
  });
  it('reaches the PDF unflattened and renders in every language, meal plan on its own pages', () => {
    const p = out(DFU_MODULE_ID, dfu);
    const days = dfuMealDays();
    for (const l of LANGS) {
      const h = buildConditionHandout({ moduleId: DFU_MODULE_ID, language: l, plan: p.plan, cups: 8, dosesConfirmed: true, mealDays: days })!;
      const all = text(h).normalize('NFC');
      expect(handoutPdfText(all)).toBe(all);
      const doc = renderHandoutPdf(h);
      expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
      expect(handoutFileName(h, new Date('2026-12-26T10:00:00Z'))).toBe(`dfu-handout-${l}-2026-12-26.pdf`);
    }
  });
});

