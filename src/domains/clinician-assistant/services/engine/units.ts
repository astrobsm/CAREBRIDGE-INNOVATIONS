/**
 * Unit normalisation. Laboratory reports arrive in SI or conventional units
 * depending on the issuing laboratory; every analyte is converted to a single
 * canonical unit before interpretation so the rule engine never has to branch
 * on units.
 *
 * The mass-to-molar factors come from the one selectable-units table
 * (src/utils/units/analytes.ts), so a typed value and a parsed report are
 * converted with the same numbers.
 */
import {
  BILIRUBIN_UMOL_PER_MGDL, BUN_MGDL_PER_MMOL, CALCIUM_MGDL_PER_MMOL, CHOLESTEROL_MGDL_PER_MMOL, CREATININE_UMOL_PER_MGDL,
  GLUCOSE_MGDL_PER_MMOL, LACTATE_MGDL_PER_MMOL, MAGNESIUM_MGDL_PER_MMOL, PHOSPHATE_MGDL_PER_MMOL, TRIGLYCERIDE_MGDL_PER_MMOL,
  UREA_MGDL_PER_MMOL, URIC_ACID_UMOL_PER_MGDL,
} from '../../../../utils/units/analytes';

export interface UnitRule {
  /** Canonical unit for this analyte. */
  canonical: string;
  /**
   * Map of recognised source unit (lower-cased, punctuation-stripped) to a
   * multiplier that converts the source value into the canonical unit.
   */
  convert: Record<string, number>;
}

/** Strip decoration so "10^9/L", "x10*9/l" and "10e9/L" all collapse together. */
export function normaliseUnitToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/µ|μ/g, 'u')
    // "x10⁹/L" (a raised 9, as the Laboratory page writes it) is x10^9/L.
    .replace(/10([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_m, s: string) => '10^' + [...s].map(c => '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)).join(''))
    .replace(/[×x]\s*10\s*[\^*e]?\s*/g, '10^')
    .replace(/10\s*[\^*e]\s*/g, '10^')
    .replace(/\bcells?\b/g, '')
    .replace(/[()[\]]/g, '')
    .replace(/percent/g, '%')
    .replace(/litre|liter/g, 'l')
    .replace(/\/cumm|\/mm3|\/mm³/g, '/mm3')
    // "mm/h", "mm/hr", "mm/hour", "mm/1st hr" (ESR) are one unit.
    .replace(/\/(1st)?(hours?|hrs?|h)$/, '/h')
    .replace(/[.,]$/g, '');
}

/**
 * Canonical units used throughout the engine:
 *   Haemoglobin            g/dL
 *   Cell counts            x10^9/L  (RBC: x10^12/L)
 *   Creatinine, bilirubin  µmol/L
 *   Urea, glucose, lactate mmol/L
 *   Electrolytes           mmol/L
 *   Enzymes                U/L
 *   CRP                    mg/L
 *   Troponin               ng/L
 *   Gas tensions           kPa
 */
export const UNIT_RULES: Record<string, UnitRule> = {
  hb: { canonical: 'g/dL', convert: { 'g/dl': 1, 'gm/dl': 1, 'g%': 1, 'g/l': 0.1, 'gm/l': 0.1, 'mmol/l': 1.611 } },
  hct: { canonical: '%', convert: { '%': 1, 'l/l': 100, '': 1 } },
  rbc: { canonical: 'x10^12/L', convert: { '10^12/l': 1, '10^6/ul': 1, 'm/ul': 1, 'mill/cumm': 1, '/mm3': 1e-6 } },
  mcv: { canonical: 'fL', convert: { fl: 1, um3: 1, 'u^3': 1 } },
  mch: { canonical: 'pg', convert: { pg: 1 } },
  mchc: { canonical: 'g/dL', convert: { 'g/dl': 1, 'g/l': 0.1, '%': 1 } },
  rdw: { canonical: '%', convert: { '%': 1, fl: 1 } },
  wbc: { canonical: 'x10^9/L', convert: { '10^9/l': 1, '10^3/ul': 1, 'k/ul': 1, 'th/ul': 1, '/mm3': 0.001, '/ul': 0.001 } },
  plt: { canonical: 'x10^9/L', convert: { '10^9/l': 1, '10^3/ul': 1, 'k/ul': 1, 'th/ul': 1, '/mm3': 0.001, '/ul': 0.001, 'lakhs/cumm': 100 } },
  creatinine: { canonical: 'umol/L', convert: { 'umol/l': 1, 'mg/dl': CREATININE_UMOL_PER_MGDL, 'mg/l': CREATININE_UMOL_PER_MGDL / 10, 'mmol/l': 1000 } },
  // Urea in mg/dL is urea itself; "BUN mg/dL" (blood urea nitrogen) is matched first so it is not read as urea mg/dL.
  urea: { canonical: 'mmol/L', convert: { 'mmol/l': 1, 'bunmg/dl': 1 / BUN_MGDL_PER_MMOL, 'mg/dl': 1 / UREA_MGDL_PER_MMOL, 'g/l': 100 / UREA_MGDL_PER_MMOL } },
  // A row NAMED "BUN" / "blood urea nitrogen": mg/dL is BUN mg/dL (÷ 2.8014), not urea mg/dL (unitRuleFor).
  bun: { canonical: 'mmol/L', convert: { 'mmol/l': 1, 'bunmg/dl': 1 / BUN_MGDL_PER_MMOL, 'mg/dl': 1 / BUN_MGDL_PER_MMOL } },
  glucose: { canonical: 'mmol/L', convert: { 'mmol/l': 1, 'mg/dl': 1 / GLUCOSE_MGDL_PER_MMOL } },
  lactate: { canonical: 'mmol/L', convert: { 'mmol/l': 1, 'mg/dl': 1 / LACTATE_MGDL_PER_MMOL } },
  bilirubinTotal: { canonical: 'umol/L', convert: { 'umol/l': 1, 'mg/dl': BILIRUBIN_UMOL_PER_MGDL } },
  bilirubinDirect: { canonical: 'umol/L', convert: { 'umol/l': 1, 'mg/dl': BILIRUBIN_UMOL_PER_MGDL } },
  // Uric acid has its own molar mass (168.11 g/mol): it is not creatinine's 88.4.
  uricAcid: { canonical: 'umol/L', convert: { 'umol/l': 1, 'mg/dl': URIC_ACID_UMOL_PER_MGDL, 'mmol/l': 1000 } },
  // Singly charged ions (Na, K, Cl, HCO3) and base excess: 1 mEq/L is 1 mmol/L.
  monovalent: { canonical: 'mmol/L', convert: { 'mmol/l': 1, 'meq/l': 1 } },
  // Calcium is divalent: 1 mEq/L is 0.5 mmol/L.
  calcium: { canonical: 'mmol/L', convert: { 'mmol/l': 1, 'mg/dl': 1 / CALCIUM_MGDL_PER_MMOL, 'meq/l': 0.5 } },
  magnesium: { canonical: 'mmol/L', convert: { 'mmol/l': 1, 'mg/dl': 1 / MAGNESIUM_MGDL_PER_MMOL, 'meq/l': 0.5 } },
  phosphate: { canonical: 'mmol/L', convert: { 'mmol/l': 1, 'mg/dl': 1 / PHOSPHATE_MGDL_PER_MMOL } },
  albumin: { canonical: 'g/L', convert: { 'g/l': 1, 'g/dl': 10 } },
  totalProtein: { canonical: 'g/L', convert: { 'g/l': 1, 'g/dl': 10 } },
  prealbumin: { canonical: 'mg/L', convert: { 'mg/l': 1, 'mg/dl': 10, 'g/l': 1000 } },
  fibrinogen: { canonical: 'g/L', convert: { 'g/l': 1, 'mg/dl': 0.01 } },
  // DDU (D-dimer units) are about half FEU: ×2 is the usual approximation (true ratio ≈ 1.74).
  ddimer: { canonical: 'mg/L FEU', convert: { 'mg/lfeu': 1, 'mg/l': 1, 'ug/ml': 1, 'ng/ml': 0.001, 'ug/mlfeu': 1, 'ng/mlfeu': 0.001, 'ug/l': 0.001, 'ug/lfeu': 0.001, 'mg/lddu': 2, 'ug/mlddu': 2, 'ng/mlddu': 0.002, 'ug/lddu': 0.002 } },
  // Lipids (surgical fitness engine): cholesterol 38.67 mg/dL per mmol/L, triglyceride 88.57.
  cholesterol: { canonical: 'mmol/L', convert: { 'mmol/l': 1, 'mg/dl': 1 / CHOLESTEROL_MGDL_PER_MMOL } },
  triglyceride: { canonical: 'mmol/L', convert: { 'mmol/l': 1, 'mg/dl': 1 / TRIGLYCERIDE_MGDL_PER_MMOL } },
  cd4: { canonical: 'cells/µL', convert: { '/ul': 1, '/mm3': 1, '10^9/l': 1000, '10^6/l': 1 } },
  viralLoad: { canonical: 'copies/mL', convert: { 'copies/ml': 1, 'cp/ml': 1 } },
  crp: { canonical: 'mg/L', convert: { 'mg/l': 1, 'mg/dl': 10 } },
  procalcitonin: { canonical: 'ng/mL', convert: { 'ng/ml': 1, 'ug/l': 1 } },
  ferritin: { canonical: 'ug/L', convert: { 'ug/l': 1, 'ng/ml': 1 } },
  troponin: { canonical: 'ng/L', convert: { 'ng/l': 1, 'pg/ml': 1, 'ng/ml': 1000, 'ug/l': 1000 } },
  bnp: { canonical: 'pg/mL', convert: { 'pg/ml': 1, 'ng/l': 1 } },
  ntprobnp: { canonical: 'pg/mL', convert: { 'pg/ml': 1, 'ng/l': 1 } },
  gasTension: { canonical: 'kPa', convert: { kpa: 1, mmhg: 0.1333, torr: 0.1333 } },
  enzyme: { canonical: 'U/L', convert: { 'u/l': 1, 'iu/l': 1, 'ku/l': 1000 } },
  percent: { canonical: '%', convert: { '%': 1 } },
  seconds: { canonical: 's', convert: { s: 1, sec: 1, secs: 1, seconds: 1 } },
  ratio: { canonical: '', convert: { '': 1, ratio: 1 } },
  antixa: { canonical: 'IU/mL', convert: { 'iu/ml': 1, 'u/ml': 1, 'iu/l': 0.001 } },
  // Wound clinic baseline panel (stage 5). Zinc: 65.38 g/mol, so 1 umol/L =
  // 6.54 mcg/dL (the protocol's 70 mcg/dL = 10.7 umol/L). 25-OH vitamin D:
  // 1 nmol/L = 0.4006 ng/mL. HbA1c in mmol/mol (IFCC) is not a multiple of %
  // (NGSP); it is converted by the master equation before reaching here.
  zinc: { canonical: 'mcg/dL', convert: { 'mcg/dl': 1, 'ug/dl': 1, 'umol/l': 6.54, 'mcg/l': 0.1, 'ug/l': 0.1 } },
  vitaminD: { canonical: 'ng/mL', convert: { 'ng/ml': 1, 'ug/l': 1, 'nmol/l': 0.4006 } },
  hba1c: { canonical: '%', convert: { '%': 1 } },
};

/**
 * A printed or typed result NAME that means blood urea nitrogen (BUN), not urea:
 * "BUN", "Blood urea nitrogen", "Urea nitrogen", "Urea-N". "bun" is one of
 * urea's synonyms, so such a row resolves to urea; its mg/dL is BUN mg/dL.
 */
export const isBunName = (name: string | null | undefined): boolean =>
  /\bbun\b|\burea[\s-]*nitrogen\b|\burea[\s-]*n\b(?![a-z])/i.test(String(name ?? ''));

/**
 * The unit rule for an analyte as the slip names it: a urea row named BUN takes
 * the BUN rule (mg/dL ÷ 2.8014 → urea mmol/L) instead of urea's (mg/dL ÷ 6.006).
 * Every place a named row is converted (parsed slips, scanned slips, stored
 * results) goes through here.
 */
export function unitRuleFor(def: { unitRule: string }, name?: string | null): string {
  return def.unitRule === 'urea' && isBunName(name) ? 'bun' : def.unitRule;
}

/**
 * Convert a raw (value, unit) pair into the canonical unit for `ruleKey`.
 * Returns the original value unchanged when the unit is unrecognised — the
 * clinician review step surfaces the raw text so this stays visible.
 */
export function toCanonical(
  ruleKey: string,
  value: number,
  rawUnit: string | undefined,
): { value: number; unit: string; converted: boolean } {
  const rule = UNIT_RULES[ruleKey];
  if (!rule) return { value, unit: rawUnit ?? '', converted: false };
  if (!rawUnit) return { value, unit: rule.canonical, converted: false };

  const token = normaliseUnitToken(rawUnit);
  const direct = rule.convert[token];
  if (direct !== undefined) {
    return { value: round(value * direct), unit: rule.canonical, converted: direct !== 1 };
  }
  // Tolerate a trailing/leading qualifier such as "mg/dL (calc)".
  for (const [k, mult] of Object.entries(rule.convert)) {
    if (k && token.includes(k)) {
      return { value: round(value * mult), unit: rule.canonical, converted: mult !== 1 };
    }
  }
  return { value, unit: rule.canonical, converted: false };
}

export const round = (n: number, dp = 3): number => {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
};

/** Format a number for display without exposing float noise. */
export function fmt(n: number | null | undefined, dp?: number): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  if (dp !== undefined) return n.toFixed(dp);
  const abs = Math.abs(n);
  if (abs >= 100) return n.toFixed(0);
  if (abs >= 10) return n.toFixed(1);
  if (abs >= 1) return n.toFixed(2).replace(/0$/, '');
  return n.toFixed(3).replace(/0$/, '');
}
