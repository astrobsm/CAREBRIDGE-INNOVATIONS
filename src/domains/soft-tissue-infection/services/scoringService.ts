// ============================================
// STI/NEC Scoring & Calculation Service
// LRINEC, qSOFA, SOFA, NEWS2 calculators
// ============================================

import type { LRINECScore } from '../types';
import { CREATININE_UMOL_PER_MGDL, convertUnit, unitDef, type AnalyteId } from '../../../utils/units/analytes';

// ============================================
// LRINEC Score Calculator
// Wong CH, et al. Crit Care Med. 2004
// ============================================

/** The LRINEC results that come in more than one common unit, and the shared analyte each is. */
const LRINEC_ANALYTE = { crp: 'crp', hemoglobin: 'hb', creatinine: 'creatinine', glucose: 'glucose' } as const satisfies Record<string, AnalyteId>;
export type LRINECUnitItem = keyof typeof LRINEC_ANALYTE;

/**
 * The unit each result is in. Default (omitted): the units the score was
 * published in and this function has always taken — CRP mg/L, Hb g/dL,
 * creatinine µmol/L, glucose mmol/L. WBC (×10⁹/L = ×10³/µL) and sodium
 * (mmol/L = mEq/L) have one number whatever the unit is called.
 */
export type LRINECUnits = Partial<Record<LRINECUnitItem, string>>;

/**
 * Wong 2004 cut-offs, written in each unit as published (MDCalc gives the
 * same conventional figures). A value is compared in the unit it was typed
 * in, so a boundary value scores as the criterion says in that unit
 * (180 mg/dL glucose scores 0, ≤ 180). Creatinine is the exception, by the
 * owner's decision (7 Dec 2026): it is always judged in µmol/L (> 141), so
 * 1.6 mg/dL (= 141.4 µmol/L) scores 2 here and on the clerking NSTI screen
 * alike — erring towards suspicion of necrotising infection.
 */
const LRINEC_CUTS = {
  crp: { 'mg/L': 150, 'mg/dL': 15 },                       // ≥ → 4
  hemoglobin: { 'g/dL': [11, 13.5], 'g/L': [110, 135] },   // < first → 2; ≤ second → 1
  creatinine: { 'µmol/L': 141, 'mg/dL': 1.6 },             // > → 2
  glucose: { 'mmol/L': 10, 'mg/dL': 180 },                 // > → 1
} as const;

/** The unit of an LRINEC item, matched leniently (µ/μ/u); throws on a unit the item does not have. */
function lrinecUnit<K extends LRINECUnitItem>(item: K, unit: string | undefined): keyof (typeof LRINEC_CUTS)[K] {
  const cuts = LRINEC_CUTS[item];
  const fallback = Object.keys(cuts)[0];
  const id = unit == null ? fallback : unitDef(LRINEC_ANALYTE[item], unit)?.id;
  if (!id || !(id in cuts)) throw new Error(`LRINEC: "${unit}" is not a unit for ${item}`);
  return id as keyof (typeof LRINEC_CUTS)[K];
}

/** The points one LRINEC result scores, in the unit it is given in (default: the published SI unit). */
export function lrinecPoints(item: 'crp' | 'wbc' | 'hemoglobin' | 'sodium' | 'creatinine' | 'glucose', value: number, unit?: string): number {
  switch (item) {
    case 'crp': return value >= LRINEC_CUTS.crp[lrinecUnit('crp', unit)] ? 4 : 0;
    case 'wbc': return value > 25 ? 2 : value >= 15 ? 1 : 0;
    case 'hemoglobin': {
      const [severe, mild] = LRINEC_CUTS.hemoglobin[lrinecUnit('hemoglobin', unit)];
      return value < severe ? 2 : value <= mild ? 1 : 0;
    }
    case 'sodium': return value < 135 ? 2 : 0;
    case 'creatinine': {
      // Judged in µmol/L whatever unit is typed (see LRINEC_CUTS).
      const umol = lrinecUnit('creatinine', unit) === 'mg/dL' ? value * CREATININE_UMOL_PER_MGDL : value;
      return umol > LRINEC_CUTS.creatinine['µmol/L'] ? 2 : 0;
    }
    case 'glucose': return value > LRINEC_CUTS.glucose[lrinecUnit('glucose', unit)] ? 1 : 0;
  }
}

/** The published criterion of one LRINEC result, written in the unit it is typed in. */
export function lrinecCriteria(item: 'crp' | 'wbc' | 'hemoglobin' | 'sodium' | 'creatinine' | 'glucose', unit?: string): string {
  switch (item) {
    case 'crp': { const u = lrinecUnit('crp', unit); return `≥ ${LRINEC_CUTS.crp[u]} ${String(u)}: 4 points`; }
    case 'wbc': return 'Under 15: 0 · 15–25: 1 · over 25: 2 points';
    case 'hemoglobin': {
      const u = lrinecUnit('hemoglobin', unit);
      const [severe, mild] = LRINEC_CUTS.hemoglobin[u];
      return `Over ${mild}: 0 · ${severe}–${mild}: 1 · under ${severe} ${String(u)}: 2 points`;
    }
    case 'sodium': return 'Under 135 mmol/L: 2 points';
    case 'creatinine': {
      const u = lrinecUnit('creatinine', unit);
      return u === 'mg/dL' ? '1.6 mg/dL or over (over 141 µmol/L): 2 points' : `Over ${LRINEC_CUTS.creatinine[u]} ${String(u)}: 2 points`;
    }
    case 'glucose': { const u = lrinecUnit('glucose', unit); return `Over ${LRINEC_CUTS.glucose[u]} ${String(u)}: 1 point`; }
  }
}

export function calculateLRINEC(labs: {
  crp: number;       // mg/L (or units.crp)
  wbc: number;       // ×10³/µL = ×10⁹/L
  hemoglobin: number; // g/dL (or units.hemoglobin)
  sodium: number;     // mmol/L
  creatinine: number; // µmol/L (or units.creatinine)
  glucose: number;    // mmol/L (or units.glucose)
}, units: LRINECUnits = {}): LRINECScore {
  const crpScore = lrinecPoints('crp', labs.crp, units.crp);
  const wbcScore = lrinecPoints('wbc', labs.wbc);
  const hbScore = lrinecPoints('hemoglobin', labs.hemoglobin, units.hemoglobin);
  const naScore = lrinecPoints('sodium', labs.sodium);
  const crScore = lrinecPoints('creatinine', labs.creatinine, units.creatinine);
  const glucScore = lrinecPoints('glucose', labs.glucose, units.glucose);

  const totalScore = crpScore + wbcScore + hbScore + naScore + crScore + glucScore;

  let riskCategory: 'low' | 'moderate' | 'high';
  let interpretation: string;

  if (totalScore <= 5) {
    riskCategory = 'low';
    interpretation = `LRINEC ${totalScore}: Low risk (<50% probability of NSTI). Monitor closely and consider alternative diagnoses. Repeat in 6-12 hours if not improving.`;
  } else if (totalScore <= 7) {
    riskCategory = 'moderate';
    interpretation = `LRINEC ${totalScore}: Moderate risk (50-75% probability of NSTI). Urgent surgical consultation required. Repeat labs in 6 hours. Consider imaging.`;
  } else {
    riskCategory = 'high';
    interpretation = `LRINEC ${totalScore}: HIGH RISK (>75% probability of NSTI, PPV 93.4%). EMERGENCY surgical exploration within 1 hour. Do NOT delay for imaging.`;
  }

  return {
    crp: crpScore,
    wbc: wbcScore,
    hemoglobin: hbScore,
    sodium: naScore,
    creatinine: crScore,
    glucose: glucScore,
    totalScore,
    riskCategory,
    interpretation,
  };
}

export type LRINECItem = 'crp' | 'wbc' | 'hemoglobin' | 'sodium' | 'creatinine' | 'glucose';
export const LRINEC_ITEMS: LRINECItem[] = ['crp', 'wbc', 'hemoglobin', 'sodium', 'creatinine', 'glucose'];
export const LRINEC_ITEM_LABEL: Record<LRINECItem, string> = {
  crp: 'CRP', wbc: 'WBC', hemoglobin: 'Haemoglobin', sodium: 'Sodium', creatinine: 'Creatinine', glucose: 'Glucose',
};

/** The analyte each unit-switchable LRINEC result is (for the unit pickers). */
export const LRINEC_ITEM_ANALYTE: Partial<Record<LRINECItem, AnalyteId>> = { ...LRINEC_ANALYTE };
/** The published SI units the score defaults to, and the units saved results are stored in. */
export const LRINEC_SI_UNITS: Record<LRINECUnitItem, string> = { crp: 'mg/L', hemoglobin: 'g/dL', creatinine: 'µmol/L', glucose: 'mmol/L' };

/**
 * Results typed in the given units, converted to the SI units (rounded to 2
 * places) for saving. WBC and sodium have one number whatever the unit.
 */
export function lrinecLabsToSI(labs: Partial<Record<LRINECItem, number>>, units: LRINECUnits = {}): Partial<Record<LRINECItem, number>> {
  const out: Partial<Record<LRINECItem, number>> = {};
  for (const item of LRINEC_ITEMS) {
    const v = labs[item];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const analyte = LRINEC_ANALYTE[item as LRINECUnitItem];
    const from = units[item as LRINECUnitItem];
    const si = analyte && from ? convertUnit(analyte, v, from, LRINEC_SI_UNITS[item as LRINECUnitItem]) : v;
    out[item] = Math.round(si * 100) / 100;
  }
  return out;
}

export interface PartialLRINEC {
  /** Points per result entered; null when the result was not entered. */
  points: Record<LRINECItem, number | null>;
  /** The total of the results entered. */
  scoreSoFar: number;
  /** Results not entered (never read as normal). */
  missing: LRINECItem[];
  complete: boolean;
  /**
   * The risk band, only when the missing results cannot change it: every
   * result entered, or already 8 or more (high whatever the rest are).
   * Null when it is not known yet.
   */
  riskCategory: 'low' | 'moderate' | 'high' | null;
  interpretation: string;
}

/**
 * LRINEC from whatever results are entered. A missing result scores nothing
 * and is listed; the band is given only when the missing results cannot move
 * it, so an incomplete panel is never reported as low risk.
 */
export function scoreLRINECPartial(labs: Partial<Record<LRINECItem, number | null | undefined>>, units: LRINECUnits = {}): PartialLRINEC {
  const points = {} as Record<LRINECItem, number | null>;
  const missing: LRINECItem[] = [];
  for (const item of LRINEC_ITEMS) {
    const v = labs[item];
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) { points[item] = null; missing.push(item); continue; }
    const unit = item === 'wbc' || item === 'sodium' ? undefined : units[item as LRINECUnitItem];
    points[item] = lrinecPoints(item, v, unit);
  }
  const scoreSoFar = LRINEC_ITEMS.reduce((s, i) => s + (points[i] ?? 0), 0);
  const complete = missing.length === 0;
  if (complete) {
    const full = calculateLRINEC(labs as Record<LRINECItem, number>, units);
    return { points, scoreSoFar, missing, complete, riskCategory: full.riskCategory, interpretation: full.interpretation };
  }
  const names = missing.map(i => LRINEC_ITEM_LABEL[i]).join(', ');
  if (scoreSoFar >= 8) {
    return { points, scoreSoFar, missing, complete, riskCategory: 'high',
      interpretation: `LRINEC at least ${scoreSoFar} with ${names} still to come: HIGH RISK whatever they show. EMERGENCY surgical exploration within 1 hour. Do NOT delay for imaging.` };
  }
  return { points, scoreSoFar, missing, complete, riskCategory: null,
    interpretation: `LRINEC incomplete: ${scoreSoFar} from the results entered. Not recorded: ${names}. The risk band is not known until they are in, and a low score so far is not low risk. Clinical hard signs override the score.` };
}

// ============================================
// qSOFA Score Calculator
// ============================================
export function calculateQSOFA(params: {
  alteredMentation: boolean; // GCS < 15
  systolicBP: number;
  respiratoryRate: number;
}): { score: number; interpretation: string; sepsisLikely: boolean } {
  let score = 0;
  if (params.alteredMentation) score += 1;
  if (params.systolicBP <= 100) score += 1;
  if (params.respiratoryRate >= 22) score += 1;

  return {
    score,
    interpretation: score >= 2
      ? `qSOFA ${score}/3: HIGH RISK of sepsis. Activate sepsis pathway. ICU assessment recommended.`
      : `qSOFA ${score}/3: Lower risk. Continue monitoring. Reassess if clinical picture changes.`,
    sepsisLikely: score >= 2,
  };
}

// ============================================
// NEWS2 Score Calculator
// ============================================
export function calculateNEWS2(params: {
  respiratoryRate: number;
  spo2: number;
  onOxygen: boolean;
  temperature: number;
  systolicBP: number;
  heartRate: number;
  consciousness: 'alert' | 'confused' | 'voice' | 'pain' | 'unresponsive';
}): { score: number; risk: string; action: string } {
  let score = 0;

  // Respiratory Rate
  if (params.respiratoryRate <= 8) score += 3;
  else if (params.respiratoryRate <= 11) score += 1;
  else if (params.respiratoryRate <= 20) score += 0;
  else if (params.respiratoryRate <= 24) score += 2;
  else score += 3;

  // SpO2 Scale 1 (if not on oxygen target)
  if (params.spo2 <= 91) score += 3;
  else if (params.spo2 <= 93) score += 2;
  else if (params.spo2 <= 95) score += 1;
  else score += 0;

  // Supplemental oxygen
  if (params.onOxygen) score += 2;

  // Temperature
  if (params.temperature <= 35.0) score += 3;
  else if (params.temperature <= 36.0) score += 1;
  else if (params.temperature <= 38.0) score += 0;
  else if (params.temperature <= 39.0) score += 1;
  else score += 2;

  // Systolic BP
  if (params.systolicBP <= 90) score += 3;
  else if (params.systolicBP <= 100) score += 2;
  else if (params.systolicBP <= 110) score += 1;
  else if (params.systolicBP <= 219) score += 0;
  else score += 3;

  // Heart rate
  if (params.heartRate <= 40) score += 3;
  else if (params.heartRate <= 50) score += 1;
  else if (params.heartRate <= 90) score += 0;
  else if (params.heartRate <= 110) score += 1;
  else if (params.heartRate <= 130) score += 2;
  else score += 3;

  // Consciousness
  if (params.consciousness === 'alert') score += 0;
  else score += 3;

  let risk: string;
  let action: string;
  if (score >= 7) {
    risk = 'HIGH';
    action = 'Emergency response – continuous monitoring, urgent clinical review, consider ICU transfer';
  } else if (score >= 5) {
    risk = 'MEDIUM-HIGH';
    action = 'Urgent clinical review within 30 minutes. Increase monitoring to minimum hourly.';
  } else if (score >= 3) {
    risk = 'MEDIUM';
    action = 'Urgent ward-based review. Increase monitoring frequency to 4-hourly minimum.';
  } else {
    risk = 'LOW';
    action = 'Continue routine monitoring every 4-6 hours.';
  }

  return { score, risk, action };
}

// ============================================
// Determine STI Classification from clinical features
// ============================================
export function determineClassification(assessment: {
  painOutOfProportion: boolean;
  crepitus: boolean;
  bullae: boolean;
  skinNecrosis: boolean;
  dishwaterDischarge: boolean;
  rapidSpread: boolean;
  fluctuance: boolean;
  systemicSigns: boolean;
  location: string;
  lrinecScore?: number;
}): { classification: string; severity: string; stage: string; urgency: string } {
  // Gas gangrene / Clostridial
  if (assessment.crepitus && (assessment.skinNecrosis || assessment.rapidSpread)) {
    return {
      classification: 'gas_gangrene',
      severity: 'critical',
      stage: 'necrotizing',
      urgency: 'EMERGENCY – OR within 1 hour',
    };
  }

  // Fournier's gangrene
  if (assessment.location === 'perineum' && (assessment.skinNecrosis || assessment.crepitus)) {
    return {
      classification: 'fournier_gangrene',
      severity: 'critical',
      stage: 'necrotizing',
      urgency: 'EMERGENCY – OR within 1 hour',
    };
  }

  // Necrotizing fasciitis
  if (assessment.painOutOfProportion || assessment.bullae || assessment.dishwaterDischarge || assessment.skinNecrosis ||
      (assessment.lrinecScore !== undefined && assessment.lrinecScore >= 8)) {
    const isType2 = !assessment.crepitus; // Type II is monomicrobial, no gas
    return {
      classification: isType2 ? 'necrotizing_fasciitis_type2' : 'necrotizing_fasciitis_type1',
      severity: 'severe',
      stage: assessment.systemicSigns ? 'systemic_sepsis' : 'necrotizing',
      urgency: 'EMERGENCY – Surgical exploration urgently',
    };
  }

  // Abscess
  if (assessment.fluctuance) {
    return {
      classification: 'abscess',
      severity: 'moderate',
      stage: 'suppurative',
      urgency: 'Urgent – same-day I&D',
    };
  }

  // Complicated cellulitis
  if (assessment.systemicSigns || assessment.rapidSpread) {
    return {
      classification: 'complicated_cellulitis',
      severity: 'moderate',
      stage: 'advancing_infection',
      urgency: 'Urgent – IV antibiotics, admission',
    };
  }

  // Simple cellulitis
  return {
    classification: 'simple_cellulitis',
    severity: 'mild',
    stage: 'early_cellulitis',
    urgency: 'Routine – Outpatient oral antibiotics',
  };
}

// ============================================
// Generate recommended lab panel based on severity
// ============================================
export function getRecommendedLabs(severity: string): string[] {
  const baseLabs = ['FBC', 'CRP', 'Blood Glucose', 'Wound Swab MCS'];

  if (severity === 'mild') return baseLabs;

  const moderateLabs = [...baseLabs, 'U&E/Creatinine', 'LFT', 'Blood Culture (×2)', 'ESR', 'Urinalysis'];
  if (severity === 'moderate') return moderateLabs;

  const severeLabs = [...moderateLabs, 'Lactate', 'Procalcitonin', 'ABG', 'Tissue MCS', 'Coagulation Profile', 'D-Dimer', 'HbA1c'];
  if (severity === 'severe') return severeLabs;

  return [...severeLabs, 'Serial Lactate (q4h)', 'Serial CRP', 'Troponin', 'Pro-BNP', 'Cortisol', 'TEG/ROTEM'];
}

// ============================================
// Generate recommended antibiotics based on classification
// ============================================
export function getRecommendedAntibiotics(classification: string, hasDiabetes: boolean, renalImpairment: boolean) {
  const protocols: Record<string, { name: string; dose: string; route: string; frequency: string; duration: string }[]> = {
    simple_cellulitis: [
      { name: 'Flucloxacillin', dose: '500mg', route: 'PO', frequency: '6-hourly', duration: '7-10 days' },
    ],
    complicated_cellulitis: [
      { name: 'Flucloxacillin', dose: '1-2g', route: 'IV', frequency: '6-hourly', duration: '5-7 days IV then step-down' },
      { name: 'Benzylpenicillin', dose: '1.2g (2MU)', route: 'IV', frequency: '6-hourly', duration: '5-7 days' },
    ],
    abscess: [
      { name: 'Flucloxacillin', dose: '500mg-1g', route: 'PO/IV', frequency: '6-hourly', duration: '5-7 days' },
      { name: 'Metronidazole', dose: '400mg', route: 'PO', frequency: '8-hourly', duration: '5-7 days' },
    ],
    necrotizing_fasciitis_type1: [
      { name: 'Meropenem', dose: '1g', route: 'IV', frequency: '8-hourly', duration: '14-21 days' },
      { name: 'Clindamycin', dose: '600-900mg', route: 'IV', frequency: '8-hourly', duration: '14-21 days' },
      { name: 'Vancomycin', dose: '15-20mg/kg', route: 'IV', frequency: '12-hourly', duration: '14-21 days' },
    ],
    necrotizing_fasciitis_type2: [
      { name: 'Meropenem', dose: '1g', route: 'IV', frequency: '8-hourly', duration: '14-21 days' },
      { name: 'Clindamycin', dose: '600-900mg', route: 'IV', frequency: '8-hourly', duration: '14-21 days' },
      { name: 'Vancomycin', dose: '15-20mg/kg', route: 'IV', frequency: '12-hourly', duration: '14-21 days' },
    ],
    gas_gangrene: [
      { name: 'Benzylpenicillin', dose: '2.4g (4MU)', route: 'IV', frequency: '4-hourly', duration: '14-21 days' },
      { name: 'Clindamycin', dose: '900mg', route: 'IV', frequency: '8-hourly', duration: '14-21 days' },
      { name: 'Metronidazole', dose: '500mg', route: 'IV', frequency: '8-hourly', duration: '14-21 days' },
    ],
    fournier_gangrene: [
      { name: 'Meropenem', dose: '1g', route: 'IV', frequency: '8-hourly', duration: '14-21 days' },
      { name: 'Clindamycin', dose: '600-900mg', route: 'IV', frequency: '8-hourly', duration: '14-21 days' },
      { name: 'Vancomycin', dose: '15-20mg/kg', route: 'IV', frequency: '12-hourly', duration: '14-21 days' },
    ],
  };

  let antibiotics = protocols[classification] || protocols.simple_cellulitis;

  // Add metronidazole for diabetics
  if (hasDiabetes && !antibiotics.find(a => a.name === 'Metronidazole')) {
    antibiotics = [...antibiotics, { name: 'Metronidazole', dose: '500mg', route: 'IV', frequency: '8-hourly', duration: 'Course dependent' }];
  }

  // Add renal adjustment notes
  if (renalImpairment) {
    antibiotics = antibiotics.map(a => ({
      ...a,
      dose: a.name === 'Meropenem' ? '500mg-1g (adjust for GFR)' :
            a.name === 'Vancomycin' ? 'Per trough levels (extend interval)' :
            a.dose,
    }));
  }

  return antibiotics;
}
