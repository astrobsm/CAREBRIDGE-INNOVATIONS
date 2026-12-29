/**
 * Burns review — a condition review (owner-confirmed 27 Dec 2026).
 * Opened from "Open with this patient"; the treatment plan builds in the
 * live panel as the review is filled in.
 *
 * The ISBI 2016 / 2018, ATLS 10th and ABA content is the burns excision and
 * grafting module's (the burn, %TBSA from the Lund–Browder chart, depth,
 * special areas, inhalation, escharotomy, electrical and chemical injury,
 * safeguarding, healing expectation, scars; revised Baux; the ATLS fluid
 * plan from burns/services/atlsBurnFluids — the one fluid implementation the
 * Burns pages use), reused through condition/adapt.ts with this module's own
 * field ids. This module adds:
 *   - where each depth is (for the ICD-10-CM codes T20–T25, T31 / T32, and
 *     the external cause);
 *   - the ABSI score (burnScoringService.calculateABSIScore — the Enhanced
 *     Burns page's), never assuming the sex;
 *   - dressings by depth, with silver sulfadiazine as a prescription for
 *     deep burns, and burn-wound infection;
 *   - while a major burn is being resuscitated, the IV plan replaces the
 *     daily drinking target, and burn energy (Curreri, the nutrition engine)
 *     replaces the wound targets;
 * and condition/define.ts adds the shared plan: VTE prophylaxis, hydration,
 * nutrition targets and the 7-day meal plan, paracetamol. NSAIDs are blocked
 * when diabetes is recorded (shared rule).
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine, ScoreRule } from '../../types';
import { chosen, isOneOf, numOf } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { namespaceAdapter } from '../../condition/adapt';
import { defineConditionModule } from '../../condition/define';
import { withGovernance, type TreatmentCheckContext, type TreatmentGap } from '../../governance';
import { GOVERNANCE_NINE } from '../../condition/governanceNine';
import { diabetesNsaidBlock, diabetesRecorded, NSAID_BLOCK_TEXT } from '../../condition/shared';
import type { ConditionDiagnosis, ConditionNutritionTargets } from '../../condition/types';
import type { ConditionInputs } from '../../condition/inputs';
import { RX } from '../../condition/rx';
import { BURNS_PARTS as BP } from './burnsExcisionGrafting';
import { calculateABSIScore, calculateBurnNutrition } from '../../../../burns/services/burnScoringService';
import { ACTIVE_NUTRITION_CONFIG } from '../../../../nutrition/engine/config';
import { BURN_CKD_PROTEIN_G_PER_KG, BURN_CKD_WARNING, CKD_STAGE_3_WARNING } from '../../../../nutrition/engine/burnKidneyProtein';

export const BURNS_REVIEW_MODULE_ID = 'burns_review';
const ID = BURNS_REVIEW_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;
const A = namespaceAdapter(BP.id, ID);

const BASIS = 'ISBI Practice Guidelines for Burn Care, Part 1 (2016) and Part 2 (2018); ATLS 10th edition; ABA / ABLS 2018';

// ── Where each depth is (for the codes) ─────────────────────────────────────

/** Body regions with the ICD-10-CM burn code for each degree (d = 1, 2, 3; corrosion d + 4). */
export const BURN_REGIONS = [
  { value: 'head_neck', label: 'Head, face or neck', code: (d: number) => `T20.${d}9XA` },
  { value: 'chest', label: 'Chest wall', code: (d: number) => `T21.${d}1XA` },
  { value: 'abdomen', label: 'Abdominal wall', code: (d: number) => `T21.${d}2XA` },
  { value: 'upper_back', label: 'Upper back', code: (d: number) => `T21.${d}3XA` },
  { value: 'lower_back', label: 'Lower back', code: (d: number) => `T21.${d}4XA` },
  { value: 'buttock', label: 'Buttock', code: (d: number) => `T21.${d}5XA` },
  { value: 'genital', label: 'Genital region', code: (d: number, sex: 'male' | 'female' | null) => (sex ? `T21.${d}${sex === 'male' ? 6 : 7}XA` : null) },
  { value: 'arm_right', label: 'Right arm (not the hand)', code: (d: number) => `T22.${d}91A` },
  { value: 'arm_left', label: 'Left arm (not the hand)', code: (d: number) => `T22.${d}92A` },
  { value: 'hand_right', label: 'Right hand or wrist', code: (d: number) => `T23.${d}91A` },
  { value: 'hand_left', label: 'Left hand or wrist', code: (d: number) => `T23.${d}92A` },
  { value: 'leg_right', label: 'Right leg (not the foot)', code: (d: number) => `T24.${d}91A` },
  { value: 'leg_left', label: 'Left leg (not the foot)', code: (d: number) => `T24.${d}92A` },
  { value: 'foot_right', label: 'Right ankle or foot', code: (d: number) => `T25.${d}91A` },
  { value: 'foot_left', label: 'Left ankle or foot', code: (d: number) => `T25.${d}92A` },
] as const;
type Region = typeof BURN_REGIONS[number]['value'];
const LEGS: Region[] = ['leg_right', 'leg_left', 'foot_right', 'foot_left'];
const regionOptions = (none: string) => [{ value: 'none', label: none }, ...BURN_REGIONS.map(r => ({ value: r.value, label: r.label }))];

const AREAS: EncounterSection = {
  id: f('areas'),
  title: 'Where each depth is',
  intent: 'For the diagnosis codes (ICD-10-CM) and the dressings. Each area is coded at its deepest burn. A blank answer leaves the code out and the plan asks for it.',
  fields: [
    { id: f('areas_full'), label: 'Areas with a full-thickness (third-degree) burn', kind: 'multiselect', important: true, options: regionOptions('No full-thickness burn') },
    { id: f('areas_partial'), label: 'Areas with a partial-thickness (second-degree) burn, superficial or deep', kind: 'multiselect', important: true, options: regionOptions('No partial-thickness burn') },
    { id: f('areas_superficial'), label: 'Areas with redness only (first degree: not counted in the %TBSA)', kind: 'multiselect', options: regionOptions('None') },
    {
      id: f('scald_agent'), label: 'What scalded', kind: 'select', showWhen: { field: f('mechanism'), equals: ['scald'] },
      options: [
        { value: 'drink', label: 'Hot drink (tea, pap, coffee)' },
        { value: 'food', label: 'Hot food (soup, stew)' },
        { value: 'oil', label: 'Hot cooking oil' },
        { value: 'bath', label: 'Hot bath water' },
        { value: 'water', label: 'Other hot water or liquid' },
        { value: 'steam', label: 'Steam' },
      ],
    },
  ],
};

const INFECTION: EncounterSection = {
  id: f('infection'),
  title: 'Burn wound infection',
  intent: 'No antibiotics to prevent infection in burns. Treat infection when it is there.',
  fields: [
    {
      id: f('wound_infection'), label: 'Signs of burn wound infection', kind: 'select', important: true,
      options: [
        { value: 'none', label: 'None: clean wound, no spreading redness' },
        { value: 'local', label: 'Spreading redness, swelling or pus around the burn (cellulitis)', flag: 'amber',
          flagReason: 'Burn wound cellulitis: wound swab and tissue culture, then systemic antibiotics (ISBI 2018).' },
        { value: 'invasive', label: 'Wound changing colour, graft or healing lost, or the patient is unwell (fever, fast pulse, confusion)', flag: 'red',
          flagReason: 'Invasive burn wound infection or sepsis: blood and tissue cultures, IV antibiotics now, surgical review for excision (ISBI 2018; ABA 2007).' },
      ],
    },
  ],
};

// ── Reading the answers ─────────────────────────────────────────────────────

const old = (ctx: PlanContext) => A.ctxToOld(ctx);
const tbsaOf = (ctx: PlanContext) => numOf(ctx.answers, f('tbsa'));
const ftOf = (ctx: PlanContext) => numOf(ctx.answers, f('ft_pct'));
const chemical = (ctx: PlanContext) => isOneOf(ctx.answers, f('mechanism'), 'chemical');
const majorBurn = (ctx: PlanContext) => BP.majorBurn(old(ctx));
const regions = (ctx: PlanContext, id: string): Region[] => chosen(ctx.answers, f(id)).filter(x => x !== 'none') as Region[];
const deepAreas = (ctx: PlanContext) => regions(ctx, 'areas_full').length > 0 || (numOf(ctx.answers, f('deep_pct')) ?? 0) > 0 || (ftOf(ctx) ?? 0) > 0;
/** Resuscitation window: a major burn under 48 hours old (or the age of the burn not recorded at the first review). */
export const resuscitating = (ctx: PlanContext) => {
  if (!majorBurn(ctx) || ctx.phase !== 'wound_review') return false;
  const hrs = numOf(ctx.answers, f('hours_since'));
  return hrs == null || hrs < 48;
};

/** The deepest degree recorded for each region (3 full thickness, 2 partial, 1 redness). */
export function regionDegrees(ctx: PlanContext): Map<Region, number> {
  const out = new Map<Region, number>();
  const put = (id: string, d: number) => { for (const r of regions(ctx, id)) out.set(r, Math.max(out.get(r) ?? 0, d)); };
  put('areas_superficial', 1);
  put('areas_partial', 2);
  put('areas_full', 3);
  return out;
}

/** T31 (burns) / T32 (corrosions) by %TBSA and the full-thickness %TBSA. */
export function extentCode(tbsa: number, ft: number, corrosion: boolean): string {
  const x = Math.min(9, Math.floor(tbsa / 10));
  const y = Math.min(x, Math.floor(ft / 10));
  const cat = corrosion ? 'T32' : 'T31';
  return x === 0 ? `${cat}.0` : `${cat}.${x}${y}`;
}

const EXTERNAL: Record<string, string> = {
  flame: 'X08.8XXA', flash: 'X04.XXXA', contact: 'X19.XXXA', electrical_low: 'W86.8XXA', electrical_high: 'W86.8XXA',
};
const SCALD: Record<string, string> = { drink: 'X10.0XXA', food: 'X10.1XXA', oil: 'X10.2XXA', bath: 'X11.0XXA', water: 'X12.XXXA', steam: 'X13.1XXA' };

export function burnDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const corrosion = chemical(ctx);
  const word = corrosion ? 'Corrosion (chemical burn)' : 'Burn';
  const out: ConditionDiagnosis[] = [];
  const degrees = regionDegrees(ctx);
  if (!degrees.size) out.push({ problem: word, primary: true, why: 'record where each depth is to code the burn' });
  for (const [r, d] of degrees) {
    const reg = BURN_REGIONS.find(x => x.value === r)!;
    const code = reg.code(corrosion ? d + 4 : d, ctx.patient.sex);
    const deg = d === 3 ? 'third degree' : d === 2 ? 'second degree' : 'first degree';
    out.push(code
      ? { problem: word, code, primary: true, why: `${reg.label.toLowerCase()}, ${deg}` }
      : { problem: word, primary: true, why: `${reg.label.toLowerCase()}: record the sex in the patient record to code the genital region` });
  }
  const tbsa = tbsaOf(ctx);
  if (tbsa == null) out.push({ problem: word, primary: true, why: 'record the total %TBSA to code the extent' });
  else out.push({ problem: word, code: extentCode(tbsa, ftOf(ctx) ?? 0, corrosion), primary: true, why: `${tbsa}% TBSA, ${ftOf(ctx) ?? 0}% full thickness` });
  const mech = String(ctx.answers[f('mechanism')] ?? '');
  const ext = mech === 'scald' ? SCALD[String(ctx.answers[f('scald_agent')] ?? '')] : EXTERNAL[mech];
  if (ext) {
    out.push({ problem: 'How the burn happened (external cause)', code: ext, why: mech.replace('_', ' '),
      goal: L('Prevent another burn: safe cooking (raised stove, pot handles turned in, children out of the kitchen), safe storage of fuel and chemicals, safe wiring', `Burn prevention (WHO burns fact sheet; ${BASIS})`) });
  } else if (mech === 'scald') {
    out.push({ problem: 'How the burn happened (external cause)', why: 'record what scalded to code it' });
  }
  return out;
}

// ── Scores ──────────────────────────────────────────────────────────────────

/** ABSI (Tobiasen 1982), by burnScoringService.calculateABSIScore. Sex is never assumed. */
export const absiScore: ScoreRule = ({ phase, answers: a, patient }) => {
  if (phase !== 'wound_review') return null;
  const tbsa = numOf(a, f('tbsa'));
  if (tbsa == null) return null;
  const missing = [patient.ageYears == null && 'Age (from the patient record)', patient.sex == null && 'Sex (from the patient record)',
    !isOneOf(a, f('inhalation'), 'none', 'suspected', 'confirmed') && 'Inhalation injury'].filter(Boolean) as string[];
  const source = 'burns/services/burnScoringService.calculateABSIScore (Tobiasen J et al. Ann Emerg Med 1982;11:260-2)';
  if (patient.ageYears == null || patient.sex == null) {
    return { id: `${ID}.absi`, name: 'Abbreviated Burn Severity Index', abbreviation: 'ABSI', total: null, max: 18, band: null, incomplete: missing, source };
  }
  const r = calculateABSIScore(patient.ageYears, patient.sex, tbsa, isOneOf(a, f('inhalation'), 'suspected', 'confirmed'), (numOf(a, f('ft_pct')) ?? 0) > 0);
  const level = r.threatLevel === 'very_low' ? 'low' : r.threatLevel === 'moderate' ? 'moderate' : r.threatLevel === 'moderately_severe' ? 'high' : 'very_high';
  return {
    id: `${ID}.absi`, name: 'Abbreviated Burn Severity Index', abbreviation: 'ABSI', total: r.totalScore, max: 18,
    band: { label: `ABSI ${r.totalScore}: survival about ${r.survivalProbability}`, level,
      interpretation: 'Informs a senior prognosis discussion; it is never on its own a reason to withhold treatment.' },
    incomplete: missing, source,
  };
};

// ── Rules ───────────────────────────────────────────────────────────────────

const dressings: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const lines: RuleLine[] = [];
  const partial = regions(ctx, 'areas_partial').length > 0;
  const face = regionDegrees(ctx).has('head_neck');
  if (regions(ctx, 'areas_superficial').length) {
    lines.push(L('Redness only (first degree): moisturiser or aloe vera, no dressing needed; heals in about a week', `Superficial burn (${BASIS})`));
  }
  if (partial) {
    lines.push(L('Partial-thickness areas: clean with water or saline, remove loose skin and large or tense blisters, non-stick dressing (paraffin gauze or silicone) with absorbent padding; change every 2–3 days, sooner if wet', `Partial-thickness burn (${BASIS})`));
  }
  if (deepAreas(ctx)) {
    lines.push(L('Deep partial and full-thickness areas: a topical antimicrobial (silver sulfadiazine cream, a silver dressing or medical honey) until excision and grafting; change daily if cream', `Deep burn (${BASIS})`));
  }
  if (face) lines.push(L('Face: clean twice daily and keep moist with paraffin or an antibiotic ointment, no dressing; eyes checked with fluorescein if the lids are burned', `Facial burn (${BASIS})`));
  if (!lines.length) lines.push(L('Record where each depth is to plan the dressings', 'Burn depth by area not recorded'));
  lines.push(L('Strong pain relief before each dressing change (an opioid for large burns, as prescribed)', `Dressing-change pain (${BASIS})`));
  return { general: [G('Wound care and dressings', ...lines)] };
};

const infection: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  if (isOneOf(a, f('wound_infection'), 'local', 'invasive')) {
    const invasive = isOneOf(a, f('wound_infection'), 'invasive');
    return { problem: {
      investigations: [L(invasive ? 'Blood cultures, wound swab and tissue biopsy for culture, FBC, CRP, lactate' : 'Wound swab and tissue culture; FBC and CRP', `Burn wound infection (${BASIS})`, invasive ? 'urgent' : 'routine')],
      treatment: [L(invasive
        ? 'IV antibiotics now by the burns unit antibiogram (cover Staphylococcus and Pseudomonas), narrowed by culture; surgical review today for excision of infected tissue; sepsis bundle if criteria are met'
        : 'Systemic antibiotics for burn wound cellulitis by the local antibiogram, narrowed by culture; mark the edge of the redness; dressing changes daily',
        `Burn wound infection: treat it; antibiotics do not prevent it (ISBI 2018; ABA 2007)`, invasive ? 'urgent' : 'routine')],
    } };
  }
  if (!a[f('wound_infection')]) return { problem: { monitoring: [L('Record whether there are signs of burn wound infection', 'Burn wound infection not assessed')] } };
  return null;
};

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { counselling: [
  P('Dressings', 'Keep the dressing clean and dry. Come back on the day we gave you for the next change, sooner if it gets wet, smells or leaks.', BASIS),
  P('Movement', 'Move the burned joints through their full range several times a day, even when it is sore, so the skin does not tighten.', BASIS),
  P('Healed skin', 'Moisturise healed skin twice a day and keep it out of the sun for at least a year; it may itch for months.', BASIS),
  P('When to come back at once', 'Come the same day for fever or shivering, spreading redness, a bad smell, a dressing soaked through, or a child who is drowsy, vomiting or not drinking.', BASIS),
] } : null);

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Burns review',
  summary: 'Burns: %TBSA and depth, special areas, inhalation, escharotomy, electrical and chemical injury, ATLS resuscitation fluids, revised Baux and ABSI, dressings by depth, infection, excision and grafting, scars — with the full treatment plan built as you go.',
  group: 'burns',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Burn injury',
  basis: [
    BASIS,
    'Tobiasen J et al. The abbreviated burn severity index. Ann Emerg Med 1982;11:260-2',
    'Osler T et al. Simplified estimates of the probability of death after burn injuries (revised Baux). J Trauma 2010',
    'Curreri PW et al. Dietary requirements of patients with major burns. J Am Diet Assoc 1974; ESPEN endorsed recommendations: nutritional therapy in major burns (2013)',
    'NICE NG89 VTE prophylaxis (2018, updated 2019); NICE CG174 IV fluids in adults',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: 'BURNS-001', patientEducationIds: ['acute-burn-injuries', 'burn-grafting-care'] },
  sections: {
    wound_review: [...BP.sections.wound_review.map(A.section), AREAS, INFECTION],
    follow_up: [...BP.sections.follow_up.map(A.section), INFECTION],
  },
  includeCore: { wound_review: ['tetanus'] },
  // The burn's own safeguarding question (NICE CG89) is asked at the first review.
  excludeCoreFields: { wound_review: ['core.child_safeguarding'] },
  carryForward: [...BP.carryForward.map(A.toNew), f('areas_full'), f('areas_partial'), f('areas_superficial'), f('scald_agent')],
  scores: [...BP.scores.map(A.score), absiScore],
  planRules: [...BP.rules.map(A.rule), dressings, infection, counselling, diabetesNsaidBlock],
  avoidNsaids: ctx => (diabetesRecorded(ctx) ? NSAID_BLOCK_TEXT : null),
  therapeuticAntibiotics: ctx => (isOneOf(ctx.answers, f('wound_infection'), 'local', 'invasive') ? 'Burn wound infection: treatment-course antibiotics' : null),
  emergencySurgery: ctx => (isOneOf(ctx.answers, f('escharotomy'), 'needed') ? 'Escharotomy needed' : null),
  followUp: {
    wound_review: [
      { when: '2–3 days', purpose: 'Dressing change; reassess the depth (it declares itself by 48–72 hours)' },
      { when: '10–14 days', purpose: 'Healing? Areas not healed by about 3 weeks need grafting' },
    ],
    follow_up: [{ when: '2 weeks', schedule: { kind: 'once', startDay: 14, from: 'operation' }, purpose: 'Healing, scars, pressure garments and movement' }],
  },
  handoffs: [
    { label: 'Burns (Lund–Browder chart, resuscitation, monitoring)', route: '/burns', phases: ['wound_review'], when: 'TBSA chart, hourly fluids and burn observations' },
    { label: 'Burns: excision and grafting (pre-operative)', moduleId: BP.id, targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Deep areas that will not heal within about 3 weeks' },
    { label: 'Keloid / hypertrophic scar review', moduleId: 'keloid_scar_review', phases: ['follow_up'], when: 'Raised, thick or keloid scarring of the healed burn' },
    { label: 'Scar Monitor (POSAS / VSS)', route: '/scar-monitor', phases: ['follow_up'], when: 'Hypertrophic scarring' },
  ],
};

/** Silver sulfadiazine for deep burns, with its checks (sulfonamide allergy, infants under 2 months, pregnancy). */
export function burnMedicines(ctx: PlanContext, i: ConditionInputs) {
  if (ctx.phase !== 'wound_review' || !deepAreas(ctx)) return null;
  const why = `Deep burn: topical antimicrobial until excision (${BASIS})`;
  const sulfa = ctx.patient.allergies.some(x => /sulf|sulpha|co-?trimoxazole|septrin/i.test(x));
  const infant = ctx.patient.ageMonths != null ? ctx.patient.ageMonths < 2 : ctx.patient.ageYears == null;
  let line: RuleLine;
  if (sulfa) line = L('Sulfonamide allergy recorded: no silver sulfadiazine; use a silver dressing or medical honey', why, 'urgent');
  else if (infant) line = L(ctx.patient.ageYears == null ? 'Record the age before silver sulfadiazine (not under 2 months); meanwhile a silver dressing or medical honey' : 'Under 2 months: no silver sulfadiazine (kernicterus risk); use a silver dressing or medical honey', why);
  else if (i.pregnant) line = L('Pregnant or possibly pregnant: avoid silver sulfadiazine near term; prefer a silver dressing or medical honey', why);
  else {
    line = RX({ name: 'Silver sulfadiazine 1% cream', drugId: 'silver_sulfadiazine', dose: 'a 3–5 mm layer', frequency: 'od', route: 'topical',
      note: 'deep areas only, not the face; check the kidneys on large burns' }, why);
  }
  return { general: [G('Wound care and dressings', line)] };
}

/** While a major burn is resuscitated, the IV plan replaces the daily drinking target. */
const hydrationOverride = (ctx: PlanContext, i: ConditionInputs): RuleLine[] | null => {
  if (!resuscitating(ctx)) return null;
  return [
    L('Fluids now follow the burn resuscitation plan (IV, titrated hourly to urine output); the daily drinking target starts once resuscitation ends, usually after 48 hours, and drinking is established',
      `Major burn in the resuscitation phase (ATLS 10th; ${BASIS})`, 'urgent'),
    ...(i.weightKg == null ? [L('Weigh the patient: the resuscitation volume is set per kg', 'No weight recorded', 'urgent')] : []),
  ];
};

/** Major burn: Curreri energy (nutrition engine) and the burns protein range; the dietitian plans the feed. */
const nutritionTargets = (ctx: PlanContext, i: ConditionInputs): ConditionNutritionTargets | null => {
  const tbsa = tbsaOf(ctx);
  if (!majorBurn(ctx) || tbsa == null || i.weightKg == null) return null;
  const n = calculateBurnNutrition(i.weightKg, tbsa);
  // CKD stage 4–5 not on dialysis: 1.0–1.3 g/kg instead of the burn range (owner-confirmed 28 Dec 2026, burnKidneyProtein.ts).
  const kidney45 = i.kidney === 'ckd_4_5';
  const pr = kidney45 ? BURN_CKD_PROTEIN_G_PER_KG : ACTIVE_NUTRITION_CONFIG.protein.burnsAndLargeWounds.value;
  const kcal = n.caloricTarget;
  if (!kcal) return null;
  const kidneyNote = kidney45 ? `. ${BURN_CKD_WARNING}` : i.kidney === 'ckd_3' ? `. ${CKD_STAGE_3_WARNING}` : '';
  return {
    kcal: [Math.round(kcal * 0.9), kcal],
    proteinG: [Math.round(i.weightKg * pr.low), Math.round(i.weightKg * pr.high)],
    why: `Major burn (${tbsa}% TBSA, ${i.weightKg} kg): Curreri energy (25 kcal/kg + 40 kcal per %TBSA, TBSA capped at 50%) and protein ${pr.low}–${pr.high} g/kg (nutrition engine; ${kidney45 ? 'ESPEN kidney disease in hospital' : 'ESPEN 2013 burns'})${kidneyNote}`,
    withheld: 'a major burn: the dietitian plans the feed (enteral within 24 hours, by tube if eating is not enough) and recalculates as the burn heals.',
  };
};

const ungoverned: ProcedureModule = defineConditionModule(base, {
  chipLabel: 'Burns',
  phases: ['wound_review', 'follow_up'],
  diagnoses: burnDiagnoses,
  medicines: burnMedicines,
  // No anti-embolism stockings over burned legs.
  stockingsUnsafe: ctx => ([...regionDegrees(ctx).keys()].some(r => LEGS.includes(r)) ? 'burns on the legs' : null),
  largeOrDeepWound: ctx => deepAreas(ctx) || (tbsaOf(ctx) ?? 0) >= 10,
  diabetes: diabetesRecorded,
  heavyExudate: ctx => majorBurn(ctx) || isOneOf(ctx.answers, 'core.wound_exudate', 'heavy'),
  hydrationOverride,
  nutritionTargets,
});

/** Exposed for tests: the reused burns field ids in this module's namespace. */
export const BURNS_REVIEW_IDS = { tbsa: f('tbsa'), ft: f('ft_pct'), deep: f('deep_pct'), mechanism: f('mechanism'), hours: f('hours_since'), inhalation: f('inhalation'), special: f('special_areas') };

/** A resuscitation fluid plan in the review's own lines (not the goal line). */
export const BURN_FLUID_LINE = /resuscitation plan|Parkland|modified Brooke|Hartmann|Ringer|IV fluids?\b|mL\/kg (per|\/) ?%/i;

/**
 * Missed-treatment check (owner-confirmed 29 Dec 2026): a major burn in the
 * resuscitation window (under 48 hours, or the age of the burn not recorded)
 * needs a fluid plan before signing. Tetanus for every burn is the
 * framework's own check (tetanus: true).
 */
const burnsChecks = ({ ctx, any }: TreatmentCheckContext): TreatmentGap[] =>
  resuscitating(ctx) && !any(BURN_FLUID_LINE)
    ? [{ id: 'burn_fluids', label: 'Major burn under 48 hours: the plan has no fluid resuscitation plan' }] : [];

/** Review governance (stage 4, owner-confirmed 29 Dec 2026; condition/governanceNine.ts) with the burns fluid check. */
export const burnsReview: ProcedureModule = withGovernance(ungoverned, { ...GOVERNANCE_NINE['burns_review'], treatmentChecks: burnsChecks });
