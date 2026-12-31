/**
 * The patient handout for the five condition reviews: one builder, with the
 * condition's own blocks from handoutText.ts. It returns the sickle cell
 * handout's `Handout`, so the same PDF renderer (with the embedded Noto Sans
 * subset) prints it — no second PDF path.
 *
 * Built by rules from the plan as it stands (after the clinician's unticks):
 *  - medicines: the plan's prescription lines (PlanRx), never declined
 *    lines; the dose, route, how often and how long only when the clinician
 *    ticked that the doses are checked (the sickle cell handout's rule),
 *    otherwise the name and what it is for;
 *  - drinking: the review's own fluid figure (a doctor's limit, else the
 *    fluid engine's target) in cups of 250 mL; no weight, nil by mouth or no
 *    figure → "drink the amount your doctor told you" (never a guess);
 *  - blood clots: only when the plan has an enoxaparin prescription or a
 *    leg-pump line;
 *  - the 7-day meal plan and shopping list: only when the clinician built
 *    the plan (the meal planner's days are passed in), on a new page;
 *  - the clinic phone and next visit are blank lines for the clinic.
 *
 * No patient name. WORDING: DRAFT (CONDITION_HANDOUT_WORDING_CONFIRMED);
 * non-English versions print "Have a fluent speaker check this before use."
 * until every line they use has been checked on the translation check link
 * (conditionTranslationChecked); approved corrections replace their lines.
 *
 * Pure.
 */
import type { DayPlan } from '../../../../data/nigerianFoods';
import type { PlanLine, ScribePlan } from '../../scribe/scribePlan';
import { FLUENT_SPEAKER_CHECK, HANDOUT_LANGUAGES, type HandoutLanguage } from '../../../wounds/sickleUlcer/draft';
import { HANDOUT_DRAFT_NOTE, HANDOUT_TEXT, handoutTextFor, type Handout, type HandoutText } from '../../../wounds/sickleUlcer/handout';
import { allLinesChecked } from '../../../translation-check/checks';
import { MEALS } from '../../../wounds/sickleUlcer/mealDays';
import type { ConditionTubePlan } from './mealPlan';
import { DIABETIC_WOUND_DRUG_IDS } from '../core/diabeticWoundBundle';
import {
  CONDITION_HANDOUT_MODULES, CONDITION_HANDOUT_WORDING_CONFIRMED, CONDITION_TEXT, SHARED_TEXT,
  conditionTextFor, sharedTextFor, type ConditionHandoutKey, type MedPurpose,
} from './handoutText';

export const CUP_ML = 250;

/** The sickle cell handout lines a condition handout also prints. */
export const CONDITION_USES_SICKLE_LINES = ['intro', 'fluidTarget', 'fluidAsk', 'medsTitle', 'medsDefault', 'dangerTitle', 'chartTitle', 'dayLabel', 'contact', 'nextVisit'] as const;
const pickSickle = (t: HandoutText) => Object.fromEntries(CONDITION_USES_SICKLE_LINES.map(k => [k, t[k]]));

/** The wording tables a condition handout prints from, with their line-key prefixes. */
export function conditionHandoutTables(key: ConditionHandoutKey, lang: HandoutLanguage) {
  return [
    { prefix: 'shared', english: SHARED_TEXT.en, translated: SHARED_TEXT[lang] },
    { prefix: `condition.${key}`, english: CONDITION_TEXT[key].en, translated: CONDITION_TEXT[key][lang] },
    { prefix: 'sickle', english: pickSickle(HANDOUT_TEXT.en), translated: pickSickle(HANDOUT_TEXT[lang]) },
  ];
}

/** Every line this handout prints checked by a fluent speaker in this language (English: always). */
export const conditionTranslationChecked = (key: ConditionHandoutKey, lang: HandoutLanguage): boolean =>
  allLinesChecked(lang, conditionHandoutTables(key, lang));

const ANTIBIOTICS = new Set([
  'cloxacillin', 'amoxicillin_clavulanate', 'clindamycin', 'doxycycline', 'cotrimoxazole', 'ciprofloxacin',
  'ceftriaxone', 'metronidazole', 'meropenem', 'vancomycin',
]);

/** The handout for this module, or null when it is not a condition review with a handout. */
export const conditionHandoutKey = (moduleId: string): ConditionHandoutKey | null => CONDITION_HANDOUT_MODULES[moduleId] ?? null;

/**
 * Cups a day for the handout, or null (print "drink the amount your doctor
 * told you"): a doctor's limit wins; nil by mouth or no figure → null.
 */
export function handoutCups(f: { fluidLimitMl: number | null; targetMlPerDay: number | null; intake: 'normal' | 'reduced' | 'nil' | null }): number | null {
  if (f.intake === 'nil') return null;
  const ml = f.fluidLimitMl ?? f.targetMlPerDay;
  if (ml == null || !Number.isFinite(ml) || ml <= 0) return null;
  return Math.max(1, Math.round(ml / CUP_ML));
}

export interface HandoutMedicine {
  name: string;
  drugId: string;
  dose: string;
  route?: string;
  frequency: string;
  duration?: string;
  purpose: MedPurpose;
}

/** Every line of the plan, in plan order. */
function allLines(plan: ScribePlan): PlanLine[] {
  const out: PlanLine[] = [];
  for (const p of plan.problems) out.push(...p.goals, ...p.investigations, ...p.treatment, ...p.monitoring, ...p.referrals);
  for (const g of plan.general) out.push(...g.items);
  for (const c of plan.comorbidities) out.push(...c.actions);
  return out.filter(l => !l.declined);
}

function purposeOf(drugId: string, key: ConditionHandoutKey): MedPurpose {
  if (drugId === 'paracetamol') return 'pain';
  if (drugId === 'enoxaparin') return 'clot';
  if (drugId === 'aciclovir') return 'virus';
  // The diabetic wound support set (core/diabeticWoundBundle.ts).
  if ((DIABETIC_WOUND_DRUG_IDS as readonly string[]).includes(drugId)) return 'healing';
  if (ANTIBIOTICS.has(drugId)) return key === 'tendon_upper' || key === 'tendon_lower' || key === 'open_fracture' ? 'prevent_infection' : 'infection';
  return 'other';
}

/** The plan's prescriptions (not declined), once each. */
export function handoutMedicines(plan: ScribePlan, key: ConditionHandoutKey): HandoutMedicine[] {
  const seen = new Set<string>();
  const out: HandoutMedicine[] = [];
  for (const l of allLines(plan)) {
    const rx = l.rx;
    if (!rx) continue;
    const id = `${rx.drugId}|${rx.dose}|${rx.frequency}|${rx.route ?? ''}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const cut = l.text.indexOf(` ${rx.dose}`);
    const name = (cut > 0 ? l.text.slice(0, cut) : rx.drugId).trim();
    out.push({ name, drugId: rx.drugId, dose: rx.dose, route: rx.route, frequency: rx.frequency, duration: rx.duration, purpose: purposeOf(rx.drugId, key) });
  }
  return out;
}

/** "5 days" / "1–2 weeks" in the handout language; anything else → "until your doctor says stop". */
export function durationText(duration: string | undefined, lang: HandoutLanguage): string | null {
  if (!duration) return null;
  const t = sharedTextFor(lang);
  const m = /^(\d+(?:\s*[–-]\s*\d+)?)\s*(day|days|week|weeks)$/i.exec(duration.trim());
  if (!m) return t.untilStop;
  const n = m[1].replace(/\s*[–-]\s*/, '–');
  return (/^day/i.test(m[2]) ? t.forDays : t.forWeeks).replace('{n}', n);
}

export function medicineLine(m: HandoutMedicine, lang: HandoutLanguage, withDose: boolean): string {
  const t = sharedTextFor(lang);
  const purpose = t.purpose[m.purpose];
  if (!withDose) return `${m.name}: ${purpose}.`;
  const parts = [`${m.name} ${m.dose}`];
  if (m.route && t.route[m.route]) parts.push(t.route[m.route]);
  if (t.freq[m.frequency]) parts.push(t.freq[m.frequency]);
  const d = durationText(m.duration, lang);
  if (d) parts.push(d);
  return `${parts.join(', ')}: ${purpose}.`;
}

/** The VTE section's mechanical line (condition/vte.ts), not a "No ..." line. */
const LEG_PUMPS = /intermittent pneumatic compression/i;

export interface ConditionHandoutInput {
  moduleId: string;
  language: HandoutLanguage;
  /** The plan as it stands, after the clinician's unticks (approval.filterPlan). */
  plan: ScribePlan;
  /** From handoutCups (null = no figure). */
  cups: number | null;
  /** The clinician ticked that the doses are checked. */
  dosesConfirmed: boolean;
  /** The 7-day meal plan, only when the clinician built it. */
  mealDays?: DayPlan[] | null;
  /** NG or PEG: the tube feeding plan (meal planner feeding route); the day pages show the feeds. */
  mealTube?: ConditionTubePlan | null;
  /** A child's plan: the child bands are still DRAFT. */
  mealChildNote?: string | null;
  /** Print in large type (low vision). */
  largePrint?: boolean;
}

/** The handout for this review. Null when the module has no handout. Pure. */
/** The shared food list writes "100 g — 100 g" when a food has no household measure; print it once. */
export function plainQty(qty: string): string {
  const [a, b, ...rest] = qty.split(' — ');
  return b !== undefined && rest.length === 0 && a.trim() === b.trim() ? a.trim() : qty;
}

export function buildConditionHandout(i: ConditionHandoutInput): Handout | null {
  const key = conditionHandoutKey(i.moduleId);
  if (!key) return null;
  const lang = i.language;
  const c = conditionTextFor(key, lang);
  const s = sharedTextFor(lang);
  const base = handoutTextFor(lang);

  const meds = handoutMedicines(i.plan, key);
  const enox = meds.some(m => m.drugId === 'enoxaparin');
  const vte = i.plan.general.filter(g => g.heading === 'VTE prophylaxis').flatMap(g => g.items).filter(l => !l.declined);
  const pumps = vte.some(l => LEG_PUMPS.test(l.text) && !/^no /i.test(l.text));

  const sections: Handout['sections'] = [
    { title: s.whatTitle, bullets: [c.what] },
    { title: s.careTitle, bullets: c.care },
    { title: s.drinkTitle, bullets: [i.cups != null ? base.fluidTarget.replace('{cups}', String(i.cups)) : base.fluidAsk] },
    { title: base.medsTitle, bullets: [...meds.map(m => medicineLine(m, lang, i.dosesConfirmed)), base.medsDefault] },
  ];
  if (enox || pumps) {
    sections.push({ title: s.clotTitle, bullets: [...(enox ? [s.clotInjection] : []), ...(pumps ? [s.clotPumps] : []), s.clotMove] });
  }
  sections.push({ title: base.dangerTitle, bullets: c.danger });

  const days = i.mealDays?.length ? i.mealDays : null;
  const tube = days && i.mealTube ? i.mealTube : null;
  if (days && tube) {
    // The tube feeding wording is the owner-signed English text (data/tubeFeeding.ts).
    const blended = /blended/.test(tube.summary);
    days.forEach((d, n) => {
      const foods = MEALS.flatMap(k => d[k].items.map(it => `${it.name} (${plainQty(it.qty)})`));
      sections.push({
        title: `${n === 0 ? `${tube.summary} — ` : ''}${base.dayLabel.replace('{n}', String(n + 1))}`,
        bullets: [...(blended ? [`Food to blend: ${foods.join(', ') || '-'}`] : []), ...(tube.dayLines[n] ?? [])],
        ...(n === 0 ? { newPage: true } : {}),
      });
    });
    for (const s of tube.sections) sections.push({ title: s.heading, bullets: s.lines });
  } else if (days) {
    days.forEach((d, n) => {
      sections.push({
        title: `${n === 0 ? `${s.mealTitle} — ` : ''}${base.dayLabel.replace('{n}', String(n + 1))}`,
        bullets: MEALS.map(k => `${s.meals[k]}: ${d[k].items.map(it => `${it.name} (${plainQty(it.qty)})`).join(', ') || '-'}`),
        ...(n === 0 ? { newPage: true, lead: s.mealNote } : {}),
      });
    });
    const names = [...new Set(days.flatMap(d => MEALS.flatMap(k => d[k].items.map(it => it.name))))].sort((a, b) => a.localeCompare(b));
    sections.push({ title: s.shoppingTitle, bullets: [names.join(', ')] });
  }

  return {
    language: lang,
    languageLabel: HANDOUT_LANGUAGES.find(l => l.id === lang)!.label,
    title: c.title,
    intro: base.intro,
    sections,
    chartCups: i.cups,
    chartTitle: base.chartTitle,
    dayLabels: Array.from({ length: 7 }, (_, k) => base.dayLabel.replace('{n}', String(k + 1))),
    contact: `${base.contact} ______________________________`,
    nextVisit: `${base.nextVisit} ______________`,
    notes: [
      ...(conditionTranslationChecked(key, lang) ? [] : [FLUENT_SPEAKER_CHECK]),
      ...(tube && lang !== 'en' ? ['The tube feeding instructions are in English.'] : []),
      ...(days && i.mealChildNote ? [i.mealChildNote] : []),
      ...(CONDITION_HANDOUT_WORDING_CONFIRMED[key] ? [] : [HANDOUT_DRAFT_NOTE]),
      ...(meds.length && !i.dosesConfirmed ? ['No medicine doses: the clinician has not confirmed them.'] : []),
    ],
    flow: true,
    chartAfter: 2,
    fileStem: `${key.replace(/_/g, '-')}-handout${i.largePrint ? '-large-print' : ''}`,
    ...(i.largePrint ? { largePrint: true } : {}),
  };
}
