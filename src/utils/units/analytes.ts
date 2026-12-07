/**
 * ONE table of the units a clinician may type a value in, per analyte or
 * measurement, with the exact factor to the canonical unit.
 *
 * The canonical unit of each analyte is the unit the patient record already
 * stores it in (clinician-assistant/services/engine/referenceRanges.ts, via
 * engine/units.ts UNIT_RULES, which reads its factors from here), and the SI
 * unit most Nigerian laboratories report. So "canonical" never changes the
 * meaning of a stored value.
 *
 * Factors come from molar masses (IUPAC 2021 standard atomic weights) unless
 * marked as a definition. A factor F means: value in this unit × F = value in
 * the canonical unit.
 *
 * Pure: no storage, no React. The remembered choice per analyte is in
 * ./preferences.ts.
 */

export type AnalyteId =
  | 'urea' | 'creatinine' | 'glucose' | 'hb' | 'albumin' | 'totalProtein' | 'bilirubin'
  | 'calcium' | 'magnesium' | 'phosphate' | 'uricAcid' | 'cholesterol' | 'triglyceride' | 'lactate' | 'crp'
  | 'weight' | 'height' | 'temperature';

export interface UnitDef {
  /** The unit as shown and as remembered ("BUN mg/dL", "µmol/L"). */
  id: string;
  /** value (this unit) → canonical. */
  toCanonical: (v: number) => number;
  /** canonical → value (this unit). */
  fromCanonical: (v: number) => number;
  /** Decimals to show a value in this unit (prefill, record values, a converted box). */
  decimals: number;
  /** A one-line note on the unit, for a tooltip. */
  note?: string;
}

export interface AnalyteUnits {
  id: AnalyteId;
  label: string;
  /** The stored unit (first of `units`). */
  canonical: string;
  units: UnitDef[];
}

const linear = (id: string, factor: number, decimals: number, note?: string): UnitDef => ({
  id, decimals, note,
  toCanonical: v => v * factor,
  fromCanonical: v => v / factor,
});

// ── Molar-mass factors (mg/dL per mmol/L = g/mol ÷ 10) ─────────────────────
/** Urea CO(NH2)2, 60.06 g/mol: 1 mmol/L = 6.006 mg/dL urea. */
export const UREA_MGDL_PER_MMOL = 6.006;
/**
 * Blood urea NITROGEN: each urea carries 2 N (2 × 14.007 = 28.014 g/mol), so
 * 1 mmol/L urea = 2.8014 mg/dL BUN (often rounded to 2.8). BUN mg/dL is
 * a different number from urea mg/dL for the same blood (ratio 60.06 / 28.014 = 2.14).
 */
export const BUN_MGDL_PER_MMOL = 2.8014;
/** Creatinine, 113.12 g/mol: 1 mg/dL = 88.4 µmol/L (the factor KDIGO and labs use). */
export const CREATININE_UMOL_PER_MGDL = 88.4;
/** Glucose C6H12O6, 180.16 g/mol: 1 mmol/L = 18.016 mg/dL. */
export const GLUCOSE_MGDL_PER_MMOL = 18.016;
/** Bilirubin, 584.66 g/mol: 1 mg/dL = 17.1 µmol/L. */
export const BILIRUBIN_UMOL_PER_MGDL = 17.1;
/** Calcium, 40.078 g/mol: 1 mmol/L = 4.008 mg/dL. Divalent: 1 mEq/L = 0.5 mmol/L. */
export const CALCIUM_MGDL_PER_MMOL = 4.008;
/** Magnesium, 24.305 g/mol: 1 mmol/L = 2.431 mg/dL. Divalent: 1 mEq/L = 0.5 mmol/L. */
export const MAGNESIUM_MGDL_PER_MMOL = 2.431;
/** Phosphate reported as phosphorus, 30.974 g/mol: 1 mmol/L = 3.097 mg/dL. */
export const PHOSPHATE_MGDL_PER_MMOL = 3.097;
/** Uric acid, 168.11 g/mol: 1 mg/dL = 59.48 µmol/L. */
export const URIC_ACID_UMOL_PER_MGDL = 59.48;
/** Cholesterol, 386.65 g/mol: 1 mmol/L = 38.67 mg/dL. */
export const CHOLESTEROL_MGDL_PER_MMOL = 38.67;
/** Triglyceride (as triolein), 885.7 g/mol: 1 mmol/L = 88.57 mg/dL. */
export const TRIGLYCERIDE_MGDL_PER_MMOL = 88.57;
/** Lactate, 90.08 g/mol: 1 mmol/L = 9.008 mg/dL. */
export const LACTATE_MGDL_PER_MMOL = 9.008;
/** CRP: 1 mg/dL = 10 mg/L (definition). */
export const CRP_MGL_PER_MGDL = 10;
/** Pound, by definition (international yard and pound agreement, 1959). */
export const KG_PER_LB = 0.45359237;
/** Inch, by definition. */
export const CM_PER_IN = 2.54;

export const ANALYTE_UNITS: Record<AnalyteId, AnalyteUnits> = {
  urea: { id: 'urea', label: 'Urea', canonical: 'mmol/L', units: [
    linear('mmol/L', 1, 1),
    linear('BUN mg/dL', 1 / BUN_MGDL_PER_MMOL, 0, 'Blood urea nitrogen (US reports). 1 mmol/L urea = 2.8 mg/dL BUN'),
    linear('mg/dL', 1 / UREA_MGDL_PER_MMOL, 0, 'Urea (not BUN) in mg/dL. 1 mmol/L = 6.0 mg/dL'),
  ] },
  creatinine: { id: 'creatinine', label: 'Creatinine', canonical: 'µmol/L', units: [
    linear('µmol/L', 1, 0),
    linear('mg/dL', CREATININE_UMOL_PER_MGDL, 2, '1 mg/dL = 88.4 µmol/L'),
  ] },
  glucose: { id: 'glucose', label: 'Glucose', canonical: 'mmol/L', units: [
    linear('mmol/L', 1, 1),
    linear('mg/dL', 1 / GLUCOSE_MGDL_PER_MMOL, 0, '1 mmol/L = 18 mg/dL'),
  ] },
  hb: { id: 'hb', label: 'Haemoglobin', canonical: 'g/dL', units: [
    linear('g/dL', 1, 1),
    linear('g/L', 0.1, 0, '10 g/L = 1 g/dL'),
  ] },
  albumin: { id: 'albumin', label: 'Albumin', canonical: 'g/L', units: [
    linear('g/L', 1, 0),
    linear('g/dL', 10, 1, '1 g/dL = 10 g/L'),
  ] },
  totalProtein: { id: 'totalProtein', label: 'Total protein', canonical: 'g/L', units: [
    linear('g/L', 1, 0),
    linear('g/dL', 10, 1, '1 g/dL = 10 g/L'),
  ] },
  bilirubin: { id: 'bilirubin', label: 'Bilirubin', canonical: 'µmol/L', units: [
    linear('µmol/L', 1, 0),
    linear('mg/dL', BILIRUBIN_UMOL_PER_MGDL, 1, '1 mg/dL = 17.1 µmol/L'),
  ] },
  calcium: { id: 'calcium', label: 'Calcium', canonical: 'mmol/L', units: [
    linear('mmol/L', 1, 2),
    linear('mg/dL', 1 / CALCIUM_MGDL_PER_MMOL, 1, '1 mmol/L = 4.0 mg/dL'),
    linear('mEq/L', 0.5, 1, 'Calcium is divalent: 1 mEq/L = 0.5 mmol/L'),
  ] },
  magnesium: { id: 'magnesium', label: 'Magnesium', canonical: 'mmol/L', units: [
    linear('mmol/L', 1, 2),
    linear('mg/dL', 1 / MAGNESIUM_MGDL_PER_MMOL, 1, '1 mmol/L = 2.4 mg/dL'),
    linear('mEq/L', 0.5, 1, 'Magnesium is divalent: 1 mEq/L = 0.5 mmol/L'),
  ] },
  phosphate: { id: 'phosphate', label: 'Phosphate', canonical: 'mmol/L', units: [
    linear('mmol/L', 1, 2),
    linear('mg/dL', 1 / PHOSPHATE_MGDL_PER_MMOL, 1, 'As phosphorus: 1 mmol/L = 3.1 mg/dL'),
  ] },
  uricAcid: { id: 'uricAcid', label: 'Uric acid', canonical: 'µmol/L', units: [
    linear('µmol/L', 1, 0),
    linear('mg/dL', URIC_ACID_UMOL_PER_MGDL, 1, '1 mg/dL = 59.5 µmol/L'),
  ] },
  cholesterol: { id: 'cholesterol', label: 'Cholesterol', canonical: 'mmol/L', units: [
    linear('mmol/L', 1, 1),
    linear('mg/dL', 1 / CHOLESTEROL_MGDL_PER_MMOL, 0, '1 mmol/L = 38.67 mg/dL'),
  ] },
  triglyceride: { id: 'triglyceride', label: 'Triglycerides', canonical: 'mmol/L', units: [
    linear('mmol/L', 1, 1),
    linear('mg/dL', 1 / TRIGLYCERIDE_MGDL_PER_MMOL, 0, '1 mmol/L = 88.57 mg/dL'),
  ] },
  lactate: { id: 'lactate', label: 'Lactate', canonical: 'mmol/L', units: [
    linear('mmol/L', 1, 1),
    linear('mg/dL', 1 / LACTATE_MGDL_PER_MMOL, 0, '1 mmol/L = 9.0 mg/dL'),
  ] },
  crp: { id: 'crp', label: 'CRP', canonical: 'mg/L', units: [
    linear('mg/L', 1, 0),
    linear('mg/dL', CRP_MGL_PER_MGDL, 1, '1 mg/dL = 10 mg/L'),
  ] },
  weight: { id: 'weight', label: 'Weight', canonical: 'kg', units: [
    linear('kg', 1, 1),
    linear('lb', KG_PER_LB, 1, '1 lb = 0.4536 kg'),
  ] },
  height: { id: 'height', label: 'Height', canonical: 'cm', units: [
    linear('cm', 1, 0),
    linear('in', CM_PER_IN, 1, '1 in = 2.54 cm'),
  ] },
  temperature: { id: 'temperature', label: 'Temperature', canonical: '°C', units: [
    linear('°C', 1, 1),
    { id: '°F', decimals: 1, toCanonical: f => ((f - 32) * 5) / 9, fromCanonical: c => (c * 9) / 5 + 32, note: '°C = (°F − 32) × 5/9' },
  ] },
};

/** The units offered for an analyte, canonical first. */
export const unitsOf = (a: AnalyteId): string[] => ANALYTE_UNITS[a].units.map(u => u.id);
export const canonicalUnit = (a: AnalyteId): string => ANALYTE_UNITS[a].canonical;

/** A unit of an analyte, matched leniently ("umol/l" = "µmol/L"); undefined when not one of its units. */
export function unitDef(a: AnalyteId, unit: string | undefined | null): UnitDef | undefined {
  const units = ANALYTE_UNITS[a].units;
  if (!unit) return undefined;
  const key = normUnit(unit);
  return units.find(u => normUnit(u.id) === key);
}
export const isUnitOf = (a: AnalyteId, unit: string | undefined | null) => !!unitDef(a, unit);

/**
 * A unit string normalised for comparison: lower case, single spaces, and the
 * micro sign (U+00B5), the Greek mu (U+03BC) and a plain "u" all read as "u",
 * so "µmol/L", "μmol/L" and "umol/l" are one unit. Compare unit strings with
 * this (or unitDef) rather than against one literal spelling of micro.
 */
export const normaliseUnitText = (u: string): string =>
  String(u ?? '').trim().toLowerCase().replace(/µ|μ/g, 'u').replace(/\s+/g, ' ').replace(/^deg ?/, '°');
const normUnit = normaliseUnitText;
/**
 * Whether a unit string is micromolar, in any spelling of micro ("µmol/L"
 * with the micro sign, "μmol/L" with the Greek mu, "umol/L", "UMOL/L").
 */
export const isMicromolUnit = (u: string | undefined | null): boolean => !!u && normaliseUnitText(u).includes('umol');

function need(a: AnalyteId, unit: string): UnitDef {
  const d = unitDef(a, unit);
  if (!d) throw new Error(`"${unit}" is not a unit of ${ANALYTE_UNITS[a].label}`);
  return d;
}

/** A value in `unit` → the canonical unit. Exact (no rounding). */
export const toCanonical = (a: AnalyteId, value: number, unit: string): number => need(a, unit).toCanonical(value);
/** A canonical value → `unit`. Exact (no rounding). */
export const fromCanonical = (a: AnalyteId, value: number, unit: string): number => need(a, unit).fromCanonical(value);
/** A value from one unit to another. Identity when the units are the same (no float noise). */
export function convertUnit(a: AnalyteId, value: number, from: string, to: string): number {
  const f = need(a, from);
  const t = need(a, to);
  return f === t ? value : t.fromCanonical(f.toCanonical(value));
}
export const unitDecimals = (a: AnalyteId, unit: string): number => unitDef(a, unit)?.decimals ?? 2;

export const roundTo = (v: number, decimals: number): number => {
  const m = 10 ** decimals;
  return Math.round(v * m) / m;
};

/** A value shown in `unit` at that unit's decimals ("11.2"). */
export const formatIn = (a: AnalyteId, canonicalValue: number, unit: string): string =>
  String(roundTo(fromCanonical(a, canonicalValue, unit), unitDecimals(a, unit)));

/**
 * A typed value moved to another unit when the clinician switches the
 * selector, at the new unit's decimals. Text that is not a plain number
 * ("", "<5", "haemolysed") is returned as it was.
 */
export function convertText(a: AnalyteId, text: string, from: string, to: string): string {
  const t = String(text ?? '').trim();
  if (!t || !/^-?\d+(\.\d+)?$/.test(t) || from === to) return text;
  return String(roundTo(convertUnit(a, parseFloat(t), from, to), unitDecimals(a, to)));
}

/**
 * Typed text in the unit a formula was written for, unrounded, for passing a
 * calculator's existing input. Returned unchanged when the units are the same
 * (so a calculator given its own unit sees exactly what was typed, and gives
 * exactly the result it gave before) or when the text is not a plain number
 * (so the calculator's own validation still sees it).
 */
export function textInUnit(a: AnalyteId, text: string, from: string, to: string): string {
  const t = String(text ?? '').trim();
  if (!t || !/^-?(\d+\.?\d*|\.\d+)$/.test(t) || unitDef(a, from) === unitDef(a, to)) return text;
  // 12 significant figures: no float noise (61 g/L is 6.1 g/dL, not 6.1000000000000005).
  return String(Number(convertUnit(a, parseFloat(t), from, to).toPrecision(12)));
}

/**
 * Whether two values of an analyte differ when both are shown in `unit` at
 * that unit's precision: "beyond rounding". Both values are canonical.
 */
export const differsInUnit = (a: AnalyteId, canonicalA: number, canonicalB: number, unit: string): boolean => {
  const d = unitDecimals(a, unit);
  return roundTo(fromCanonical(a, canonicalA, unit), d) !== roundTo(fromCanonical(a, canonicalB, unit), d);
};
