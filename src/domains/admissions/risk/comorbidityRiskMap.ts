/**
 * Comorbidities → risk-tool items: ONE reviewable table. Pure.
 *
 * Every comorbidity on the shared list (src/data/conditionLists.ts) has a
 * row here — a test fails when a list item has no row, so a new item cannot
 * be forgotten — and each row either
 *   - ticks a tool item (Caprini factor, paediatric VTE factor), or
 *   - sets a tool item's answer (Braden / Braden Q subscale, STRONGkids,
 *     MNA-SF, Morse, Humpty Dumpty, neonatal check), or
 *   - adds a note to a risk domain (a risk the tool does not score, e.g.
 *     sickle cell disease and VTE), or
 *   - says why it has no direct score impact.
 *
 * Everything filled from here is a SUGGESTION shown as "from comorbidities —
 * confirm"; the clinician changes what is not so. Nothing here is saved
 * until the admission is saved.
 *
 * Caprini ids are those of DVTCapriniAssessment (capriniRiskFactors); its
 * "stroke" and "chf" items are "within 1 month" in Caprini, so a previous
 * stroke is a note, not a tick, and heart failure is ticked with "confirm
 * within the past month".
 */
import { COMORBIDITY_OPTIONS, recogniseCondition } from '../../../data/conditionLists';
import type { ItemToolId, RiskDomain, ToolAnswers } from './tools';
import { ITEM_TOOLS } from './tools';

/** The tools whose answers a comorbidity can set: the item tools plus the adult Braden component. */
export type SetTarget = Exclude<ItemToolId, 'paedVte'> | 'braden';

export interface ComorbidityEffect {
  /** DVTCapriniAssessment factor ids to tick. */
  caprini?: string[];
  /** PAED_VTE item ids to answer Yes. */
  paedVte?: string[];
  /** Item answers per tool. */
  set?: Partial<Record<SetTarget, ToolAnswers>>;
  /** Risks the tools do not score, shown with the domain. */
  notes?: Partial<Record<RiskDomain, string>>;
  /** Why the condition changes no risk score (for the reviewer). */
  noScoreImpact?: string;
}

/** Adult Braden component subscales (PressureSoreAssessment.bradenCategories) and their maxima. */
export const BRADEN_ITEM_MAX: Record<string, number> = {
  'sensory-perception': 4, moisture: 4, activity: 4, mobility: 4, nutrition: 4, 'friction-shear': 3,
};

/** DVTCapriniAssessment factor ids this table may tick (checked by a test against the component's list). */
export const CAPRINI_IDS_USED = ['malignancy', 'dvt-history', 'thrombophilia', 'chf', 'abnormal-pft', 'lung-disease', 'ibd', 'bmi-25', 'pregnancy', 'oral-contraceptives', 'varicose-veins', 'swollen-legs', 'bed-rest'] as const;

/** A COMORBIDITY_OPTIONS id. */
type ComorbidityId = string;

const HIGH_RISK_DISEASE = { strongKids: { highRiskDisease: 2 } };

export const COMORBIDITY_RISK_MAP: Record<ComorbidityId, ComorbidityEffect> = {
  // Heart and circulation
  hypertension: { noScoreImpact: 'Not an item in any of the tools. Blood-pressure medicines are reviewed in the falls plan.' },
  heart_failure: {
    caprini: ['chf'], paedVte: ['cardiac'], set: { humptyDumpty: { diagnosis: 3 } },
    notes: { pressure: 'Heart failure: oedema and poor perfusion raise pressure risk.', vte: 'Caprini scores heart failure within the past month: untick if older.' },
  },
  ihd: { notes: { vte: 'Ischaemic heart disease: Caprini scores an acute MI only — tick "Acute MI" if this admission.' } },
  arrhythmia: { notes: { falls: 'Arrhythmia can cause faints: check lying and standing pulse and blood pressure.' } },
  valvular: { paedVte: ['cardiac'], notes: { vte: 'Mechanical valve: already anticoagulated — no extra prophylaxis; bridge as advised.' } },
  stroke_tia: {
    set: { humptyDumpty: { diagnosis: 4 } },
    notes: {
      vte: 'Previous stroke: Caprini scores stroke within the past month (5 points) — tick it only if recent.',
      pressure: 'Previous stroke: check sensation and movement on the weak side.',
      falls: 'Previous stroke: check gait, balance and judgement.',
    },
  },
  pad: { notes: {
    pressure: 'Peripheral arterial disease: heels at high risk — offload and check daily.',
    vte: 'Peripheral arterial disease: no anti-embolism stockings — use intermittent pneumatic compression.',
  } },
  vte_history: { caprini: ['dvt-history'], paedVte: ['previousVte'] },
  varicose_veins: { caprini: ['varicose-veins'] },
  lymphoedema: { caprini: ['swollen-legs'], notes: { pressure: 'Lymphoedema: fragile, swollen skin — protect from pressure and moisture.' } },
  // Endocrine and metabolic
  diabetes_t1: { notes: { pressure: 'Diabetes: neuropathy and poor perfusion — check heels and feet daily.', falls: 'Diabetes: hypoglycaemia causes falls — check glucose if drowsy or unsteady.' } },
  diabetes_t2: { notes: { pressure: 'Diabetes: neuropathy and poor perfusion — check heels and feet daily.', falls: 'Diabetes: hypoglycaemia causes falls — check glucose if drowsy or unsteady.' } },
  thyroid: { noScoreImpact: 'Not an item in any of the tools.' },
  obesity: {
    caprini: ['bmi-25'], paedVte: ['obesity'],
    notes: { pressure: 'Obesity: moisture in skin folds and bariatric equipment needs.' },
  },
  dyslipidaemia: { noScoreImpact: 'Not an item in any of the tools.' },
  gout: { noScoreImpact: 'Not an item in any of the tools.' },
  // Respiratory
  asthma: { set: { humptyDumpty: { diagnosis: 3 } } },
  copd: { caprini: ['abnormal-pft'], set: { humptyDumpty: { diagnosis: 3 } }, notes: { nutrition: 'COPD: raised energy needs; weight loss is common.' } },
  tb_current: {
    caprini: ['lung-disease'], paedVte: ['infection'], set: { ...HIGH_RISK_DISEASE, humptyDumpty: { diagnosis: 3 } },
    notes: { nutrition: 'Active tuberculosis: high risk of undernutrition — weigh and refer to the dietitian.' },
  },
  tb_previous: { noScoreImpact: 'Treated tuberculosis changes no score unless there is lung damage (tick COPD or interstitial lung disease if so).' },
  osa: { notes: { falls: 'Obstructive sleep apnoea: opioids and sedatives deepen sedation — falls and breathing risk.' } },
  ild: { caprini: ['abnormal-pft'], set: { humptyDumpty: { diagnosis: 3 } } },
  // Kidney
  ckd: { set: HIGH_RISK_DISEASE, notes: { nutrition: 'Chronic kidney disease: protein, potassium and fluid needs — dietitian.', vte: 'Chronic kidney disease: LMWH dose by eGFR.' } },
  dialysis: { set: HIGH_RISK_DISEASE, notes: { nutrition: 'On dialysis: protein and fluid needs — renal dietitian.', vte: 'On dialysis: LMWH dose by eGFR; heparin with dialysis counts.' } },
  nephrotic: {
    paedVte: ['nephrotic'], set: HIGH_RISK_DISEASE,
    notes: { vte: 'Nephrotic syndrome is a strong VTE risk that Caprini does not score: senior review for prophylaxis.' },
  },
  // Liver
  chronic_liver: { set: HIGH_RISK_DISEASE, notes: { nutrition: 'Chronic liver disease: high risk of undernutrition; late-evening snack.', vte: 'Chronic liver disease: bleeding risk — check platelets and INR before drug prophylaxis.' } },
  hepatitis_b: { noScoreImpact: 'Changes no score unless there is chronic liver disease (tick that too).' },
  hepatitis_c: { noScoreImpact: 'Changes no score unless there is chronic liver disease (tick that too).' },
  // Blood
  scd_ss: {
    set: { bradenQ: { 'tissue-perfusion': 3 }, humptyDumpty: { diagnosis: 3 } },
    notes: {
      vte: 'Sickle cell disease raises VTE risk but is not a Caprini item: lower threshold for prophylaxis; keep warm and well hydrated.',
      pressure: 'Sickle cell disease: poor tissue perfusion and leg ulcers — check skin and heels.',
      nutrition: 'Sickle cell disease: raised energy needs.',
    },
  },
  scd_sc: {
    set: { bradenQ: { 'tissue-perfusion': 3 }, humptyDumpty: { diagnosis: 3 } },
    notes: {
      vte: 'Sickle cell disease (HbSC) raises VTE risk but is not a Caprini item: lower threshold for prophylaxis; keep warm and well hydrated.',
      pressure: 'Sickle cell disease: poor tissue perfusion — check skin and heels.',
    },
  },
  sickle_trait: { noScoreImpact: 'Sickle cell trait changes no score (avoid dehydration and hypoxia).' },
  g6pd: { noScoreImpact: 'Changes no risk score; it is in the prescribing safety check.' },
  anaemia: {
    set: { bradenQ: { 'tissue-perfusion': 3 }, humptyDumpty: { diagnosis: 3 } },
    notes: { falls: 'Anaemia: dizziness on standing.' },
  },
  bleeding_disorder: { notes: { vte: 'Bleeding disorder: drug prophylaxis is contraindicated — mechanical only, senior review.' } },
  thrombophilia: { caprini: ['thrombophilia'], paedVte: ['thrombophilia'] },
  anticoagulated: { notes: { vte: 'Already anticoagulated: no extra prophylaxis — review the dose.', falls: 'On an anticoagulant: a fall risks a head bleed — low threshold for a CT after any head injury.' } },
  // Infection and immunity
  hiv: { set: HIGH_RISK_DISEASE, notes: { nutrition: 'HIV: high risk of undernutrition — weigh and check intake.' } },
  immunosuppressed: { notes: { pressure: 'Immunosuppressed / long-term steroids: fragile skin and slow healing.' } },
  sle: { paedVte: ['inflammatory'], notes: { vte: 'SLE: if antiphospholipid antibodies are known, tick lupus anticoagulant / anticardiolipin in Caprini.' } },
  rheumatoid: { paedVte: ['inflammatory'], notes: { falls: 'Rheumatoid arthritis: joint pain and deformity affect walking.' } },
  autoimmune_other: { paedVte: ['inflammatory'] },
  // Neurological
  epilepsy: { set: { humptyDumpty: { diagnosis: 4 } }, notes: { falls: 'Epilepsy: seizure precautions; padded cot sides if seizures are frequent.' } },
  spinal_cord_injury: {
    set: { braden: { 'sensory-perception': 2, mobility: 2 }, bradenQ: { 'sensory-perception': 2, mobility: 2 }, humptyDumpty: { diagnosis: 4 } },
    notes: {
      vte: 'Spinal cord injury: Caprini scores an ACUTE injury (within 1 month, 5 points) — tick if recent.',
      pressure: 'Spinal cord injury: insensate skin — very high pressure risk over the sacrum, ischia and heels.',
    },
  },
  dementia: {
    set: { morse: { mentalStatus: 15 }, mnaSf: { neuropsych: 1 }, humptyDumpty: { cognitive: 2 } },
    notes: { falls: 'Dementia: supervise mobilising; the MNA-SF answer assumes mild dementia — change if severe.' },
  },
  parkinsons: { set: { morse: { gait: 20 } }, notes: { nutrition: "Parkinson's disease: swallowing problems and weight loss are common.", falls: "Parkinson's disease: give medicines on time — late doses cause falls." } },
  neuropathy: { set: { braden: { 'sensory-perception': 3 }, bradenQ: { 'sensory-perception': 3 } }, notes: { falls: 'Peripheral neuropathy: poor balance, especially in the dark.', pressure: 'Peripheral neuropathy: insensate feet — check heels and feet daily.' } },
  cerebral_palsy: { set: { ...HIGH_RISK_DISEASE, humptyDumpty: { diagnosis: 4 } }, notes: { pressure: 'Cerebral palsy: spasticity and contractures cause friction and shear.' } },
  visual_impairment: { notes: { falls: 'Visual impairment: orientate to the bed space; keep the floor clear and the light on.' } },
  myasthenia: { noScoreImpact: 'Changes no risk score; it is in the prescribing safety check.' },
  // Gastrointestinal
  pud: { noScoreImpact: 'Changes no risk score; it is in the prescribing safety check (NSAIDs, steroids, anticoagulants).' },
  gord: { noScoreImpact: 'Not an item in any of the tools.' },
  ibd: { caprini: ['ibd'], paedVte: ['inflammatory'], set: HIGH_RISK_DISEASE, notes: { nutrition: 'Inflammatory bowel disease: malabsorption and weight loss — dietitian.' } },
  dysphagia: { set: { strongKids: { intake: 1 }, mnaSf: { intakeDecline: 1 } }, notes: { nutrition: 'Dysphagia: swallow assessment before oral intake; texture-modified diet.' } },
  // Cancer
  cancer_remission: { caprini: ['malignancy'], notes: { vte: 'Previous cancer: the admission Caprini counts present or previous malignancy.' } },
  active_cancer: { caprini: ['malignancy'], paedVte: ['malignancy'], set: HIGH_RISK_DISEASE, notes: { nutrition: 'Active cancer: high risk of undernutrition — weigh and refer to the dietitian.' } },
  chemo_radio: { caprini: ['malignancy'], paedVte: ['malignancy'], set: HIGH_RISK_DISEASE, notes: { pressure: 'On chemotherapy or radiotherapy: fragile skin; low platelets change the VTE plan.' } },
  // Mental health and substance use
  depression: { set: { humptyDumpty: { diagnosis: 2 } }, notes: { nutrition: 'Depression: poor appetite is common (MNA-SF scores severe depression 0).', falls: 'Antidepressants and sedatives add to falls risk.' } },
  psychosis: { set: { humptyDumpty: { diagnosis: 2 } }, notes: { falls: 'Antipsychotics cause sedation and low blood pressure on standing.' } },
  substance_use: { set: { humptyDumpty: { diagnosis: 2 } }, notes: { falls: 'Substance use: intoxication and withdrawal cause falls.' } },
  alcohol: { notes: { nutrition: 'Alcohol misuse: give thiamine; watch for refeeding syndrome.', falls: 'Alcohol withdrawal causes confusion and falls.' } },
  // Bones, mobility and continence
  osteoarthritis: { notes: { falls: 'Osteoarthritis: pain and stiffness affect walking.' } },
  osteoporosis: { notes: { falls: 'Osteoporosis: a fall is more likely to cause a fracture.' } },
  immobility: {
    caprini: ['bed-rest'], paedVte: ['immobility'],
    set: { braden: { activity: 1, mobility: 2 }, bradenQ: { activity: 1, mobility: 2 }, mnaSf: { mobility: 0 } },
    notes: { vte: 'Bed-bound: tick "Confined to bed over 72 hours" in Caprini if so.' },
  },
  falls_history: { set: { morse: { history: 25 }, humptyDumpty: { environment: 4 } } },
  incontinence: { set: { braden: { moisture: 2 }, bradenQ: { moisture: 2 } }, notes: { falls: 'Incontinence: urgency causes hurried trips to the toilet — offer regular toileting.' } },
  // Skin and wound healing
  keloid: { noScoreImpact: 'Not an item in any of the tools (it matters for incisions and scar care).' },
  pressure_injury_history: { notes: { pressure: 'Previous or current pressure injury: at risk whatever the score (NICE CG179).' } },
  // Pregnancy and women's health
  pregnancy: { caprini: ['pregnancy'] },
  postpartum: { caprini: ['pregnancy'] },
  oestrogen: { caprini: ['oral-contraceptives'], paedVte: ['oestrogen'] },
  breastfeeding: { noScoreImpact: 'Not an item in any of the tools; it is in the prescribing safety check.' },
  // Lifestyle, nutrition and medicines
  smoking: { noScoreImpact: 'Not an item in any of the tools (it matters for flap and wound healing).' },
  malnutrition: {
    set: { braden: { nutrition: 2 }, bradenQ: { nutrition: 2 }, strongKids: { subjective: 1, weight: 1 } },
    notes: { nutrition: 'Malnutrition / weight loss: enter the weight loss in MUST and refer to the dietitian.', pressure: 'Malnutrition raises pressure risk.' },
  },
  sedating_medicines: { set: { humptyDumpty: { medication: 2 } }, notes: { falls: 'Sedating medicines: review the need and the dose.' } },
  // Children
  prematurity: { set: { neonatalSkin: { preterm: 1 }, ...HIGH_RISK_DISEASE }, notes: { nutrition: 'Prematurity counts as high-risk disease in STRONGkids up to 6 months corrected age.' } },
  congenital_heart: { paedVte: ['cardiac'], set: { ...HIGH_RISK_DISEASE, humptyDumpty: { diagnosis: 3 } } },
  developmental_delay: { set: HIGH_RISK_DISEASE, notes: { falls: 'Developmental delay: may not know own limits — set the cognitive item accordingly.' } },
  cleft_feeding: { set: { strongKids: { intake: 1 } }, notes: { nutrition: 'Cleft with feeding problems: specialist feeding support; weigh twice a week.' } },
};

// ── Applying it ────────────────────────────────────────────────────────────

export interface PrefillContext {
  ageYears?: number | null;
  sex?: 'male' | 'female' | string | null;
  /** BMI from the latest vitals. */
  bmi?: number | null;
}

export interface RiskPrefill {
  /** The comorbidities recognised (list id and label) and the text they came from. */
  recognised: { id: string; label: string; from: string }[];
  /** Typed comorbidities that match nothing on the list (no score effect). */
  unrecognised: string[];
  caprini: { factors: string[]; reasons: Record<string, string> };
  /** Answers and reasons per tool (paediatric VTE is here too). */
  answers: Partial<Record<ItemToolId | 'braden', ToolAnswers>>;
  reasons: Partial<Record<ItemToolId | 'braden', Record<string, string>>>;
  /** Notes per domain, without repeats. */
  notes: Record<RiskDomain, string[]>;
}

const lowerWorse = (t: ItemToolId | 'braden') => t === 'braden' || ITEM_TOOLS[t as ItemToolId]?.direction === 'lower_worse';

/**
 * The suggestions from the comorbidities (admission ticks plus the patient
 * record) and the patient's age, sex and BMI. Where two comorbidities set
 * the same item, the worse answer wins.
 */
export function prefillFromComorbidities(texts: string[], ctx: PrefillContext = {}): RiskPrefill {
  const out: RiskPrefill = {
    recognised: [], unrecognised: [],
    caprini: { factors: [], reasons: {} },
    answers: {}, reasons: {},
    notes: { vte: [], pressure: [], nutrition: [], falls: [] },
  };
  const seen = new Set<string>();
  const setAnswer = (tool: ItemToolId | 'braden', item: string, value: number, why: string) => {
    const a = (out.answers[tool] ??= {});
    const r = (out.reasons[tool] ??= {});
    const prev = a[item];
    const better = prev == null || (lowerWorse(tool) ? value < prev : value > prev);
    if (better) { a[item] = value; r[item] = why; }
    else if (prev === value && r[item] && !r[item].includes(why)) r[item] = `${r[item]}; ${why}`;
  };
  const tickCaprini = (id: string, why: string) => {
    if (!out.caprini.factors.includes(id)) { out.caprini.factors.push(id); out.caprini.reasons[id] = why; }
    else if (!out.caprini.reasons[id].includes(why)) out.caprini.reasons[id] += `; ${why}`;
  };

  for (const raw of texts) {
    const text = String(raw ?? '').trim();
    if (!text) continue;
    const opt = recogniseCondition(COMORBIDITY_OPTIONS, text);
    if (!opt) { if (!out.unrecognised.includes(text)) out.unrecognised.push(text); continue; }
    if (seen.has(opt.id)) continue;
    seen.add(opt.id);
    out.recognised.push({ id: opt.id, label: opt.label, from: text });
    const e = COMORBIDITY_RISK_MAP[opt.id as ComorbidityId];
    if (!e) continue;
    const why = `From comorbidities: ${opt.label}`;
    for (const c of e.caprini ?? []) tickCaprini(c, why);
    for (const p of e.paedVte ?? []) setAnswer('paedVte', p, ITEM_TOOLS.paedVte.items.find(i => i.id === p)!.options[1].value, why);
    for (const [tool, items] of Object.entries(e.set ?? {}) as [SetTarget, ToolAnswers][]) {
      for (const [item, v] of Object.entries(items)) setAnswer(tool, item, v, why);
    }
    for (const [d, note] of Object.entries(e.notes ?? {}) as [RiskDomain, string][]) {
      if (!out.notes[d].includes(note)) out.notes[d].push(note);
    }
  }

  // From the patient record, not the comorbidities.
  const age = ctx.ageYears;
  if (ctx.bmi != null && Number.isFinite(ctx.bmi) && ctx.bmi > 0) {
    if (ctx.bmi > 25) tickCaprini('bmi-25', `BMI ${ctx.bmi.toFixed(1)} from the latest vitals`);
    const b = ctx.bmi;
    setAnswer('mnaSf', 'bmiOrCalf', b < 19 ? 0 : b < 21 ? 1 : b < 23 ? 2 : 3, `BMI ${b.toFixed(1)} from the latest vitals`);
  }
  if (age != null && Number.isFinite(age)) {
    if (age >= 13 && age < 18) setAnswer('paedVte', 'adolescent', 1, `Age ${age}`);
    else if (age < 13) { (out.answers.paedVte ??= {}).adolescent ??= 0; (out.reasons.paedVte ??= {}).adolescent ??= `Age ${age}`; }
    const ageScore = age < 3 ? 4 : age < 7 ? 3 : age < 13 ? 2 : 1;
    setAnswer('humptyDumpty', 'age', ageScore, `Age ${age}`);
  }
  const sex = String(ctx.sex ?? '').toLowerCase();
  if (sex === 'male' || sex === 'female') setAnswer('humptyDumpty', 'gender', sex === 'male' ? 2 : 1, `Sex: ${sex}`);
  // Morse "secondary diagnosis": more than one medical diagnosis — the admission diagnosis plus any comorbidity.
  if (out.recognised.length + out.unrecognised.length > 0) {
    setAnswer('morse', 'secondaryDiagnosis', 15, 'The admission diagnosis plus at least one comorbidity');
  }
  return out;
}
