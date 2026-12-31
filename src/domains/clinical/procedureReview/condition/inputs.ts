/**
 * The shared "For the treatment plan" section of every condition review, and
 * the reader that turns its answers (with the core's weight, height, kidney,
 * heart, pregnancy and pain answers and the patient record) into the inputs
 * the shared plan rules use.
 *
 * A blank answer is never read as normal: a missing weight, creatinine or
 * allergy answer withholds the number or the prescription that needs it,
 * and the plan says what to record instead.
 */
import type { EncounterAnswers, EncounterSection } from '../../data/encounterModel';
import type { PlanContext } from '../types';
import { chosen, isOneOf, isYes, hasAny, numOf } from '../core/answers';
import { YES_NO } from '../core/answers';
import type { FeedingInput } from '../../../nutrition/engine/types';

const UMOL_PER_MGDL = 88.4;

/** The section, namespaced to the module (field ids `${moduleId}.<field>`). */
export function conditionInputSection(moduleId: string): EncounterSection {
  const f = (id: string) => `${moduleId}.${id}`;
  return {
    id: f('plan_inputs'),
    title: 'For the treatment plan',
    intent: 'What the plan needs for medicines, fluids and VTE prophylaxis. A blank answer is never taken as normal: the plan asks for it instead of guessing.',
    fields: [
      {
        id: f('care_setting'), label: 'Care setting', kind: 'select', important: true,
        options: [
          { value: 'outpatient', label: 'Outpatient / home' },
          { value: 'admitted', label: 'Admitted, or being admitted now' },
        ],
      },
      {
        id: f('reduced_mobility'), label: 'Expected to be largely in bed or a chair for 3 days or more', kind: 'select',
        options: YES_NO, showWhen: { field: f('care_setting'), equals: ['admitted'] },
      },
      {
        id: f('antibiotic_allergy'), label: 'Antibiotic allergy (ask the patient)', kind: 'select', important: true,
        options: [
          { value: 'none', label: 'No antibiotic allergy (asked)' },
          { value: 'penicillin_mild', label: 'Penicillin allergy: rash only, no anaphylaxis' },
          { value: 'betalactam_severe', label: 'Penicillin or cephalosporin allergy: anaphylaxis, angioedema, SJS/TEN or other severe reaction', flag: 'red',
            flagReason: 'Severe beta-lactam allergy: no penicillins, cephalosporins or carbapenems.' },
          { value: 'other', label: 'Another antibiotic allergy (write it in the allergy list)', flag: 'amber',
            flagReason: 'Check every suggested antibiotic against the allergy list before prescribing.' },
        ],
      },
      {
        id: f('bleeding_risk'), label: 'Bleeding risks', kind: 'multiselect', important: true,
        options: [
          { value: 'none', label: 'None of these' },
          { value: 'active_bleeding', label: 'Active bleeding', flag: 'red', flagReason: 'Active bleeding: no pharmacological VTE prophylaxis.' },
          { value: 'coagulopathy', label: 'Known clotting disorder or INR above 1.5' },
          { value: 'recent_bleed', label: 'Major bleed or bleeding stroke in the last month' },
          { value: 'severe_liver', label: 'Severe liver disease' },
          { value: 'uncontrolled_bp', label: 'Blood pressure 230/120 mmHg or higher' },
          { value: 'heparin_allergy', label: 'Heparin allergy or heparin-induced thrombocytopenia', flag: 'red',
            flagReason: 'No heparin of any kind, including enoxaparin.' },
        ],
      },
      {
        id: f('platelets'), label: 'Platelets', kind: 'number', unit: 'x10^9/L', min: 1, max: 2000,
        numericFlags: [{ op: '<', value: 50, level: 'red', reason: 'Platelets below 50: no pharmacological VTE prophylaxis (NICE NG89).' }],
      },
      {
        id: f('creatinine'), label: 'Creatinine', kind: 'number', unit: 'µmol/L', min: 10, max: 2500,
        help: 'For the creatinine clearance (Cockcroft–Gault) that sets the enoxaparin and antibiotic doses.',
      },
      { id: f('temperature'), label: 'Temperature now', kind: 'number', unit: 'C', min: 30, max: 43 },
      {
        id: f('nil_by_mouth'), label: 'Nil by mouth, or unable to eat and drink', kind: 'boolean',
        flagWhenTrue: { level: 'amber', reason: 'Unable to eat and drink: fluids by drip and a feeding plan with the dietitian.' },
      },
      { id: f('fluid_limit'), label: "Doctor's daily fluid limit, if one is set", kind: 'number', unit: 'mL/day', min: 300, max: 6000 },
      {
        id: f('feeding_route'), label: 'How the patient is fed', kind: 'select',
        help: 'For the 7-day plan: by mouth gives the meal plan; an NG or PEG tube gives the tube feeding plan.',
        options: [
          { value: 'oral', label: 'By mouth' },
          { value: 'ng_wide', label: 'NG tube, wide bore (14 Fr or larger)' },
          { value: 'ng_fine', label: 'NG tube, fine bore (12 Fr or smaller)' },
          { value: 'peg', label: 'PEG tube' },
        ],
      },
      {
        id: f('tube_feed'), label: 'What goes through the tube', kind: 'select',
        showWhen: { field: f('feeding_route'), equals: ['ng_wide', 'peg'] },
        options: [
          { value: 'blended', label: 'Blended home food' },
          { value: 'formula', label: 'Commercial feed' },
        ],
      },
      {
        id: f('feed_product'), label: 'Commercial feed: product name (a fine-bore NG takes a commercial feed only)', kind: 'text',
        showWhen: { field: f('feeding_route'), equals: ['ng_wide', 'ng_fine', 'peg'] },
      },
      {
        id: f('feed_kcal_per_ml'), label: 'Commercial feed: energy per mL, from the label', kind: 'number', unit: 'kcal/mL', min: 0.5, max: 2.5,
        showWhen: { field: f('feeding_route'), equals: ['ng_wide', 'ng_fine', 'peg'] },
      },
      {
        id: f('feed_protein_per_ml'), label: 'Commercial feed: protein per mL, from the label', kind: 'number', unit: 'g/mL', min: 0, max: 0.2,
        showWhen: { field: f('feeding_route'), equals: ['ng_wide', 'ng_fine', 'peg'] },
      },
      {
        id: f('feed_water_per_100ml'), label: 'Commercial feed: water per 100 mL, from the label (if given)', kind: 'number', unit: 'mL', min: 1, max: 100,
        showWhen: { field: f('feeding_route'), equals: ['ng_wide', 'ng_fine', 'peg'] },
      },
    ],
  };
}

export type AllergyStatus = 'none' | 'penicillin_mild' | 'betalactam_severe' | 'other' | 'not_asked';

export interface ConditionInputs {
  setting: 'outpatient' | 'admitted' | null;
  reducedMobility: boolean | null;
  ageYears: number | null;
  sex: 'male' | 'female' | null;
  weightKg: number | null;
  heightCm: number | null;
  bmi: number | null;
  creatinineUmol: number | null;
  /** Cockcroft–Gault creatinine clearance, mL/min; null when an input is missing. */
  crcl: number | null;
  /** What the clearance needs that is missing (empty when computed). */
  crclMissing: string[];
  kidney: 'normal' | 'ckd_3' | 'ckd_4_5' | 'dialysis' | null;
  heartFailure: boolean;
  liverDisease: boolean;
  pregnant: boolean;
  tempC: number | null;
  allergy: AllergyStatus;
  /** The record's allergy list mentions a penicillin or beta-lactam. */
  recordPenicillinAllergy: boolean;
  anticoagulated: boolean;
  bleeding: string[];
  bleedingAnswered: boolean;
  platelets: number | null;
  heparinBarred: boolean;
  intake: 'normal' | 'reduced' | 'nil' | null;
  /** The tube, when the review says NG or PEG; null = by mouth or not answered. */
  feeding: FeedingInput | null;
  /** Tube feeding recorded (core nutrition support) but not which tube. */
  tubeUnrecorded: boolean;
  /** Parenteral nutrition recorded (core nutrition support). */
  parenteral: boolean;
  /** A commercial feed's label values, as far as they are recorded. */
  feedProduct: { product: string; kcalPerMl: number | null; proteinGPerMl: number | null; waterMlPer100Ml: number | null };
  fluidLimitMl: number | null;
  painPresent: boolean;
}

const PENICILLIN_RE = /penicillin|amoxicillin|ampicillin|cloxacillin|flucloxacillin|augmentin|co-?amoxiclav|amoxiclav|beta.?lactam|cephalosporin|ceftriaxone|cefuroxime/;
const ANTICOAG_CORE = ['warfarin', 'rivaroxaban', 'apixaban', 'dabigatran', 'enoxaparin'];
const ANTICOAG_RE = /warfarin|rivaroxaban|apixaban|edoxaban|dabigatran|treatment.dose|therapeutic (lmwh|heparin|enoxaparin)/;

/** Cockcroft–Gault, mL/min (actual body weight; creatinine in µmol/L). */
export function cockcroftGault(ageYears: number, weightKg: number, creatinineUmol: number, sex: 'male' | 'female'): number {
  const mgdl = creatinineUmol / UMOL_PER_MGDL;
  const c = ((140 - ageYears) * weightKg) / (72 * mgdl) * (sex === 'female' ? 0.85 : 1);
  return Math.round(c);
}

export function readConditionInputs(ctx: PlanContext, moduleId: string): ConditionInputs {
  const a: EncounterAnswers = ctx.answers;
  const f = (id: string) => `${moduleId}.${id}`;
  const p = ctx.patient;
  const weightKg = numOf(a, 'core.weight_kg');
  const heightCm = numOf(a, 'core.height_cm');
  const creatinineUmol = numOf(a, f('creatinine'));
  const ageYears = p.ageYears;
  const sex = p.sex;
  const crclMissing = [
    ageYears == null ? 'age' : '',
    sex == null ? 'sex' : '',
    weightKg == null ? 'weight' : '',
    creatinineUmol == null ? 'creatinine' : '',
  ].filter(Boolean);
  const crcl = crclMissing.length ? null : cockcroftGault(ageYears!, weightKg!, creatinineUmol!, sex!);
  const renal = a['core.renal'];
  const kidney = renal === 'normal' || renal === 'ckd_3' || renal === 'ckd_4_5' || renal === 'dialysis' ? renal : null;
  const record = [...p.comorbidities, ...p.medications];
  const recordPenicillinAllergy = p.allergies.some(x => PENICILLIN_RE.test(x));
  const allergyAnswer = a[f('antibiotic_allergy')];
  const allergy: AllergyStatus = allergyAnswer === 'none' || allergyAnswer === 'penicillin_mild' || allergyAnswer === 'betalactam_severe' || allergyAnswer === 'other'
    ? allergyAnswer : 'not_asked';
  const bleeding = chosen(a, f('bleeding_risk'));
  const setting = a[f('care_setting')];
  const mobility = a[f('reduced_mobility')];
  const coreIntake = a['core.intake'];
  const intake: ConditionInputs['intake'] = isYes(a, f('nil_by_mouth')) ? 'nil'
    : coreIntake === 'normal' ? 'normal' : coreIntake === 'reduced' || coreIntake === 'poor' ? 'reduced' : null;
  const pain = a['core.pain_present'];
  const route = a[f('feeding_route')];
  const tubeFeed = a[f('tube_feed')];
  const feeding: FeedingInput | null = route === 'ng_wide' || route === 'ng_fine' || route === 'peg'
    ? {
      route: route === 'peg' ? 'peg' : 'ng',
      ...(route === 'peg' ? {} : { ngBore: route === 'ng_fine' ? 'fine' as const : 'wide' as const }),
      ...(route !== 'ng_fine' && (tubeFeed === 'blended' || tubeFeed === 'formula') ? { tubeFeed } : {}),
    }
    : null;
  const support = a['core.nutrition_support'];
  return {
    setting: setting === 'outpatient' || setting === 'admitted' ? setting : null,
    reducedMobility: mobility === 'yes' ? true : mobility === 'no' ? false : null,
    ageYears, sex, weightKg, heightCm,
    bmi: p.bmi ?? (weightKg && heightCm ? Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10 : null),
    creatinineUmol, crcl, crclMissing, kidney,
    heartFailure: hasAny(a, 'core.cardiac', 'heart_failure') || record.some(x => /heart failure|cardiac failure|\bccf\b|\bchf\b|cardiomyopathy/.test(x)),
    liverDisease: bleeding.includes('severe_liver') || record.some(x => /cirrhosis|liver failure|chronic liver|hepatic failure/.test(x))
      || isOneOf(a, 'core.alcohol', 'above', 'dependent'),
    pregnant: isOneOf(a, 'core.pregnancy', 'pregnant', 'possible'),
    tempC: numOf(a, f('temperature')),
    allergy,
    recordPenicillinAllergy,
    anticoagulated: hasAny(a, 'core.anticoagulant', ...ANTICOAG_CORE) || p.medications.some(x => ANTICOAG_RE.test(x)),
    bleeding,
    bleedingAnswered: Array.isArray(a[f('bleeding_risk')]) ? (a[f('bleeding_risk')] as unknown[]).length > 0 : !!a[f('bleeding_risk')],
    platelets: numOf(a, f('platelets')),
    heparinBarred: bleeding.includes('heparin_allergy')
      || p.allergies.some(x => /heparin|enoxaparin|dalteparin|tinzaparin|lmwh/.test(x))
      || p.comorbidities.some(x => /heparin.induced|\bhitt?\b/.test(x))
      || chosen(a, 'core.caprini').includes('heparin_thrombocytopenia'),
    intake,
    feeding,
    tubeUnrecorded: support === 'enteral' && !feeding,
    parenteral: support === 'parenteral',
    feedProduct: {
      product: typeof a[f('feed_product')] === 'string' ? String(a[f('feed_product')]).trim() : '',
      kcalPerMl: numOf(a, f('feed_kcal_per_ml')),
      proteinGPerMl: numOf(a, f('feed_protein_per_ml')),
      waterMlPer100Ml: numOf(a, f('feed_water_per_100ml')),
    },
    fluidLimitMl: numOf(a, f('fluid_limit')),
    painPresent: typeof pain === 'string' && pain !== 'none' && pain !== '',
  };
}

/**
 * The antibiotic allergy a prescriber must respect: the answer, made stricter
 * by the record (a recorded penicillin allergy with the severity not asked
 * is treated as severe). Null when nobody has asked: no antibiotic is
 * suggested until someone has.
 */
export function effectiveAllergy(i: ConditionInputs): Exclude<AllergyStatus, 'not_asked'> | null {
  if (i.allergy === 'not_asked') return i.recordPenicillinAllergy ? 'betalactam_severe' : null;
  if (i.allergy === 'none' && i.recordPenicillinAllergy) return 'betalactam_severe';
  return i.allergy;
}
