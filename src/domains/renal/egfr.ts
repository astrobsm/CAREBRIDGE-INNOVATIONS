/**
 * eGFR: the one implementation for the whole app (owner decision 26 Dec 2026).
 *
 *  - Age 18 and over: CKD-EPI 2021, the race-free equation (Inker et al.,
 *    NEJM 2021;385:1737-49; KDIGO 2024), from creatinine, age and sex.
 *  - Under 18: bedside Schwartz 2009 (0.413 x height cm / creatinine mg/dL;
 *    Schwartz et al., JASN 2009;20:629-37). It needs height: with no height
 *    there is no figure, and the caller asks for height.
 *  - A missing input gives no figure. Nothing is assumed (no default sex, no
 *    default age).
 *  - A lab-reported eGFR typed by the clinician wins over the calculated one
 *    (resolveEgfr), and is labelled "from lab".
 *
 * Creatinine clearance (Cockcroft-Gault) for drug and enoxaparin dosing is a
 * different quantity and is NOT computed here.
 *
 * Older copies (calculationEngine.calculateGFR, clinicalCalculators.egfrCkdEpi,
 * engine/modules/renal.ckdEpi2021, mdt/currentMeds.ckdEpi2021,
 * investigationRequestService.calculateEGFR, gfrCalculationService and
 * gfrDosingService calculateCKDEPI, fitness bedsideSchwartz,
 * investigationLabService.calculateEGFR) now call these functions.
 */

export const CREATININE_UMOL_PER_MGDL = 88.4;

export type EgfrSex = 'male' | 'female';
export type EgfrMethod = 'CKD-EPI 2021' | 'Bedside Schwartz';
export type EgfrMissing = 'creatinine' | 'age' | 'sex' | 'height';
export type CreatinineUnit = 'mg/dL' | 'umol/L';

const r1 = (n: number) => Math.round(n * 10) / 10;
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** 'male' | 'female' from the many spellings in the app's records; anything else is unknown. */
export function egfrSex(raw: unknown): EgfrSex | null {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'f' || s.includes('female') || s === 'woman' || s === 'girl') return 'female';
  if (s === 'm' || s === 'male' || s.endsWith('-male') || s === 'man' || s === 'boy') return 'male';
  return null;
}

/** Creatinine in mg/dL from a value and its unit (µmol/L spelt any common way). */
export function creatinineMgDl(value: number | null | undefined, unit: string | null | undefined): number | null {
  if (!positive(value)) return null;
  const u = String(unit ?? 'mg/dL').toLowerCase().replace(/\s/g, '');
  const micro = /^(u|µ|μ)mol\/l$/.test(u) || u === 'umol' || u === 'µmol' || u === 'μmol';
  return micro ? value / CREATININE_UMOL_PER_MGDL : value;
}

/**
 * CKD-EPI 2021, unrounded, creatinine in mg/dL. No age limit is applied here:
 * callers that may see a child use estimateEgfr, which switches to Schwartz.
 */
export function ckdEpi2021Exact(creatMgDl: number, ageYears: number, sex: EgfrSex): number | null {
  if (!positive(creatMgDl) || !positive(ageYears)) return null;
  const female = sex === 'female';
  const k = female ? 0.7 : 0.9;
  const a = female ? -0.241 : -0.302;
  const ratio = creatMgDl / k;
  const v = 142
    * Math.pow(Math.min(ratio, 1), a)
    * Math.pow(Math.max(ratio, 1), -1.2)
    * Math.pow(0.9938, ageYears)
    * (female ? 1.012 : 1);
  return Number.isFinite(v) ? v : null;
}

/** Bedside Schwartz 2009, unrounded: 0.413 x height (cm) / creatinine (mg/dL). */
export function bedsideSchwartzExact(heightCm: number, creatMgDl: number): number | null {
  if (!positive(heightCm) || !positive(creatMgDl)) return null;
  return (0.413 * heightCm) / creatMgDl;
}

export interface EgfrInputs {
  creatinine?: number | null;
  /** Unit of `creatinine` (default mg/dL). */
  creatinineUnit?: string | null;
  ageYears?: number | null;
  sex?: unknown;
  heightCm?: number | null;
}

export interface EgfrEstimate {
  /** mL/min/1.73m², one decimal; null when any needed input is missing. */
  value: number | null;
  method: EgfrMethod | null;
  /** What is needed for a figure (empty when there is one). */
  missing: EgfrMissing[];
  /** A short caution for the clinician, if any. */
  note?: string;
}

/** The calculated eGFR by age: CKD-EPI 2021 from 18, bedside Schwartz under 18. */
export function estimateEgfr(i: EgfrInputs): EgfrEstimate {
  const missing: EgfrMissing[] = [];
  const cr = creatinineMgDl(i.creatinine ?? null, i.creatinineUnit ?? 'mg/dL');
  if (cr == null) missing.push('creatinine');
  const age = typeof i.ageYears === 'number' && Number.isFinite(i.ageYears) && i.ageYears >= 0 ? i.ageYears : null;
  if (age == null) missing.push('age');
  if (age != null && age < 18) {
    if (!positive(i.heightCm)) missing.push('height');
    if (missing.length || cr == null) return { value: null, method: null, missing };
    const v = bedsideSchwartzExact(i.heightCm as number, cr);
    const note = age < 1
      ? 'Bedside Schwartz was derived in children aged 1-16; in infants interpret with neonatal ranges.'
      : undefined;
    return { value: v == null ? null : r1(v), method: v == null ? null : 'Bedside Schwartz', missing: [], note };
  }
  const sex = egfrSex(i.sex);
  if (sex == null) missing.push('sex');
  if (missing.length || cr == null || age == null || sex == null) return { value: null, method: null, missing };
  const v = ckdEpi2021Exact(cr, age, sex);
  return { value: v == null ? null : r1(v), method: v == null ? null : 'CKD-EPI 2021', missing: [] };
}

export type EgfrSource = 'lab' | 'calculated';

export interface ResolvedEgfr {
  value: number | null;
  source: EgfrSource | null;
  method: EgfrMethod | null;
  missing: EgfrMissing[];
}

/** A typed lab eGFR wins; otherwise the calculated one; otherwise nothing. */
export function resolveEgfr(labEgfr: number | null | undefined, inputs: EgfrInputs): ResolvedEgfr {
  const est = estimateEgfr(inputs);
  if (positive(labEgfr)) return { value: labEgfr, source: 'lab', method: null, missing: est.missing };
  return { value: est.value, source: est.value == null ? null : 'calculated', method: est.method, missing: est.missing };
}

/**
 * The calculated eGFR as a number answer (89.7), or undefined when an input
 * is missing. For question lists whose eGFR box fills from the creatinine.
 * A height typed in the review beats the record's.
 */
export function egfrAnswer(
  creatinine: number | null | undefined, unit: string,
  ctx: { ageYears?: number | null; sex?: unknown; heightCm?: number | null } | undefined,
  heightCm?: number | null,
): number | undefined {
  const est = estimateEgfr({
    creatinine, creatinineUnit: unit, ageYears: ctx?.ageYears ?? null, sex: ctx?.sex,
    heightCm: heightCm ?? ctx?.heightCm ?? null,
  });
  return est.value ?? undefined;
}

const MISSING_LABEL: Record<EgfrMissing, string> = {
  creatinine: 'creatinine', age: 'age', sex: 'sex', height: 'height (needed under 18)',
};

/** "Needs creatinine and age" — the plain sentence for a missing figure. */
export function egfrMissingText(missing: EgfrMissing[]): string {
  if (!missing.length) return '';
  const names = missing.map(m => MISSING_LABEL[m]);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `Needs ${list}`;
}
