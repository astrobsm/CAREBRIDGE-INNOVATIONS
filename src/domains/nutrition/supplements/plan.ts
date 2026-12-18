/**
 * From the diagnoses and the blood results: the supplements to prescribe
 * (doses from data/supplementProtocol.ts, i.e. the dosing library), the ones
 * held back and why, the blood-result warnings, the salt limit, a potassium
 * limit, and the foods to favour. Pure; adults only (children, pregnancy
 * and breastfeeding are prescribed by hand).
 */

import { calculateGFR } from '../../calculators/engine/calculationEngine';
import { isStale, type RecordLabs } from '../../patient-record/labs';
import { drugKey, drugRecord } from '../../../data/dosing';
import { ACTIVE_PLANNER_CONFIG } from '../planner/config';
import {
  BLOOD_RULES, CONDITION_SUPPLEMENTS, IRON_RICH_FOODS, MALIGNANCY_RULES, SALT_RULES, SICKLE_CELL_RULES, SUPPLEMENT_DOSES, SUPPLEMENT_NOTES,
  type SupplementDose, type SupplementKey,
} from '../data/supplementProtocol';

export interface LabReading { value: number; at: string }

export interface SupplementConditions {
  wound?: boolean;
  pressureInjury?: boolean;
  diabeticFoot?: boolean;
  burns?: boolean;
  burnsTbsaPercent?: number | null;
  sepsis?: boolean;
  heartFailure?: boolean;
  ckd?: boolean;
  dialysis?: boolean;
  hypertension?: boolean;
  cirrhosis?: boolean;
  oedema?: boolean;
  /** Sickle cell disease (not the trait). */
  sickleCell?: boolean;
  /** Cancer, on treatment or not. */
  malignancy?: boolean;
}

export interface SupplementInput {
  ageYears: number | null;
  sex: 'male' | 'female' | null;
  pregnant?: boolean;
  lactating?: boolean;
  conditions: SupplementConditions;
  /** The engine's refeeding risk level, from the latest assessment. */
  refeedingLevel?: string | null;
  labs: { hb?: LabReading; creatinine?: LabReading; urea?: LabReading; na?: LabReading; k?: LabReading; magnesium?: LabReading };
  /** Names of the medicines the patient is on now (active prescription lines). */
  activeDrugs?: string[];
}

export interface SupplementLine extends SupplementDose {
  key: SupplementKey;
  genericName?: string;
  /** The prescribing category the drug is listed under. */
  category: string;
  instructions?: string;
  /** The conditions or results that call for it. */
  because: string[];
}

export interface SaltLimit {
  sodiumMgMax: number | null;
  saltG: number | null;
  because: string[];
  warnings: string[];
}

export interface SupplementPlan {
  /** False for children, pregnancy and breastfeeding (then only the blood results and salt are shown). */
  eligible: boolean;
  notEligibleReason?: string;
  egfr: { value: number; stage: string } | null;
  lines: SupplementLine[];
  held: { name: string; reason: string }[];
  /** Suggested but already prescribed. */
  already: string[];
  warnings: string[];
  salt: SaltLimit;
  potassiumLimitMg: number | null;
  /** Planner component ids to favour (iron-rich foods for a low Hb). */
  preferFoods: string[];
  /** Shown when the eGFR is low and the record has no CKD. */
  ckdPrompt: string | null;
  /** Condition advice (sickle cell disease, cancer), with its source. */
  advice: { key: 'sickleCell' | 'malignancy'; title: string; lines: string[]; source: string }[];
}

/** The record's results → the readings the rules use: only values inside each analyte's recency window. */
export function labReadings(labs: RecordLabs | null | undefined, at: Date = new Date()): SupplementInput['labs'] {
  const out: SupplementInput['labs'] = {};
  for (const key of ['hb', 'creatinine', 'urea', 'na', 'k', 'magnesium'] as const) {
    const v = labs?.[key];
    if (!v || v.comparator || !Number.isFinite(v.value) || isStale(key, v, at)) continue;
    out[key] = { value: v.value, at: v.at };
  }
  return out;
}

const RENAL_HOLD: SupplementKey[] = ['vitaminC', 'zinc', 'magnesium'];

export function supplementPlan(i: SupplementInput): SupplementPlan {
  const c = i.conditions;
  const R = BLOOD_RULES;
  const warnings: string[] = [];
  const reasons = new Map<SupplementKey, string[]>();
  const want = (k: SupplementKey, why: string) => reasons.set(k, [...(reasons.get(k) ?? []), why]);

  // eGFR (CKD-EPI 2021) from the latest creatinine, for adults.
  const cr = i.labs.creatinine?.value;
  const g = cr && i.ageYears != null && i.ageYears >= 18 && i.sex
    ? calculateGFR({ creatinine: cr, creatinineUnit: 'umol/L', ageYears: i.ageYears, sex: i.sex }) : null;
  const egfr = g ? { value: Math.round(g.gfrCKDEPI), stage: g.ckdStage } : null;

  const adult = i.ageYears != null && i.ageYears >= 18;
  const eligible = adult && !i.pregnant && !i.lactating;
  const notEligibleReason = !adult ? 'Supplements for children are prescribed by hand (doses by weight).'
    : i.pregnant ? 'Pregnancy: supplements are prescribed by hand (antenatal doses).'
    : i.lactating ? 'Breastfeeding: supplements are prescribed by hand.' : undefined;

  // Conditions.
  const label = (k: (typeof CONDITION_SUPPLEMENTS)[number]['condition']) => CONDITION_SUPPLEMENTS.find(x => x.condition === k)!;
  const add = (k: (typeof CONDITION_SUPPLEMENTS)[number]['condition'], why: string) => { for (const s of label(k).supplements) want(s, why); };
  if (c.pressureInjury) add('wound', 'pressure sore');
  if (c.diabeticFoot) add('wound', 'diabetic foot ulcer');
  if (c.wound && !c.pressureInjury && !c.diabeticFoot) add('wound', 'major wound');
  if (c.burns) {
    add('burns', c.burnsTbsaPercent ? `burns ${c.burnsTbsaPercent}%` : 'burns');
    if ((c.burnsTbsaPercent ?? 0) >= 20) add('major_burns', `burns ${c.burnsTbsaPercent}%`);
  }
  if (i.refeedingLevel === 'high' || i.refeedingLevel === 'extreme') add('refeeding', `${i.refeedingLevel} refeeding risk`);
  if (c.sickleCell) for (const s of SICKLE_CELL_RULES.supplements) want(s, SICKLE_CELL_RULES.folicAcidReason);

  // Blood results.
  const hb = i.labs.hb?.value;
  const hbLow = hb != null && i.sex ? hb < R.hbLow[i.sex] : false;
  // Sickle cell disease: a low Hb is usual; no iron or extra folic acid for it (folic acid is already given).
  if (hbLow && !(c.sickleCell && SICKLE_CELL_RULES.noIronForLowHb)) {
    want('iron', `Hb ${hb} g/dL`);
    want('folicAcid', `Hb ${hb} g/dL`);
    if (c.sepsis) warnings.push(SUPPLEMENT_NOTES.ironInfection);
    if (c.malignancy) warnings.push(MALIGNANCY_RULES.ironCheck);
  }
  if (hb != null && hb < R.hbSevere) warnings.push(SUPPLEMENT_NOTES.hbSevere);
  const mg = i.labs.magnesium?.value;
  if (mg != null && mg < R.mgLow) { want('magnesium', `magnesium ${mg} mmol/L`); }
  const k = i.labs.k?.value;
  if (k != null && k > R.kHigh) warnings.push(`${SUPPLEMENT_NOTES.kHigh} (K ${k} mmol/L)`);
  if (k != null && k < R.kLow) warnings.push(`${SUPPLEMENT_NOTES.kLow} (K ${k} mmol/L)`);

  // Hold, skip duplicates, build the lines.
  const active = new Set((i.activeDrugs ?? []).map(drugKey));
  const held: SupplementPlan['held'] = [];
  const already: string[] = [];
  const lines: SupplementLine[] = [];
  for (const [key, because] of reasons) {
    const d = SUPPLEMENT_DOSES[key];
    if (egfr && egfr.value < R.egfrHoldBelow && RENAL_HOLD.includes(key)) { held.push({ name: d.drug, reason: `${SUPPLEMENT_NOTES.egfrHeld} (eGFR ${egfr.value})` }); continue; }
    if (c.malignancy && MALIGNANCY_RULES.holdHighDose.includes(key)) { held.push({ name: d.drug, reason: MALIGNANCY_RULES.heldReason }); continue; }
    const rec = drugRecord(d.drug);
    if (rec && [rec.name, rec.genericName, ...(rec.aliases ?? [])].some(n => active.has(drugKey(n)))) { already.push(d.drug); continue; }
    const route = rec?.routes.find(r => r.route === d.route);
    lines.push({
      key, ...d, genericName: rec?.genericName, category: rec?.categories[0] ?? 'vitamins',
      instructions: [route?.instructions ?? rec?.instructions, key === 'magnesium' ? SUPPLEMENT_NOTES.magnesiumInHospital : null].filter(Boolean).join(' ') || undefined,
      because,
    });
  }
  if (!eligible) lines.length = 0;

  // Salt.
  const flags: Record<(typeof SALT_RULES.conditions)[number]['key'], boolean> = {
    heartFailure: !!c.heartFailure, ckd: !!c.ckd, dialysis: !!c.dialysis, lowEgfr: !!egfr && egfr.value < R.egfrCkdPromptBelow,
    hypertension: !!c.hypertension, cirrhosis: !!c.cirrhosis, oedema: !!c.oedema,
  };
  const saltBecause = SALT_RULES.conditions.filter(x => flags[x.key]).map(x => x.label);
  const saltWarnings: string[] = [];
  const na = i.labs.na?.value;
  if (na != null && na < R.naLow) saltWarnings.push(`${SALT_RULES.naLowWarning} (Na ${na} mmol/L)`);
  if (na != null && na > R.naHigh) saltWarnings.push(`${SALT_RULES.naHighWarning} (Na ${na} mmol/L)`);
  const salt: SaltLimit = saltBecause.length
    ? { sodiumMgMax: SALT_RULES.sodiumMgMax, saltG: SALT_RULES.saltG, because: saltBecause, warnings: saltWarnings }
    : { sodiumMgMax: null, saltG: null, because: [], warnings: saltWarnings };

  return {
    eligible, notEligibleReason, egfr, lines, held, already, warnings, salt,
    potassiumLimitMg: k != null && k > R.kHigh ? ACTIVE_PLANNER_CONFIG.ckdDefaults.value.potassiumMgMax : null,
    preferFoods: hbLow && !c.sickleCell ? IRON_RICH_FOODS : [],
    ckdPrompt: egfr && egfr.value < R.egfrCkdPromptBelow && !c.ckd && !c.dialysis ? `eGFR ${egfr.value}. ${SUPPLEMENT_NOTES.ckdPrompt}` : null,
    advice: [
      ...(c.sickleCell ? [{ key: 'sickleCell' as const, title: 'Sickle cell disease', lines: SICKLE_CELL_RULES.advice, source: SICKLE_CELL_RULES.source }] : []),
      ...(c.malignancy ? [{ key: 'malignancy' as const, title: 'Cancer', lines: MALIGNANCY_RULES.advice, source: MALIGNANCY_RULES.source }] : []),
    ],
  };
}
