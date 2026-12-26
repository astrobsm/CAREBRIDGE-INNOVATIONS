/**
 * Sickle cell leg ulcer review: the owner's protocol v1.0 (24 Dec 2026) as a
 * procedure-review template.
 *
 * The core already asks the wound (TIMERS, measurements from the
 * WoundProgress Monitor, infection), the whole patient (kidney, heart,
 * pregnancy, weight, intake) and the dressing. This module adds only what
 * the protocol asks beyond that (its section 5 form): the red-flag screen,
 * the sickle cell history, medicines and allergies, the ulcer's own
 * starred items, the leg and ABPI for each leg, the tests, nutrition and
 * fluids, and daily life.
 *
 * Every decision is the engine's (domains/wounds/sickleUlcer/engine.ts):
 * the plan rules below only turn its rows into plan lines, and the protocol
 * report (section 13 order) is drawn from the same result.
 *
 * Left out of the core here, on purpose:
 *  - core.hb: its "below 7 g/dL, assess for transfusion now" flag contradicts
 *    the protocol (in sickle cell disease the comparison is with the
 *    patient's usual Hb, and no trial supports transfusion for ulcers). The
 *    module asks Hb itself, filled from the same record result.
 *  - core.haemoglobinopathy: its "haematology review before surgery:
 *    transfusion plan" line is for surgery; the module asks the genotype.
 *  - pressure (Braden): not part of the protocol.
 */
import type { EncounterField, EncounterSection } from '../../../data/encounterModel';
import type {
  PlanContext, PlanContribution, PlanRule, ProcedureModule, ProtocolExtra, ProtocolReport, RuleLine,
} from '../../types';
import { chosen, isOneOf, isYes, numOf, hasAny } from '../../core/answers';
import { G, L } from '../../ruleKit';
import {
  evaluateSickleUlcer, type AreaMethod, type ScuInput, type ScuMeasurement, type ScuResult, type Tri,
} from '../../../../wounds/sickleUlcer/engine';
import { egfrAnswer } from '../../../../renal/egfr';
import { scuProtocolReport } from '../../../../wounds/sickleUlcer/report';
import {
  ADULTS_ONLY_LINE, SCU_BASIS_LABELS, SCU_PROTOCOL_LABEL, SCU_RED_FLAGS, type ScuRedFlagId,
} from '../../../../wounds/sickleUlcer/protocol';

export const SICKLE_ULCER_MODULE_ID = 'sickle_cell_ulcer_review';
const ID = SICKLE_ULCER_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;
const YNU = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'unknown', label: 'Not known' },
];

// ── Section 4: red flags ─────────────────────────────────────────────────────

const RED_FLAGS: EncounterSection = {
  id: f('red_flags_section'),
  title: 'Red flags today (same-day action)',
  intent: 'Check these first, at every visit. Any one stops routine planning until the clinician has responded.',
  fields: [
    {
      id: f('red_flags'), label: 'Present today', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None of these' },
        ...SCU_RED_FLAGS.map(r => ({ value: r.id, label: r.finding, flag: 'red' as const, flagReason: `${r.finding}: ${r.action}.` })),
      ],
    },
    {
      id: f('temperature'), label: 'Temperature', kind: 'number', unit: '°C', min: 30, max: 43, important: true,
      numericFlags: [{ op: '>=', value: 38, level: 'red', reason: 'Temperature 38.0 °C or above: urgent medical assessment for sepsis. Functional asplenia raises the risk.' }],
    },
    { id: f('symptomatic_anaemia'), label: 'Symptomatic anaemia (breathless, faint, chest pain on exertion)', kind: 'boolean',
      flagWhenTrue: { level: 'red', reason: 'Symptomatic anaemia: same-day haematology advice.' } },
  ],
};

// ── Section 5: sickle cell history ───────────────────────────────────────────

const HB: EncounterField = {
  id: f('hb'), label: 'Haemoglobin today', kind: 'number', unit: 'g/dL', min: 2, max: 20, prefillFrom: 'core.hb',
  help: 'Compared with the usual (steady-state) Hb: a fall of 2 g/dL or more is a red flag.',
};

const SCD_HISTORY: EncounterSection = {
  id: f('scd_section'),
  title: 'Sickle cell history',
  fields: [
    {
      id: f('genotype'), label: 'Genotype', kind: 'select', important: true,
      options: [
        { value: 'hbss', label: 'HbSS' }, { value: 'hbsc', label: 'HbSC' },
        { value: 'hbsb0', label: 'HbS beta-zero thalassaemia' }, { value: 'hbsb_plus', label: 'HbS beta-plus thalassaemia' },
        { value: 'other', label: 'Other' }, { value: 'unknown', label: 'Not known' },
      ],
    },
    { id: f('usual_hb'), label: 'Usual (steady-state) haemoglobin', kind: 'number', unit: 'g/dL', min: 3, max: 16 },
    HB,
    {
      id: f('g6pd'), label: 'G6PD status', kind: 'select',
      options: [{ value: 'normal', label: 'Normal' }, { value: 'deficient', label: 'Deficient' }, { value: 'unknown', label: 'Not known' }],
    },
    { id: f('crises_year'), label: 'Crises in the past year', kind: 'number', min: 0, max: 100 },
    { id: f('admissions_year'), label: 'Admissions in the past year', kind: 'number', min: 0, max: 100 },
    {
      id: f('history'), label: 'History', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'chest_syndrome', label: 'Acute chest syndrome' },
        { value: 'stroke', label: 'Stroke' },
        { value: 'priapism', label: 'Priapism' },
        { value: 'pulm_htn', label: 'Pulmonary hypertension' },
        { value: 'pulm_htn_overload', label: 'Pulmonary hypertension with fluid overload' },
        { value: 'iron_overload', label: 'Iron overload' },
        { value: 'transfusion_reaction', label: 'Transfusion reactions or red-cell antibodies' },
        { value: 'liver', label: 'Liver disease' },
      ],
    },
    {
      id: f('ph_screened'), label: 'Screened for pulmonary hypertension (echocardiogram)', kind: 'select',
      options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unknown', label: 'Not known' }],
    },
    { id: f('transfusions'), label: 'Transfusions and reactions', kind: 'text', placeholder: 'e.g. 3 in 2025, no reactions' },
    { id: f('hydroxyurea'), label: 'On hydroxyurea', kind: 'select', options: YNU },
    { id: f('hu_dose'), label: 'Hydroxyurea dose', kind: 'number', unit: 'mg/day', min: 0, max: 5000, showWhen: { field: f('hydroxyurea'), equals: ['yes'] } },
    { id: f('hu_start'), label: 'Hydroxyurea start date', kind: 'date', showWhen: { field: f('hydroxyurea'), equals: ['yes'] } },
    { id: f('hu_change'), label: 'Last dose change', kind: 'date', showWhen: { field: f('hydroxyurea'), equals: ['yes'] } },
    {
      id: f('hu_ulcer_after'), label: 'The ulcer began or worsened after a start or dose increase', kind: 'select', options: YNU,
      showWhen: { field: f('hydroxyurea'), equals: ['yes'] },
    },
  ],
};

// ── Section 5: medicines and allergies ───────────────────────────────────────

const MEDICINES: EncounterSection = {
  id: f('meds_section'),
  title: 'Medicines and allergies',
  fields: [
    {
      id: f('allergies'), label: 'Allergies', kind: 'select', important: true,
      options: [{ value: 'none', label: 'None known (asked)' }, { value: 'yes', label: 'Yes, recorded in the patient record' }],
    },
    { id: f('penicillin_allergy'), label: 'Penicillin allergy', kind: 'select', options: YNU },
    { id: f('meds_reviewed'), label: 'All prescribed, over-the-counter and herbal products reviewed, including painkillers', kind: 'boolean', important: true },
    { id: f('meds_otc'), label: 'Over-the-counter and herbal products', kind: 'text', placeholder: 'e.g. diclofenac from a chemist, herbal mixture' },
    {
      id: f('nsaid_risks'), label: 'Before any NSAID', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'ace_arb', label: 'Takes an ACE inhibitor or ARB' },
        { value: 'anticoagulant', label: 'Anticoagulated' },
        { value: 'peptic_ulcer', label: 'Peptic ulcer' },
        { value: 'dehydration', label: 'Dehydrated' },
      ],
    },
    {
      id: f('breastfeeding'), label: 'Breastfeeding', kind: 'select',
      options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'not_applicable', label: 'Not applicable' }],
    },
  ],
};

// ── Section 5: the ulcer ─────────────────────────────────────────────────────

const ULCER: EncounterSection = {
  id: f('ulcer_section'),
  title: 'This ulcer (one review per ulcer)',
  intent: 'Size, tissue and exudate are in the wound assessment above (pulled from the wound monitor when it has this ulcer). One review per ulcer, so each has its own trend.',
  fields: [
    { id: f('side'), label: 'Side', kind: 'select', important: true, options: [{ value: 'left', label: 'Left leg' }, { value: 'right', label: 'Right leg' }] },
    { id: f('start_date'), label: 'Start date', kind: 'date', important: true },
    {
      id: f('cause'), label: 'Cause', kind: 'select',
      options: [
        { value: 'trauma', label: 'Trauma' }, { value: 'insect_bite', label: 'Insect bite' }, { value: 'scarification', label: 'Scarification' },
        { value: 'spontaneous', label: 'Spontaneous' }, { value: 'other', label: 'Other' }, { value: 'unknown', label: 'Not known' },
      ],
    },
    { id: f('recurrence'), label: 'First ulcer or recurrence', kind: 'select', options: [{ value: 'first', label: 'First ulcer' }, { value: 'recurrence', label: 'Recurrence' }] },
    { id: f('previous_ulcers'), label: 'Number of previous ulcers', kind: 'number', min: 0, max: 50, showWhen: { field: f('recurrence'), equals: ['recurrence'] } },
    {
      id: f('infection'), label: 'Infection signs (spreading redness or swelling, warmth, increased pain or fever)', kind: 'select', important: true,
      options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }],
    },
    {
      id: f('bone'), label: 'Bone visible or probed', kind: 'select', important: true,
      options: [
        { value: 'yes', label: 'Yes', flag: 'red', flagReason: 'Exposed bone: same-day assessment for osteomyelitis.' },
        { value: 'no', label: 'No' },
      ],
    },
    { id: f('deep'), label: 'Deep or recalcitrant ulcer', kind: 'boolean' },
    { id: f('pain_rest'), label: 'Pain at rest', kind: 'scale', min: 0, max: 10, important: true },
    { id: f('pain_dressing'), label: 'Pain at dressing change', kind: 'scale', min: 0, max: 10, important: true },
    {
      id: f('edge'), label: 'Edge', kind: 'multiselect',
      options: [
        { value: 'usual', label: 'Nothing unusual' },
        { value: 'violaceous', label: 'Violaceous and undermined', flag: 'amber', flagReason: 'Violaceous, undermined edge: consider pyoderma gangrenosum before any sharp debridement.' },
        { value: 'raised', label: 'Raised, fungating or easily bleeding', flag: 'red', flagReason: 'Raised, fungating or easily bleeding edge: urgent biopsy pathway.' },
      ],
    },
    { id: f('atypical'), label: 'Atypical, or not healing despite good care', kind: 'boolean' },
    { id: f('dry_ischaemic'), label: 'Dry, ischaemic wound', kind: 'boolean' },
    {
      id: f('compression_now'), label: 'Compression now', kind: 'select',
      options: [{ value: 'none', label: 'None' }, { value: 'worn', label: 'Worn as planned' }, { value: 'not_worn', label: 'Prescribed but not worn' }],
    },
    { id: f('previous_treatments'), label: 'Previous treatments', kind: 'text' },
  ],
};

// ── Section 5: leg and ABPI ──────────────────────────────────────────────────

const pressure = (id: string, label: string): EncounterField => ({ id: f(id), label, kind: 'number', unit: 'mmHg', min: 20, max: 300 });
const LEG: EncounterSection = {
  id: f('leg_section'),
  title: 'Leg and ABPI (each leg)',
  intent: 'ABPI = higher ankle pressure ÷ higher arm pressure. Enter the pressures and the app works it out, or enter the ABPI.',
  fields: [
    pressure('arm_left', 'Arm pressure, left'),
    pressure('arm_right', 'Arm pressure, right'),
    pressure('ankle_left_dp', 'Left ankle, dorsalis pedis'),
    pressure('ankle_left_pt', 'Left ankle, posterior tibial'),
    pressure('ankle_right_dp', 'Right ankle, dorsalis pedis'),
    pressure('ankle_right_pt', 'Right ankle, posterior tibial'),
    { id: f('abpi_left'), label: 'ABPI left (if measured elsewhere)', kind: 'number', min: 0, max: 3 },
    { id: f('abpi_right'), label: 'ABPI right (if measured elsewhere)', kind: 'number', min: 0, max: 3 },
    {
      id: f('pulses'), label: 'Foot pulses', kind: 'select',
      options: [{ value: 'present', label: 'Present both feet' }, { value: 'weak', label: 'Weak or one absent' }, { value: 'absent', label: 'Absent' }],
    },
    { id: f('cap_refill'), label: 'Capillary refill over 2 seconds', kind: 'boolean' },
    {
      id: f('oedema'), label: 'Oedema', kind: 'select',
      options: [{ value: 'none', label: 'None' }, { value: 'ankle', label: 'Ankle only' }, { value: 'generalised', label: 'Generalised' }],
    },
    { id: f('varicose'), label: 'Varicose veins', kind: 'boolean' },
    { id: f('ankle_movement'), label: 'Ankle movement', kind: 'select', options: [{ value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }, { value: 'fixed', label: 'Fixed' }] },
    {
      id: f('duplex'), label: 'Venous duplex', kind: 'select',
      options: [{ value: 'present', label: 'Reflux present' }, { value: 'absent', label: 'No reflux' }, { value: 'not_done', label: 'Not done' }],
    },
  ],
};

// ── Section 5: tests ─────────────────────────────────────────────────────────

const num = (id: string, label: string, unit: string, min: number, max: number): EncounterField => ({ id: f(id), label, kind: 'number', unit, min, max });
const TESTS: EncounterSection = {
  id: f('tests_section'),
  title: 'Tests',
  fields: [
    num('creatinine', 'Creatinine', 'µmol/L', 10, 2000),
    {
      ...num('egfr', 'eGFR', 'mL/min/1.73m²', 1, 200), important: true,
      help: 'Fills in from the creatinine (CKD-EPI 2021; under 18, bedside Schwartz with a height). Type the lab\'s eGFR to use it instead; clear it to go back to the calculated figure.',
      derive: (a, ctx) => egfrAnswer(numOf(a, f('creatinine')), 'umol/L', ctx, numOf(a, 'core.height_cm')),
      deriveRefill: true,
    },
    {
      id: f('albuminuria'), label: 'Urine albumin', kind: 'select',
      options: [{ value: 'none', label: 'None' }, { value: 'present', label: 'Present' }, { value: 'marked', label: 'Marked' }, { value: 'unknown', label: 'Not tested' }],
    },
    { id: f('low_sodium'), label: 'Low sodium', kind: 'boolean' },
    num('retics', 'Reticulocytes', '%', 0, 60),
    num('ldh', 'LDH', 'U/L', 50, 10000),
    num('bilirubin', 'Bilirubin', 'µmol/L', 1, 1000),
    num('crp', 'CRP', 'mg/L', 0, 500),
    num('ferritin', 'Ferritin', 'µg/L', 1, 20000),
    num('hbf', 'HbF', '%', 0, 100),
    num('zinc', 'Zinc', 'µmol/L', 1, 50),
    num('vit_d', 'Vitamin D', 'nmol/L', 1, 500),
  ],
};

// ── Section 5: nutrition, fluids and daily life ──────────────────────────────

const NUTRITION_FLUIDS: EncounterSection = {
  id: f('food_section'),
  title: 'Nutrition and fluids',
  intent: 'Weight, intake and weight change are asked in the nutrition section below.',
  fields: [
    { id: f('calc_weight'), label: 'Weight to use for calculations (obesity only)', kind: 'number', unit: 'kg', min: 20, max: 300,
      help: 'With obesity, the clinician or dietitian chooses the weight used for the energy and protein targets.' },
    { id: f('intake_24h'), label: 'Usual intake over 24 hours', kind: 'text' },
    { id: f('appetite'), label: 'Appetite', kind: 'select', options: [{ value: 'good', label: 'Good' }, { value: 'reduced', label: 'Reduced' }, { value: 'poor', label: 'Poor' }] },
    { id: f('food_budget'), label: 'Food budget', kind: 'text', placeholder: 'e.g. ₦3,000 a day' },
    { id: f('cooking'), label: 'Has cooking facilities', kind: 'boolean' },
    { id: f('restrictions'), label: 'Religious or cultural restrictions, dislikes', kind: 'text' },
    { id: f('swallowing'), label: 'Swallowing problems', kind: 'boolean' },
    { id: f('usual_fluid'), label: 'Usual daily fluid', kind: 'number', unit: 'L', min: 0, max: 10 },
    { id: f('fluid_restriction'), label: 'Existing fluid restriction', kind: 'boolean' },
    { id: f('protein_met'), label: 'Protein target met since the last visit', kind: 'select', options: YNU },
    { id: f('fluid_met'), label: 'Fluid target met since the last visit', kind: 'select', options: YNU },
  ],
};

const DAILY_LIFE: EncounterSection = {
  id: f('life_section'),
  title: 'Daily life',
  fields: [
    { id: f('work'), label: 'Work', kind: 'text' },
    { id: f('standing_hours'), label: 'Hours standing a day', kind: 'number', min: 0, max: 24 },
    { id: f('footwear'), label: 'Footwear', kind: 'select', options: [{ value: 'closed', label: 'Closed, well-fitting' }, { value: 'open', label: 'Open or slippers' }, { value: 'none', label: 'Barefoot' }] },
    { id: f('school_income_lost'), label: 'School or income lost because of the ulcer', kind: 'boolean' },
    { id: f('distance'), label: 'Distance to clinic', kind: 'text' },
    {
      id: f('dresser'), label: 'Who changes the dressing', kind: 'select',
      options: [{ value: 'clinic', label: 'Clinic nurse' }, { value: 'self', label: 'Patient' }, { value: 'family', label: 'Family' }, { value: 'chemist', label: 'Chemist / local clinic' }],
    },
    {
      id: f('barriers'), label: 'Barriers to the plan', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None' },
        { value: 'pain', label: 'Pain' }, { value: 'cost', label: 'Cost' }, { value: 'distance', label: 'Distance' },
        { value: 'standing', label: 'Standing work' }, { value: 'intake', label: 'Poor intake' }, { value: 'other', label: 'Other' },
      ],
    },
    {
      id: f('healed'), label: 'Ulcer healed', kind: 'boolean',
      help: 'When ticked, the plan adds the after-healing prevention plan (section 11).',
    },
  ],
};

const SECTIONS = [RED_FLAGS, SCD_HISTORY, MEDICINES, ULCER, LEG, TESTS, NUTRITION_FLUIDS, DAILY_LIFE];

// ── Answers → engine input ───────────────────────────────────────────────────

const tri = (v: unknown): Tri => (v === 'yes' ? 'yes' : v === 'no' ? 'no' : 'unknown');
const PENICILLIN = /penicillin|amoxicillin|ampicillin|ampiclox|flucloxacillin|cloxacillin|augmentin|co-amoxiclav/i;
const ACE_ARB = /pril\b|sartan\b/i;
const ANTICOAG = /warfarin|rivaroxaban|apixaban|dabigatran|edoxaban|heparin|enoxaparin/i;

/** The engine's input from the review's answers (this module's and the core's), the patient and the wound series. */
export function scuInputFrom(ctx: Pick<PlanContext, 'answers' | 'patient' | 'prior'>, extra: ProtocolExtra, now: string): ScuInput {
  const a = ctx.answers;
  const p = ctx.patient;
  const renal = a['core.renal'];
  const cardiac = chosen(a, 'core.cardiac');
  const preg = a['core.pregnancy'];
  const history = chosen(a, f('history'));
  const nsaid = chosen(a, f('nsaid_risks'));
  const edge = chosen(a, f('edge'));
  const meds = p.medications;
  const allergyText = p.allergies.join(' ');
  // A multiselect was answered when anything was ticked, "None" included (chosen() drops "none").
  const answeredList = (id: string) => { const v = a[id]; return Array.isArray(v) ? v.length > 0 : typeof v === 'string' && v !== ''; };

  // This visit's area: the monitor's traced area when the review is linked to the wound, else length x width.
  const area = numOf(a, 'core.wound_area');
  const areaMethod: AreaMethod | null = area != null ? (extra.linkedWoundId ? 'traced' : 'entered') : null;

  const series: ScuMeasurement[] = [];
  for (const s of extra.woundSeries ?? []) {
    if (s.traced && s.areaCm2 != null) series.push({ at: s.at, areaCm2: s.areaCm2, method: 'traced', lengthCm: s.lengthCm, widthCm: s.widthCm, source: s.source, painRest: s.painLevel ?? null, exudate: s.exudate ?? null });
    else if (s.lengthCm != null && s.widthCm != null) series.push({ at: s.at, areaCm2: Math.round(s.lengthCm * s.widthCm * 100) / 100, method: 'lxw', lengthCm: s.lengthCm, widthCm: s.widthCm, source: s.source, painRest: s.painLevel ?? null, exudate: s.exudate ?? null });
  }
  // Earlier reviews of this module measured by length x width (a monitor area is already in the series).
  const monitorDays = new Set(series.map(s => s.at.slice(0, 10)));
  for (const r of ctx.prior) {
    if (r.moduleId !== ID) continue;
    const l = numOf(r.answers, 'core.wound_length'), w = numOf(r.answers, 'core.wound_width');
    if (l == null || w == null || monitorDays.has(r.at.slice(0, 10))) continue;
    if (numOf(r.answers, 'core.wound_area') != null) continue;
    series.push({
      at: r.at, areaCm2: Math.round(l * w * 100) / 100, method: 'lxw', lengthCm: l, widthCm: w, source: 'Earlier sickle cell ulcer review',
      painRest: numOf(r.answers, f('pain_rest')), painDressing: numOf(r.answers, f('pain_dressing')),
      exudate: typeof r.answers['core.wound_exudate'] === 'string' ? String(r.answers['core.wound_exudate']) : null,
      infection: r.answers[f('infection')] === 'yes' ? true : r.answers[f('infection')] === 'no' ? false : null,
      compressionWorn: r.answers[f('compression_now')] === 'worn' ? true : r.answers[f('compression_now')] === 'not_worn' ? false : null,
      weightKg: numOf(r.answers, 'core.weight_kg'),
      proteinTargetMet: r.answers[f('protein_met')] === 'yes' ? true : r.answers[f('protein_met')] === 'no' ? false : null,
      fluidTargetMet: r.answers[f('fluid_met')] === 'yes' ? true : r.answers[f('fluid_met')] === 'no' ? false : null,
    });
  }

  const exudate = a['core.wound_exudate'];
  const redFlags = chosen(a, f('red_flags')).filter((x): x is ScuRedFlagId => SCU_RED_FLAGS.some(r => r.id === x));
  const barriersMap: Record<string, string> = { pain: 'pain', cost: 'cost', distance: 'distance', standing: 'standing work', intake: 'poor intake', other: 'other (see notes)' };
  const barriers = chosen(a, f('barriers')).filter(b => b !== 'none').map(b => barriersMap[b] ?? b);
  if (isOneOf(a, 'core.cost_barrier', 'no', 'with_difficulty') && !barriers.includes('cost')) barriers.push('cost');

  return {
    now,
    ageYears: p.ageYears,
    sex: p.sex,
    weightKg: numOf(a, 'core.weight_kg'),
    calcWeightKg: numOf(a, f('calc_weight')),
    heightCm: numOf(a, 'core.height_cm'),
    bmi: p.bmi,
    pregnant: p.sex === 'male' ? 'no' : preg === 'pregnant' || preg === 'possible' ? 'yes' : preg === 'not_pregnant' || preg === 'not_applicable' ? 'no' : 'unknown',
    breastfeeding: p.sex === 'male' ? 'no' : a[f('breastfeeding')] === 'yes' ? 'yes' : a[f('breastfeeding')] === 'no' || a[f('breastfeeding')] === 'not_applicable' ? 'no' : 'unknown',
    allergiesAsked: a[f('allergies')] === 'none' || a[f('allergies')] === 'yes' || p.allergies.length > 0,
    allergies: p.allergies,
    penicillinAllergy: a[f('penicillin_allergy')] === 'yes' || PENICILLIN.test(allergyText) ? 'yes'
      : a[f('penicillin_allergy')] === 'no' || (a[f('allergies')] === 'none' && !p.allergies.length) ? 'no' : 'unknown',
    medicinesReviewed: isYes(a, f('meds_reviewed')),
    medicines: meds,
    genotype: typeof a[f('genotype')] === 'string' ? String(a[f('genotype')]) : null,
    g6pd: a[f('g6pd')] === 'normal' ? 'normal' : a[f('g6pd')] === 'deficient' ? 'deficient' : 'unknown',
    usualHb: numOf(a, f('usual_hb')),
    hb: numOf(a, f('hb')),
    symptomaticAnaemia: isYes(a, f('symptomatic_anaemia')),
    kidney: {
      disease: renal === 'ckd_3' || renal === 'ckd_4_5' || renal === 'dialysis' ? 'yes' : renal === 'normal' ? 'no' : 'unknown',
      advanced: renal === 'ckd_4_5' || renal === 'dialysis',
      dialysis: renal === 'dialysis',
      egfr: numOf(a, f('egfr')),
      albuminuria: a[f('albuminuria')] === 'none' ? 'none' : a[f('albuminuria')] === 'present' ? 'present' : a[f('albuminuria')] === 'marked' ? 'marked' : 'unknown',
    },
    heartFailure: cardiac.includes('heart_failure') ? 'yes' : answeredList('core.cardiac') ? 'no' : 'unknown',
    pulmonaryHypertensionOverload: history.includes('pulm_htn_overload'),
    lowSodium: isYes(a, f('low_sodium')),
    generalisedOedema: isOneOf(a, f('oedema'), 'generalised'),
    fluidRestriction: isYes(a, f('fluid_restriction')),
    diabetes: isOneOf(a, 'core.diabetes', 'diet', 'oral', 'insulin'),
    liverDisease: history.includes('liver'),
    ironOverload: history.includes('iron_overload') ? 'yes' : answeredList(f('history')) ? 'no' : 'unknown',
    swallowingProblem: isYes(a, f('swallowing')),
    veryLittleIntakeOver5Days: isYes(a, 'core.acute_disease'),
    rapidWeightLoss: isOneOf(a, 'core.weight_loss', '2'),
    hydroxyurea: { on: tri(a[f('hydroxyurea')]), ulcerAfterStartOrIncrease: tri(a[f('hu_ulcer_after')]) },
    nsaidRisks: {
      aceOrArb: nsaid.includes('ace_arb') || meds.some(m => ACE_ARB.test(m)),
      anticoagulant: nsaid.includes('anticoagulant') || meds.some(m => ANTICOAG.test(m)) || hasAny(a, 'core.anticoagulant', 'warfarin', 'rivaroxaban', 'apixaban', 'dabigatran', 'enoxaparin'),
      pepticUlcer: nsaid.includes('peptic_ulcer'),
      dehydration: nsaid.includes('dehydration'),
    },
    redFlags,
    temperatureC: numOf(a, f('temperature')),
    armPressures: [numOf(a, f('arm_left')), numOf(a, f('arm_right'))],
    abpi: {
      left: { value: numOf(a, f('abpi_left')), anklePressures: [numOf(a, f('ankle_left_dp')), numOf(a, f('ankle_left_pt'))] },
      right: { value: numOf(a, f('abpi_right')), anklePressures: [numOf(a, f('ankle_right_dp')), numOf(a, f('ankle_right_pt'))] },
    },
    venousReflux: a[f('duplex')] === 'present' ? 'present' : a[f('duplex')] === 'absent' ? 'absent' : 'not_done',
    ulcer: {
      site: typeof a['core.wound_site'] === 'string' && a['core.wound_site'].trim() ? a['core.wound_site'].trim() : null,
      side: a[f('side')] === 'left' ? 'left' : a[f('side')] === 'right' ? 'right' : null,
      startDate: typeof a[f('start_date')] === 'string' && a[f('start_date')] ? String(a[f('start_date')]) : null,
      lengthCm: numOf(a, 'core.wound_length'),
      widthCm: numOf(a, 'core.wound_width'),
      areaCm2: area,
      areaMethod,
      depthCm: numOf(a, 'core.wound_depth'),
      boneExposedOrProbed: a[f('bone')] === 'yes' || hasAny(a, 'core.wound_exposed', 'bone') ? 'yes' : a[f('bone')] === 'no' ? 'no' : 'unknown',
      infectionSigns: tri(a[f('infection')]),
      painRest: numOf(a, f('pain_rest')),
      painDressing: numOf(a, f('pain_dressing')),
      exudate: exudate === 'none' || exudate === 'light' || exudate === 'moderate' || exudate === 'heavy' ? exudate : null,
      violaceousUnderminedEdge: edge.includes('violaceous'),
      raisedFungatingEdge: edge.includes('raised') || isOneOf(a, 'core.wound_edge', 'raised_irregular'),
      deep: isYes(a, f('deep')) || (numOf(a, 'core.wound_depth') ?? 0) >= 1,
      atypicalOrNotHealing: isYes(a, f('atypical')),
      dryIschaemic: isYes(a, f('dry_ischaemic')),
    },
    series,
    barriers,
    currentFluidLitres: numOf(a, f('usual_fluid')),
    proteinTargetMet: a[f('protein_met')] === 'yes' ? true : a[f('protein_met')] === 'no' ? false : null,
    fluidTargetMet: a[f('fluid_met')] === 'yes' ? true : a[f('fluid_met')] === 'no' ? false : null,
    compressionWorn: a[f('compression_now')] === 'worn' ? true : a[f('compression_now')] === 'not_worn' ? false : null,
  };
}

/** The engine's result for a review (memoised per answers object: the plan rules and the report share it). */
const cache = new WeakMap<object, Map<string, ScuResult>>();
export function scuResultFor(ctx: Pick<PlanContext, 'answers' | 'patient' | 'prior'>, extra: ProtocolExtra = {}, now = new Date().toISOString()): ScuResult {
  const key = `${now.slice(0, 10)}|${extra.linkedWoundId ?? ''}|${extra.woundSeries?.length ?? 0}|${ctx.prior.length}|${ctx.patient.ageYears}|${ctx.patient.sex}|${ctx.patient.bmi}`;
  const byKey = cache.get(ctx.answers) ?? new Map<string, ScuResult>();
  cache.set(ctx.answers, byKey);
  const hit = byKey.get(key);
  if (hit) return hit;
  const r = evaluateSickleUlcer(scuInputFrom(ctx, extra, now));
  byKey.set(key, r);
  return r;
}

// ── Plan rules: the engine's rows as plan lines ──────────────────────────────

const why = (basis: keyof typeof SCU_BASIS_LABELS) => `[${basis}] ${SCU_BASIS_LABELS[basis]}: ${SCU_PROTOCOL_LABEL}`;

const goals: PlanRule = () => ({
  problem: {
    goals: [
      L('A healed ulcer; until then, a smaller ulcer at each measured visit, with pain controlled', why('Judgement')),
      L('Prevention from the day the ulcer closes (about half of patients relapse)', why('SCD')),
    ],
  },
});

const fromEngine: PlanRule = ctx => {
  const r = scuResultFor(ctx, ctx.protocolExtra);
  const out: PlanContribution = { problem: { investigations: [], treatment: [], monitoring: [], referrals: [] }, problems: [], general: [] };
  const redFlagLines: RuleLine[] = [];
  const scd: RuleLine[] = [];
  for (const row of r.plan) {
    const line = L(`${row.action} (${row.who}; ${row.when})`, why(row.basis), row.urgent ? 'urgent' : undefined);
    if (row.problem.startsWith('Red flag') || row.problem === 'Routine planning') redFlagLines.push(line);
    else if (row.problem === 'Sickle cell treatment') scd.push(line);
    else if (row.problem === 'Escalation') out.problem!.referrals!.push(line);
    else if (row.problem === 'Bone' || row.problem === 'Atypical ulcer') out.problem!.investigations!.push(line);
    else if (row.problem === 'Monitoring') out.problem!.monitoring!.push(line);
    else out.problem!.treatment!.push(line);
  }
  if (r.tests.today.length) out.problem!.investigations!.push(L(`Today: ${r.tests.today.join('; ')}`, why('General'), 'urgent'));
  out.problem!.investigations!.push(L(`Within 2 weeks: ${r.tests.twoWeeks.join('; ')}`, why('General')));
  out.problem!.monitoring!.push(L('Measure length × width (or trace on the wound monitor) and photograph from the same distance with a ruler: weekly at first, then every 2 weeks once improving', why('Judgement')));
  if (redFlagLines.length) out.problems!.push({ problem: 'Red flag: same-day action', lines: { treatment: redFlagLines } });
  if (scd.length) out.problems!.push({ problem: 'Sickle cell disease (with haematology)', lines: { treatment: scd } });
  // Meals and fluids under Nutrition (never under Analgesia / VTE, which become orders).
  const nutrition: RuleLine[] = [];
  const m = r.meals;
  if (m.kcal) nutrition.push(L(`Energy ${m.kcal[0]}–${m.kcal[1]} kcal a day${m.proteinG ? `; protein ${m.proteinG[0]}–${m.proteinG[1]} g a day over 3 meals and 1 or 2 snacks` : ''} (sickle cell ulcer targets)`, why('General')));
  for (const w of m.warnings) nutrition.push(L(w, why('General'), /refeeding|kidney|nephrology/i.test(w) ? 'urgent' : undefined));
  const fl = r.fluids;
  if (fl.gate === 'target' && fl.litres && fl.cups) nutrition.push(L(`Fluids ${fl.litres[0]}–${fl.litres[1]} L a day (${fl.cups[0]}–${fl.cups[1]} cups of 250 mL), from waking to evening; start at the lower end`, why('General')));
  else for (const reason of fl.reasons.filter(x => !/^Ankle swelling/.test(x))) nutrition.push(L(`Fluids: ${reason}`, why('General')));
  if (nutrition.length) out.general!.push(G('Nutrition', ...nutrition));
  if (!r.numbersAllowed && r.numbersWithheldReason) out.cautions = [r.numbersWithheldReason];
  if (isYes(ctx.answers, f('healed'))) out.dischargeCriteria = r.afterHealing.slice(1);
  return out;
};

export const sickleCellUlcerReview: ProcedureModule = {
  id: ID,
  name: 'Sickle cell leg ulcer review',
  summary: 'The practice\'s sickle cell leg ulcer protocol: red flags first, ABPI-guided compression, the trend from the wound monitor, and meal and fluid targets.',
  group: 'wound',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Sickle cell leg ulcer',
  basis: [
    `${SCU_PROTOCOL_LABEL} (the practice's own protocol)`,
    'NICE NG152 Leg ulcer infection: antimicrobial prescribing (2020)',
    'Compression and ABPI thresholds: venous leg ulcer guidance [General]',
    'Energy and protein targets: pressure injury guidance [General]',
  ],
  catalog: {
    educationId: null,
    educationNote: 'No procedure in the education database; the patient handout is drafted from the protocol (section 12).',
    patientEducationIds: ['chronic-wound'],
  },
  sections: { wound_review: SECTIONS, follow_up: SECTIONS },
  includeCore: { follow_up: ['wound_assessment', 'wound_infection', 'patient_factors', 'healing_barriers', 'social', 'wound_dressing'] },
  excludeCore: { wound_review: ['pressure'] },
  excludeCoreFields: { wound_review: ['core.hb', 'core.haemoglobinopathy'], follow_up: ['core.hb', 'core.haemoglobinopathy'] },
  carryForward: [
    'core.wound_chronicity', 'core.wound_type_chronic', 'core.wound_aetiology', 'core.wound_site',
    f('genotype'), f('usual_hb'), f('g6pd'), f('history'), f('ph_screened'), f('hydroxyurea'), f('hu_dose'), f('hu_start'), f('hu_change'),
    f('allergies'), f('penicillin_allergy'), f('side'), f('start_date'), f('cause'), f('recurrence'), f('previous_ulcers'),
    f('arm_left'), f('arm_right'), f('ankle_left_dp'), f('ankle_left_pt'), f('ankle_right_dp'), f('ankle_right_pt'),
    f('abpi_left'), f('abpi_right'), f('duplex'), f('calc_weight'),
  ],
  ownNutritionTargets: true,
  avoidNsaids: ctx => {
    const r = scuResultFor(ctx, ctx.protocolExtra);
    const row = r.plan.find(p => p.problem === 'Pain' && /^Avoid or question NSAIDs:/.test(p.action));
    return row ? `${row.action} (${SCU_PROTOCOL_LABEL})` : null;
  },
  therapeuticAntibiotics: ctx => (isOneOf(ctx.answers, f('infection'), 'yes') ? 'Infected sickle cell leg ulcer: antibiotic course per NICE NG152' : null),
  planRules: [goals, fromEngine],
  protocolReport: (ctx, extra): ProtocolReport => {
    const r = scuResultFor(ctx, extra);
    return scuProtocolReport(r, {
      redFlagsAsked: chosen(ctx.answers, f('red_flags')).length > 0 || numOf(ctx.answers, f('temperature')) != null,
      healed: isYes(ctx.answers, f('healed')),
    });
  },
  followUp: {
    wound_review: [
      { when: '1 week', purpose: 'Weekly at first: length × width (or traced area), photograph from the same distance with a ruler, weight, intake [Judgement]' },
      { when: '4 weeks', purpose: 'Full review against the plan, with nutrition and fluid targets; amber if under about 40% smaller [General]' },
      { when: '12 weeks', purpose: 'Complete reassessment and a team decision if not healed' },
    ],
    follow_up: [
      { when: '1 week (every 2 weeks once improving)', schedule: { kind: 'next', startDay: 7, everyDays: 7, from: 'operation' }, purpose: 'Measured review until healed [Judgement]' },
      { when: '4 weeks', schedule: { kind: 'once', startDay: 28, from: 'operation' }, purpose: 'Full review against the plan, with nutrition and fluid targets' },
    ],
  },
  handoffs: [
    { label: 'Measure on the WoundProgress Monitor', route: '/wound-monitor', when: 'Traced area, tissue and a photograph: pulled into this review' },
    { label: 'Vascular assessment (ABPI, toe pressures)', route: '/vascular', when: 'ABPI below 0.8 or above 1.3, absent pulses, rest pain' },
    { label: 'Sickle cell calculator (crisis)', route: '/calculators', when: 'A crisis alongside the ulcer' },
  ],
};

/** For tests and the calculator summary: the adults-only rule, as the module words it. */
export const SCU_ADULTS_ONLY = ADULTS_ONLY_LINE;
