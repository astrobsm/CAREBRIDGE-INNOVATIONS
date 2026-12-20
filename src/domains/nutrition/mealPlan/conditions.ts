/**
 * The patient's conditions on the meal planner: tick-boxes prefilled from the
 * record (owner's choice, 20 Dec 2026), turned into the engine context, the
 * optimiser's limits and the energy factors, with a plain "metabolic load"
 * account of what each one changed.
 *
 * Nothing is calculated here: energy and protein still come from the engine
 * (Harris-Benedict x activity x stress; the protein ranges by context). This
 * only decides which engine inputs and limits apply, and says why.
 */

import { ACTIVE_NUTRITION_CONFIG } from '../engine/config';
import type { ClinicalContext } from '../engine/types';
import type { PlanRestrictions } from '../planner/types';
import { SALT_RULES } from '../data/supplementProtocol';
import type { SupplementConditions } from '../supplements/plan';
import type { PrefillNote } from './patientPrefill';

export type ConditionKey = 'diabetes' | 'ckd' | 'heartFailure' | 'hypertension' | 'liver' | 'cancer' | 'sickleCell' | 'wound' | 'burns' | 'sepsis';
export type CancerStress = 'cancer_stable' | 'cancer_treatment' | 'cancer_cachexia';
export type Mobility = 'bed_bound' | 'out_of_bed';

export interface PlanConditions {
  on: Partial<Record<ConditionKey, boolean>>;
  /** Liver disease with fluid in the belly: salt limit. */
  ascites?: boolean;
  /** Which cancer stress factor (clinician's pick). */
  cancerStress?: CancerStress;
  /** On chemotherapy or radiotherapy, or a low white count: food-safety rules. */
  cancerFoodSafety?: boolean;
  mobility: Mobility;
  /** A stress factor the clinician chose instead of the automatic one. */
  stressOverride?: string | null;
}

export const CONDITION_LIST: { key: ConditionKey; label: string; effect: string }[] = [
  { key: 'diabetes', label: 'Diabetes', effect: 'carbohydrate spread across meals; no sugary food or drinks' },
  { key: 'ckd', label: 'Kidney disease (not on dialysis)', effect: 'protein capped (KDOQI); potassium and phosphate limits; salt limit' },
  { key: 'heartFailure', label: 'Heart failure', effect: 'salt limit; sodium shown per food' },
  { key: 'hypertension', label: 'High blood pressure', effect: 'salt limit' },
  { key: 'liver', label: 'Liver disease / cirrhosis', effect: 'protein kept up (1.2–1.5 g/kg); a late-evening snack' },
  { key: 'cancer', label: 'Cancer', effect: 'stress factor; protein at the high end; no alcohol, processed meat or sugary drinks' },
  { key: 'sickleCell', label: 'Sickle cell disease', effect: 'plenty of water; supplements in the supplements panel' },
  { key: 'wound', label: 'Major wound / pressure sore', effect: 'protein 1.5–2.0 g/kg (wound healing)' },
  { key: 'burns', label: 'Burns', effect: 'burns energy equation (needs the TBSA from the assessment); protein 1.5–2.0 g/kg' },
  { key: 'sepsis', label: 'Sepsis', effect: 'sepsis stress factor; protein at the high end' },
];

export const CANCER_STRESS_KEYS: CancerStress[] = ['cancer_stable', 'cancer_treatment', 'cancer_cachexia'];

/** The ticks the record supports. */
export function conditionsFromPrefill(c: SupplementConditions | null | undefined, ctx: ClinicalContext, diagnoses: PrefillNote[] = []): PlanConditions {
  const said = (re: RegExp) => diagnoses.some(d => re.test(d.value));
  const cachexia = said(/cachexi|wasting/i);
  const onTreatment = said(/chemo|radiother|neutropeni|low white/i);
  return {
    on: {
      diabetes: !!ctx.diabetes,
      ckd: !!ctx.ckdNonDialysis || (!!c?.ckd && !c?.dialysis),
      heartFailure: !!c?.heartFailure,
      hypertension: !!c?.hypertension,
      liver: !!c?.cirrhosis,
      cancer: !!c?.malignancy,
      sickleCell: !!c?.sickleCell,
      wound: !!ctx.majorWound || !!c?.wound,
      burns: !!(ctx.burns && (ctx.burns.tbsaPercent ?? 0) > 0) || !!c?.burns,
      sepsis: !!ctx.sepsis || !!c?.sepsis,
    },
    ascites: said(/ascites/i),
    cancerStress: cachexia ? 'cancer_cachexia' : onTreatment ? 'cancer_treatment' : 'cancer_stable',
    cancerFoodSafety: onTreatment,
    mobility: 'out_of_bed',
    stressOverride: null,
  };
}

const LABEL_FOR: Record<string, ConditionKey> = {
  Diabetes: 'diabetes', 'Chronic kidney disease': 'ckd', 'Heart failure': 'heartFailure', 'High blood pressure': 'hypertension',
  'Liver cirrhosis / ascites': 'liver', Cancer: 'cancer', 'Sickle cell disease': 'sickleCell', Wound: 'wound', 'Pressure sore': 'wound',
  'Diabetic foot ulcer': 'wound', Burns: 'burns', Sepsis: 'sepsis',
};

/** Where each tick came from in the record ("problem list (active): Ca prostate"). */
export function conditionSources(diagnoses: PrefillNote[] = []): Partial<Record<ConditionKey, string[]>> {
  const out: Partial<Record<ConditionKey, string[]>> = {};
  for (const d of diagnoses) {
    const k = LABEL_FOR[d.field];
    if (!k) continue;
    const line = `${d.source}: ${d.value}`;
    const list = (out[k] ??= []);
    if (!list.includes(line)) list.push(line);
  }
  return out;
}

export interface AppliedConditions {
  context: ClinicalContext;
  restrictions: PlanRestrictions;
  /** Harris-Benedict factors for the engine. */
  energyFactors: { activity: Mobility; stress: string };
  /** Why that stress factor. */
  stressReason: string;
  /** 3 for liver disease (the late-evening snack); otherwise the clinician's choice. */
  snacksPerDay?: 3;
  /** The metabolic load, line by line, for the screen and the plan record. */
  load: string[];
}

const factors = () => ACTIVE_NUTRITION_CONFIG.energy;

/** The stress factor the ticks call for: the single highest, never multiplied. */
export function automaticStress(c: PlanConditions): { key: string; reason: string } {
  const S = factors().stressFactors;
  const options: { key: string; reason: string }[] = [];
  if (c.on.sepsis) options.push({ key: 'major_sepsis', reason: 'sepsis' });
  if (c.on.cancer) options.push({ key: c.cancerStress ?? 'cancer_stable', reason: 'cancer' });
  const known = options.filter(o => S[o.key]);
  if (!known.length) return { key: 'none', reason: 'no condition that raises energy use is ticked' };
  known.sort((a, b) => S[b.key].factor - S[a.key].factor);
  const top = known[0];
  const others = known.slice(1).map(o => `${o.reason} ×${S[o.key].factor}`);
  return { key: top.key, reason: `${top.reason}${others.length ? ` (the highest; ${others.join(', ')} not added on top)` : ''}` };
}

const SALT_KEYS: ConditionKey[] = ['heartFailure', 'ckd', 'hypertension'];

/** The ticks applied over the context and limits on screen. */
export function applyConditions(c: PlanConditions, base: { context: ClinicalContext; restrictions: PlanRestrictions }): AppliedConditions {
  const E = factors();
  const ctx: ClinicalContext = { ...base.context };
  const r: PlanRestrictions = { ...base.restrictions };
  const load: string[] = [];
  const set = <K extends keyof ClinicalContext>(k: K, on: boolean, value: ClinicalContext[K]) => {
    if (on) ctx[k] = value; else delete ctx[k];
  };

  set('diabetes', !!c.on.diabetes, true);
  if (c.on.diabetes) r.diabetes = true; else delete r.diabetes;
  set('ckdNonDialysis', !!c.on.ckd, true);
  if (c.on.ckd) r.ckd = r.ckd ?? {}; else delete r.ckd;
  if (c.on.heartFailure) r.heartFailure = true; else delete r.heartFailure;
  set('liverDisease', !!c.on.liver, true);
  set('malignancy', !!c.on.cancer, true);
  if (c.on.cancer) r.cancer = { foodSafety: !!c.cancerFoodSafety }; else delete r.cancer;
  set('sepsis', !!c.on.sepsis, true);
  set('majorWound', !!c.on.wound || !!c.on.burns, true);
  if (!c.on.burns) delete ctx.burns;

  // Salt: one limit for all the conditions that need it (owner-confirmed SALT_RULES).
  const saltFor = SALT_KEYS.filter(k => c.on[k]).map(k => CONDITION_LIST.find(x => x.key === k)!.label.toLowerCase());
  if (c.on.liver && c.ascites) saltFor.push('liver disease with ascites');
  if (saltFor.length && !r.sodiumMgMax) r.sodiumMgMax = SALT_RULES.sodiumMgMax;

  // Energy: Harris-Benedict x activity x stress.
  const auto = automaticStress(c);
  const chosen = c.stressOverride && E.stressFactors[c.stressOverride] ? c.stressOverride : auto.key;
  const stress = E.stressFactors[chosen];
  const act = E.activityFactors[c.mobility];
  const stressReason = chosen === auto.key ? auto.reason : 'chosen by the clinician';
  load.push(`Activity: ${act ? `${act.label} ×${act.factor}` : c.mobility}.`);
  load.push(`Metabolic stress: ${stress ? `${stress.label} ×${stress.factor}` : 'none ×1.0'} (${stressReason}).`);
  if (c.on.burns && !(ctx.burns && (ctx.burns.tbsaPercent ?? 0) > 0)) load.push('Burns: enter the burnt area (TBSA %) on the assessment tab so the burns energy equation can be used.');
  if (c.on.burns && ctx.burns?.tbsaPercent) load.push(`Burns ${ctx.burns.tbsaPercent}% TBSA: the engine uses its burns equation, which already allows for the burn.`);

  // Protein, as the engine will choose it.
  if (c.on.wound || c.on.burns) load.push('Protein: 1.5–2.0 g/kg for wound healing or burns.');
  else if (c.on.ckd && !(c.on.cancer || c.on.sepsis)) load.push('Protein: reduced for kidney disease (KDOQI 2020) — physician to confirm.');
  else if (c.on.liver) load.push('Protein: 1.2–1.5 g/kg for liver disease (ESPEN 2019), never restricted.');
  else if (c.on.cancer || c.on.sepsis) load.push(`Protein: high end of the ward range (${[c.on.cancer && 'cancer', c.on.sepsis && 'sepsis'].filter(Boolean).join(', ')}).`);
  if (c.on.ckd && (c.on.cancer || c.on.sepsis)) load.push('Kidney disease with cancer or sepsis: protein is NOT reduced — physician to confirm.');

  // Limits and foods.
  if (saltFor.length) load.push(`Salt: sodium ${r.sodiumMgMax} mg/day (${saltFor.join(', ')}).`);
  if (c.on.diabetes) load.push('Diabetes: carbohydrate spread across the meals; no sugary food or drinks.');
  if (c.on.ckd) load.push('Kidney disease: potassium and phosphate limits applied.');
  if (c.on.liver) load.push('Liver disease: a late-evening snack is added.');
  if (c.on.cancer) {
    load.push('Cancer: no alcohol, processed meat or sugary drinks in the plan; no herbal or high-dose supplements.');
    if (c.cancerFoodSafety) load.push('Cancer treatment / low white count: food safety — no raw salads, uncooked food or street food.');
  }
  if (c.on.sickleCell) load.push('Sickle cell disease: plenty of water through the day; folic acid in the supplements panel.');

  return {
    context: ctx, restrictions: r,
    energyFactors: { activity: c.mobility, stress: chosen },
    stressReason,
    ...(c.on.liver ? { snacksPerDay: 3 as const } : {}),
    load,
  };
}
