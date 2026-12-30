/**
 * The automatic review of a Full Blood Count and of Electrolytes / Urea /
 * Creatinine (owner request, 29 Dec 2026). Pure.
 *
 * Whenever such a result reaches the patient (scanned, pasted or typed), the
 * latest set is reviewed parameter by parameter:
 *  - the target is the MID-POINT of the normal range (the lab's printed range
 *    first, else the app's own range for the patient's sex);
 *  - the deficit or excess against that mid-point is shown, with the total
 *    body amount where a defensible calculation exists (weight from the
 *    record; when it is missing the review asks, it never assumes);
 *  - each abnormal parameter gets its correction or measures, from the
 *    clinician-assistant engine (replacement.ts, analyseFbc, renal) with the
 *    owner's safety choices on top:
 *      sodium     at most 8 mmol/L in 24 h (6 when high risk), 4–6 hourly
 *                 checks, the 3% saline rule for severe symptoms;
 *      potassium  safe steps (peripheral ≤10 mmol/h, ≤40 mmol/L, central 20
 *                 with monitoring, oral when possible, magnesium, recheck);
 *      Hb         transfusion only below 7 g/dL (8 with heart disease,
 *                 bleeding or surgery), to about 9–10 g/dL; the rest by the
 *                 anaemia work-up and haematinics;
 *  - an impossible value (negative, or outside what is physically possible)
 *    is HELD: it is not used in any calculation and staff are asked to
 *    correct it.
 * Children (under 18, or age not recorded): deficits are shown, but no adult
 * dose: replacement says to dose with the BNF for Children.
 *
 * Everything here is a suggestion for the prescriber to edit or decline.
 * Owner-confirmed 29 Dec 2026 (LAB_REVIEW_CONFIRMED).
 */
import { ANALYTE_BY_KEY, refFor, type AnalyteDef, type Range } from '../clinician-assistant/services/engine/referenceRanges';
import { analyse } from '../clinician-assistant/services/engine/analyse';
import { emptyExtraction } from '../clinician-assistant/services/engine/context';
import { akiStage, ckdStage } from '../clinician-assistant/services/engine/modules/renal';
import { totalBodyWater } from '../clinician-assistant/services/engine/modules/electrolytes';
import { emptyPatient, type Analyte, type CorrectionPlan, type Finding, type PatientContext } from '../clinician-assistant/services/engine/types';
import { estimateEgfr, egfrMissingText, CREATININE_UMOL_PER_MGDL } from '../renal/egfr';
import { bloodTransfusionService } from '../../services/bloodTransfusionService';
import { childHbLimit } from '../clinical/clerkingPlan/ownerDecisions';
import type { Series } from './series';

/** The owner confirmed the rules and wording below on 29 Dec 2026. */
export const LAB_REVIEW_CONFIRMED = true;
export const LAB_REVIEW_CONFIRMED_ON = '2026-12-29';

// ── Owner's thresholds (confirmed 29 Dec 2026) ────────────────────────────
export const LAB_REVIEW_RULES = {
  /** Most the sodium may rise in 24 hours. */
  naMaxRisePer24h: 8,
  /** …when the risk of osmotic demyelination is high (alcohol, malnutrition, low potassium). */
  naMaxRisePer24hHighRisk: 6,
  /** Most a high sodium may fall in 24 hours. */
  naMaxFallPer24h: 10,
  /** Transfuse red cells below this (g/dL)… */
  hbTransfuseBelow: 7,
  /** …or below this with heart disease or surgery (booked or done in the last 7 days). */
  hbTransfuseBelowAtRisk: 8,
  /** …or below this while actively bleeding. */
  hbTransfuseBelowActiveBleeding: 9,
  /** Surgery counts for the 8 g/dL threshold when done this many days ago or less… */
  surgeryRecentDays: 7,
  /** …or booked within this many days ahead. */
  surgeryBookedAheadDays: 14,
  /** Transfuse to about this Hb (g/dL), not to the mid-range. */
  hbTransfuseTo: 9,
  /** Children: mL/kg of red cells that raise the Hb by about 1 g/dL. */
  childMlPerKgPerGdl: 4,
  /** Children: most red cells in one transfusion (mL/kg). */
  childMaxMlPerKg: 20,
  /** Adults: units given one at a time, reassessing after each. */
  adultUnitsPerStep: 1,
  /** Potassium: peripheral rate and concentration limits; central rate. */
  kPeripheralMaxMmolPerHour: 10,
  kPeripheralMaxMmolPerL: 40,
  kCentralMaxMmolPerHour: 20,
} as const;

/** fbc and eucr are owner-confirmed; the rest (labReviewMore.ts) are DRAFT until confirmed. */
export type ReviewPanel = 'fbc' | 'eucr' | 'lft' | 'coag' | 'glucose' | 'bone' | 'abg';

export interface ReviewPatient {
  ageYears: number | null;
  sex: 'male' | 'female' | null;
  weightKg: number | null;
  heightCm: number | null;
  /** Alcohol excess, malnutrition or low potassium (from the record or ticked). null = not answered. */
  naHighRisk: boolean | null;
  /** Heart disease, or surgery booked or done in the last 7 days (from the record or ticked). null = not answered. */
  transfusionRisk: boolean | null;
  /** Actively bleeding now (from the record or ticked). null or absent = not answered. */
  activeBleeding?: boolean | null;
  knownCKD?: boolean;
}

export type ParamStatus = 'low' | 'high' | 'normal' | 'held' | 'no-range';

export interface ParamRow {
  key: string;
  label: string;
  unit: string;
  /** The value used (null when held). */
  value: number | null;
  /** The value as stored, for a held row. */
  shown: number;
  range?: Range;
  rangeSource?: 'printed' | 'app' | 'printed + app';
  mid: number | null;
  /** value − mid: negative is a deficit, positive an excess. */
  diff: number | null;
  status: ParamStatus;
  /** Why the value is held, or what is missing. */
  note?: string;
  /** Whole-body amount, where calculable ("Sodium deficit ≈ 840 mmol"). */
  total?: string;
  /** Derived from a percentage (absolute counts). */
  derived?: boolean;
}

export interface ReviewAction {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  lines: string[];
  steps?: { route: string; text: string }[];
  limits?: string[];
  monitoring?: string[];
}

export interface PanelReview {
  panel: ReviewPanel;
  label: string;
  investigationId: string;
  at: string;
  rows: ParamRow[];
  actions: ReviewAction[];
  /** Interpretation lines (the FBC reading, eGFR, AKI). */
  interpretation: string[];
  /** What the clinician must add for the review to be complete (weight, sex, height…). */
  needs: string[];
  isChild: boolean;
  /** Rules and wording not yet confirmed by the owner (shows a "Draft rules" badge). */
  draft?: boolean;
}

const EUCR_KEYS = ['na', 'k', 'cl', 'hco3', 'urea', 'creatinine'];
const EUCR_EXTRA = ['egfr'];
const DIFF_PERCENT: Array<{ re: RegExp; key: string; label: string }> = [
  { re: /^(neu|neut|neutrophils?)\b.*%|^(neu|neut)%/i, key: 'neut', label: 'Neutrophils' },
  { re: /^(lym|lymph|lymphocytes?)\b.*%|^(lym|lymph)%/i, key: 'lymph', label: 'Lymphocytes' },
  { re: /^(mon|mono|monocytes?)\b.*%|^(mon|mono)%/i, key: 'mono', label: 'Monocytes' },
  { re: /^(eos|eosinophils?)\b.*%|^eos%/i, key: 'eos', label: 'Eosinophils' },
  { re: /^(bas|baso|basophils?)\b.*%|^(bas|baso)%/i, key: 'baso', label: 'Basophils' },
];

export const r = (n: number, dp: number) => { const f = 10 ** dp; return Math.round(n * f) / f; };
export const fmtN = (n: number, dp: number) => r(n, dp).toFixed(dp);
const unitOf = (def: AnalyteDef) => (def.unit === 'umol/L' ? 'µmol/L' : def.unit);
export const isChildAge = (p: ReviewPatient) => p.ageYears == null || p.ageYears < 18;
export const BNFC = 'Dose with the BNF for Children (weight-based); no adult dose is given for a child.';

/** Investigations that hold a blood gas (a pH): their sodium or bicarbonate is not an E/U/Cr. */
export function gasInvestigations(series: Series[]): Set<string> {
  return new Set((series.find(s => s.key === 'ph')?.points ?? []).map(p => p.investigationId));
}

export function latestInvestigation(series: Series[], keys: (s: Series) => boolean, exclude?: Set<string>): { id: string; t: number } | null {
  let best: { id: string; t: number } | null = null;
  for (const s of series) {
    if (!keys(s)) continue;
    for (const p of s.points) {
      if (exclude?.has(p.investigationId)) continue;
      if (!best || p.t > best.t) best = { id: p.investigationId, t: p.t };
    }
  }
  return best;
}

/** The point of a series on one investigation (the latest one there). */
export const pointOn = (s: Series, invId: string) => [...s.points].reverse().find(p => p.investigationId === invId);

/** Range + mid-point: the printed range first; a one-sided printed range takes its other bound from the app. */
export function rangeAndMid(def: AnalyteDef | undefined, s: Series, sex: ReviewPatient['sex']): { range?: Range; source?: ParamRow['rangeSource']; mid: number | null; sexNeeded: boolean } {
  const app = def ? refFor(def, sex ?? 'unspecified') : undefined;
  const sexSpecific = !!def && !def.ref && !!(def.refMale || def.refFemale);
  const appRange = sexSpecific && !sex ? undefined : app;
  const printed = s.range && def && app && s.range.low === app.low && s.range.high === app.high ? undefined : s.range;
  let range: Range | undefined; let source: ParamRow['rangeSource'];
  if (printed && printed.low != null && printed.high != null) { range = printed; source = 'printed'; }
  else if (printed && (printed.low != null || printed.high != null)) {
    range = { low: printed.low ?? appRange?.low, high: printed.high ?? appRange?.high };
    source = 'printed + app';
  } else if (appRange) { range = appRange; source = 'app'; }
  const dp = def?.decimals ?? 2;
  // One more decimal than the analyte shows, so a 3.5–5.0 range keeps its true mid (4.25).
  const mid = range?.low != null && range?.high != null ? r((range.low + range.high) / 2, Math.max(dp, 1) + 1) : null;
  return { range, source, mid, sexNeeded: sexSpecific && !sex && !(printed && printed.low != null && printed.high != null) };
}

export function heldReason(def: AnalyteDef | undefined, v: number, percent = false): string | undefined {
  if (!Number.isFinite(v)) return 'Not a number';
  // A negative value is impossible, except where the analyte itself runs below zero (base excess).
  if (v < 0 && !(def?.plausible?.low != null && def.plausible.low < 0)) return 'A negative value is impossible';
  if (percent && v > 100) return 'A percentage above 100 is impossible';
  const pl = def?.plausible;
  if (pl && ((pl.low != null && v < pl.low) || (pl.high != null && v > pl.high))) return 'Outside what is physically possible';
  return undefined;
}

function buildRows(series: Series[], invId: string, panel: ReviewPanel, p: ReviewPatient): { rows: ParamRow[]; needs: string[] } {
  const wanted = (s: Series) => panel === 'fbc'
    ? s.panelId === 'fbc' || (s.key.startsWith('x:') && DIFF_PERCENT.some(d => d.re.test(s.label.trim())))
    : EUCR_KEYS.includes(s.key) || EUCR_EXTRA.includes(s.key);
  const { rows, needs: n } = rowsFor(series.filter(wanted), invId, p);
  const needs = new Set(n);
  return finishRows(rows, needs, panel);
}

/** One row per series that has a point on this investigation (held / range / mid / diff). */
export function rowsFor(list: Series[], invId: string, p: ReviewPatient): { rows: ParamRow[]; needs: string[] } {
  const rows: ParamRow[] = [];
  const needs = new Set<string>();
  for (const s of list) {
    const pt = pointOn(s, invId);
    if (!pt) continue;
    const def = ANALYTE_BY_KEY[s.key];
    const percent = !def && s.key.startsWith('x:');
    const held = heldReason(def, pt.value, percent);
    const { range, source, mid, sexNeeded } = percent
      ? { range: s.range, source: s.range ? 'printed' as const : undefined, mid: s.range?.low != null && s.range?.high != null ? r((s.range.low + s.range.high) / 2, 1) : null, sexNeeded: false }
      : rangeAndMid(def, s, p.sex);
    if (sexNeeded) needs.add(`Record the patient's sex: the normal range for ${s.label} differs for men and women`);
    const unit = def ? unitOf(def) : s.unit;
    const dp = def?.decimals ?? 1;
    if (held) {
      // Creatinine is stored in µmol/L; say what that is in mg/dL so the slip value is recognisable.
      const asMg = s.key === 'creatinine' ? ` (${r(pt.value / CREATININE_UMOL_PER_MGDL, 2)} mg/dL)` : '';
      rows.push({ key: s.key, label: s.label, unit, value: null, shown: r(pt.value, dp), range, rangeSource: source, mid, diff: null, status: 'held', note: `${held}${asMg}: check this value — not used. Correct the result before the plan is built.` });
      continue;
    }
    const status: ParamStatus = !range ? 'no-range'
      : range.low != null && pt.value < range.low ? 'low'
        : range.high != null && pt.value > range.high ? 'high' : 'normal';
    rows.push({ key: s.key, label: s.label, unit, value: pt.value, shown: r(pt.value, dp), range, rangeSource: source, mid, diff: mid != null ? r(pt.value - mid, Math.max(dp, 1)) : null, status });
  }
  return { rows, needs: [...needs] };
}

function finishRows(rows: ParamRow[], needs: Set<string>, panel: ReviewPanel): { rows: ParamRow[]; needs: string[] } {
  // Absolute differential counts from percentages × WBC (when the absolute count was not reported).
  if (panel === 'fbc') {
    const wbc = rows.find(x => x.key === 'wbc' && x.value != null)?.value ?? null;
    for (const d of DIFF_PERCENT) {
      const pct = rows.find(x => x.key.startsWith('x:') && d.re.test(x.label.trim()) && x.value != null);
      if (!pct || wbc == null || rows.some(x => x.key === d.key)) continue;
      const def = ANALYTE_BY_KEY[d.key];
      const abs = r((wbc * (pct.value as number)) / 100, 2);
      const range = def?.ref;
      const mid = range?.low != null && range?.high != null ? r((range.low + range.high) / 2, 2) : null;
      const status: ParamStatus = !range ? 'no-range' : range.low != null && abs < range.low ? 'low' : range.high != null && abs > range.high ? 'high' : 'normal';
      rows.push({ key: d.key, label: `${d.label} (absolute, from ${pct.label} × WBC)`, unit: 'x10^9/L', value: abs, shown: abs, range, rangeSource: 'app', mid, diff: mid != null ? r(abs - mid, 2) : null, status, derived: true });
    }
  }
  return { rows, needs: [...needs] };
}

function enginePatient(p: ReviewPatient, baselineCreatinine: number | null): PatientContext {
  return {
    ...emptyPatient(), age: p.ageYears, sex: p.sex ?? 'unspecified', weightKg: p.weightKg, heightCm: p.heightCm,
    knownCKD: !!p.knownCKD, baselineCreatinine, plannedSurgery: false,
  };
}

export function runEngine(rows: ParamRow[], p: ReviewPatient, baselineCreatinine: number | null) {
  const ex = emptyExtraction();
  for (const row of rows) {
    if (row.value == null || !ANALYTE_BY_KEY[row.key]) continue;
    const def = ANALYTE_BY_KEY[row.key];
    const a: Analyte = { key: def.key, label: def.label, value: row.value, unit: def.unit, rawText: `${row.value} ${row.unit}`, confidence: 1, edited: false, manual: false };
    if (row.rangeSource && row.rangeSource !== 'app' && row.range) { a.printedRefLow = row.range.low; a.printedRefHigh = row.range.high; a.refSource = 'report'; }
    ex.analytes.push(a);
  }
  return ex.analytes.length ? analyse(enginePatient(p, baselineCreatinine), ex, []) : null;
}

export const findingsOf = (res: ReturnType<typeof runEngine>, modules: string[]): Finding[] =>
  (res?.modules ?? []).filter(m => modules.includes(m.module)).flatMap(m => m.findings).filter(f => f.severity !== 'normal');

export const sevOf = (f: Finding): ReviewAction['severity'] => (/critical|life/.test(f.severity) ? 'critical' : f.severity === 'significant' || f.severity === 'moderate' ? 'warning' : 'info');

/** Engine correction steps; a child gets no adult dose. */
export function stepsOf(plan: CorrectionPlan | undefined, child: boolean): ReviewAction['steps'] {
  if (!plan) return undefined;
  if (child) return [{ route: 'All routes', text: BNFC }];
  return plan.steps.map(s => ({ route: s.route, text: `${s.indication} ${s.preparation} ${s.dose} ${s.administration}${s.access ? ` Access: ${s.access}` : ''}`.replace(/\s+/g, ' ').trim() }));
}

// ── The E/U/Cr review ──────────────────────────────────────────────────────

function eucrActions(rows: ParamRow[], p: ReviewPatient, series: Series[], invId: string, at: number, needs: Set<string>, interpretation: string[]): ReviewAction[] {
  const actions: ReviewAction[] = [];
  const child = isChildAge(p);
  const val = (k: string) => rows.find(x => x.key === k && x.value != null) ?? null;
  const na = val('na'), k = val('k'), cl = val('cl'), hco3 = val('hco3'), urea = val('urea'), cr = val('creatinine');
  const tbw = !child && p.weightKg && p.sex ? totalBodyWater(p.weightKg, p.sex, p.ageYears) : null;
  if (!p.weightKg) needs.add('Enter the weight to calculate whole-body amounts and doses');
  if (!child && !p.sex) needs.add('Record the sex: total body water (and so the sodium amounts) depends on it');
  if (p.ageYears == null) needs.add('Record the date of birth: doses and the eGFR depend on age');

  // Previous creatinine for AKI staging (lowest earlier value in the last 3 months).
  const crSeries = series.find(s => s.key === 'creatinine');
  const earlier = (crSeries?.points ?? []).filter(pt => pt.t < at && pt.t >= at - 90 * 864e5 && pt.investigationId !== invId && pt.value > 0 && !heldReason(ANALYTE_BY_KEY.creatinine, pt.value));
  const baseline = earlier.length ? Math.min(...earlier.map(pt => pt.value)) : null;

  const res = runEngine(rows, p, baseline);
  const engine = findingsOf(res, ['electrolytes', 'renal']);
  const correctionFor = (id: string) => engine.find(f => f.correction && f.id === id)?.correction;

  // Sodium
  if (na && na.mid != null && na.status === 'low') {
    const highRisk = p.naHighRisk === true || (k?.value != null && k.status === 'low');
    const cap = highRisk ? LAB_REVIEW_RULES.naMaxRisePer24hHighRisk : LAB_REVIEW_RULES.naMaxRisePer24h;
    const gap = r(na.mid - (na.value as number), 0);
    const days = Math.ceil(gap / cap);
    na.total = tbw ? `Sodium deficit to ${na.mid}: ≈ ${Math.round(tbw * gap)} mmol (total body water ${fmtN(tbw, 1)} L)` : undefined;
    const plan = correctionFor('lyte.hyponatraemia');
    actions.push({
      id: 'na-low', severity: (na.value as number) < 125 ? 'critical' : 'warning', title: `Low sodium ${na.shown} mmol/L (target ${na.mid}, ${gap} below)`,
      lines: [
        `Correct slowly: at most ${cap} mmol/L in any 24 hours${highRisk ? ' (high risk of osmotic demyelination: alcohol, malnutrition or low potassium)' : p.naHighRisk == null ? ' — 6 mmol/L if there is alcohol excess, malnutrition or low potassium (not yet answered)' : ''}. Today's ceiling: ${r((na.value as number) + cap, 0)} mmol/L. The mid-point (${na.mid}) is reached over about ${days} day${days === 1 ? '' : 's'}.`,
        na.total ?? (child ? 'Whole-body amount: calculate with the paediatric team.' : 'Whole-body amount needs the weight and sex.'),
        'Severe symptoms (seizures, reduced consciousness): 3% saline 100–150 mL over 20 minutes, repeated up to twice until symptoms stop or the sodium has risen 5 mmol/L — then slow correction within the daily limit.',
        'Assess volume status first; send serum and urine osmolality and urine sodium before fluids.',
      ],
      steps: stepsOf(plan, child),
      limits: [`Maximum rise ${cap} mmol/L in 24 hours.`, 'If the rise outstrips the limit: stop the saline, give 5% glucose, and discuss desmopressin with the renal team.'],
      monitoring: ['Sodium every 4–6 hours during correction (every 2 hours during a 3% saline bolus).', 'Strict fluid balance and daily weight.', 'Neurological observations.'],
    });
  } else if (na && na.mid != null && na.status === 'high') {
    const fall = r((na.value as number) - na.mid, 0);
    const freeWater = tbw ? tbw * ((na.value as number) / na.mid - 1) : null;
    na.total = freeWater != null ? `Free-water deficit to ${na.mid}: ≈ ${fmtN(freeWater, 1)} L` : undefined;
    const days = Math.ceil(fall / LAB_REVIEW_RULES.naMaxFallPer24h);
    actions.push({
      id: 'na-high', severity: (na.value as number) > 155 ? 'critical' : 'warning', title: `High sodium ${na.shown} mmol/L (target ${na.mid}, ${fall} above)`,
      lines: [
        `Lower by at most ${LAB_REVIEW_RULES.naMaxFallPer24h} mmol/L in 24 hours; the mid-point is reached over about ${days} day${days === 1 ? '' : 's'}.`,
        na.total ? `${na.total} — plus maintenance and ongoing losses.` : child ? 'Free-water amount: calculate with the paediatric team.' : 'Free-water amount needs the weight and sex.',
        'Check whether the patient can drink; send serum and urine osmolality.',
      ],
      steps: stepsOf(correctionFor('lyte.hypernatraemia'), child),
      limits: [`Maximum fall ${LAB_REVIEW_RULES.naMaxFallPer24h} mmol/L in 24 hours (cerebral oedema if faster).`],
      monitoring: ['Sodium every 4–6 hours during correction.', 'Strict fluid balance; glucose if large volumes of 5% glucose are used.'],
    });
  }

  // Potassium
  if (k && k.mid != null && k.status === 'low') {
    const gap = r(k.mid - (k.value as number), 2);
    const round10 = (n: number) => Math.round(n / 10) * 10;
    const lo = round10((gap / 0.3) * 100), hi = round10((gap / 0.3) * 100 * 1.5);
    k.total = child ? undefined : `Whole-body potassium deficit to ${k.mid}: roughly ${lo}–${hi} mmol (an order-of-magnitude guide, not a dose)`;
    actions.push({
      id: 'k-low', severity: (k.value as number) < 2.5 ? 'critical' : 'warning', title: `Low potassium ${k.shown} mmol/L (target ${k.mid}, ${gap} below)`,
      lines: [
        k.total ?? 'Whole-body amount: calculate with the paediatric team.',
        'Replace in safe steps and recheck after each step; oral when the patient can absorb and there is no arrhythmia.',
        'Check magnesium and correct it alongside: potassium will not hold while magnesium is low.',
        'Stop or review the cause (diuretics, vomiting or diarrhoea, insulin, beta-agonists).',
      ],
      steps: stepsOf(correctionFor('lyte.hypokalaemia'), child),
      limits: [
        `Peripheral IV: at most ${LAB_REVIEW_RULES.kPeripheralMaxMmolPerHour} mmol/hour and ${LAB_REVIEW_RULES.kPeripheralMaxMmolPerL} mmol/L.`,
        `Central line with cardiac monitoring: up to ${LAB_REVIEW_RULES.kCentralMaxMmolPerHour} mmol/hour.`,
        'Never a bolus; never undiluted potassium chloride.',
      ],
      monitoring: ['Potassium after each step (2–4 hourly during IV replacement).', 'Cardiac monitoring below 3.0 mmol/L or with arrhythmia or digoxin.', 'Kidney function daily.'],
    });
  } else if (k && k.status === 'high') {
    const v = k.value as number;
    const level = v >= 6.5 ? 'severe' : v >= 6 ? 'moderate' : 'mild';
    const plan = correctionFor('lyte.hyperkalaemia');
    actions.push({
      id: 'k-high', severity: v >= 6 ? 'critical' : 'warning', title: `High potassium ${v} mmol/L (${level}; target ${k.mid ?? '—'})`,
      lines: [
        'ECG now; exclude a haemolysed sample, but do not delay treatment at 6.0 or above.',
        v >= 6.5 || v >= 6 ? 'Calcium gluconate 10% 30 mL IV over 5–10 minutes if the ECG shows changes; then insulin–glucose (10 units soluble insulin with 25 g glucose) and salbutamol nebuliser 10–20 mg.' : 'Below 6.0: stop potassium sources and contributing drugs, recheck within 24 hours, low-potassium diet.',
        'Stop potassium sources and drugs: ACE inhibitors, ARBs, potassium-sparing diuretics, trimethoprim, NSAIDs, potassium-containing fluids.',
      ],
      steps: v >= 6 ? stepsOf(plan, child) : undefined,
      limits: plan?.hardLimits,
      monitoring: plan?.monitoring,
    });
  }

  // Chloride and bicarbonate (acid–base reading from the engine)
  const ag = res?.modules.find(m => m.module === 'electrolytes')?.derived?.anionGap;
  if (cl && cl.status !== 'normal' && cl.status !== 'no-range') {
    const low = cl.status === 'low';
    actions.push({
      id: `cl-${cl.status}`, severity: 'info', title: `${low ? 'Low' : 'High'} chloride ${cl.shown} mmol/L (target ${cl.mid ?? '—'})`,
      lines: low
        ? ['Usually with low sodium, vomiting or diuretics (often with a metabolic alkalosis): chloride corrects with the sodium and volume plan (0.9% saline carries chloride).', hco3?.status === 'high' ? 'Bicarbonate is high: hypochloraemic metabolic alkalosis — check for vomiting, NG losses or diuretics.' : 'No separate chloride replacement.']
        : ['Often from large volumes of 0.9% saline or a normal anion-gap acidosis (diarrhoea, renal tubular acidosis): switch to a balanced crystalloid where fluids are needed.', hco3?.status === 'low' ? 'Bicarbonate is low: hyperchloraemic (normal anion-gap) acidosis — get a blood gas.' : ''].filter(Boolean),
    });
  }
  if (hco3 && hco3.status !== 'normal' && hco3.status !== 'no-range') {
    const low = hco3.status === 'low';
    actions.push({
      id: `hco3-${hco3.status}`, severity: (hco3.value as number) < 15 ? 'critical' : 'warning', title: `${low ? 'Low' : 'High'} bicarbonate ${hco3.shown} mmol/L (target ${hco3.mid ?? '—'})`,
      lines: [
        low ? 'Metabolic acidosis (or compensation for a respiratory alkalosis): get a blood gas and lactate; treat the cause (sepsis, kidney injury, ketoacidosis, diarrhoea).' : 'Metabolic alkalosis (or compensation): check for vomiting, NG losses, diuretics and low potassium; correct volume, chloride and potassium.',
        ag ? `Anion gap: ${ag.value}${ag.note ? ` (${ag.note})` : ''}.` : 'Anion gap needs sodium, chloride and bicarbonate.',
        'No bicarbonate is suggested here; IV bicarbonate is a specialist decision.',
      ],
    });
  }

  // Urea, creatinine, eGFR, AKI
  if (cr) {
    const est = estimateEgfr({ creatinine: (cr.value as number) / CREATININE_UMOL_PER_MGDL, creatinineUnit: 'mg/dL', ageYears: p.ageYears, sex: p.sex, heightCm: p.heightCm });
    if (est.value != null) {
      const st = ckdStage(est.value);
      interpretation.push(`eGFR ${est.value} mL/min/1.73m² (${est.method}) — ${st.stage}: ${st.description}.${est.note ? ` ${est.note}` : ''}`);
      if (est.value < 60) actions.push({ id: 'egfr-low', severity: est.value < 30 ? 'critical' : 'warning', title: `Reduced kidney function (eGFR ${est.value})`, lines: ['Check every medicine for kidney dose adjustment; avoid nephrotoxins (NSAIDs, aminoglycosides, contrast where possible).', 'Assess fluid status and urine output; exclude obstruction (bladder scan or kidney ultrasound).'] });
    } else interpretation.push(`eGFR not calculated: ${egfrMissingText(est.missing).toLowerCase()}.`);
    const aki = akiStage(cr.value as number, baseline, null);
    if (aki) actions.push({ id: 'aki', severity: aki.stage >= 2 ? 'critical' : 'warning', title: `Acute kidney injury, KDIGO stage ${aki.stage} (${aki.basis})`, lines: ['Fluid status and urine output (catheter if needed); stop nephrotoxins and hold ACE inhibitors/ARBs, metformin, diuretics as appropriate.', 'Exclude obstruction (bladder scan / kidney ultrasound); urinalysis.', 'Recheck creatinine, urea and potassium within 24 hours; dose-adjust medicines.'] });
    else if (baseline == null) interpretation.push('No earlier creatinine in the last 3 months: acute kidney injury cannot be staged; repeat to see the trend.');
  }
  if (urea && urea.status === 'high' && (!cr || cr.status === 'normal')) {
    actions.push({ id: 'urea-high', severity: 'info', title: `High urea ${urea.shown} mmol/L with ${cr ? 'normal' : 'no'} creatinine`, lines: ['Consider dehydration, upper GI bleeding, high protein intake or catabolism (steroids, sepsis); assess fluid status.'] });
  }
  if (urea && urea.status === 'low') actions.push({ id: 'urea-low', severity: 'info', title: `Low urea ${urea.shown} mmol/L`, lines: ['Usually low protein intake, liver disease, pregnancy or over-hydration: review nutrition. No correction.'] });
  if (cr && cr.status === 'low') actions.push({ id: 'cr-low', severity: 'info', title: `Low creatinine ${cr.shown} µmol/L`, lines: ['Usually low muscle mass (malnutrition, wasting, amputation) or pregnancy: eGFR may overestimate kidney function. No correction.'] });

  for (const f of engine.filter(f => !f.correction && !/hypo|hyper/i.test(f.id) && !/aki|egfr/i.test(f.id))) {
    interpretation.push(`${f.title}: ${f.interpretation}`);
  }
  if (child && actions.some(a => a.steps)) needs.add('Under 18 or age not recorded: no adult dose is shown; dose with the BNF for Children');
  return actions;
}

// ── The FBC review ─────────────────────────────────────────────────────────

function fbcActions(rows: ParamRow[], p: ReviewPatient, needs: Set<string>, interpretation: string[]): ReviewAction[] {
  const actions: ReviewAction[] = [];
  const child = isChildAge(p);
  const hb = rows.find(x => x.key === 'hb' && x.value != null) ?? null;
  const res = runEngine(rows, p, null);
  const engine = findingsOf(res, ['fbc']);

  for (const f of engine) interpretation.push(`${f.title}: ${f.interpretation}`);

  if (hb && hb.value != null) {
    const v = hb.value;
    const months = p.ageYears != null ? p.ageYears * 12 : null;
    const childLimit = p.ageYears != null && p.ageYears < 18 && months != null ? childHbLimit(months, p.sex) : null;
    const anaemic = childLimit ? (childLimit.belowGdl != null && v < childLimit.belowGdl) : hb.status === 'low';
    if (anaemic) {
      const deficit = hb.mid != null ? r(hb.mid - v, 1) : null;
      const threshold = transfusionThreshold(p);
      // Not answered: the 7 g/dL threshold applies, and the questions are shown.
      const transfuse = v < threshold;
      const pending = pendingTransfusionQuestion(p, v);
      const lines: string[] = [];
      if (deficit != null) lines.push(`Deficit to the mid-range (${hb.mid} g/dL): ${deficit} g/dL. Blood is NOT given to reach the mid-range; the rest is corrected by treating the cause.`);
      if (childLimit) lines.push(`Child limit (${childLimit.band}): anaemia below ${childLimit.belowGdl ?? '—'} g/dL.${childLimit.note ? ` ${childLimit.note}` : ''}`);
      if (pending) lines.push(pending);
      let steps: ReviewAction['steps'];
      if (transfuse) {
        const to = LAB_REVIEW_RULES.hbTransfuseTo;
        if (child) {
          if (p.weightKg) {
            const ml = Math.round((to - v) * p.weightKg * LAB_REVIEW_RULES.childMlPerKgPerGdl);
            const cap = Math.round(p.weightKg * LAB_REVIEW_RULES.childMaxMlPerKg);
            steps = [{ route: 'intravenous', text: `Packed red cells about ${Math.min(ml, cap)} mL (${LAB_REVIEW_RULES.childMlPerKgPerGdl} mL/kg raises Hb about 1 g/dL; to about ${to} g/dL${ml > cap ? `; capped at ${LAB_REVIEW_RULES.childMaxMlPerKg} mL/kg = ${cap} mL per transfusion` : ''}). Confirm volume and rate with the paediatric team and the BNF for Children.` }];
          } else needs.add('Enter the weight: a child\'s transfusion volume is per kilogram');
        } else if (p.weightKg) {
          const u = bloodTransfusionService.calculateUnitsNeeded(v, to, p.weightKg);
          steps = [{ route: 'intravenous', text: `Packed red cells: about ${u.units} unit${u.units === 1 ? '' : 's'} to reach about ${to}–10 g/dL (1 unit raises Hb about 1 g/dL in a 70 kg adult). Give ${LAB_REVIEW_RULES.adultUnitsPerStep} unit at a time and reassess (symptoms, Hb) before the next.` }];
        } else {
          steps = [{ route: 'intravenous', text: `Packed red cells one unit at a time to about ${to}–10 g/dL (1 unit raises Hb about 1 g/dL in a 70 kg adult); enter the weight for the number of units.` }];
          needs.add('Enter the weight to calculate the units of blood');
        }
      }
      const mcv = rows.find(x => x.key === 'mcv' && x.value != null)?.value ?? null;
      const type = mcv == null ? null : mcv < 80 ? 'micro' : mcv > 100 ? 'macro' : 'normo';
      lines.push(type === 'micro'
        ? 'Microcytic (low MCV): iron studies (ferritin with CRP), blood film, Hb electrophoresis if not done; look for blood loss (stool, menstrual). Treat iron deficiency with oral iron once proven (in sickle cell disease only for proven deficiency).'
        : type === 'macro'
          ? 'Macrocytic (high MCV): B12 and folate before treating, reticulocytes, liver and thyroid tests, alcohol and drug history. Replace B12/folate as the levels show.'
          : type === 'normo'
            ? 'Normocytic: reticulocytes, kidney function, film, inflammation (anaemia of chronic disease), bleeding or haemolysis.'
            : 'MCV not available: send the full indices and a blood film to type the anaemia.');
      if (child) lines.push('Haematinic doses: use the BNF for Children.');
      actions.push({
        id: 'hb-low', severity: v < LAB_REVIEW_RULES.hbTransfuseBelow ? 'critical' : 'warning',
        title: `Anaemia: Hb ${v} g/dL${transfuse ? ` — transfusion indicated (below ${threshold})` : pending ? ' — transfusion depends on active bleeding, heart disease or surgery' : ' — no transfusion at this level'}`,
        lines, steps,
        limits: transfuse ? ['Transfuse to about 9–10 g/dL, not to the mid-range.', 'Group and crossmatch, consent, and observations during the transfusion; watch for overload in heart disease (consider furosemide with each unit only if overloaded).'] : undefined,
        monitoring: ['Repeat Hb after transfusion or in 2–4 weeks on haematinics.'],
      });
    } else if (hb.status === 'high') {
      actions.push({ id: 'hb-high', severity: v > 20 ? 'critical' : 'info', title: `High Hb ${v} g/dL`, lines: ['Consider dehydration (repeat when hydrated), smoking, lung or heart disease, or polycythaemia; check the haematocrit.'] });
    }
  }

  // White cells
  const wbc = rows.find(x => x.key === 'wbc' && x.value != null) ?? null;
  const neut = rows.find(x => x.key === 'neut' && x.value != null) ?? null;
  const lymph = rows.find(x => x.key === 'lymph' && x.value != null) ?? null;
  if (wbc?.status === 'high' || neut?.status === 'high') {
    actions.push({
      id: 'wbc-high', severity: (wbc?.value ?? 0) > 30 ? 'critical' : 'warning',
      title: `Raised white cells${wbc ? ` ${wbc.value}` : ''}${neut ? ` (neutrophils ${neut.value}${neut.derived ? ', calculated' : ''})` : ''}`,
      lines: [
        'Look for infection: temperature, pulse, blood pressure, respiratory rate, the wound, chest, urine, lines.',
        'Sepsis screen if unwell: blood cultures before antibiotics, lactate, CRP, urinalysis; start the sepsis bundle within the hour if sepsis is suspected.',
        'Other causes: steroids, recent surgery or trauma, stress; a very high count or immature cells needs a blood film.',
      ],
    });
  }
  if (neut && neut.value != null && neut.value < 1.0) actions.push({ id: 'neut-low', severity: neut.value < 0.5 ? 'critical' : 'warning', title: `Low neutrophils ${neut.value}`, lines: ['Neutropenic precautions; fever with neutrophils below 0.5 is an emergency (neutropenic sepsis: IV antibiotics within the hour).', 'Review drugs (chemotherapy, carbimazole, antibiotics); blood film.'] });
  if (lymph && lymph.status === 'low') actions.push({ id: 'lymph-low', severity: 'info', title: `Low lymphocytes ${lymph.value}`, lines: ['Common with acute stress, sepsis and steroids; if persistent, offer an HIV test and consider malnutrition.'] });
  if (neut?.value != null && lymph?.value) {
    const nlr = r(neut.value / lymph.value, 1);
    interpretation.push(`Neutrophil-to-lymphocyte ratio ${nlr}${nlr >= 6 ? ' — high, supports a significant inflammatory or infective process' : ''}.`);
  }

  // Platelets
  const plt = rows.find(x => x.key === 'plt' && x.value != null) ?? null;
  if (plt?.status === 'low') actions.push({ id: 'plt-low', severity: (plt.value as number) < 50 ? 'critical' : 'warning', title: `Low platelets ${plt.value}`, lines: ['Repeat with a blood film (clumping); look for bleeding, sepsis, liver disease, drugs (heparin).', `Platelet transfusion: below 10 prophylactically, below 50 with bleeding or before a procedure. ${(plt.value as number) < 50 ? 'Hold anticoagulant prophylaxis and avoid IM injections.' : ''}`.trim()] });
  if (plt?.status === 'high') actions.push({ id: 'plt-high', severity: (plt.value as number) > 1000 ? 'critical' : 'info', title: `High platelets ${plt.value}`, lines: ['Usually reactive (infection, inflammation, iron deficiency, bleeding, after surgery); repeat after the cause settles; persistent and very high needs a haematology review.'] });

  // RDW with indices
  const rdw = rows.find(x => x.key === 'rdw' && x.value != null) ?? null;
  if (rdw?.status === 'high') interpretation.push(`RDW ${rdw.shown} raised: mixed red-cell sizes — ${rows.find(x => x.key === 'mcv')?.status === 'low' ? 'with a low MCV this points to iron deficiency' : 'consider mixed deficiency, recent bleeding or transfusion'}.`);

  // Hb / PCV consistency
  const hct = rows.find(x => x.key === 'hct' && x.value != null) ?? null;
  if (hb?.value && hct?.value) {
    const ratio = hct.value / hb.value;
    if (ratio < 2.5 || ratio > 3.6) interpretation.push(`PCV ${hct.shown}% does not match Hb ${hb.shown} g/dL (expected about 3 × Hb): check the sample and the reading.`);
  }
  return actions;
}

/**
 * The review of the LATEST FBC and the latest E/U/Cr on this patient's
 * series, or nothing when neither has been done.
 */
export function reviewLatestPanels(series: Series[], p: ReviewPatient): PanelReview[] {
  const out: PanelReview[] = [];
  const isFbc = (s: Series) => s.panelId === 'fbc' && ['hb', 'wbc', 'plt', 'mcv', 'hct', 'rbc'].includes(s.key);
  const isEucr = (s: Series) => EUCR_KEYS.includes(s.key);
  const gas = gasInvestigations(series);
  for (const panel of ['fbc', 'eucr'] as ReviewPanel[]) {
    const inv = latestInvestigation(series, panel === 'fbc' ? isFbc : isEucr, panel === 'eucr' ? gas : undefined);
    if (!inv) continue;
    const { rows, needs: n } = buildRows(series, inv.id, panel, p);
    if (!rows.length) continue;
    const needs = new Set(n);
    const interpretation: string[] = [];
    const actions = panel === 'fbc' ? fbcActions(rows, p, needs, interpretation) : eucrActions(rows, p, series, inv.id, inv.t, needs, interpretation);
    const held = rows.filter(x => x.status === 'held');
    if (held.length) needs.add(`Correct ${held.map(h => h.label).join(', ')}: ${held.length === 1 ? 'it is' : 'they are'} not used until corrected`);
    out.push({ panel, label: panel === 'fbc' ? 'Full blood count' : 'Electrolytes, urea and creatinine', investigationId: inv.id, at: new Date(inv.t).toISOString(), rows, actions, interpretation, needs: [...needs], isChild: isChildAge(p) });
  }
  return out;
}

/** The review as plain text (for a progress note the clinician chooses to save). */
export function reviewAsText(rv: PanelReview): string {
  const lines: string[] = [`${rv.label} review${rv.draft ? ' (draft rules, not yet confirmed)' : ''} (${new Date(rv.at).toLocaleDateString('en-GB')}) — targets are the mid-point of the normal range. Suggestions; check before acting.`];
  for (const row of rv.rows) {
    if (row.status === 'held') { lines.push(`- ${row.label}: ${row.shown} ${row.unit} — NOT USED (${row.note})`); continue; }
    const diff = row.diff == null ? '' : row.diff < 0 ? `, ${Math.abs(row.diff)} below mid ${row.mid}` : row.diff > 0 ? `, ${row.diff} above mid ${row.mid}` : ', at mid';
    lines.push(`- ${row.label}: ${row.shown} ${row.unit} (${row.status}${diff})${row.total ? `; ${row.total}` : ''}`);
  }
  if (rv.interpretation.length) { lines.push('Interpretation:'); for (const i of rv.interpretation) lines.push(`- ${i}`); }
  for (const a of rv.actions) {
    lines.push(`${a.title}:`);
    for (const l of a.lines) lines.push(`- ${l}`);
    for (const s of a.steps ?? []) lines.push(`- [${s.route}] ${s.text}`);
    for (const l of a.limits ?? []) lines.push(`- Limit: ${l}`);
    for (const m of a.monitoring ?? []) lines.push(`- Monitor: ${m}`);
  }
  if (rv.needs.length) { lines.push('Still needed:'); for (const n of rv.needs) lines.push(`- ${n}`); }
  return lines.join('\n');
}

/** The Hb below which red cells are suggested: 9 actively bleeding, 8 with heart disease or recent/booked surgery, else 7. */
export function transfusionThreshold(p: Pick<ReviewPatient, 'transfusionRisk' | 'activeBleeding'>): number {
  if (p.activeBleeding === true) return LAB_REVIEW_RULES.hbTransfuseBelowActiveBleeding;
  if (p.transfusionRisk === true) return LAB_REVIEW_RULES.hbTransfuseBelowAtRisk;
  return LAB_REVIEW_RULES.hbTransfuseBelow;
}

/** The line shown when an unanswered risk question would change the decision at this Hb (null when it would not). */
export function pendingTransfusionQuestion(p: Pick<ReviewPatient, 'transfusionRisk' | 'activeBleeding'>, hb: number): string | null {
  const threshold = transfusionThreshold(p);
  if (hb < threshold) return null;
  const bleedOpen = p.activeBleeding == null && hb < LAB_REVIEW_RULES.hbTransfuseBelowActiveBleeding;
  const riskOpen = p.transfusionRisk == null && p.activeBleeding !== true && hb < LAB_REVIEW_RULES.hbTransfuseBelowAtRisk;
  if (!bleedOpen && !riskOpen) return null;
  const open = [bleedOpen ? 'active bleeding' : null, riskOpen ? 'heart disease or surgery' : null].filter(Boolean).join(' and ');
  return `${open[0].toUpperCase()}${open.slice(1)} not answered: transfuse below ${LAB_REVIEW_RULES.hbTransfuseBelowActiveBleeding} g/dL if actively bleeding, below ${LAB_REVIEW_RULES.hbTransfuseBelowAtRisk} g/dL with heart disease or surgery (booked or done in the last ${LAB_REVIEW_RULES.surgeryRecentDays} days), otherwise only below ${LAB_REVIEW_RULES.hbTransfuseBelow} g/dL.`;
}

/**
 * Record text that suggests a high risk of osmotic demyelination, heart
 * disease or active bleeding (prefill only; every answer stays editable).
 * The word "surgery" alone no longer counts: surgery comes from the
 * patient's surgery bookings with dates (surgeryRiskFrom).
 */
export function riskFromText(text: string): { naHighRisk: boolean | null; transfusionRisk: boolean | null; activeBleeding: boolean | null } {
  const t = text.toLowerCase();
  const na = /alcohol|malnutrition|malnourish|cirrhosis|liver disease/.test(t) ? true : null;
  const heart = /heart failure|ischaemic heart|ischemic heart|coronary|angina|myocardial|cardiac disease|heart disease|cardiomyopathy/.test(t) ? true : null;
  const bleed = /active(ly)? bleed|ongoing (bleed|haemorrhage|hemorrhage)|bleeding now|currently bleeding|acute (upper |lower )?(gi |gastrointestinal )?(bleed|haemorrhage|hemorrhage)/.test(t) ? true : null;
  return { naHighRisk: na, transfusionRisk: heart, activeBleeding: bleed };
}

/** A surgery booking (the fields the prefill reads). */
export interface SurgeryForRisk {
  status: string;
  scheduledDate?: Date | string | null;
  actualEndTime?: Date | string | null;
}

/**
 * True when an operation was done in the last 7 days or is booked within the
 * next 14 days (cancelled and postponed bookings ignored); null otherwise
 * (not answered, so the clinician decides).
 */
export function surgeryRiskFrom(surgeries: SurgeryForRisk[], now: Date = new Date()): true | null {
  const day = 86_400_000;
  const t = now.getTime();
  for (const s of surgeries) {
    if (s.status === 'cancelled' || s.status === 'postponed') continue;
    const when = s.status === 'completed' ? (s.actualEndTime ?? s.scheduledDate) : s.status === 'in-progress' ? now : s.scheduledDate;
    if (!when) continue;
    const at = new Date(when).getTime();
    if (!Number.isFinite(at)) continue;
    if (s.status === 'completed' || s.status === 'in-progress') {
      if (at <= t + day && t - at <= LAB_REVIEW_RULES.surgeryRecentDays * day) return true;
    } else if (at >= t - LAB_REVIEW_RULES.surgeryRecentDays * day && at - t <= LAB_REVIEW_RULES.surgeryBookedAheadDays * day) {
      // Booked: a date in the next 14 days, or one in the last 7 days not yet marked done.
      return true;
    }
  }
  return null;
}

/** The review in the shared calculator-report shape, for the calculator PDF. */
export function reviewAsCalculatorReport(rv: PanelReview, patient: import('../calculators/report/types').ReportPatient): import('../calculators/report/types').CalculatorReport {
  const fmtRange = (x: ParamRow) => (x.range ? `${x.range.low ?? '—'}–${x.range.high ?? '—'}` : 'no range');
  return {
    calculatorId: `lab-review-${rv.panel}`,
    calculatorName: `${rv.label} review${rv.draft ? ' (draft rules)' : ''}`,
    patient,
    inputs: rv.rows.map(x => ({
      label: x.label,
      value: x.status === 'held'
        ? `${x.shown} ${x.unit} — NOT USED: ${x.note}`
        : `${x.shown} ${x.unit} (range ${fmtRange(x)}${x.mid != null ? `, mid ${x.mid}` : ''}${x.diff != null && x.diff !== 0 ? `, ${x.diff < 0 ? 'deficit' : 'excess'} ${Math.abs(x.diff)}` : ''}; ${x.status})`,
    })),
    results: rv.rows.filter(x => x.total).map(x => ({ label: x.label, value: x.total as string })),
    notes: rv.interpretation,
    plan: {
      title: 'Corrections and measures (suggestions for the prescriber)',
      target: 'Mid-point of the normal range, within the safe daily limits below.',
      steps: rv.actions.map(a => ({
        heading: a.title,
        lines: [...a.lines.map(l => ({ label: '•', value: l })), ...(a.steps ?? []).map(s => ({ label: s.route, value: s.text }))],
        cautions: [],
      })),
      hardLimits: rv.actions.flatMap(a => a.limits ?? []),
      monitoring: rv.actions.flatMap(a => a.monitoring ?? []),
      prerequisites: rv.needs,
      sections: [],
    },
  };
}
