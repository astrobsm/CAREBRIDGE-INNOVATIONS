/**
 * What the nutrition planner can fill in from the patient's own record when
 * it is opened for one patient (?patientId=): demographics, the latest weight
 * and height (nutrition measurements and vital signs, through the stage 2
 * assessment input builder), the conditions that change the plan (diabetes,
 * CKD, dialysis, burns, wounds, sepsis, pregnancy) from the problem list and
 * chronic conditions, food allergies, and the latest saved assessment.
 *
 * Pure: the page reads the tables and passes them in. Nothing is calculated
 * here except the BMI (the engine's own estimate from the weight and height
 * shown); every value is copied, matched by words, and its source listed, so the
 * clinician can see and correct each one before planning.
 */

import type { ClinicalContext, NutritionPatient } from '../engine/types';
import type { NutritionMeasurement } from '../types';
import type { AllergyTag, PlanRestrictions } from '../planner/types';
import { buildAssessmentInput } from '../services/assessmentService';
import { bmiEstimate } from '../engine/anthropometry';
import type { VitalsLike } from '../services/measurementService';
import { patientFullName } from '../../../utils/patientName';
import { restoreFeeding } from '../planner/feeding';
import { labReadings, supplementPlan, type SupplementConditions, type SupplementPlan } from '../supplements/plan';
import type { RecordLabs } from '../../patient-record/labs';
import { CKD_STAGE_4_FROM_EGFR_BELOW } from '../engine/burnKidneyProtein';

export interface PrefillPatient {
  id: string;
  firstName?: string;
  lastName?: string;
  hospitalNumber?: string;
  dateOfBirth?: Date | string | null;
  gender?: string | null;
  phone?: string;
  allergies?: string[];
  chronicConditions?: string[];
}

export interface PrefillSource {
  patient: PrefillPatient;
  vitals?: VitalsLike[];
  measurements?: NutritionMeasurement[];
  /** Tracked problems (clerking). Only active / improving / worsening ones count. */
  problems?: { label: string; status: string }[];
  /** Burn assessments; the latest gives TBSA and the post-burn day. */
  burns?: { tbsaPercentage?: number | null; timeOfInjury?: Date | string | null; createdAt?: Date | string | null }[];
  /** Monitored wounds; any active one marks a wound. */
  wounds?: { status?: string; label?: string; etiology?: string }[];
  /** Saved nutrition assessments (newest is used). */
  /** The record's results (patient-record resolver): blood results set the salt and potassium limits. */
  labs?: RecordLabs;
  assessments?: { id: string; assessedAt?: string | Date; mustScore?: unknown; bmi?: number; engine?: { input?: { context?: ClinicalContext }; result?: unknown } }[];
  now?: Date;
}

export interface PrefillNote { field: string; value: string; source: string }

export interface PlannerPrefill {
  display: { name: string; hospitalNumber: string; ageYears: number | null; sex: 'male' | 'female' | null; phone: string };
  patient: NutritionPatient;
  context: ClinicalContext;
  restrictions: PlanRestrictions;
  /** Conditions found, in words, with where each came from. */
  diagnoses: PrefillNote[];
  allergies: { matched: { text: string; tag: AllergyTag }[]; notFood: string[]; unmatched: string[] };
  /** Every value filled in, and from where. */
  sources: PrefillNote[];
  latestAssessment: { id: string; at: string | null; mustScore: number | null; bmi: number | null } | null;
  /** Conditions the supplements and the salt limit follow. */
  conditions: SupplementConditions;
  /** From the diagnoses and blood results: the salt limit, a potassium limit, iron-rich foods, eGFR. */
  safety: Pick<SupplementPlan, 'salt' | 'potassiumLimitMg' | 'preferFoods' | 'egfr' | 'ckdPrompt'>;
}

const ACTIVE_PROBLEM = new Set(['active', 'improving', 'worsening']);

const CONDITION_RULES: { key: keyof Flags; re: RegExp; label: string }[] = [
  { key: 'dialysis', re: /dialysis|haemodialysis|hemodialysis|\bHD\b|CAPD/i, label: 'On dialysis' },
  { key: 'ckd', re: /\bCKD\b|chronic kidney|chronic renal|renal (failure|insufficiency|impairment)|nephropathy/i, label: 'Chronic kidney disease' },
  { key: 'diabetes', re: /diabet|\bT[12]DM\b|\bDM\b|hyperglyc/i, label: 'Diabetes' },
  { key: 'burns', re: /burn/i, label: 'Burns' },
  { key: 'pressureInjury', re: /pressure (sore|injury|ulcer)|bed ?sores?|decubitus/i, label: 'Pressure sore' },
  { key: 'diabeticFoot', re: /diabetic foot|\bDFU\b/i, label: 'Diabetic foot ulcer' },
  { key: 'hypertension', re: /hypertens|\bHTN\b|high blood pressure/i, label: 'High blood pressure' },
  { key: 'cirrhosis', re: /cirrho|ascites|chronic liver|liver disease|\bCLD\b|hepatic (failure|encephalopathy)/i, label: 'Liver cirrhosis / ascites' },
  { key: 'oedema', re: /(?<!lymph|lympho)o?edema|anasarca/i, label: 'Oedema' },
  { key: 'wound', re: /ulcer|wound|pressure (sore|injury)|bed ?sores?|\bDFU\b|diabetic foot|fasciitis|gangrene|abscess|graft|flap|dehiscence|laceration|degloving|fistula/i, label: 'Wound' },
  { key: 'sepsis', re: /sepsis|septic/i, label: 'Sepsis' },
  { key: 'pregnant', re: /pregnan|gravid/i, label: 'Pregnancy' },
  { key: 'lactating', re: /lactat|breast ?feeding/i, label: 'Breastfeeding' },
  { key: 'heartFailure', re: /heart failure|\bCCF\b|\bCHF\b|cardiac failure/i, label: 'Heart failure' },
  // The disease, not the trait (HbAS).
  { key: 'sickleCell', re: /sickle(?! ?cell trait)|\bSCD\b|\bSCA\b|\bHb ?S[SC]\b|\bHb ?S ?beta/i, label: 'Sickle cell disease' },
  { key: 'malignancy', re: /cancer|carcinoma|malignan|lymphoma|leuk(a)?emia|sarcoma|myeloma|melanoma|metasta|marjolin|\bCA (breast|prostate|cervix|colon|rectum|oesophagus|stomach|pancreas)/i, label: 'Cancer' },
];

interface Flags { dialysis: boolean; ckd: boolean; diabetes: boolean; burns: boolean; wound: boolean; sepsis: boolean; pregnant: boolean; lactating: boolean; heartFailure: boolean;
  pressureInjury: boolean; diabeticFoot: boolean; hypertension: boolean; cirrhosis: boolean; oedema: boolean;
  sickleCell: boolean; malignancy: boolean }

/** Food allergy words → the optimiser's allergy tags. Order matters: shellfish before fish. */
const ALLERGY_RULES: { tag: AllergyTag; re: RegExp }[] = [
  { tag: 'shellfish', re: /shellfish|crayfish|prawn|shrimp|crab|lobster|periwinkle|oyster|snail/i },
  { tag: 'fish', re: /\bfish|seafood|stockfish|catfish|mackerel|sardine|tilapia/i },
  { tag: 'egg', re: /\beggs?\b/i },
  { tag: 'milk', re: /milk|dairy|lactose|casein|whey|cheese|yogh?urt/i },
  { tag: 'groundnut', re: /groundnut|peanut|arachis/i },
  { tag: 'tree_nut', re: /tree ?nut|cashew|almond|walnut|hazelnut|coconut|pistachio|\bnuts?\b/i },
  { tag: 'gluten', re: /gluten|wheat|coeliac|celiac/i },
];
/** Allergy entries that are clearly not foods (drugs, materials). */
const NOT_FOOD = /penicillin|amoxi|ampi|cillin|sulpha|sulfa|cephal|ceftri|cipro|metronid|aspirin|nsaid|ibuprofen|diclofenac|paracetamol|codeine|morphine|tramadol|latex|plaster|iodine|contrast|chlorhex|lidocaine|lignocaine|drug|medic|antibiotic|\bnkda\b|^none|^nil|no known/i;

const toIso = (d: Date | string | null | undefined): string | null => {
  if (!d) return null;
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? null : x.toISOString();
};

export function mapAllergies(list: string[] | undefined): PlannerPrefill['allergies'] {
  const matched: { text: string; tag: AllergyTag }[] = [];
  const notFood: string[] = [];
  const unmatched: string[] = [];
  for (const raw of list ?? []) {
    const text = String(raw ?? '').trim();
    if (!text) continue;
    const rule = ALLERGY_RULES.find(r => r.re.test(text));
    if (rule) { matched.push({ text, tag: rule.tag }); continue; }
    // Anything not recognisably a drug or material is shown to the clinician to add as an "avoid".
    if (NOT_FOOD.test(text)) notFood.push(text); else unmatched.push(text);
  }
  return { matched, notFood, unmatched };
}

export function buildPlannerPrefill(src: PrefillSource): PlannerPrefill {
  const now = src.now ?? new Date();
  const p = src.patient;
  const { input, sources: inputSources } = buildAssessmentInput(
    { patient: { id: p.id, dateOfBirth: p.dateOfBirth, gender: p.gender }, vitals: src.vitals ?? [], measurements: src.measurements ?? [], labs: [] },
    {}, now,
  );
  const sources: PrefillNote[] = [];
  const src0 = (field: string) => inputSources.find(s => s.field === field);
  const ageYears = input.patient.ageYears ?? null;
  const sex = input.patient.sex ?? null;
  if (ageYears !== null) sources.push({ field: 'Age', value: `${ageYears} years`, source: 'patient record (date of birth)' });
  if (sex) sources.push({ field: 'Sex', value: sex, source: 'patient record' });
  for (const [field, label, unit] of [['weightKg', 'Weight', 'kg'], ['heightCm', 'Height', 'cm']] as const) {
    const s = src0(field);
    if (s && typeof s.value === 'number') {
      const when = s.recordedAt ? ` on ${s.recordedAt.slice(0, 10)}` : '';
      sources.push({ field: label, value: `${s.value} ${unit}`, source: `${s.source === 'vital_signs' ? 'vital signs' : 'nutrition measurement'}${when}` });
    }
  }
  // BMI from the two values above, by the engine's own estimate (shown, not stored).
  const bmi = bmiEstimate(input.patient.weightKg, input.patient.heightCm);
  if (typeof bmi.value === 'number') sources.push({ field: 'BMI', value: `${Math.round(bmi.value * 10) / 10} kg/m²`, source: 'calculated from the weight and height above' });

  // Conditions: chronic conditions, active problems, burn assessments, active wounds.
  const flags: Flags = { dialysis: false, ckd: false, diabetes: false, burns: false, wound: false, sepsis: false, pregnant: false, lactating: false, heartFailure: false,
    pressureInjury: false, diabeticFoot: false, hypertension: false, cirrhosis: false, oedema: false,
    sickleCell: false, malignancy: false };
  const diagnoses: PrefillNote[] = [];
  const scan = (text: string, source: string) => {
    for (const r of CONDITION_RULES) {
      const m = r.re.exec(text);
      if (!m) continue;
      // "Non-diabetic", "no diabetes", "not pregnant" are not the condition.
      if (/\b(non-?|no|not|without)\s*$/i.test(text.slice(Math.max(0, m.index - 12), m.index))) continue;
      flags[r.key] = true;
      diagnoses.push({ field: r.label, value: text, source });
    }
  };
  for (const c of p.chronicConditions ?? []) if (c) scan(String(c), 'chronic conditions');
  for (const pr of src.problems ?? []) if (pr.label && ACTIVE_PROBLEM.has(pr.status)) scan(pr.label, `problem list (${pr.status})`);
  for (const w of src.wounds ?? []) {
    if (w.status && w.status !== 'active') continue;
    flags.wound = true;
    diagnoses.push({ field: 'Wound', value: w.label || w.etiology || 'active monitored wound', source: 'wound monitor' });
    // A pressure sore or diabetic foot ulcer named on the wound.
    const named = `${w.label ?? ''} ${w.etiology ?? ''}`;
    if (!flags.pressureInjury && /pressure|bed ?sore|decubitus/i.test(named)) { flags.pressureInjury = true; diagnoses.push({ field: 'Pressure sore', value: named.trim(), source: 'wound monitor' }); }
    if (!flags.diabeticFoot && /diabetic foot|\bDFU\b/i.test(named)) { flags.diabeticFoot = true; diagnoses.push({ field: 'Diabetic foot ulcer', value: named.trim(), source: 'wound monitor' }); }
  }
  const burn = [...(src.burns ?? [])].filter(b => (b.tbsaPercentage ?? 0) > 0)
    .sort((a, b) => (toIso(b.createdAt) ?? '').localeCompare(toIso(a.createdAt) ?? ''))[0];
  let burns: ClinicalContext['burns'] = null;
  if (burn) {
    const injured = toIso(burn.timeOfInjury);
    const postBurnDay = injured ? Math.max(1, Math.floor((now.getTime() - new Date(injured).getTime()) / 86_400_000) + 1) : null;
    burns = { tbsaPercent: burn.tbsaPercentage ?? null, postBurnDay };
    flags.burns = true;
    diagnoses.push({ field: 'Burns', value: `${burn.tbsaPercentage}% TBSA${postBurnDay ? `, post-burn day ${postBurnDay}` : ''}`, source: 'burn assessment' });
  }

  const latest = [...(src.assessments ?? [])].sort((a, b) => (toIso(b.assessedAt) ?? '').localeCompare(toIso(a.assessedAt) ?? ''))[0];
  const prevCtx = latest?.engine?.input?.context ?? {};

  const context: ClinicalContext = {
    setting: prevCtx.setting ?? 'ward',
    ...(flags.diabetes || prevCtx.diabetes ? { diabetes: true } : {}),
    ...(flags.ckd && !flags.dialysis ? { ckdNonDialysis: true } : prevCtx.ckdNonDialysis ? { ckdNonDialysis: true } : {}),
    ...(burns ? { burns } : prevCtx.burns ? { burns: prevCtx.burns } : {}),
    ...(flags.wound || flags.burns || prevCtx.majorWound ? { majorWound: true } : {}),
    ...(prevCtx.largeOrHeavilyExudingWound ? { largeOrHeavilyExudingWound: true } : {}),
    ...(flags.sepsis || prevCtx.sepsis ? { sepsis: true } : {}),
    ...(restoreFeeding(prevCtx.feeding) ? { feeding: restoreFeeding(prevCtx.feeding) } : {}),
  };
  if (latest?.engine?.input?.context) sources.push({ field: 'Clinical context', value: 'from the last assessment', source: `nutrition assessment ${toIso(latest.assessedAt)?.slice(0, 10) ?? ''}`.trim() });

  // No weight or height on record: the last assessment's estimate (knee height + MUAC, tibial length), marked estimated.
  const last = latest?.engine?.result as { status?: string; weight?: { status?: string; value?: unknown; method?: string }; height?: { status?: string; value?: unknown; method?: string } } | undefined;
  const fromAssessment: Partial<NutritionPatient> = {};
  if (input.patient.weightKg == null && last?.status !== 'refer' && last?.weight?.status === 'computed' && typeof last.weight.value === 'number') {
    fromAssessment.weightKg = last.weight.value; fromAssessment.weightSource = 'estimated';
    sources.push({ field: 'Weight', value: `${last.weight.value} kg (estimated)`, source: `nutrition assessment ${toIso(latest!.assessedAt)?.slice(0, 10) ?? ''} — ${last.weight.method ?? 'estimate'}`.trim() });
  }
  if (input.patient.heightCm == null && last?.status !== 'refer' && last?.height?.status === 'computed' && typeof last.height.value === 'number') {
    fromAssessment.heightCm = last.height.value; fromAssessment.heightSource = 'estimated';
    sources.push({ field: 'Height', value: `${last.height.value} cm (estimated)`, source: `nutrition assessment ${toIso(latest!.assessedAt)?.slice(0, 10) ?? ''} — ${last.height.method ?? 'estimate'}`.trim() });
  }

  const patient: NutritionPatient = {
    ...input.patient,
    ...fromAssessment,
    pregnant: flags.pregnant,
    lactating: flags.lactating,
    dialysis: flags.dialysis,
    parenteralNutrition: false,
  };

  const allergies = mapAllergies(p.allergies);
  // Salt and potassium limits, iron-rich foods: from the diagnoses and the blood results.
  const conditions: SupplementConditions = {
    wound: flags.wound, pressureInjury: flags.pressureInjury, diabeticFoot: flags.diabeticFoot,
    burns: !!burns, burnsTbsaPercent: burns?.tbsaPercent ?? null, sepsis: !!context.sepsis,
    heartFailure: flags.heartFailure, ckd: flags.ckd || !!context.ckdNonDialysis, dialysis: flags.dialysis,
    hypertension: flags.hypertension, cirrhosis: flags.cirrhosis, oedema: flags.oedema,
    sickleCell: flags.sickleCell, malignancy: flags.malignancy,
  };
  const sp = supplementPlan({ ageYears, sex, pregnant: flags.pregnant, lactating: flags.lactating, conditions, labs: labReadings(src.labs, now) });
  const safety = { salt: sp.salt, potassiumLimitMg: sp.potassiumLimitMg, preferFoods: sp.preferFoods, egfr: sp.egfr, ckdPrompt: sp.ckdPrompt };
  // The latest eGFR sets the CKD stage (burn protein depends on it); none on record leaves it unknown.
  if (context.ckdNonDialysis && sp.egfr) {
    context.ckdStage4to5 = sp.egfr.value < CKD_STAGE_4_FROM_EGFR_BELOW;
    sources.push({ field: 'CKD stage', value: `eGFR ${sp.egfr.value} (${context.ckdStage4to5 ? 'stage 4–5' : 'under stage 4'})`, source: 'blood results' });
  }
  if (sp.salt.sodiumMgMax) sources.push({ field: 'Salt limit', value: `sodium ${sp.salt.sodiumMgMax} mg/day (${sp.salt.saltG} g salt)`, source: sp.salt.because.join(', ') });
  if (sp.potassiumLimitMg) sources.push({ field: 'Potassium limit', value: `${sp.potassiumLimitMg} mg/day`, source: 'high blood potassium' });
  if (sp.preferFoods.length) sources.push({ field: 'Iron-rich foods favoured', value: 'liver, beef, goat meat, beans, green leaves', source: 'low Hb' });

  const restrictions: PlanRestrictions = {
    ...(context.diabetes ? { diabetes: true } : {}),
    ...(context.ckdNonDialysis ? { ckd: {} } : {}),
    ...(flags.heartFailure ? { heartFailure: true } : {}),
    ...(sp.salt.sodiumMgMax ? { sodiumMgMax: sp.salt.sodiumMgMax } : {}),
    ...(sp.potassiumLimitMg && !context.ckdNonDialysis ? { potassiumMgMax: sp.potassiumLimitMg } : {}),
    ...(sp.preferFoods.length ? { prefer: sp.preferFoods } : {}),
    ...(allergies.matched.length ? { allergies: [...new Set(allergies.matched.map(a => a.tag))] } : {}),
  };

  const mustScore = latest && typeof latest.mustScore === 'number' ? latest.mustScore : null;
  return {
    display: {
      name: patientFullName(p) || 'Patient',
      hospitalNumber: p.hospitalNumber ?? '', ageYears, sex, phone: p.phone ?? '',
    },
    patient, context, restrictions, diagnoses, allergies, sources,
    conditions, safety,
    latestAssessment: latest ? { id: latest.id, at: toIso(latest.assessedAt), mustScore, bmi: typeof latest.bmi === 'number' ? latest.bmi : null } : null,
  };
}
