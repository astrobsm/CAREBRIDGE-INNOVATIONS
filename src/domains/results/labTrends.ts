/**
 * Results trend alerts (owner choices, 30 Dec 2026). Pure.
 *
 * Each new result is compared with the patient's earlier results, so a
 * change that matters is seen even when the new value is still "in range":
 *  - sodium changing faster than the safe daily limit (8 mmol/L in 24 h; 6
 *    with alcohol excess, malnutrition or low potassium), either direction;
 *  - creatinine rising (KDIGO: 1.5× the lowest value in 7 days, or up
 *    26.5 µmol/L within 48 hours), staged with the engine's akiStage;
 *  - Hb falling 2 g/dL or more against a result within 7 days;
 *  - potassium moving 1.0 mmol/L or more within 24 hours;
 *  - platelets halving against a result within 7 days (possible HIT or sepsis);
 *  - INR above 1.5 with an operation booked in the next 14 days.
 *
 * Values come from buildSeries (canonical units). Held (impossible) values
 * and values reported as a bound ("<5") are never used; nothing missing is
 * assumed. A blood gas's sodium or potassium is not compared with the lab's
 * electrolytes (gasInvestigations). The alerts carry no doses: they point to
 * the results review, where corrections are built (children: BNF for
 * Children there).
 *
 * Owner-confirmed 30 Dec 2026: all 10 rules/wording items in PR #293.
 */
import { ANALYTE_BY_KEY } from '../clinician-assistant/services/engine/referenceRanges';
import { akiStage } from '../clinician-assistant/services/engine/modules/renal';
import type { Investigation } from '../../types';
import { allSeries, buildSeries, type Series, type SeriesPoint } from './series';
import { gasInvestigations, heldReason, r, riskFromText, type SurgeryForRisk } from './labReview';
import type { Sex } from './labPanels';

/** Owner-confirmed 30 Dec 2026 (PR #293 items 1-10): no "Draft rules" badge. */
export const LAB_TRENDS_CONFIRMED = true;

export const LAB_TREND_RULES = {
  /** Sodium: most change allowed in any 24 hours… */
  naMaxChangePer24h: 8,
  /** …with alcohol excess, malnutrition or low potassium. */
  naMaxChangePer24hHighRisk: 6,
  /** A sodium change this large (mmol/L in 24 h) is critical. */
  naCriticalChangePer24h: 12,
  /** Earlier sodium results compared: within this many hours. */
  naLookbackHours: 48,
  /** Creatinine: × the lowest value in the last N days (KDIGO). */
  crRatio: 1.5,
  crBaselineDays: 7,
  /** Creatinine: an absolute rise (µmol/L) within N hours (KDIGO). */
  crAbsRiseUmol: 26.5,
  crAbsRiseHours: 48,
  /** Hb: a fall of this much (g/dL) against a result within N days. */
  hbFallGdl: 2,
  hbLookbackDays: 7,
  /** Potassium: a change of this much (mmol/L) within N hours. */
  kChange: 1.0,
  kLookbackHours: 24,
  /** Platelets: at or below this fraction of the highest result within N days. */
  pltFraction: 0.5,
  pltLookbackDays: 7,
  /** INR: above this with an operation booked within N days. */
  inrAbove: 1.5,
  inrSurgeryAheadDays: 14,
  /** The INR checked is the latest one within this many days. */
  inrRecentDays: 14,
  /** Patient page and ward round: alerts from results in the last N hours. */
  bannerHours: 7 * 24,
  /** Today home: new result warnings in the last N hours. */
  todayHours: 48,
} as const;

export type TrendAlertKind = 'na-fast' | 'cr-rise' | 'hb-fall' | 'k-change' | 'plt-fall' | 'inr-surgery';

export interface TrendAlert {
  id: string;
  kind: TrendAlertKind;
  severity: 'critical' | 'warning' | 'info';
  /** One-line summary, e.g. "Creatinine 1.8× its lowest in 7 days (kidney injury stage 1)". */
  title: string;
  /** What to check or do (no doses). */
  lines: string[];
  /** When the newest result in the comparison was taken (ms). */
  at: number;
  /** The value it was compared with, and when. */
  from: { value: number; at: number };
  to: { value: number; at: number };
  unit: string;
  draft: boolean;
}

export interface TrendContext {
  sex?: Sex;
  /** Alcohol excess, malnutrition or low potassium (from the record). null = not answered. */
  naHighRisk?: boolean | null;
  surgeries?: SurgeryForRisk[];
  now?: Date;
  /** Only alerts whose newest result is within this many hours of now. */
  maxAgeHours?: number;
}

const H = 3_600_000;
const D = 24 * H;
const unitOf = (key: string) => { const u = ANALYTE_BY_KEY[key]?.unit ?? ''; return u === 'umol/L' ? 'µmol/L' : u; };
const dateText = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const hoursText = (ms: number) => { const h = Math.round(ms / H); return h < 48 ? `${h} hour${h === 1 ? '' : 's'}` : `${Math.round(ms / D)} days`; };

/** Points that may be used: a real number, not a bound, not impossible; gas results excluded when asked. */
export function usablePoints(s: Series | undefined, exclude?: Set<string>): SeriesPoint[] {
  if (!s) return [];
  const def = ANALYTE_BY_KEY[s.key];
  return s.points.filter(p => !p.comparator && Number.isFinite(p.value) && !heldReason(def, p.value) && !exclude?.has(p.investigationId));
}

const earlier = (pts: SeriesPoint[], last: SeriesPoint, withinMs: number) =>
  pts.filter(p => p.t < last.t && last.t - p.t <= withinMs && p.investigationId !== last.investigationId);

function sodium(series: Series[], ctx: TrendContext, gas: Set<string>, kLow: boolean): TrendAlert | null {
  const pts = usablePoints(series.find(s => s.key === 'na'), gas);
  const last = pts[pts.length - 1];
  if (!last) return null;
  const highRisk = ctx.naHighRisk === true || kLow;
  const cap = highRisk ? LAB_TREND_RULES.naMaxChangePer24hHighRisk : LAB_TREND_RULES.naMaxChangePer24h;
  // The fastest change against any earlier result in 48 hours, as mmol/L per 24 h
  // (a gap under 24 hours counts the whole change: the limit is "in any 24 hours").
  let worst: { p: SeriesPoint; per24: number } | null = null;
  for (const p of earlier(pts, last, LAB_TREND_RULES.naLookbackHours * H)) {
    const gap = last.t - p.t;
    const per24 = Math.abs(last.value - p.value) * (gap <= D ? 1 : D / gap);
    if (!worst || per24 > worst.per24) worst = { p, per24 };
  }
  if (!worst) return null;
  const rise = last.value > worst.p.value;
  const change = r(Math.abs(last.value - worst.p.value), 0);
  const per24 = r(worst.per24, 1);
  const unanswered = ctx.naHighRisk == null && !kLow;
  if (per24 <= cap && !(unanswered && per24 > LAB_TREND_RULES.naMaxChangePer24hHighRisk)) return null;
  const overCap = per24 > cap;
  return {
    id: 'trend-na', kind: 'na-fast',
    severity: !overCap ? 'info' : per24 > LAB_TREND_RULES.naCriticalChangePer24h ? 'critical' : 'warning',
    title: `Sodium ${rise ? 'rose' : 'fell'} ${change} mmol/L in ${hoursText(last.t - worst.p.t)} (${worst.p.value} → ${last.value})`,
    lines: [
      overCap
        ? `Faster than the safe limit of ${cap} mmol/L in 24 hours${highRisk ? ' (high risk: alcohol, malnutrition or low potassium)' : ''}.`
        : `Within 8 mmol/L but above 6 mmol/L in 24 hours: the limit is 6 if there is alcohol excess, malnutrition or low potassium (not yet answered).`,
      rise
        ? 'Rising too fast risks osmotic demyelination: review the fluids now (stop hypertonic or 0.9% saline if running), check urine output (a large dilute diuresis speeds the rise) and discuss re-lowering with the renal team.'
        : 'Falling too fast risks brain swelling: review the fluids now (hypotonic fluids, 5% glucose), the fluid balance and any desmopressin or thiazide.',
      'Repeat the sodium within 2–4 hours to confirm, and every 4–6 hours while it is moving.',
    ],
    at: last.t, from: { value: worst.p.value, at: worst.p.t }, to: { value: last.value, at: last.t }, unit: 'mmol/L', draft: !LAB_TRENDS_CONFIRMED,
  };
}

function creatinine(series: Series[]): TrendAlert | null {
  const pts = usablePoints(series.find(s => s.key === 'creatinine')).filter(p => p.value > 0);
  const last = pts[pts.length - 1];
  if (!last) return null;
  const week = earlier(pts, last, LAB_TREND_RULES.crBaselineDays * D);
  if (!week.length) return null;
  const low = week.reduce((a, b) => (b.value < a.value ? b : a));
  const ratio = last.value / low.value;
  let stage: number; let basis: string; let from = low;
  if (ratio >= LAB_TREND_RULES.crRatio) {
    const aki = akiStage(last.value, low.value, null);
    stage = aki?.stage || 1;
    basis = `${r(ratio, 1)}× its lowest in ${LAB_TREND_RULES.crBaselineDays} days`;
  } else {
    const twoDays = earlier(pts, last, LAB_TREND_RULES.crAbsRiseHours * H);
    if (!twoDays.length) return null;
    const low48 = twoDays.reduce((a, b) => (b.value < a.value ? b : a));
    const rise = last.value - low48.value;
    if (rise < LAB_TREND_RULES.crAbsRiseUmol) return null;
    stage = 1; from = low48;
    basis = `up ${r(rise, 0)} µmol/L in ${hoursText(last.t - low48.t)}`;
  }
  return {
    id: 'trend-cr', kind: 'cr-rise', severity: stage >= 2 ? 'critical' : 'warning',
    title: `Creatinine ${basis} (${r(from.value, 0)} → ${r(last.value, 0)} µmol/L): acute kidney injury, KDIGO stage ${stage}`,
    lines: [
      'Assess fluid status and urine output (consider a catheter and hourly output); treat hypovolaemia or sepsis.',
      'Stop or hold nephrotoxins and kidney-cleared risks: NSAIDs, aminoglycosides, contrast, ACE inhibitors/ARBs, metformin, diuretics as appropriate; re-dose kidney-cleared medicines.',
      'Exclude obstruction (bladder scan, kidney ultrasound); urinalysis.',
      'Repeat creatinine, urea and potassium within 24 hours.',
    ],
    at: last.t, from: { value: from.value, at: from.t }, to: { value: last.value, at: last.t }, unit: 'µmol/L', draft: !LAB_TRENDS_CONFIRMED,
  };
}

function hbFall(series: Series[]): TrendAlert | null {
  const pts = usablePoints(series.find(s => s.key === 'hb'));
  const last = pts[pts.length - 1];
  if (!last) return null;
  const prior = earlier(pts, last, LAB_TREND_RULES.hbLookbackDays * D);
  if (!prior.length) return null;
  const high = prior.reduce((a, b) => (b.value > a.value ? b : a));
  const fall = r(high.value - last.value, 1);
  if (fall < LAB_TREND_RULES.hbFallGdl) return null;
  return {
    id: 'trend-hb', kind: 'hb-fall', severity: last.value < 7 || fall >= 3 ? 'critical' : 'warning',
    title: `Hb fell ${fall} g/dL since ${dateText(high.t)} (${high.value} → ${last.value} g/dL)`,
    lines: [
      'Look for bleeding: the wound and drains, stool (melaena), vomit, urine, a haematoma; pulse and blood pressure now.',
      'Consider dilution after large IV fluid volumes, haemolysis (bilirubin, LDH, film) and a sampling error; repeat the Hb.',
      'Group and save; the results review shows whether blood is indicated at this level.',
    ],
    at: last.t, from: { value: high.value, at: high.t }, to: { value: last.value, at: last.t }, unit: 'g/dL', draft: !LAB_TRENDS_CONFIRMED,
  };
}

function potassium(series: Series[], gas: Set<string>): TrendAlert | null {
  const pts = usablePoints(series.find(s => s.key === 'k'), gas);
  const last = pts[pts.length - 1];
  if (!last) return null;
  let worst: SeriesPoint | null = null;
  for (const p of earlier(pts, last, LAB_TREND_RULES.kLookbackHours * H)) if (!worst || Math.abs(last.value - p.value) > Math.abs(last.value - worst.value)) worst = p;
  if (!worst) return null;
  const change = r(Math.abs(last.value - worst.value), 1);
  if (change < LAB_TREND_RULES.kChange) return null;
  const rise = last.value > worst.value;
  return {
    id: 'trend-k', kind: 'k-change', severity: last.value >= 6 || last.value < 2.5 ? 'critical' : 'warning',
    title: `Potassium ${rise ? 'rose' : 'fell'} ${change} mmol/L in ${hoursText(last.t - worst.t)} (${worst.value} → ${last.value})`,
    lines: [
      rise ? 'Exclude a haemolysed or delayed sample, but act on a high value: ECG now.' : 'ECG if below 3.0 or with symptoms; check magnesium.',
      rise
        ? 'Review potassium in fluids and feeds, potassium-sparing diuretics, ACE inhibitors/ARBs, trimethoprim, NSAIDs, and kidney function.'
        : 'Review the cause: insulin or a glucose–insulin infusion, diuretics, vomiting or diarrhoea, NG losses, salbutamol, refeeding.',
      'Repeat the potassium within 4–6 hours.',
    ],
    at: last.t, from: { value: worst.value, at: worst.t }, to: { value: last.value, at: last.t }, unit: 'mmol/L', draft: !LAB_TRENDS_CONFIRMED,
  };
}

function platelets(series: Series[]): TrendAlert | null {
  const pts = usablePoints(series.find(s => s.key === 'plt'));
  const last = pts[pts.length - 1];
  if (!last) return null;
  const prior = earlier(pts, last, LAB_TREND_RULES.pltLookbackDays * D);
  if (!prior.length) return null;
  const high = prior.reduce((a, b) => (b.value > a.value ? b : a));
  if (high.value <= 0 || last.value > high.value * LAB_TREND_RULES.pltFraction) return null;
  const pct = Math.round((1 - last.value / high.value) * 100);
  return {
    id: 'trend-plt', kind: 'plt-fall', severity: last.value < 50 ? 'critical' : 'warning',
    title: `Platelets fell ${pct}% since ${dateText(high.t)} (${r(high.value, 0)} → ${r(last.value, 0)}): possible heparin-induced thrombocytopenia (HIT) or sepsis`,
    lines: [
      'Check heparin exposure (prophylaxis, flushes) in the last 5–10 days: score the 4Ts; if HIT is likely, stop all heparin and discuss a non-heparin anticoagulant with haematology.',
      'Sepsis screen (temperature, lactate, cultures) and clotting with fibrinogen for DIC.',
      'Repeat with a blood film (to exclude clumping); review other drugs that lower platelets.',
    ],
    at: last.t, from: { value: high.value, at: high.t }, to: { value: last.value, at: last.t }, unit: unitOf('plt'), draft: !LAB_TRENDS_CONFIRMED,
  };
}

/** The first operation booked from now to N days ahead (not done, not cancelled or postponed). */
export function bookedOperation(surgeries: SurgeryForRisk[], now: Date, aheadDays: number): number | null {
  const t = now.getTime();
  let best: number | null = null;
  for (const s of surgeries) {
    if (['cancelled', 'postponed', 'completed', 'in-progress'].includes(s.status) || !s.scheduledDate) continue;
    const at = new Date(s.scheduledDate).getTime();
    if (!Number.isFinite(at) || at < t - D || at - t > aheadDays * D) continue;
    if (best == null || at < best) best = at;
  }
  return best;
}

function inrBeforeSurgery(series: Series[], ctx: TrendContext): TrendAlert | null {
  const now = ctx.now ?? new Date();
  const pts = usablePoints(series.find(s => s.key === 'inr'));
  const last = pts[pts.length - 1];
  if (!last || last.value <= LAB_TREND_RULES.inrAbove || now.getTime() - last.t > LAB_TREND_RULES.inrRecentDays * D) return null;
  const op = bookedOperation(ctx.surgeries ?? [], now, LAB_TREND_RULES.inrSurgeryAheadDays);
  if (op == null) return null;
  const prev = earlier(pts, last, 30 * D).pop();
  return {
    id: 'trend-inr', kind: 'inr-surgery', severity: 'warning',
    title: `INR ${last.value} with an operation booked for ${dateText(op)}`,
    lines: [
      `Elective surgery waits until the INR is ${LAB_TREND_RULES.inrAbove} or below.`,
      'Find the cause (warfarin, liver disease, vitamin K deficiency, sepsis/DIC); the clotting review shows the reversal steps.',
      'Repeat the INR the day before theatre.',
    ],
    at: last.t, from: prev ? { value: prev.value, at: prev.t } : { value: last.value, at: last.t }, to: { value: last.value, at: last.t }, unit: '', draft: !LAB_TRENDS_CONFIRMED,
  };
}

const SEV_ORDER = { critical: 0, warning: 1, info: 2 } as const;

/** The trend alerts on a patient's series (critical first). */
export function trendAlerts(series: Series[], ctx: TrendContext = {}): TrendAlert[] {
  const gas = gasInvestigations(series);
  const kPts = usablePoints(series.find(s => s.key === 'k'), gas);
  const kLast = kPts[kPts.length - 1];
  const kLow = !!kLast && kLast.value < 3.5;
  const out = [sodium(series, ctx, gas, kLow), creatinine(series), hbFall(series), potassium(series, gas), platelets(series), inrBeforeSurgery(series, ctx)]
    .filter((a): a is TrendAlert => !!a);
  const now = (ctx.now ?? new Date()).getTime();
  const fresh = ctx.maxAgeHours == null ? out : out.filter(a => now - a.at <= ctx.maxAgeHours! * H);
  return fresh.sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || b.at - a.at);
}

/** Alerts straight from a patient's investigations (the list views). */
export function trendAlertsFromInvestigations(investigations: Investigation[], ctx: TrendContext & { recordText?: string } = {}): TrendAlert[] {
  if (!investigations.length) return [];
  const series = allSeries(buildSeries(investigations, { sex: ctx.sex }));
  const naHighRisk = ctx.naHighRisk ?? (ctx.recordText ? riskFromText(ctx.recordText).naHighRisk : null);
  return trendAlerts(series, { ...ctx, naHighRisk });
}

/** A patient's record as the list views have it. */
export interface TrendPatient { id: string; gender?: string; chronicConditions?: string[] }

/**
 * New result warnings across patients (Today home): one entry per patient
 * with any alert from results in the last 48 hours, most severe first.
 */
export function recentTrendAlerts(
  investigations: Investigation[], patients: TrendPatient[], surgeries: Array<SurgeryForRisk & { patientId: string }>, now: Date = new Date(), hours: number = LAB_TREND_RULES.todayHours,
): Array<{ patientId: string; alerts: TrendAlert[] }> {
  const byPatient = new Map<string, Investigation[]>();
  const cutoff = now.getTime() - hours * H - 2 * D; // a result can carry an older record date; series filters exactly
  for (const inv of investigations) {
    if (!inv.patientId || !(inv.results?.length)) continue;
    const list = byPatient.get(inv.patientId) ?? [];
    list.push(inv);
    byPatient.set(inv.patientId, list);
  }
  const pById = new Map(patients.map(p => [p.id, p]));
  const out: Array<{ patientId: string; alerts: TrendAlert[] }> = [];
  for (const [patientId, invs] of byPatient) {
    // Skip patients with nothing recent (cheap check before building series).
    const recent = invs.some(i => [i.completedAt, i.updatedAt, i.createdAt].some(d => d && new Date(d).getTime() >= cutoff));
    if (!recent) continue;
    const p = pById.get(patientId);
    const sex: Sex | undefined = p?.gender === 'male' || p?.gender === 'female' ? p.gender : undefined;
    const alerts = trendAlertsFromInvestigations(invs, {
      sex, recordText: (p?.chronicConditions ?? []).join('; '), surgeries: surgeries.filter(s => s.patientId === patientId), now, maxAgeHours: hours,
    });
    if (alerts.length) out.push({ patientId, alerts });
  }
  return out.sort((a, b) => SEV_ORDER[a.alerts[0].severity] - SEV_ORDER[b.alerts[0].severity] || b.alerts[0].at - a.alerts[0].at);
}

/** The previous usable value of a series before a point, for the trend line under a result. */
export function previousOf(s: Series | undefined, invId: string): { value: number; at: number; change: number; hours: number } | null {
  if (!s) return null;
  const pts = usablePoints(s);
  const cur = [...pts].reverse().find(p => p.investigationId === invId);
  if (!cur) return null;
  const prev = [...pts].reverse().find(p => p.t < cur.t && p.investigationId !== invId);
  if (!prev) return null;
  const dp = ANALYTE_BY_KEY[s.key]?.decimals ?? 1;
  return { value: r(prev.value, dp), at: prev.t, change: r(cur.value - prev.value, Math.max(dp, 1)), hours: Math.round((cur.t - prev.t) / H) };
}

/** "Previous 132 on 28 Dec (+6 in 20 h)". */
export function previousText(p: NonNullable<ReturnType<typeof previousOf>>): string {
  const sign = p.change > 0 ? '+' : p.change < 0 ? '−' : '±';
  const span = p.hours < 48 ? `${p.hours} h` : `${Math.round(p.hours / 24)} days`;
  return `Previous ${p.value} on ${dateText(p.at)} (${sign}${Math.abs(p.change)} in ${span})`;
}
