/**
 * Results-aware prescribing (owner 30 Dec 2026): each medicine against the
 * patient's latest results, on the prescribe form and on the current
 * medicines (the medication chart). Pure.
 *
 * It widens the existing prescribing safety, it is not a second engine:
 *   - the kidney rules are the MDT renal table (mdt/safetyRules RENAL_RULES),
 *     here with the eGFR's date and source, from results of the last 7 days;
 *   - acute kidney injury, platelets halving and INR before a booked
 *     operation come from the results trend alerts (results/labTrends.ts);
 *   - values come from the results series (results/series.ts) with the same
 *     "usable" test as the trend alerts (no bounds, no impossible values);
 *   - the eGFR is the lab's, else calculated from the creatinine with the
 *     app's one eGFR (renal/egfr.ts: CKD-EPI 2021 adults, bedside Schwartz
 *     under 18 with a height);
 *   - drug names resolve through the safety screen (drugRules.resolveSafetyDrug).
 *
 * Each finding is a SafetyFlag of kind 'lab_result', so the prescribe form's
 * typed reasons and the SafetyOverride records carry it (prescribe.ts).
 * Never a refusal (owner rule): the prescriber holds, changes the dose, or
 * continues with a one-line reason that is saved. A missing result is never
 * read as normal: a kidney-cleared medicine with no creatinine in the last 7
 * days says so (information, no reason needed). Children: no adult doses
 * (BNF for Children wording). No doses are changed and nothing is sent.
 *
 * DRAFT until the owner confirms the rules and wording (RESULTS_RX_CONFIRMED).
 */
import { ANALYTE_BY_KEY, refFor } from '../../clinician-assistant/services/engine/referenceRanges';
import { isSystemicRoute } from '../../mdt/drugLexicon';
import { RENAL_RULES, type Matcher } from '../../mdt/safetyRules';
import type { FlagSeverity, SafetyFlag } from '../../mdt/records';
import { estimateEgfr } from '../../renal/egfr';
import { allSeries, buildSeries, type Series, type SeriesPoint } from '../../results/series';
import { BNFC, gasInvestigations, type SurgeryForRisk } from '../../results/labReview';
import { trendAlerts, usablePoints, type TrendAlert } from '../../results/labTrends';
import type { Sex } from '../../results/labPanels';
import type { Investigation } from '../../../types';
import { resolveSafetyDrug, type ResolvedSafetyDrug, type SafetyClass } from './drugRules';

/** Not yet confirmed by the owner: these warnings show "Draft rules". */
export const RESULTS_RX_CONFIRMED = false;

export const RESULTS_RX_RULES = {
  /** Only results from the last N days are used (owner 30 Dec 2026). */
  days: 7,
  /** Potassium (mmol/L): high from, red from; low below, red below. */
  kHighFrom: 5.5,
  kHighRedFrom: 6.0,
  kLowBelow: 3.0,
  kLowRedBelow: 2.5,
  /** Warfarin: INR above the usual 2–3 range; red from. */
  inrAboveRange: 3.0,
  inrRedFrom: 5.0,
  /** Heparin / LMWH with platelets below this (x10^9/L). */
  pltLowBelow: 50,
  /** Liver: ALT/AST at or above N× the upper limit, or bilirubin at or above N× (as the liver review). */
  altMultiple: 3,
  biliMultiple: 2,
  /** Glucose (mmol/L): low below, red below; high above (with steroids). */
  glucoseLowBelow: 4.0,
  glucoseLowRedBelow: 3.0,
  glucoseHighAbove: 11.0,
} as const;

const D = 86_400_000;
const dateText = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const rnd = (n: number, dp = 1) => { const f = 10 ** dp; return Math.round(n * f) / f; };
/** A dose written in a message: a child gets the BNF for Children line instead. */
const DOSE_RE = /\b\d+(?:\.\d+)?\s*(?:mg|mcg|micrograms?|g|mmol|mL|ml|units?|IU)\b(?!\s*\/\s*(?:L|dL|day|kg))|\b\d+(?:\.\d+)?\s*mg\/kg\b/i;

export interface ResultValue {
  value: number;
  t: number;
  invId: string;
  /** "(blood gas)" when it came from a gas. */
  note?: string;
}

export interface ResultsRxPatient {
  ageYears?: number | null;
  sex?: unknown;
  heightCm?: number | null;
  surgeries?: SurgeryForRisk[];
}

/** What the rules read from the results (each within the window, or absent). */
export interface ResultFacts {
  now: number;
  /** Under 18, or the age is not recorded: no adult doses. */
  child: boolean;
  k?: ResultValue;
  glucose?: ResultValue;
  inr?: ResultValue;
  plt?: ResultValue;
  /** The worse of ALT and AST as a multiple of its upper limit, and bilirubin's. */
  transX?: ResultValue & { label: string };
  biliX?: ResultValue;
  egfr?: ResultValue & { source: 'lab' | 'calculated' };
  /** A creatinine within the window that could not give an eGFR (age, sex or a child's height missing). */
  creatinineOnly?: ResultValue & { missing: string[] };
  aki?: TrendAlert;
  pltFall?: TrendAlert;
  inrSurgery?: TrendAlert;
}

const sexOf = (raw: unknown): Sex | undefined => (raw === 'male' || raw === 'female' ? raw : undefined);

function latestIn(s: Series | undefined, since: number, exclude?: Set<string>): SeriesPoint | undefined {
  const pts = usablePoints(s, exclude).filter(p => p.t >= since);
  return pts[pts.length - 1];
}

const upperOf = (s: Series | undefined, sex: Sex | undefined) => {
  const def = s ? ANALYTE_BY_KEY[s.key] : undefined;
  const hi = s?.range?.high ?? (def ? refFor(def, sex ?? 'unspecified')?.high : undefined);
  return hi && hi > 0 ? hi : undefined;
};

/** The patient's results as the prescribing rules read them. */
export function resultFacts(investigations: Investigation[], p: ResultsRxPatient, now: Date = new Date()): ResultFacts {
  const t0 = now.getTime();
  const since = t0 - RESULTS_RX_RULES.days * D;
  const child = p.ageYears == null || p.ageYears < 18;
  const out: ResultFacts = { now: t0, child };
  if (!investigations?.length) return out;
  const sex = sexOf(p.sex);
  const series = allSeries(buildSeries(investigations, { sex }));
  const by = (key: string) => series.find(s => s.key === key);
  const gas = gasInvestigations(series);
  const pv = (pt: SeriesPoint | undefined, note?: string): ResultValue | undefined =>
    (pt ? { value: pt.value, t: pt.t, invId: pt.investigationId, ...(note ? { note } : {}) } : undefined);

  // Potassium: the laboratory's first; a blood gas's only when there is nothing else.
  const kLab = latestIn(by('k'), since, gas);
  const kAny = latestIn(by('k'), since);
  out.k = kLab ? pv(kLab) : pv(kAny, kAny ? '(blood gas)' : undefined);
  out.glucose = pv(latestIn(by('glucose'), since));
  out.inr = pv(latestIn(by('inr'), since));
  out.plt = pv(latestIn(by('plt'), since));

  for (const key of ['alt', 'ast']) {
    const s = by(key); const pt = latestIn(s, since); const hi = upperOf(s, sex);
    if (pt && hi) {
      const x = pt.value / hi;
      if (!out.transX || x > out.transX.value) out.transX = { value: x, t: pt.t, invId: pt.investigationId, label: `${key.toUpperCase()} ${rnd(pt.value, 0)}` };
    }
  }
  { const s = by('bilirubinTotal'); const pt = latestIn(s, since); const hi = upperOf(s, sex); if (pt && hi) out.biliX = { value: pt.value / hi, t: pt.t, invId: pt.investigationId }; }

  // eGFR: the lab's reported eGFR when it is the newest; else calculated from the newest creatinine.
  const egfrLab = latestIn(by('egfr'), since);
  const cr = latestIn(by('creatinine'), since);
  if (egfrLab && (!cr || egfrLab.t >= cr.t)) out.egfr = { value: egfrLab.value, t: egfrLab.t, invId: egfrLab.investigationId, source: 'lab' };
  else if (cr) {
    const e = estimateEgfr({ creatinine: cr.value, creatinineUnit: 'umol/L', ageYears: p.ageYears ?? null, sex: p.sex, heightCm: p.heightCm ?? null });
    if (e.value != null && Number.isFinite(e.value)) out.egfr = { value: Math.round(e.value), t: cr.t, invId: cr.investigationId, source: 'calculated' };
    else out.creatinineOnly = { value: cr.value, t: cr.t, invId: cr.investigationId, missing: e.missing.filter(m => m !== 'creatinine') };
  }

  const alerts = trendAlerts(series, { sex, surgeries: p.surgeries ?? [], now });
  const recent = (a: TrendAlert | undefined) => (a && a.at >= since ? a : undefined);
  out.aki = recent(alerts.find(a => a.kind === 'cr-rise'));
  out.pltFall = recent(alerts.find(a => a.kind === 'plt-fall'));
  out.inrSurgery = recent(alerts.find(a => a.kind === 'inr-surgery'));
  return out;
}

// ── The rules ───────────────────────────────────────────────────────────────

export interface ResultsRxMed {
  /** The line id the flag points at (new:<draft id> on the form, cur:<line ref> on the chart). */
  lineId: string;
  name: string;
  route?: string;
}

const has = (d: ResolvedSafetyDrug, classes: SafetyClass[] = [], keys: string[] = []) =>
  classes.some(c => d.classes.includes(c)) || keys.includes(d.key);
const matches = (m: Matcher, d: ResolvedSafetyDrug) => has(d, (m.classes ?? []) as SafetyClass[], m.keys ?? []);

/** Kidney-cleared or kidney-affecting: any drug in the renal table. */
export const isRenalDrug = (d: ResolvedSafetyDrug) => RENAL_RULES.some(r => matches(r.match, d));

const SEP = '|';
/** A flag id: the rule and the result it read, then the line. The part before "|" is the same on the form and on the chart. */
const flagId = (rule: string, invId: string, lineId: string) => `labrx:${rule}:${invId}${SEP}${lineId}`;
/** The part of a result flag id that does not depend on the line (so a reason given once is not asked again for the same result). */
export const resultFlagBase = (id: string) => id.split(SEP)[0];
export const isResultFlag = (f: Pick<SafetyFlag, 'kind'>) => f.kind === 'lab_result';


interface Hit { rule: string; invId: string; severity: FlagSeverity; message: string; action?: string }

function hitsFor(d: ResolvedSafetyDrug, f: ResultFacts): Hit[] {
  const R = RESULTS_RX_RULES;
  const out: Hit[] = [];
  const name = d.label;
  const at = (v: { t: number }) => dateText(v.t);

  // ── Kidney ──
  if (isRenalDrug(d)) {
    if (f.aki) {
      const stop = has(d, ['nsaid']) ? 'Avoid NSAIDs in acute kidney injury.'
        : has(d, ['acei', 'arb', 'metformin', 'k_sparing', 'loop', 'thiazide']) ? `Hold ${name} while the kidney injury lasts (restart when creatinine is back to baseline).`
          : has(d, ['aminoglycoside', 'glycopeptide']) ? `${name} in acute kidney injury: use an alternative if possible; otherwise dose by levels and the current kidney function.`
            : `${name} is kidney-cleared: re-dose for the current kidney function.`;
      out.push({ rule: 'aki', invId: `${f.aki.at}`, severity: 'major', message: `${f.aki.title} (${dateText(f.aki.at)}). ${stop}`, action: 'Hold, change the dose, or continue with your reason. Repeat creatinine, urea and potassium within 24 hours.' });
    }
    if (f.egfr) {
      const rule = RENAL_RULES.find(r => matches(r.match, d) && f.egfr!.value < r.below);
      if (rule) {
        const src = f.egfr.source === 'lab' ? 'eGFR' : 'eGFR (calculated from creatinine)';
        out.push({
          rule: `egfr-${RENAL_RULES.indexOf(rule)}`, invId: f.egfr.invId, severity: rule.severity === 'caution' || rule.severity === 'info' ? 'caution' : 'major',
          // A child gets no adult dose from the renal table: the BNF for Children line instead.
          message: f.child && DOSE_RE.test(rule.message)
            ? `${src} ${f.egfr.value} on ${at(f.egfr)}: ${name} needs a kidney dose adjustment. ${BNFC}`
            : `${src} ${f.egfr.value} on ${at(f.egfr)}: ${rule.message}`,
        });
      }
    } else if (!f.aki) {
      const why = f.creatinineOnly
        ? `Creatinine ${rnd(f.creatinineOnly.value, 0)} µmol/L on ${at(f.creatinineOnly)}, but the eGFR cannot be worked out (${f.creatinineOnly.missing.join(', ') || 'details'} not recorded)`
        : `No creatinine in the last ${R.days} days`;
      out.push({ rule: f.creatinineOnly ? 'egfr-unknown' : 'no-cr', invId: f.creatinineOnly?.invId ?? 'none', severity: 'info',
        message: `${why}: ${name} depends on kidney function. Check the creatinine (eGFR) before relying on this dose.` });
    }
  }

  // ── Potassium ──
  if (f.k) {
    const kText = `Potassium ${f.k.value}${f.k.note ? ` ${f.k.note}` : ''} on ${at(f.k)}`;
    if (f.k.value >= R.kHighFrom && has(d, ['acei', 'arb', 'k_sparing', 'k_supplement'], ['trimethoprim', 'cotrimoxazole'])) {
      out.push({ rule: 'k-high', invId: f.k.invId, severity: f.k.value >= R.kHighRedFrom ? 'major' : 'caution',
        message: `${kText}: ${name} raises potassium further. Hold or reduce it; repeat the potassium.`, action: f.k.value >= R.kHighRedFrom ? 'ECG and the high-potassium steps in the results review.' : undefined });
    }
    if (f.k.value < R.kLowBelow && has(d, ['digoxin', 'qt'])) {
      out.push({ rule: 'k-low', invId: f.k.invId, severity: f.k.value < R.kLowRedBelow ? 'major' : 'caution',
        message: `${kText}: low potassium raises the risk of ${has(d, ['digoxin']) ? 'digoxin toxicity' : 'a QT arrhythmia'} with ${name}. Correct potassium (and magnesium) first; ECG.` });
    }
  }

  // ── Clotting and platelets ──
  if (f.inr && has(d, ['vka']) && f.inr.value > R.inrAboveRange) {
    out.push({ rule: 'inr-warfarin', invId: f.inr.invId, severity: f.inr.value >= R.inrRedFrom ? 'major' : 'caution',
      message: `INR ${f.inr.value} on ${at(f.inr)}: above the usual warfarin range (2–3). Omit or reduce ${name} as the clotting review sets out; check for bleeding.` });
  }
  if (has(d, ['lmwh'], ['heparin'])) {
    if (f.pltFall) {
      out.push({ rule: 'plt-fall', invId: `${f.pltFall.at}`, severity: 'major',
        message: `${f.pltFall.title} (${dateText(f.pltFall.at)}). Score the 4Ts; if HIT is likely, stop all heparin (including ${name}) and discuss a non-heparin anticoagulant with haematology.` });
    } else if (f.plt && f.plt.value < R.pltLowBelow) {
      out.push({ rule: 'plt-low', invId: f.plt.invId, severity: 'major',
        message: `Platelets ${rnd(f.plt.value, 0)} on ${at(f.plt)}: bleeding risk on ${name}. Review whether it is still needed; check for HIT if heparin was started in the last 5–10 days.` });
    }
  }
  if (f.inrSurgery && has(d, ['anticoagulant', 'antiplatelet', 'vka', 'lmwh', 'doac'])) {
    out.push({ rule: 'inr-surgery', invId: `${f.inrSurgery.at}`, severity: 'caution',
      message: `${f.inrSurgery.title}: plan when ${name} stops before theatre (and any bridging) with the surgeon.` });
  }

  // ── Liver ──
  const liver = (f.transX && f.transX.value >= R.altMultiple) || (f.biliX && f.biliX.value >= R.biliMultiple);
  if (liver) {
    const what = [f.transX && f.transX.value >= R.altMultiple ? `${f.transX.label} (${rnd(f.transX.value)}× the upper limit) on ${at(f.transX)}` : '',
      f.biliX && f.biliX.value >= R.biliMultiple ? `bilirubin ${rnd(f.biliX.value)}× the upper limit on ${at(f.biliX)}` : ''].filter(Boolean).join(' and ');
    const inv = f.transX?.invId ?? f.biliX!.invId;
    if (d.key === 'paracetamol') {
      out.push({ rule: 'liver-paracetamol', invId: inv, severity: 'caution',
        message: f.child
          ? `${what}: paracetamol with liver injury. Check the total given in 24 hours. ${BNFC}`
          : `${what}: paracetamol with liver injury. Adult maximum 4 g a day; at most 15 mg/kg per dose (about 3 g a day) if under 50 kg, malnourished, alcohol excess or liver disease. Review with a senior whether to continue.` });
    } else if (has(d, ['methotrexate', 'antitubercular'], ['ketoconazole', 'isoniazid', 'rifampicin'])) {
      out.push({ rule: 'liver-hepatotoxic', invId: inv, severity: 'major',
        message: `${what}: ${name} is hepatotoxic. Hold it and review with a senior (or the TB / specialist team).` });
    }
  }

  // ── Glucose ──
  if (f.glucose) {
    if (f.glucose.value < R.glucoseLowBelow && has(d, ['insulin', 'sulfonylurea'])) {
      out.push({ rule: 'glucose-low', invId: f.glucose.invId, severity: f.glucose.value < R.glucoseLowRedBelow ? 'major' : 'caution',
        message: `Glucose ${f.glucose.value} mmol/L on ${at(f.glucose)}: hypoglycaemia on ${name}. Review the dose before the next one; check the glucose before each dose.` });
    }
    if (f.glucose.value > R.glucoseHighAbove && has(d, ['corticosteroid'])) {
      out.push({ rule: 'glucose-high', invId: f.glucose.invId, severity: 'caution',
        message: `Glucose ${f.glucose.value} mmol/L on ${at(f.glucose)}: ${name} raises glucose further. Check the glucose at least twice a day and adjust the diabetes treatment.` });
    }
  }
  return out;
}

/** The result warnings for these medicines (systemic routes only), red first. */
export function resultFlags(meds: ResultsRxMed[], facts: ResultFacts): SafetyFlag[] {
  const out: SafetyFlag[] = [];
  for (const m of meds) {
    if (!(m.name || '').trim() || !isSystemicRoute(m.route)) continue;
    const d = resolveSafetyDrug(m.name);
    if (!d.known) continue;
    for (const h of hitsFor(d, facts)) {
      out.push({ id: flagId(h.rule, h.invId, m.lineId), kind: 'lab_result', severity: h.severity, message: `${d.label}: ${h.message}`, ...(h.action ? { action: h.action } : {}), lineIds: [m.lineId] });
    }
  }
  const ORDER: Record<FlagSeverity, number> = { contraindicated: 0, major: 1, caution: 2, info: 3 };
  return out.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

/**
 * The form's flags plus the result warnings. Where a result warning speaks
 * about the kidneys or the liver for a line, the older undated kidney /
 * liver flag on that line (from the latest result of any age) is dropped:
 * one warning, with its date.
 */
export function mergeResultFlags(existing: SafetyFlag[], results: SafetyFlag[]): SafetyFlag[] {
  const kidneyLines = new Set(results.filter(f => /^labrx:(aki|egfr-\d+):/.test(f.id)).flatMap(f => f.lineIds));
  const liverLines = new Set(results.filter(f => /^labrx:liver-/.test(f.id)).flatMap(f => f.lineIds));
  const kept = existing.filter(f => !((f.kind === 'renal' && f.lineIds.some(l => kidneyLines.has(l))) || (f.kind === 'hepatic' && f.lineIds.some(l => liverLines.has(l)))));
  return [...results, ...kept];
}
