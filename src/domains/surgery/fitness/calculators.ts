/**
 * The fitness engine's calculators. Pure.
 *
 * Reused, not re-implemented: CKD-EPI 2021 and Cockcroft–Gault
 * (calculators/engine/calculationEngine.calculateGFR), Caprini
 * (calculationEngine.calculateCapriniScore), BMI / ideal / adjusted body weight
 * (calculationEngine). New here: bedside Schwartz, KDIGO AKI staging, RCRI,
 * STOP-Bang, ARISCAT, ISTH overt DIC, WIfI, D-dimer and lipid unit handling.
 */
import { calculateGFR, type CKDStage } from '../../calculators/engine/calculationEngine';
import { bedsideSchwartzExact } from '../../renal/egfr';

const r1 = (n: number) => Math.round(n * 10) / 10;

// ── Kidney ───────────────────────────────────────────────────────────────

export const CREATININE_UMOL_PER_MGDL = 88.4;

/** Bedside Schwartz 2009: 0.413 × height (cm) / creatinine (mg/dL). */
export function bedsideSchwartz(heightCm: number, creatinineUmolL: number): number | null {
  if (!(heightCm > 0) || !(creatinineUmolL > 0)) return null;
  const v = bedsideSchwartzExact(heightCm, creatinineUmolL / CREATININE_UMOL_PER_MGDL);
  return v == null ? null : r1(v);
}

export function ckdStageOf(gfr: number): CKDStage {
  if (gfr >= 90) return 'G1';
  if (gfr >= 60) return 'G2';
  if (gfr >= 45) return 'G3a';
  if (gfr >= 30) return 'G3b';
  if (gfr >= 15) return 'G4';
  return 'G5';
}

export interface RenalCalc {
  egfr: number | null;
  method: 'CKD-EPI 2021' | 'Bedside Schwartz 2009' | null;
  stage: CKDStage | null;
  crcl: number | null;
  note: string[];
}

/** eGFR by age: Schwartz under 18 (needs height), CKD-EPI 2021 from 18; Cockcroft–Gault CrCl for dosing in adults with a weight. */
export function renalFunction(i: { ageYears: number | null; sex: 'male' | 'female' | null; creatinineUmolL: number | null; heightCm?: number | null; weightKg?: number | null }): RenalCalc {
  const note: string[] = [];
  if (i.creatinineUmolL == null || i.ageYears == null) return { egfr: null, method: null, stage: null, crcl: null, note };
  if (i.ageYears < 18) {
    note.push('CKD-EPI is not used under 18 (KDIGO 2024 PP 1.2.4.3: validated paediatric equations).');
    if (i.ageYears < 1) note.push('Bedside Schwartz was derived in children aged 1–16; in infants creatinine reflects the mother\'s for the first days and normal GFR is lower — interpret with neonatal ranges.');
    const e = i.heightCm ? bedsideSchwartz(i.heightCm, i.creatinineUmolL) : null;
    if (e == null) note.push('Height is needed for the bedside Schwartz eGFR.');
    return { egfr: e, method: e == null ? null : 'Bedside Schwartz 2009', stage: e == null ? null : ckdStageOf(e), crcl: null, note };
  }
  // Nothing is assumed (owner, 26 Dec): no sex recorded, no eGFR.
  if (!i.sex) {
    note.push('Sex not recorded: no eGFR (the equation differs for men and women). Record the sex, or enter the lab\'s eGFR.');
    return { egfr: null, method: null, stage: null, crcl: null, note };
  }
  const sex = i.sex;
  const g = calculateGFR({ creatinine: i.creatinineUmolL, creatinineUnit: 'umol/L', ageYears: i.ageYears, sex, weightKg: i.weightKg ?? undefined });
  if (!g) return { egfr: null, method: null, stage: null, crcl: null, note };
  return { egfr: g.gfrCKDEPI, method: 'CKD-EPI 2021', stage: g.ckdStage, crcl: g.gfrCockcroftGault, note };
}

/** KDIGO 2012 AKI stage from a current and a baseline creatinine (µmol/L). */
export function akiStage(currentUmolL: number, baselineUmolL: number, riseWithin48hUmolL?: number | null): 0 | 1 | 2 | 3 {
  if (!(currentUmolL > 0) || !(baselineUmolL > 0)) return 0;
  const ratio = currentUmolL / baselineUmolL;
  if (ratio >= 3 || currentUmolL >= 353.6) return 3;
  if (ratio >= 2) return 2;
  if (ratio >= 1.5 || (riseWithin48hUmolL != null && riseWithin48hUmolL >= 26.5)) return 1;
  return 0;
}

// ── Cardiac ──────────────────────────────────────────────────────────────

export interface RcriInput { highRiskSurgery: boolean; ihd: boolean; heartFailure: boolean; cerebrovascular: boolean; insulin: boolean; creatinineUmolL: number | null }

/** Lee 1999. Creatinine >2.0 mg/dL = >176.8 µmol/L. */
export function rcri(i: RcriInput): { score: number; items: string[] } {
  const items: string[] = [];
  if (i.highRiskSurgery) items.push('High-risk surgery (intraperitoneal, intrathoracic or suprainguinal vascular)');
  if (i.ihd) items.push('Ischaemic heart disease');
  if (i.heartFailure) items.push('Heart failure');
  if (i.cerebrovascular) items.push('Cerebrovascular disease');
  if (i.insulin) items.push('Insulin-treated diabetes');
  if (i.creatinineUmolL != null && i.creatinineUmolL > 176.8) items.push('Creatinine >2.0 mg/dL (177 µmol/L)');
  return { score: items.length, items };
}

// ── Respiratory ──────────────────────────────────────────────────────────

export function stopBang(i: { snoring?: boolean | null; tired?: boolean | null; observedApnoea?: boolean | null; hypertension?: boolean | null; bmi?: number | null; ageYears?: number | null; neckOver40?: boolean | null; male?: boolean | null }): { score: number; answered: number; band: 'low' | 'intermediate' | 'high' } {
  const items = [i.snoring, i.tired, i.observedApnoea, i.hypertension, i.bmi == null ? null : i.bmi > 35, i.ageYears == null ? null : i.ageYears > 50, i.neckOver40, i.male];
  const answered = items.filter(v => v != null).length;
  const score = items.filter(v => v === true).length;
  const stop = [i.snoring, i.tired, i.observedApnoea, i.hypertension].filter(v => v === true).length;
  let band: 'low' | 'intermediate' | 'high' = score >= 5 ? 'high' : score >= 3 ? 'intermediate' : 'low';
  if (band === 'intermediate' && stop >= 2 && (i.male || (i.bmi != null && i.bmi > 35) || i.neckOver40)) band = 'high';
  return { score, answered, band };
}

export interface AriscatInput { ageYears: number; spo2: number | null; respiratoryInfectionLastMonth: boolean; hbGdl: number | null; upperAbdominal: boolean; intrathoracic: boolean; durationMin: number | null; emergency: boolean }

/** Canet 2010. */
export function ariscat(i: AriscatInput): { score: number; band: 'low' | 'intermediate' | 'high'; missing: string[] } {
  let s = 0; const missing: string[] = [];
  if (i.ageYears > 80) s += 16; else if (i.ageYears > 50) s += 3;
  if (i.spo2 == null) missing.push('SpO₂'); else if (i.spo2 <= 90) s += 24; else if (i.spo2 <= 95) s += 8;
  if (i.respiratoryInfectionLastMonth) s += 17;
  if (i.hbGdl == null) missing.push('Hb'); else if (i.hbGdl <= 10) s += 11;
  if (i.intrathoracic) s += 24; else if (i.upperAbdominal) s += 15;
  if (i.durationMin == null) missing.push('expected duration'); else if (i.durationMin > 180) s += 23; else if (i.durationMin >= 120) s += 16;
  if (i.emergency) s += 8;
  return { score: s, band: s >= 45 ? 'high' : s >= 26 ? 'intermediate' : 'low', missing };
}

// ── Coagulation ──────────────────────────────────────────────────────────

/** D-dimer units: everything to mg/L FEU (= µg/mL FEU). DDU × 2 is approximate (true ratio ≈ 1.74). */
export function ddimerToMgLFeu(value: number, unit: string): { value: number; approximate: boolean } | null {
  const u = unit.toLowerCase().replace(/\s+/g, '').replace(/µ|μ/g, 'u');
  const ddu = /ddu/.test(u);
  const base = u.replace(/feu|ddu|\(|\)/g, '');
  const f: Record<string, number> = { 'mg/l': 1, 'ug/ml': 1, 'ng/ml': 0.001, 'ug/l': 0.001, 'mg/dl': 10 };
  const k = f[base];
  if (k == null) return null;
  const v = value * k * (ddu ? 2 : 1);
  return { value: Math.round(v * 1000) / 1000, approximate: ddu };
}

/** Age-adjusted D-dimer cut-off in mg/L FEU: age × 10 µg/L above 50, else 0.5. */
export function ddimerCutoff(ageYears: number | null): number {
  if (ageYears != null && ageYears > 50) return Math.round(ageYears * 10) / 1000;
  return 0.5;
}

export interface DicInput { plt: number | null; ddimerMgL: number | null; ptProlongationS: number | null; fibrinogen: number | null; ddimerUln?: number }

/**
 * ISTH overt DIC (Taylor 2001). The original paper does not define "moderate"
 * and "strong" D-dimer rises; this engine uses ≥ upper limit to 4× = 2 points,
 * above 4× = 3 points (a published local convention: owner to confirm).
 */
export function isthDic(i: DicInput): { score: number; complete: boolean; overt: boolean } | null {
  if (i.plt == null || i.ddimerMgL == null || i.ptProlongationS == null || i.fibrinogen == null) return null;
  const uln = i.ddimerUln ?? 0.5;
  let s = 0;
  s += i.plt < 50 ? 2 : i.plt <= 100 ? 1 : 0;
  s += i.ddimerMgL > 4 * uln ? 3 : i.ddimerMgL >= uln ? 2 : 0;
  s += i.ptProlongationS > 6 ? 2 : i.ptProlongationS >= 3 ? 1 : 0;
  s += i.fibrinogen < 1 ? 1 : 0;
  return { score: s, complete: true, overt: s >= 5 };
}

// ── Lipids ───────────────────────────────────────────────────────────────

export const CHOL_MGDL_PER_MMOL = 38.67;
export const TG_MGDL_PER_MMOL = 88.57;

export function cholToMmol(value: number, unit: string): number { return /mg/i.test(unit) ? Math.round((value / CHOL_MGDL_PER_MMOL) * 100) / 100 : value; }
export function tgToMmol(value: number, unit: string): number { return /mg/i.test(unit) ? Math.round((value / TG_MGDL_PER_MMOL) * 100) / 100 : value; }

/** LDL (mmol/L): Friedewald when TG <4.5 mmol/L, else Sampson (to TG ~9 mmol/L), else not calculable. */
export function calcLdl(tc: number, hdl: number, tg: number): { value: number | null; method: 'Friedewald' | 'Sampson' | null } {
  if (tg < 4.5) return { value: Math.round((tc - hdl - tg / 2.2) * 100) / 100, method: 'Friedewald' };
  if (tg <= 9.0) {
    const TC = tc * CHOL_MGDL_PER_MMOL, HDL = hdl * CHOL_MGDL_PER_MMOL, TG = tg * TG_MGDL_PER_MMOL, NON = TC - HDL;
    const ldl = TC / 0.948 - HDL / 0.971 - (TG / 8.56 + (TG * NON) / 2140 - (TG * TG) / 16100) - 9.44;
    return { value: Math.round((ldl / CHOL_MGDL_PER_MMOL) * 100) / 100, method: 'Sampson' };
  }
  return { value: null, method: null };
}

// ── WIfI (Mills 2014) ────────────────────────────────────────────────────

export type WifiGrade = 0 | 1 | 2 | 3;

/** Ischaemia grade; toe pressure / TcPO2 decide when present (and always when ABI is non-compressible). */
export function wifiIschaemia(i: { abi?: number | null; anklePressure?: number | null; toePressure?: number | null; tcpo2?: number | null; nonCompressible?: boolean }): WifiGrade | null {
  const tp = i.toePressure ?? i.tcpo2;
  if (tp != null) return tp >= 60 ? 0 : tp >= 40 ? 1 : tp >= 30 ? 2 : 3;
  if (i.nonCompressible || (i.abi != null && i.abi > 1.3)) return null;
  if (i.abi != null) return i.abi >= 0.8 ? 0 : i.abi >= 0.6 ? 1 : i.abi >= 0.4 ? 2 : 3;
  if (i.anklePressure != null) return i.anklePressure > 100 ? 0 : i.anklePressure >= 70 ? 1 : i.anklePressure >= 50 ? 2 : 3;
  return null;
}

// [W][I] → four letters for fI 0..3. VL=1 L=2 M=3 H=4. (Mills 2014 Table 4/5, as reproduced on PMC8202158.)
const AMP: string[][] = [
  ['VL VL L M', 'VL L M H', 'L L M H', 'L M M H'],
  ['VL VL L M', 'VL L M H', 'L M H H', 'M M H H'],
  ['L L M H', 'M M H H', 'M H H H', 'H H H H'],
  ['M M H H', 'H H H H', 'H H H H', 'H H H H'],
];
const REVASC: string[][] = [
  ['VL VL VL VL', 'VL L L M', 'L L M M', 'M H H H'],
  ['VL VL VL VL', 'L M M M', 'M H H H', 'H H H H'],
  ['VL VL VL VL', 'M M H H', 'H H H H', 'H H H H'],
  ['VL VL VL VL', 'M M M H', 'H H H H', 'H H H H'],
];
const STAGE: Record<string, 1 | 2 | 3 | 4> = { VL: 1, L: 2, M: 3, H: 4 };
const WORD: Record<string, string> = { VL: 'very low', L: 'low', M: 'moderate', H: 'high' };

export function wifiStage(w: WifiGrade, i: WifiGrade, fi: WifiGrade): { stage: 1 | 2 | 3 | 4; amputationRisk: string; revascBenefit: string } {
  const a = AMP[w][i].split(' ')[fi];
  const b = REVASC[w][i].split(' ')[fi];
  return { stage: STAGE[a], amputationRisk: WORD[a], revascBenefit: WORD[b] };
}

/** IWGDF/IDSA infection grade 1–4 → WIfI foot-infection grade 0–3. */
export const fiFromIwgdf = (g: 1 | 2 | 3 | 4): WifiGrade => (g - 1) as WifiGrade;

// ── Staleness ────────────────────────────────────────────────────────────

export const DAY_MS = 86_400_000;

export function ageInDays(at: string | undefined, now: string): number | null {
  if (!at) return null;
  const t = new Date(at).getTime(); const n = new Date(now).getTime();
  if (!Number.isFinite(t) || !Number.isFinite(n)) return null;
  return Math.max(0, Math.floor((n - t) / DAY_MS));
}
