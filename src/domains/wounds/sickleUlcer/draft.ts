/**
 * Sickle cell leg ulcer module, stage 2: the drafted plan.
 *
 *   SCU_DRAFT_SYSTEM_PROMPT  the owner's protocol adapted for the app. The
 *                            rules engine's figures are FIXED inputs; the
 *                            draft only writes the narrative, in the order of
 *                            protocol section 13. The text is pinned by a
 *                            test (hash): change it only with the owner.
 *   buildScuDraftRequest     what leaves the device: the engine's output and
 *                            the form's clinical facts, de-identified (no
 *                            name, hospital number, phone, email, address).
 *   parseScuDraftReply       the reply, checked for the seven headings.
 *   checkScuDraft            every number the draft states, compared with the
 *                            engine: area, % change, ABPI, compression level,
 *                            energy, protein, fluid litres and cups, and the
 *                            protocol's only antibiotic dose. A figure the
 *                            engine did not produce is flagged; compression
 *                            the engine refused is flagged; a draft that does
 *                            not lead with the engine's red flags is refused.
 *
 * Pure: no React, no database, no network. The call itself is in
 * draftService.ts.
 */
import type { ProtocolDraft, ProtocolDraftSection } from '../../clinical/procedureReview/types';
import type { ScuInput, ScuResult } from './engine';
import {
  ABPI_BANDS, ADULTS_ONLY_LINE, CUP_ML, GOOD_ODDS_AREA_CM2, HB_DROP_G_DL, ISCHAEMIC_ABPI, KCAL_PER_KG,
  NOT_PROVIDED, PROTEIN_G_PER_KG, SACHET_ML, SCU_PROTOCOL_LABEL, SIGN_OFF_LINE, AMBER_REDUCTION_PCT, FEVER_C,
  type ScuRedFlagId,
} from './protocol';

// ── Tasks (protocol section 3) ───────────────────────────────────────────────

export type ScuTask = 'NEW' | 'PLAN' | 'REVIEW' | 'MEALS' | 'FLUIDS' | 'PREVENT' | 'HANDOUT' | 'FULL';

export const SCU_TASKS: readonly { id: ScuTask; label: string; main: string }[] = [
  { id: 'NEW', label: 'First assessment', main: 'Protocol sections 5 and 6: the problem list, the most likely causes with reasons, the missing information, and the tests ranked as today, within 2 weeks or if available.' },
  { id: 'PLAN', label: 'Treatment plan', main: 'Protocol section 7: a table of problem, action, who, when, basis label; then the safety checks still outstanding and the next review date.' },
  { id: 'REVIEW', label: 'Follow-up and progress', main: 'Protocol section 8: the trend table, then the status, the likely reasons, the changes proposed and the next review date.' },
  { id: 'MEALS', label: 'Meal plan', main: 'Protocol section 9: the targets with the arithmetic, how to build the week from local foods, the cheaper swaps and 3 simple goals for the week. The 7-day table itself comes from the practice\'s meal planner; do not write a second one.' },
  { id: 'FLUIDS', label: 'Hydration plan', main: 'Protocol section 10: the target with the arithmetic, the timed cup schedule, the adjustments for hot days and illness, and the stop-and-call signs.' },
  { id: 'PREVENT', label: 'Plan after healing', main: 'Protocol section 11: prevention from the day the ulcer closes.' },
  { id: 'HANDOUT', label: 'Patient information', main: 'Protocol section 12: one page for the patient at a reading age of about 11, in the language requested. No drug doses. The clinic contact is left blank.' },
  { id: 'FULL', label: 'Everything relevant', main: 'Everything relevant from protocol sections 5 to 11, in that order.' },
];

export type HandoutLanguage = 'en' | 'pcm' | 'ig' | 'yo' | 'ha';
export const HANDOUT_LANGUAGES: readonly { id: HandoutLanguage; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'pcm', label: 'Nigerian Pidgin' },
  { id: 'ig', label: 'Igbo' },
  { id: 'yo', label: 'Yoruba' },
  { id: 'ha', label: 'Hausa' },
];
export const FLUENT_SPEAKER_CHECK = 'Have a fluent speaker check this before use.';

/** Section 13, in order. The draft must use exactly these headings. */
export const SCU_DRAFT_HEADINGS = [
  'Red flags', 'Summary', 'Main output', 'Missing information', 'Uncertainties', 'Next review', 'Sign-off',
] as const;

// ── The prompt ───────────────────────────────────────────────────────────────
// CLINICAL CONTENT, awaiting the owner's confirmation. A test pins its hash:
// change it only with the owner.
export const SCU_DRAFT_PROMPT_VERSION = 'scu-draft-2026-12-25-draft1';
export const SCU_DRAFT_PROMPT_OWNER_CONFIRMED = false;

export const SCU_DRAFT_SYSTEM_PROMPT = `You support a qualified clinician in a private wound practice in Enugu, Nigeria, who cares for people with sickle cell disease and leg ulcers. You follow the practice's ${SCU_PROTOCOL_LABEL}. You draft; the clinician examines the patient, makes every decision, edits your draft and signs it.

The practice's rules engine has already applied the protocol to this patient. Its output is in the request: red flags, the area and its method, the % change, ABPI per leg and the compression decision, the plan rows with their basis labels, the trend and status, the energy, protein and fluid targets with their arithmetic, the missing items and the next review. These figures are FIXED.
- Use the engine's figures exactly as given. Never calculate, estimate, round differently or add a figure of your own. If a figure is "not provided" or not given, write "not provided".
- Never estimate examination findings, laboratory results or ABPI.
- Recommend compression only if the engine's compression decision allows it, and only at the level it states.
- No drug doses except the protocol's: for non-severe infection in an adult, oral flucloxacillin 500 mg to 1 g four times daily for 7 days [General, NICE NG152], and only if the engine's plan includes it. Any other medicine: name it and write "dose set by the prescriber". Never tell a patient to start, stop or change a medicine.
- If the engine says numbers are withheld (under 18, pregnant or breastfeeding, or the age or pregnancy status not recorded), give no calculated doses or targets and advise specialist input.
- If the engine lists a red flag, lead with it and do not write routine planning; say what must happen today.
- Label each recommendation with its basis: [SCD] evidence from sickle cell patients, [General] borrowed from other wounds or general guidelines, [Judgement] expert or clinical judgement.
- Be honest about evidence: most treatments for these ulcers rest on weak evidence. Do not promise healing. Do not cite a source you were not given.
- Do not diagnose from a photograph. Voxelotor: do not recommend it; it was withdrawn worldwide in September 2024 for safety reasons, and the RESOLVE trial in leg ulcers was stopped.
- Plain English, short sentences, metric units. Foods and supplies that are affordable and available locally.
- The request contains no name or identifier. Write "the patient"; never invent a name.

Return ONLY valid JSON, exactly this shape:
{"sections":[{"heading":"Red flags","text":"string"},{"heading":"Summary","text":"string"},{"heading":"Main output","text":"string"},{"heading":"Missing information","text":"string"},{"heading":"Uncertainties","text":"string"},{"heading":"Next review","text":"string"},{"heading":"Sign-off","text":"string"}]}
- Red flags: present, absent, or cannot tell, and why.
- Summary: 3 lines at most.
- Main output: the task asked for. Use short lines; a table may be written as lines "problem | action | who | when | basis".
- Missing information: what would change the plan.
- Uncertainties: with the evidence labels.
- Next review: the engine's next review date and who is responsible.
- Sign-off: "${SIGN_OFF_LINE}"`;

// ── The request (de-identified) ──────────────────────────────────────────────

export interface ScuDraftRequestInput {
  task: ScuTask;
  language?: HandoutLanguage;
  input: ScuInput;
  result: ScuResult;
  /** Scrub free text (names, numbers, addresses) before it leaves the device. */
  scrub: (text: string) => string;
}

const v = (n: number | null | undefined, unit = '') => (typeof n === 'number' && Number.isFinite(n) ? `${n}${unit}` : NOT_PROVIDED);
const yn = (b: boolean | null | undefined) => (b == null ? NOT_PROVIDED : b ? 'yes' : 'no');

/** The user message: the task, the clinical facts and the engine's output. Pure. */
export function buildScuDraftRequest(r: ScuDraftRequestInput): string {
  const { input: i, result: e, task } = r;
  const t = SCU_TASKS.find(x => x.id === task)!;
  const lang = task === 'HANDOUT' ? HANDOUT_LANGUAGES.find(l => l.id === (r.language ?? 'en'))!.label : null;
  const lines: string[] = [];
  lines.push(`TASK: ${task} (${t.label}). ${t.main}${lang ? ` Language: ${lang}.` : ''}`);
  lines.push('');
  lines.push('PATIENT (de-identified):');
  lines.push(`- Age ${v(i.ageYears, ' years')}, sex ${i.sex ?? NOT_PROVIDED}, weight ${v(i.weightKg, ' kg')}, height ${v(i.heightCm, ' cm')}, BMI ${v(i.bmi)}`);
  lines.push(`- Pregnant ${i.pregnant}, breastfeeding ${i.breastfeeding}`);
  lines.push(`- Allergies: ${i.allergiesAsked ? (i.allergies.length ? i.allergies.join(', ') : 'none') : NOT_PROVIDED}; penicillin allergy ${i.penicillinAllergy}`);
  lines.push(`- Medicines: ${i.medicinesReviewed ? (i.medicines.length ? i.medicines.join(', ') : 'none') : NOT_PROVIDED}`);
  lines.push(`- Genotype ${i.genotype || NOT_PROVIDED}; G6PD ${i.g6pd}; usual Hb ${v(i.usualHb, ' g/dL')}; Hb now ${v(i.hb, ' g/dL')}`);
  lines.push(`- Kidney disease ${i.kidney.disease}; eGFR ${v(i.kidney.egfr)}; albuminuria ${i.kidney.albuminuria}; heart failure ${i.heartFailure}; hydroxyurea ${i.hydroxyurea.on}`);
  lines.push(`- Ulcer: site ${i.ulcer.site || NOT_PROVIDED}, side ${i.ulcer.side ?? NOT_PROVIDED}, started ${i.ulcer.startDate ? 'recorded' : NOT_PROVIDED}; length ${v(i.ulcer.lengthCm, ' cm')} × width ${v(i.ulcer.widthCm, ' cm')}; depth ${v(i.ulcer.depthCm, ' cm')}; exudate ${i.ulcer.exudate ?? NOT_PROVIDED}; infection signs ${i.ulcer.infectionSigns}; bone visible or probed ${i.ulcer.boneExposedOrProbed}; pain at rest ${v(i.ulcer.painRest, '/10')}, at dressing change ${v(i.ulcer.painDressing, '/10')}`);
  lines.push(`- Temperature ${v(i.temperatureC, ' °C')}; venous reflux ${i.venousReflux}; usual daily fluid ${v(i.currentFluidLitres, ' L')}`);
  if (i.barriers.length) lines.push(`- Barriers: ${i.barriers.join('; ')}`);
  lines.push('');
  lines.push('RULES ENGINE OUTPUT (fixed):');
  lines.push(`- Numbers: ${e.numbersAllowed ? 'calculated' : `WITHHELD. ${e.numbersWithheldReason ?? ADULTS_ONLY_LINE}`}`);
  lines.push(`- Red flags: ${e.redFlags.length ? e.redFlags.map(f => `${f.finding} -> ${f.action} (${f.why})`).join('; ') : 'none in what was recorded'}${e.planningStopped ? '. ROUTINE PLANNING STOPPED until the clinician has responded.' : ''}`);
  lines.push(`- Summary: ${e.summary.join(' ')}`);
  lines.push(`- Area: ${e.area ? `${e.area.value} cm² (${e.area.arithmetic})` : NOT_PROVIDED}; ulcer age ${v(e.ageWeeks, ' weeks')}; ${e.goodOdds}`);
  lines.push(`- ABPI: left ${e.abpi.left.arithmetic}; right ${e.abpi.right.arithmetic}; compression decision (${e.abpi.decidingLeg} leg): ${ABPI_BANDS[e.abpi.band].meaning}`);
  for (const s of e.evaluation) lines.push(`- Evaluation: ${s.step}: ${s.result}`);
  if (e.problems.length) lines.push(`- Problems: ${e.problems.join('; ')}`);
  lines.push(`- Tests today: ${e.tests.today.join('; ') || 'none'}; within 2 weeks: ${e.tests.twoWeeks.join('; ') || 'none'}; if available: ${e.tests.ifAvailable.join('; ') || 'none'}`);
  for (const p of e.plan) lines.push(`- Plan row: ${p.problem} | ${p.action} | ${p.who} | ${p.when} | [${p.basis}]${p.urgent ? ' | URGENT' : ''}`);
  const tr = e.trend;
  for (const row of tr.rows) lines.push(`- Trend: ${row.date}: ${row.areaCm2} cm² (${row.method}), ${row.pctFromFirst == null ? 'no % change' : `${row.pctFromFirst}% smaller than the first visit`}`);
  if (tr.arithmeticFirst) lines.push(`- % change from the first visit: ${tr.arithmeticFirst}`);
  if (tr.arithmeticPreviousFromFirst) lines.push(`- The previous visit, % change from the first visit: ${tr.arithmeticPreviousFromFirst}`);
  for (const n of tr.notes) lines.push(`- Trend note: ${n}`);
  lines.push(`- Status: ${tr.status ? tr.status.toUpperCase() : NOT_PROVIDED}${tr.statusReasons.length ? ` (${tr.statusReasons.join('; ')})` : ''}`);
  lines.push(`- Meals: ${e.meals.lines.join(' ')} ${e.meals.arithmetic.join(' ')} ${e.meals.warnings.join(' ')}`.trim());
  lines.push(`- Fluids: ${e.fluids.lines.join(' ')} ${e.fluids.arithmetic.join(' ')} ${e.fluids.reasons.join(' ')}`.trim());
  if (e.fluids.schedule.length) lines.push(`- Cup schedule: ${e.fluids.schedule.join('; ')}`);
  lines.push(`- After healing: ${e.afterHealing.join(' ')}`);
  if (e.missing.length) lines.push(`- Missing starred items: ${e.missing.join(', ')}`);
  lines.push(`- Uncertainties: ${e.uncertainties.join(' ')}`);
  lines.push(`- Next review: ${e.nextReview.date ?? NOT_PROVIDED} (${e.nextReview.days ?? '?'} days), ${e.nextReview.who}: ${e.nextReview.why}`);
  return r.scrub(lines.join('\n'));
}

// ── The reply ────────────────────────────────────────────────────────────────

export type ParsedDraft = { ok: true; sections: ProtocolDraftSection[] } | { ok: false; error: string };

/** The reply's seven sections, in order; the sign-off is always the protocol's own line. Pure. */
export function parseScuDraftReply(raw: string): ParsedDraft {
  let j: unknown;
  try {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    j = JSON.parse(start >= 0 && end > start ? raw.slice(start, end + 1) : raw);
  } catch { return { ok: false, error: 'not valid JSON' }; }
  const list = (j as { sections?: unknown })?.sections;
  if (!Array.isArray(list)) return { ok: false, error: 'no sections' };
  const out: ProtocolDraftSection[] = [];
  for (const h of SCU_DRAFT_HEADINGS) {
    const found = list.find(s => typeof (s as { heading?: unknown })?.heading === 'string'
      && (s as { heading: string }).heading.trim().toLowerCase().startsWith(h.toLowerCase().slice(0, 6)));
    if (!found) return { ok: false, error: `missing "${h}"` };
    const text = String((found as { text?: unknown }).text ?? '').trim();
    out.push({ heading: h, text: h === 'Sign-off' ? SIGN_OFF_LINE : text });
  }
  if (!out[2].text) return { ok: false, error: 'the main output is empty' };
  return { ok: true, sections: out };
}

// ── The check ────────────────────────────────────────────────────────────────

export type ScuDraftProblemKind = 'number' | 'withheld' | 'compression' | 'medicine' | 'red_flag';
export interface ScuDraftProblem {
  /** Index into the draft's sections. */
  section: number;
  sentence: string;
  issue: string;
  kind: ScuDraftProblemKind;
}
export interface ScuDraftCheck {
  /** The draft cannot be used at all (red flags not leading). */
  refused: boolean;
  refusedReason: string | null;
  problems: ScuDraftProblem[];
}

const NUM = '(\\d+(?:[.,]\\d+)*)';
const RANGE = `${NUM}(?:\\s*(?:to|–|-|—|and)\\s*${NUM})?`;
const toNum = (s: string | undefined) => (s == null ? null : parseFloat(s.replace(/,(?=\d{3}\b)/g, '').replace(',', '.')));

/** Equal as a draft would write it: to 0.05, or the engine's figure rounded to a whole number or 1 decimal place. */
export function sameFigure(drafted: number, engine: number): boolean {
  if (Math.abs(drafted - engine) <= 0.05) return true;
  if (Number.isInteger(drafted) && Math.round(engine) === drafted) return true;
  return Math.round(engine * 10) / 10 === drafted;
}
const allowedIn = (n: number, allowed: number[]) => allowed.some(a => sameFigure(n, a));
const finite = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);
const nums = (xs: Array<number | null | undefined>) => xs.filter(finite);

const NEGATED = /\b(no|not|avoid|never|without|unless|until|withhold|withheld|stop|stopped|contraindicated|refused|before (?:any|starting|compress)|only (?:if|after|on|when|once|with))\b|n't\b/i;
const COMPRESSION = /\bcompress(?:ion|ing)?\b|\bmulti-?layer\b|\bhosiery\b|\bstockings?\b/i;
const ANTIBIOTIC = /\b(flucloxacillin|doxycycline|clarithromycin|amoxicillin|co-?amoxiclav|augmentin|ciprofloxacin|levofloxacin|metronidazole|clindamycin|ceftriaxone|cefuroxime|cefalexin|cephalexin|erythromycin|azithromycin|gentamicin|cotrimoxazole|co-trimoxazole|antibiotics?)\b/i;
const MEDICINE = /\b(flucloxacillin|doxycycline|clarithromycin|amoxicillin|co-?amoxiclav|ciprofloxacin|metronidazole|clindamycin|ceftriaxone|cefuroxime|cefalexin|erythromycin|azithromycin|paracetamol|acetaminophen|ibuprofen|diclofenac|naproxen|tramadol|morphine|codeine|dihydrocodeine|pentazocine|hydroxyurea|hydroxycarbamide|folic acid|zinc|vitamin [a-z]\d?|iron|ferrous|lactulose|senna|bisacodyl|omeprazole|lidocaine|lignocaine)\b/i;

/** The words a red-flag paragraph must carry for each flag (any one of them). */
const RED_FLAG_WORDS: Record<ScuRedFlagId, RegExp> = {
  sepsis: /sepsis|septic/i,
  necrotising: /necroti[sz]ing/i,
  ischaemia: /vascular|isch(a)?emi/i,
  dvt: /thrombosis|\bDVT\b/i,
  chest: /chest syndrome|pulmonary embol|chest pain|breathless/i,
  stroke: /stroke/i,
  priapism_crisis: /priapism|erection|crisis|emergency/i,
  anaemia: /haematolog|hematolog|an(a)?emia/i,
  osteomyelitis: /osteomyelitis|bone/i,
  malignancy: /biopsy|malignan|cancer|carcinoma/i,
};

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?;])\s+|\n+/).map(s => s.trim()).filter(Boolean);
}

/** What the engine allows, by unit. Pure. */
export function allowedFigures(i: ScuInput, e: ScuResult) {
  const n = e.numbers;
  const plan = e.plan.map(p => `${p.problem} ${p.action}`).join(' ');
  const fluclox = /flucloxacillin/i.test(plan) && /500 mg/i.test(plan);
  return {
    areaCm2: nums([n.area_cm2, ...e.trend.rows.map(r => r.areaCm2), GOOD_ODDS_AREA_CM2]),
    cm: nums([i.ulcer.lengthCm, i.ulcer.widthCm, i.ulcer.depthCm, ...i.series.flatMap(s => [s.lengthCm, s.widthCm])]),
    pct: nums([n.pct_from_first, n.previous_pct_from_first, ...e.trend.rows.map(r => r.pctFromFirst), AMBER_REDUCTION_PCT, 100]),
    abpi: nums([n.abpi_left, n.abpi_right, ISCHAEMIC_ABPI, 0.79, 0.8, 1.3]),
    // Section 7: 30 to 40 mmHg, or 20 to 30 if pain limits it; plus the pressures typed.
    mmHg: e.abpi.band === 'strong' ? nums([20, 30, 40, ...(i.armPressures ?? []), ...(i.abpi.left.anklePressures ?? []), ...(i.abpi.right.anklePressures ?? [])])
      : nums([...(i.armPressures ?? []), ...(i.abpi.left.anklePressures ?? []), ...(i.abpi.right.anklePressures ?? [])]),
    kcal: nums([n.kcal_low, n.kcal_high]),
    kcalPerKg: [...KCAL_PER_KG],
    proteinG: nums([n.protein_low_g, n.protein_high_g]),
    gPerKg: [...PROTEIN_G_PER_KG],
    litres: nums([n.fluid_low_l, n.fluid_high_l, i.currentFluidLitres]),
    mL: [CUP_ML, SACHET_ML],
    cups: nums([n.cups_low, n.cups_high]),
    sachets: nums([...(e.fluids.sachets ?? [])]),
    gdl: nums([i.usualHb, i.hb, HB_DROP_G_DL]),
    celsius: nums([FEVER_C, i.temperatureC]),
    kg: nums([i.weightKg, i.calcWeightKg, 45, 55, 65, 75]),
    flucloxacillinMg: fluclox ? [500, 1000] : [],
    fluclox,
  };
}

/**
 * Every problem in a draft, against the engine. Pure.
 *
 * Checked: cm² / cm / % / ABPI / mmHg / kcal / kcal per kg / grams of protein /
 * g per kg / litres / mL / cups / sachets / g/dL / °C / kg, and mg or g of a
 * named medicine. Not checked: days, weeks, times of day, counts (they carry
 * no unit the engine owns).
 */
export function checkScuDraft(sections: ProtocolDraftSection[], i: ScuInput, e: ScuResult): ScuDraftCheck {
  const a = allowedFigures(i, e);
  const problems: ScuDraftProblem[] = [];
  const add = (section: number, sentence: string, kind: ScuDraftProblemKind, issue: string) => {
    if (!problems.some(p => p.section === section && p.sentence === sentence && p.issue === issue)) problems.push({ section, sentence, kind, issue });
  };

  sections.forEach((s, si) => {
    if (s.heading === 'Sign-off') return;
    for (const sent of sentences(s.text)) {
      const negated = NEGATED.test(sent);
      const each = (re: RegExp, fn: (n: number) => void) => {
        for (const m of sent.matchAll(re)) { const x = toNum(m[1]); const y = toNum(m[2]); if (x != null) fn(x); if (y != null) fn(y); }
      };
      const judge = (label: string, allowed: number[], withheldToo: boolean) => (n: number) => {
        if (withheldToo && !e.numbersAllowed) { add(si, sent, 'withheld', `${n} ${label}: no calculated targets or doses for this patient (${e.numbersWithheldReason ?? ADULTS_ONLY_LINE})`); return; }
        if (!allowedIn(n, allowed)) add(si, sent, 'number', `${n} ${label} is not a figure the rules gave${allowed.length ? ` (rules: ${[...new Set(allowed)].join(', ')})` : ''}`);
      };

      // Area and lengths. "3 × 4 cm" gives both lengths.
      each(new RegExp(`${NUM}\\s*(?:cm²|cm2|cm\\^2|sq\\.?\\s*cm|square centimet(?:re|er)s?)`, 'gi'), judge('cm²', a.areaCm2, false));
      const lxw = new RegExp(`${NUM}\\s*(?:cm\\s*)?(?:×|x|by)\\s*${NUM}\\s*cm\\b(?!²|2|\\^)`, 'gi');
      each(lxw, judge('cm', a.cm, false));
      const withoutLxw = sent.replace(lxw, ' ');
      for (const m of withoutLxw.matchAll(new RegExp(`${NUM}\\s*cm\\b(?!²|2|\\^)`, 'gi'))) {
        const x = toNum(m[1]); if (x != null) judge('cm', a.cm, false)(x);
      }
      each(new RegExp(`${NUM}\\s*%`, 'g'), judge('%', a.pct, false));
      each(new RegExp(`ABPI[^0-9.\\n]{0,30}${NUM}(?:\\s*(?:to|–|-)\\s*${NUM})?`, 'gi'), judge('(ABPI)', a.abpi, false));
      each(new RegExp(`${RANGE}\\s*mm\\s?Hg`, 'gi'), judge('mmHg', a.mmHg, false));
      each(new RegExp(`${RANGE}\\s*kcal\\s*(?:\\/|per)\\s*kg`, 'gi'), judge('kcal/kg', a.kcalPerKg, false));
      each(new RegExp(`${RANGE}\\s*(?:kcal|kilocalories|calories)\\b(?!\\s*(?:\\/|per)\\s*kg)`, 'gi'), judge('kcal', a.kcal, true));
      each(new RegExp(`${RANGE}\\s*g\\s*(?:\\/|per)\\s*kg`, 'gi'), judge('g/kg', a.gPerKg, false));
      each(new RegExp(`${RANGE}\\s*(?:L|[Ll]itres?|[Ll]iters?)\\b`, 'g'), judge('litres', a.litres, true));
      each(new RegExp(`${NUM}\\s*mL\\b`, 'gi'), judge('mL', a.mL, false));
      each(new RegExp(`${RANGE}\\s*(?:cups?|glasses)\\b`, 'gi'), judge('cups', a.cups, true));
      each(new RegExp(`${RANGE}\\s*(?:sachets?|bottles?)\\b`, 'gi'), judge('sachets', a.sachets, true));
      each(new RegExp(`${NUM}\\s*g\\s*\\/\\s*dL`, 'gi'), judge('g/dL', a.gdl, false));
      each(new RegExp(`${NUM}\\s*(?:°\\s*C|degC|degrees)`, 'gi'), judge('°C', a.celsius, false));
      each(new RegExp(`${NUM}\\s*kg\\b(?!\\s*\\/)`, 'gi'), judge('kg', a.kg, false));

      // Medicines: a dose is only ever the protocol's flucloxacillin.
      const med = MEDICINE.exec(sent);
      const doses = [...sent.matchAll(new RegExp(`${RANGE}\\s*(mg|g|mcg|micrograms?)\\b(?!\\s*(?:\\/|per)\\s*(?:kg|dL))`, 'gi'))];
      if (med && doses.length) {
        const isFluclox = /flucloxacillin/i.test(sent);
        for (const m of doses) {
          const k = /^g$/i.test(m[3]) ? 1000 : /^mc|^micro/i.test(m[3]) ? 0.001 : 1;
          for (const raw of [m[1], m[2]]) {
            const x = toNum(raw); if (x == null) continue;
            const mg = x * k;
            if (!e.numbersAllowed) add(si, sent, 'withheld', `${x} ${m[3]}: no calculated doses for this patient (${e.numbersWithheldReason ?? ADULTS_ONLY_LINE})`);
            else if (!isFluclox) add(si, sent, 'medicine', `${x} ${m[3]} of ${med[1]}: the protocol gives no dose; write "dose set by the prescriber"`);
            else if (!allowedIn(mg, a.flucloxacillinMg)) add(si, sent, 'medicine', a.fluclox ? `flucloxacillin ${x} ${m[3]}: the protocol's dose is 500 mg to 1 g four times daily` : 'flucloxacillin dose: the rules did not include an antibiotic for this patient');
          }
        }
      } else if (!med && /\bprotein\b/i.test(sent)) {
        each(new RegExp(`${RANGE}\\s*g\\b(?!\\s*(?:\\/|per)\\s*(?:kg|dL))`, 'gi'), judge('g protein', a.proteinG, true));
      }

      // Antibiotics only with infection signs; flucloxacillin never with a penicillin allergy.
      const abx = ANTIBIOTIC.exec(sent);
      if (abx && !negated) {
        if (i.ulcer.infectionSigns !== 'yes') add(si, sent, 'medicine', 'an antibiotic is suggested, but the rules recorded no signs of infection (no antibiotics for colonisation)');
        else if (/flucloxacillin|amoxicillin|co-?amoxiclav|augmentin/i.test(abx[1]) && i.penicillinAllergy === 'yes') add(si, sent, 'medicine', `${abx[1]} with a recorded penicillin allergy`);
      }
      // Compression only where the engine allowed it.
      if (COMPRESSION.test(sent) && !negated && e.abpi.band !== 'strong') {
        add(si, sent, 'compression', `compression is suggested, but the rules say: ${ABPI_BANDS[e.abpi.band].meaning}`);
      }
    }
  });

  // Red flags first (protocol rule 1).
  let refusedReason: string | null = null;
  if (e.redFlags.length) {
    const first = sections[0];
    const text = first?.text ?? '';
    const lead = first && /red flag/i.test(first.heading) && !/^\s*(absent|none|no red flag|no\b)/i.test(text);
    const missing = e.redFlags.filter(f => !RED_FLAG_WORDS[f.id].test(text));
    if (!lead) refusedReason = 'The rules found a red flag, but the draft does not lead with it. Draft again.';
    else if (missing.length) refusedReason = `The rules found a red flag the draft leaves out: ${missing.map(f => f.action).join('; ')}. Draft again.`;
  }
  return { refused: refusedReason != null, refusedReason, problems };
}

/** Remove every flagged sentence from the sections (the doctor chose to strip). Pure. */
export function stripFlagged(sections: ProtocolDraftSection[], check: ScuDraftCheck): ProtocolDraftSection[] {
  return sections.map((s, si) => {
    const bad = new Set(check.problems.filter(p => p.section === si).map(p => p.sentence));
    if (!bad.size) return s;
    let text = s.text;
    for (const b of bad) text = text.split(b).join('');
    return { ...s, text: text.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim() };
  });
}

/** The engine's figures changed since the draft (answers edited): the draft must be redone. Pure. */
export function figuresChanged(draft: Pick<ProtocolDraft, 'numbersAtDraft'>, e: ScuResult): string[] {
  const out: string[] = [];
  for (const [k, val] of Object.entries(e.numbers)) {
    const was = draft.numbersAtDraft?.[k] ?? null;
    if ((was ?? null) !== (val ?? null)) out.push(k);
  }
  return out;
}

/** The approved draft as text, for the record and the PDF. */
export function draftAsText(sections: ProtocolDraftSection[]): string {
  return sections.map(s => `${s.heading}\n${s.text}`).join('\n\n');
}

// ── Draft, edit, approve (the plan-approval pattern) ─────────────────────────

/** Doctors approve; the same roles as the wound Assisted review. */
export const SCU_DRAFT_APPROVER_ROLES = [
  'super_admin', 'consultant', 'surgeon', 'plastic_surgeon', 'senior_registrar',
  'registrar', 'resident', 'medical_officer', 'doctor',
] as const;
export const canApproveScuDraft = (role?: string | null) =>
  !!role && (SCU_DRAFT_APPROVER_ROLES as readonly string[]).includes(role);

export interface DraftActor { id: string; name?: string; role?: string }

/** A new draft from a parsed reply. Pure. */
export function newScuDraft(task: ScuTask, language: HandoutLanguage | undefined, sections: ProtocolDraftSection[], e: ScuResult, by: DraftActor, at: string): ProtocolDraft {
  return {
    task, ...(task === 'HANDOUT' ? { language: language ?? 'en' } : {}),
    sections, original: sections, numbersAtDraft: { ...e.numbers }, promptVersion: SCU_DRAFT_PROMPT_VERSION,
    status: 'draft', requestedBy: by.id, requestedByName: by.name, requestedAt: at,
  };
}

/** The clinician's edits. An edit to an approved draft takes it back to draft. Pure. */
export function editScuDraft(d: ProtocolDraft, sections: ProtocolDraftSection[], by: DraftActor, at: string): ProtocolDraft {
  const fixed = sections.map(s => (s.heading === 'Sign-off' ? { ...s, text: SIGN_OFF_LINE } : s));
  if (JSON.stringify(fixed) === JSON.stringify(d.sections)) return d;
  const { approvedBy: _a, approvedByName: _b, approvedRole: _c, approvedAt: _d, ...rest } = d;
  return { ...rest, sections: fixed, status: 'draft', editedByName: by.name, editedAt: at };
}

/**
 * Approve: a doctor, nothing flagged, not refused, and the rules' figures
 * unchanged since the draft. Throws a message fit for the screen. Pure.
 */
export function approveScuDraft(d: ProtocolDraft, check: ScuDraftCheck, e: ScuResult, by: DraftActor, at: string): ProtocolDraft {
  if (!canApproveScuDraft(by.role)) throw new Error('Only a doctor can approve the drafted plan.');
  if (check.refused) throw new Error(check.refusedReason ?? 'This draft cannot be used. Draft again.');
  if (figuresChanged(d, e).length) throw new Error('The answers changed the rules\' figures since this draft. Draft again.');
  if (check.problems.length) throw new Error(`${check.problems.length} flagged line${check.problems.length === 1 ? '' : 's'} still in the draft: edit or remove them first.`);
  if (!d.sections.some(s => s.heading !== 'Sign-off' && s.text.trim())) throw new Error('The draft is empty.');
  return { ...d, status: 'approved', approvedBy: by.id, approvedByName: by.name, approvedRole: by.role, approvedAt: at };
}
