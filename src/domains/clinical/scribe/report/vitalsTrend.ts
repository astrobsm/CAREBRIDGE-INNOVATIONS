/**
 * Vital signs over time: per parameter the latest value against the range
 * for the patient's age, the spread, the least-squares slope, the change
 * over 24 h / 72 h / the whole record, the direction, and the patterns that
 * matter at the bedside (persistent tachycardia, a falling systolic pressure,
 * a swinging fever, desaturation, glycaemic excursions, weight loss). Then the
 * derived values — MAP, pulse pressure, shock index — and NEWS2 / qSOFA.
 *
 * Pure. Every statement carries the readings it came from.
 *
 * Ranges: adults per NEWS2 (RCP 2017) bands; children per the APLS age bands
 * (heart rate, respiratory rate) and the PALS hypotension threshold
 * (SBP < 70 + 2 × age in years, 1–10 years).
 */
import { format } from 'date-fns';
import type { VitalSigns } from '../../../../types';
import { calculateNEWS2 } from '../../../soft-tissue-infection/services/scoringService';
import { calculateQSOFA } from '../../../burns/services/burnScoringService';
import { AGE_LIMITS } from '../../procedureReview/core/age';
import type { CaseItem, Change, Direction, RangeFlag, Severity, VitalKey, VitalRow } from './types';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

export interface VitalPoint { t: number; v: number }

export interface Band { low?: number; high?: number; critLow?: number; critHigh?: number }

export const VITAL_META: Record<VitalKey, { label: string; unit: string; decimals: number; plausible: [number, number] }> = {
  temperature: { label: 'Temperature', unit: '°C', decimals: 1, plausible: [25, 45] },
  pulse: { label: 'Pulse', unit: 'bpm', decimals: 0, plausible: [20, 260] },
  rr: { label: 'Respiratory rate', unit: '/min', decimals: 0, plausible: [3, 90] },
  sbp: { label: 'Systolic BP', unit: 'mmHg', decimals: 0, plausible: [40, 300] },
  dbp: { label: 'Diastolic BP', unit: 'mmHg', decimals: 0, plausible: [15, 200] },
  spo2: { label: 'SpO2', unit: '%', decimals: 0, plausible: [50, 100] },
  glucose: { label: 'Blood glucose', unit: 'mmol/L', decimals: 1, plausible: [0.5, 60] },
  pain: { label: 'Pain score', unit: '/10', decimals: 0, plausible: [0, 10] },
  weight: { label: 'Weight', unit: 'kg', decimals: 1, plausible: [0.5, 400] },
};

export const VITAL_ORDER: VitalKey[] = ['temperature', 'pulse', 'rr', 'sbp', 'dbp', 'spo2', 'glucose', 'pain', 'weight'];

/**
 * The smallest change over the trend window that counts as a real move, per
 * parameter (below it the parameter is "stable"). Chosen to sit above
 * ordinary measurement noise: a manual pulse varies by ~5 bpm, a cuff BP by
 * ~5–8 mmHg, a probe SpO2 by ~1%.
 */
export const DIRECTION_THRESHOLD: Record<Exclude<VitalKey, 'weight'>, number> = {
  temperature: 0.5, pulse: 10, rr: 3, sbp: 10, dbp: 8, spo2: 2, glucose: 2, pain: 2,
};
/** Weight: 2% of the first value, at least 1 kg. */
export const weightThreshold = (first: number) => Math.max(1, Math.abs(first) * 0.02);

export const isPaediatric = (ageYears: number | null) => ageYears != null && ageYears < 16;

/** The normal (and critical) band for a parameter at the patient's age. Unknown age: adult. */
export function normalRange(key: VitalKey, ageYears: number | null): Band {
  const a = ageYears;
  const child = a != null && a < 16;
  switch (key) {
    case 'temperature': return { low: 36.0, high: 37.9, critLow: 35.0, critHigh: 40.0 };
    case 'pulse':
      if (!child) return { low: 60, high: 100, critLow: 40, critHigh: 131 };
      if (a! < 1) return { low: 110, high: 160, critLow: 80, critHigh: 200 };
      if (a! < 2) return { low: 100, high: 150, critLow: 80, critHigh: 180 };
      if (a! < 5) return { low: 95, high: 140, critLow: 70, critHigh: 170 };
      if (a! < 12) return { low: 80, high: 120, critLow: 60, critHigh: 150 };
      return { low: 60, high: 100, critLow: 50, critHigh: 140 };
    case 'rr':
      if (!child) return { low: 12, high: 20, critLow: 8, critHigh: 25 };
      if (a! < 1) return { low: 30, high: 40, critLow: 20, critHigh: 60 };
      if (a! < 2) return { low: 25, high: 35, critLow: 15, critHigh: 50 };
      if (a! < 5) return { low: 25, high: 30, critLow: 15, critHigh: 45 };
      if (a! < 12) return { low: 20, high: 25, critLow: 12, critHigh: 40 };
      return { low: 15, high: 20, critLow: 10, critHigh: 30 };
    case 'sbp': {
      if (!child) return { low: 100, high: 139, critLow: 90, critHigh: 180 };
      // PALS: hypotension below 70 + 2 × age (1–10 y); in a child it is decompensated shock.
      const hypo = a! < 1 ? 70 : a! <= 10 ? 70 + 2 * Math.floor(a!) : 90;
      const high = a! < 1 ? 100 : a! < 6 ? 110 : a! < 13 ? 120 : 130;
      return { low: hypo, high, critLow: hypo - 0.0001, critHigh: high + 40 };
    }
    case 'dbp': return child ? { low: 40, high: 80 } : { low: 60, high: 89, critLow: 40, critHigh: 120 };
    case 'spo2': return { low: 94, critLow: 91 };
    case 'glucose': return { low: 4.0, high: 11.0, critLow: 3.0, critHigh: 20.0 };
    // Pain is a symptom, not a critical value: severe pain (>= 7) is flagged high
    // and raised as its own alert below.
    case 'pain': return { high: 3 };
    case 'weight': return {};
  }
}

/** Where a value sits against its band. */
export function flagOf(v: number, b: Band): RangeFlag {
  if (b.critLow != null && v <= b.critLow) return 'critical_low';
  if (b.critHigh != null && v >= b.critHigh) return 'critical_high';
  if (b.low != null && v < b.low) return 'low';
  if (b.high != null && v > b.high) return 'high';
  return 'normal';
}

export function describeBand(key: VitalKey, b: Band): string {
  const d = VITAL_META[key].decimals;
  const f = (n: number) => n.toFixed(d);
  if (key === 'sbp' && b.low != null && b.high != null) return `${f(Math.ceil(b.low))}–${f(b.high)}`;
  if (b.low != null && b.high != null) return `${f(b.low)}–${f(b.high)}`;
  if (b.low != null) return `≥ ${f(b.low)}`;
  if (b.high != null) return `≤ ${f(b.high)}`;
  return '—';
}

// ── Maths ────────────────────────────────────────────────────────────────

/** Least-squares slope in units per day; null with fewer than two distinct times. */
export function slopePerDay(points: VitalPoint[]): number | null {
  if (points.length < 2) return null;
  const t0 = points[0].t;
  const xs = points.map(p => (p.t - t0) / DAY);
  const ys = points.map(p => p.v);
  const n = xs.length;
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  if (den === 0) return null;
  return num / den;
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Latest value against the earliest one in the window before it (null window = whole record). */
export function changeOver(points: VitalPoint[], windowMs: number | null): Change | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const prior = points.slice(0, -1).filter(p => windowMs == null || p.t >= last.t - windowMs);
  if (!prior.length) return null;
  const base = prior[0];
  return {
    from: base.v, to: last.v, abs: round(last.v - base.v),
    pct: base.v === 0 ? null : round(((last.v - base.v) / Math.abs(base.v)) * 100, 1),
    fromAt: new Date(base.t).toISOString(),
  };
}

/**
 * Direction over the trend window (the last 72 h when it holds two or more
 * readings, else the whole record): the least-squares change across the
 * window, compared with the parameter's threshold.
 */
export function directionOf(key: VitalKey, points: VitalPoint[]): { direction: Direction; slope: number | null; window: VitalPoint[] } {
  if (points.length < 2) return { direction: 'insufficient', slope: null, window: points };
  const last = points[points.length - 1];
  const recent = points.filter(p => p.t >= last.t - 3 * DAY);
  const window = recent.length >= 2 ? recent : points;
  const slope = slopePerDay(window);
  const spanDays = (window[window.length - 1].t - window[0].t) / DAY;
  const projected = slope == null || spanDays === 0 ? window[window.length - 1].v - window[0].v : slope * spanDays;
  const thr = key === 'weight' ? weightThreshold(window[0].v) : DIRECTION_THRESHOLD[key];
  if (Math.abs(projected) < thr) return { direction: 'stable', slope, window };
  return { direction: projected > 0 ? 'rising' : 'falling', slope, window };
}

// ── Fever ────────────────────────────────────────────────────────────────

export type FeverPattern = 'none' | 'single_spike' | 'persistent' | 'swinging';

/**
 * Fever (≥ 38.0 °C) over the last 72 h:
 *  - single spike: one febrile reading;
 *  - swinging: febrile peaks separated by a reading below 37.5 °C with a
 *    daily swing of ≥ 1 °C — the hectic pattern of a collection / abscess;
 *  - persistent: two or more febrile readings without return to normal.
 */
export function feverPattern(points: VitalPoint[]): { pattern: FeverPattern; febrile: VitalPoint[]; max: number | null } {
  if (!points.length) return { pattern: 'none', febrile: [], max: null };
  const last = points[points.length - 1];
  const win = points.filter(p => p.t >= last.t - 3 * DAY);
  const febrile = win.filter(p => p.v >= 38.0);
  const max = win.length ? Math.max(...win.map(p => p.v)) : null;
  if (!febrile.length) return { pattern: 'none', febrile, max };
  if (febrile.length === 1) return { pattern: 'single_spike', febrile, max };
  const first = win.indexOf(febrile[0]);
  const lastF = win.lastIndexOf(febrile[febrile.length - 1]);
  const dipBetween = win.slice(first, lastF + 1).some(p => p.v < 37.5);
  const swing = Math.max(...win.map(p => p.v)) - Math.min(...win.map(p => p.v));
  if (dipBetween && swing >= 1.0) return { pattern: 'swinging', febrile, max };
  return { pattern: 'persistent', febrile, max };
}

// ── Reading the stored sets ─────────────────────────────────────────────

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** One parameter's value from a stored set, or null (0 means not recorded except for pain). */
export function vitalValue(set: Partial<VitalSigns>, key: VitalKey): number | null {
  const raw = key === 'temperature' ? set.temperature
    : key === 'pulse' ? (num(set.pulse) ? set.pulse : set.heartRate)
    : key === 'rr' ? set.respiratoryRate
    : key === 'sbp' ? set.bloodPressureSystolic
    : key === 'dbp' ? set.bloodPressureDiastolic
    : key === 'spo2' ? set.oxygenSaturation
    : key === 'glucose' ? set.bloodGlucose
    : key === 'pain' ? set.painScore
    : set.weight;
  const n = num(raw);
  if (n == null) return null;
  if (n === 0 && key !== 'pain') return null;
  const [lo, hi] = VITAL_META[key].plausible;
  return n >= lo && n <= hi ? n : null;
}

export const setTime = (s: Partial<VitalSigns>) => { const t = new Date(s.recordedAt as Date).getTime(); return Number.isFinite(t) ? t : null; };

export function seriesOf(sets: Partial<VitalSigns>[], key: VitalKey): VitalPoint[] {
  const out: VitalPoint[] = [];
  for (const s of sets) {
    const t = setTime(s);
    const v = vitalValue(s, key);
    if (t != null && v != null) out.push({ t, v });
  }
  return out.sort((a, b) => a.t - b.t);
}

export const fmtWhen = (t: number | string) => format(new Date(t), 'd MMM HH:mm');
export const fmtVal = (key: VitalKey, v: number) => `${v.toFixed(VITAL_META[key].decimals)}${key === 'temperature' ? ' °C' : key === 'pain' ? '/10' : ` ${VITAL_META[key].unit}`}`;

export function buildVitalRow(key: VitalKey, points: VitalPoint[], ageYears: number | null): VitalRow | null {
  if (!points.length) return null;
  const last = points[points.length - 1];
  const band = normalRange(key, ageYears);
  const { direction, slope } = directionOf(key, points);
  const vals = points.map(p => p.v);
  return {
    key, label: VITAL_META[key].label, unit: VITAL_META[key].unit,
    latest: last.v, latestAt: new Date(last.t).toISOString(),
    range: describeBand(key, band), flag: flagOf(last.v, band),
    min: Math.min(...vals), max: Math.max(...vals), count: points.length,
    direction, slopePerDay: slope == null ? null : round(slope, 2),
    change24h: changeOver(points, DAY), change72h: changeOver(points, 3 * DAY), changeAll: changeOver(points, null),
    points,
  };
}

const FLAG_WORDS: Record<RangeFlag, string> = {
  normal: 'within range', low: 'low', high: 'high', critical_low: 'critically low', critical_high: 'critically high',
};

/** "Pulse 118 bpm (2 Dec 08:00) — high (60–100); rising over 72 h (+28, +31%); 88–118 over 6 readings." */
export function rowStatement(r: VitalRow): string {
  const parts = [`${r.label} ${fmtVal(r.key, r.latest)} (${fmtWhen(r.latestAt)}) — ${FLAG_WORDS[r.flag]}${r.range !== '—' ? ` (normal ${r.range})` : ''}`];
  const ch = r.change72h ?? r.changeAll;
  if (r.direction !== 'insufficient' && ch) {
    const sign = ch.abs > 0 ? '+' : '';
    parts.push(`${r.direction} since ${fmtWhen(ch.fromAt)} (${sign}${round(ch.abs, VITAL_META[r.key].decimals)}${ch.pct != null ? `, ${sign}${ch.pct}%` : ''})`);
  }
  if (r.count > 1) parts.push(`${round(r.min, 1)}–${round(r.max, 1)} over ${r.count} readings`);
  return parts.join('; ');
}

// ── Scores ───────────────────────────────────────────────────────────────

export interface News2Point { t: number; score: number; red: string[] }

/** The NEWS2 parameters scoring 3 on their own ("red score"), per RCP 2017. */
export function news2RedParameters(p: { rr: number; spo2: number; temp: number; sbp: number; hr: number }): string[] {
  const out: string[] = [];
  if (p.rr <= 8 || p.rr >= 25) out.push(`RR ${p.rr}`);
  if (p.spo2 <= 91) out.push(`SpO2 ${p.spo2}%`);
  if (p.temp <= 35.0) out.push(`temperature ${p.temp} °C`);
  if (p.sbp <= 90 || p.sbp >= 220) out.push(`SBP ${p.sbp}`);
  if (p.hr <= 40 || p.hr >= 131) out.push(`pulse ${p.hr}`);
  return out;
}

/** NEWS2 for every complete set (RR, SpO2, temperature, SBP, pulse), assuming air and alert. */
export function news2Series(sets: Partial<VitalSigns>[]): News2Point[] {
  const out: News2Point[] = [];
  for (const s of sets) {
    const t = setTime(s);
    const rr = vitalValue(s, 'rr'), spo2 = vitalValue(s, 'spo2'), temp = vitalValue(s, 'temperature'), sbp = vitalValue(s, 'sbp'), hr = vitalValue(s, 'pulse');
    if (t == null || rr == null || spo2 == null || temp == null || sbp == null || hr == null) continue;
    const { score } = calculateNEWS2({ respiratoryRate: rr, spo2, onOxygen: false, temperature: temp, systolicBP: sbp, heartRate: hr, consciousness: 'alert' });
    out.push({ t, score, red: news2RedParameters({ rr, spo2, temp, sbp, hr }) });
  }
  return out.sort((a, b) => a.t - b.t);
}

export const NEWS2_ASSUMPTION = 'NEWS2 is calculated assuming the patient was breathing room air and was alert (AVPU "A"): oxygen therapy and level of consciousness are not recorded with these vital signs. Supplemental oxygen would add 2 points and new confusion 3.';
export const NEWS2_UNDER16 = 'NEWS2 is not used under 16 years (RCP 2017): use a paediatric early warning score (e.g. PEWS) instead.';
export const QSOFA_ASSUMPTION = 'qSOFA uses respiratory rate and systolic BP only: mentation (GCS) is not recorded with these vital signs, so the score may understate risk.';

export function news2Band(score: number, red: boolean): { risk: string; severity: Severity; action: string } {
  if (score >= 7) return { risk: 'high', severity: 'critical', action: 'emergency assessment by a clinician with critical-care competence; continuous monitoring' };
  if (score >= 5) return { risk: 'medium', severity: 'significant', action: 'urgent clinical review (within the hour); observations at least hourly' };
  if (red) return { risk: 'low–medium (a single parameter scores 3)', severity: 'significant', action: 'urgent ward-based review' };
  if (score >= 1) return { risk: 'low', severity: 'minor', action: 'ward-based assessment; observations at least 4–6-hourly' };
  return { risk: 'low', severity: 'normal', action: 'routine observations (at least 12-hourly)' };
}

// ── The whole analysis ──────────────────────────────────────────────────

export interface VitalsAnalysis {
  rows: VitalRow[];
  statements: CaseItem[];
  scores: CaseItem[];
  /** Act-now items raised from vital signs. */
  alerts: CaseItem[];
  gaps: string[];
  assumptions: string[];
  latestAt: string | null;
  news2: { latest: News2Point; previous?: News2Point; series: News2Point[]; direction: Direction } | null;
  qsofa: { score: number; at: number; rr: number; sbp: number } | null;
  shockIndex: { value: number; at: number; hr: number; sbp: number } | null;
  map: { value: number; at: number } | null;
  /** Latest value per parameter, for the correlation rules. */
  latest: Partial<Record<VitalKey, VitalPoint>>;
  series: Partial<Record<VitalKey, VitalPoint[]>>;
  fever: ReturnType<typeof feverPattern>;
}

export interface VitalsOptions { ageYears: number | null; now: Date; admitted: boolean }

const item = (text: string, evidence: string[], severity?: Severity): CaseItem => ({ text, evidence, severity });

export function analyseVitals(sets: Partial<VitalSigns>[], opts: VitalsOptions): VitalsAnalysis {
  const { ageYears, now, admitted } = opts;
  const adult = !isPaediatric(ageYears);
  const series: Partial<Record<VitalKey, VitalPoint[]>> = {};
  const latest: Partial<Record<VitalKey, VitalPoint>> = {};
  const rows: VitalRow[] = [];
  for (const key of VITAL_ORDER) {
    const pts = seriesOf(sets, key);
    if (!pts.length) continue;
    series[key] = pts;
    latest[key] = pts[pts.length - 1];
    const row = buildVitalRow(key, pts, ageYears);
    if (row) rows.push(row);
  }
  const statements: CaseItem[] = rows.map(r => item(rowStatement(r), [`${r.count} ${r.label.toLowerCase()} reading(s), latest ${fmtWhen(r.latestAt)}`],
    r.flag.startsWith('critical') ? 'critical' : r.flag !== 'normal' ? 'moderate' : 'normal'));
  const alerts: CaseItem[] = [];
  const gaps: string[] = [];
  const assumptions: string[] = [];
  const scores: CaseItem[] = [];
  const times = sets.map(setTime).filter((t): t is number => t != null).sort((a, b) => a - b);
  const latestAt = times.length ? new Date(times[times.length - 1]).toISOString() : null;
  const ev = (key: VitalKey, pts: VitalPoint[]) => pts.slice(-4).map(p => `${VITAL_META[key].label} ${fmtVal(key, p.v)} at ${fmtWhen(p.t)}`);

  // ── Temperature ──
  const temp = series.temperature ?? [];
  const fever = feverPattern(temp);
  if (fever.pattern === 'swinging') alerts.push(item(`Swinging fever over 72 h (peaks to ${fever.max} °C with returns below 37.5 °C) — the pattern of a collection or abscess`, ev('temperature', temp), 'significant'));
  else if (fever.pattern === 'persistent') alerts.push(item(`Persistent fever: ${fever.febrile.length} readings ≥ 38.0 °C in 72 h (max ${fever.max} °C)`, ev('temperature', fever.febrile), 'significant'));
  else if (fever.pattern === 'single_spike') alerts.push(item(`Single temperature spike to ${fever.febrile[0].v} °C at ${fmtWhen(fever.febrile[0].t)} — repeat and look for a source; a single spike within 48 h of surgery is often non-infective`, ev('temperature', temp), 'minor'));
  const lt = latest.temperature;
  if (lt && lt.v < 36.0) alerts.push(item(`${lt.v <= 35 ? 'Hypothermia' : 'Low temperature'} ${lt.v} °C (${fmtWhen(lt.t)}) — in an unwell patient hypothermia can signal sepsis`, ev('temperature', temp), lt.v <= 35 ? 'critical' : 'moderate'));

  // ── Pulse ──
  const hr = series.pulse ?? [];
  const hrBand = normalRange('pulse', ageYears);
  const lh = latest.pulse;
  if (lh && hrBand.high != null && lh.v > hrBand.high) {
    const run = [...hr].reverse();
    let n = 0; for (const p of run) { if (p.v > hrBand.high) n++; else break; }
    const span = n >= 2 ? (run[0].t - run[n - 1].t) / HOUR : 0;
    const crit = hrBand.critHigh != null && lh.v >= hrBand.critHigh;
    if (n >= 2 && span >= 4) alerts.push(item(`Persistent tachycardia: ${n} consecutive readings above ${hrBand.high} bpm over ${Math.round(span)} h (latest ${lh.v} bpm)`, ev('pulse', hr), crit ? 'critical' : 'significant'));
    else alerts.push(item(`Tachycardia ${lh.v} bpm (${fmtWhen(lh.t)})${n < 2 ? ' — a single reading; repeat' : ''}`, ev('pulse', hr), crit ? 'critical' : 'moderate'));
  } else if (lh && hrBand.low != null && lh.v < hrBand.low) {
    alerts.push(item(`Bradycardia ${lh.v} bpm (${fmtWhen(lh.t)}) — check drugs (beta-blockers, opioids), rhythm and conscious level`, ev('pulse', hr), hrBand.critLow != null && lh.v <= hrBand.critLow ? 'critical' : 'moderate'));
  }

  // ── Blood pressure ──
  const sbp = series.sbp ?? [];
  const ls = latest.sbp;
  const sbpBand = normalRange('sbp', ageYears);
  if (ls) {
    const ch = changeOver(sbp, 3 * DAY);
    const dir = directionOf('sbp', sbp).direction;
    if (ls.v <= (sbpBand.critLow ?? -1)) alerts.push(item(`Hypotension: systolic ${ls.v} mmHg (${fmtWhen(ls.t)})${adult ? '' : ` — below the age threshold of ${Math.ceil(sbpBand.low!)} mmHg (decompensated shock in a child)`}`, ev('sbp', sbp), 'critical'));
    else if (dir === 'falling' && ch && ch.abs <= -20) alerts.push(item(`Falling systolic BP: ${ch.from} → ${ls.v} mmHg since ${fmtWhen(ch.fromAt)} (${ch.abs} mmHg)`, ev('sbp', sbp), 'significant'));
    if (adult && ls.v >= 180) alerts.push(item(`Severe hypertension: systolic ${ls.v} mmHg (${fmtWhen(ls.t)}) — check for end-organ symptoms (headache, chest pain, visual change)`, ev('sbp', sbp), 'significant'));
  }

  // ── SpO2 ──
  const sp = series.spo2 ?? [];
  const lsp = latest.spo2;
  if (lsp && lsp.v < 94) alerts.push(item(`Desaturation: SpO2 ${lsp.v}% (${fmtWhen(lsp.t)})${lsp.v <= 91 ? ' — scores 3 on NEWS2' : ''} (target 94–98%, or 88–92% if at risk of hypercapnic failure)`, ev('spo2', sp), lsp.v <= 91 ? 'critical' : 'moderate'));
  else if (sp.length >= 2) {
    const ch = changeOver(sp, 3 * DAY);
    if (ch && ch.abs <= -3) alerts.push(item(`SpO2 falling: ${ch.from}% → ${ch.to}% since ${fmtWhen(ch.fromAt)}`, ev('spo2', sp), 'moderate'));
  }

  // ── Respiratory rate ──
  const rr = series.rr ?? [];
  const lr = latest.rr;
  const rrBand = normalRange('rr', ageYears);
  if (lr && rrBand.high != null && lr.v > rrBand.high) alerts.push(item(`Tachypnoea: RR ${lr.v}/min (${fmtWhen(lr.t)}) — an early sign of sepsis, pneumonia, PE or acidosis`, ev('rr', rr), rrBand.critHigh != null && lr.v >= rrBand.critHigh ? 'critical' : 'moderate'));
  else if (lr && rrBand.low != null && lr.v < rrBand.low) alerts.push(item(`Low respiratory rate ${lr.v}/min (${fmtWhen(lr.t)}) — consider opioid effect or reduced consciousness`, ev('rr', rr), rrBand.critLow != null && lr.v <= rrBand.critLow ? 'critical' : 'moderate'));

  // ── Glucose ──
  const gl = series.glucose ?? [];
  const lg = latest.glucose;
  if (lg && lg.v < 4.0) alerts.push(item(`Hypoglycaemia: capillary glucose ${lg.v} mmol/L (${fmtWhen(lg.t)})`, ev('glucose', gl), lg.v <= 3.0 ? 'critical' : 'significant'));
  else if (lg && lg.v >= 20) alerts.push(item(`Severe hyperglycaemia: glucose ${lg.v} mmol/L (${fmtWhen(lg.t)}) — check ketones / osmolality (DKA / HHS)`, ev('glucose', gl), 'critical'));
  else {
    const high72 = gl.filter(p => lg && p.t >= lg.t - 3 * DAY && p.v > 11.0);
    if (high72.length >= 2) alerts.push(item(`Persistent hyperglycaemia: ${high72.length} readings above 11.0 mmol/L in 72 h (max ${Math.max(...high72.map(p => p.v))})`, ev('glucose', high72), 'moderate'));
    else if (lg && lg.v > 11.0) alerts.push(item(`Hyperglycaemia: glucose ${lg.v} mmol/L (${fmtWhen(lg.t)})`, ev('glucose', gl), 'minor'));
  }

  // ── Weight ──
  const wt = series.weight ?? [];
  const wch = changeOver(wt, null);
  if (wch && wch.pct != null && wch.pct <= -5) {
    const days = Math.round((wt[wt.length - 1].t - new Date(wch.fromAt).getTime()) / DAY);
    alerts.push(item(`Weight loss ${Math.abs(wch.pct)}% (${wch.from} → ${wch.to} kg over ${days} day(s)) — significant unintentional weight loss is a malnutrition criterion (GLIM: > 5% within 6 months)`, ev('weight', wt), wch.pct <= -10 ? 'significant' : 'moderate'));
  }

  // ── Pain ──
  const pn = series.pain ?? [];
  const lp = latest.pain;
  if (lp && lp.v >= 7) alerts.push(item(`Severe pain ${lp.v}/10 (${fmtWhen(lp.t)}) — review analgesia; new or escalating pain can be the first sign of a complication (compartment syndrome, ischaemia, infection)`, ev('pain', pn), 'significant'));

  // ── Derived from the latest set with the inputs ──
  const lastSetWith = (...keys: VitalKey[]) => [...sets].map(s => ({ s, t: setTime(s) })).filter(x => x.t != null && keys.every(k => vitalValue(x.s, k) != null)).sort((a, b) => b.t! - a.t!)[0];
  let shockIndex: VitalsAnalysis['shockIndex'] = null;
  let map: VitalsAnalysis['map'] = null;
  const bpSet = lastSetWith('sbp', 'dbp');
  if (bpSet) {
    const s = vitalValue(bpSet.s, 'sbp')!, d = vitalValue(bpSet.s, 'dbp')!;
    const m = Math.round((s + 2 * d) / 3);
    map = { value: m, at: bpSet.t! };
    const pp = s - d;
    scores.push(item(`MAP ${m} mmHg; pulse pressure ${pp} mmHg (${fmtWhen(bpSet.t!)})${m < 65 ? ' — MAP below 65 mmHg: inadequate organ perfusion pressure' : ''}${pp < 0.25 * s ? ' — narrow pulse pressure (consider hypovolaemia / low output)' : ''}`,
      [`BP ${s}/${d} mmHg at ${fmtWhen(bpSet.t!)}`], m < 65 ? 'critical' : 'normal'));
    if (m < 65) alerts.push(item(`MAP ${m} mmHg (BP ${s}/${d}) — below the 65 mmHg perfusion target`, [`BP ${s}/${d} mmHg at ${fmtWhen(bpSet.t!)}`], 'critical'));
  }
  const siSet = lastSetWith('pulse', 'sbp');
  if (siSet) {
    const h = vitalValue(siSet.s, 'pulse')!, s = vitalValue(siSet.s, 'sbp')!;
    const v = round(h / s, 2);
    shockIndex = { value: v, at: siSet.t!, hr: h, sbp: s };
    if (adult) {
      const sev: Severity = v >= 1.0 ? 'significant' : v >= 0.9 ? 'moderate' : 'normal';
      scores.push(item(`Shock index ${v.toFixed(2)} (pulse ${h} / SBP ${s}, ${fmtWhen(siSet.t!)})${v >= 1.0 ? ' — high (≥ 1.0): occult shock / significant blood loss likely' : v >= 0.9 ? ' — raised (≥ 0.9): concerning' : ' — normal (< 0.9)'}`,
        [`Pulse ${h} bpm and SBP ${s} mmHg at ${fmtWhen(siSet.t!)}`], sev));
      if (v >= 1.0) alerts.push(item(`Shock index ${v.toFixed(2)} (pulse ${h}, SBP ${s})`, [`Pulse ${h} bpm and SBP ${s} mmHg at ${fmtWhen(siSet.t!)}`], 'significant'));
    } else {
      scores.push(item(`Shock index ${v.toFixed(2)} (pulse ${h} / SBP ${s}) — adult thresholds do not apply to children; interpret with the age bands`, [`Pulse ${h} bpm and SBP ${s} mmHg at ${fmtWhen(siSet.t!)}`], 'normal'));
    }
  }

  // ── NEWS2 (16 and over) ──
  let news2: VitalsAnalysis['news2'] = null;
  if (ageYears != null && ageYears < AGE_LIMITS.news2) {
    assumptions.push(NEWS2_UNDER16);
  } else {
    const ns = news2Series(sets);
    if (ns.length) {
      const l = ns[ns.length - 1];
      const prev = ns.length > 1 ? ns[ns.length - 2] : undefined;
      const recent = ns.filter(p => p.t >= l.t - 3 * DAY);
      const diff = recent.length > 1 ? l.score - recent[0].score : 0;
      const direction: Direction = recent.length < 2 ? 'insufficient' : diff >= 2 ? 'rising' : diff <= -2 ? 'falling' : 'stable';
      news2 = { latest: l, previous: prev, series: ns, direction };
      const band = news2Band(l.score, l.red.length > 0);
      scores.push(item(`NEWS2 ${l.score} (${fmtWhen(l.t)}) — ${band.risk} clinical risk: ${band.action}${l.red.length ? `; single-parameter red score: ${l.red.join(', ')}` : ''}${direction !== 'insufficient' ? `; ${direction} over 72 h (${recent.map(p => p.score).join(' → ')})` : ''}`,
        recent.slice(-5).map(p => `NEWS2 ${p.score} at ${fmtWhen(p.t)}`), band.severity));
      if (l.score >= 5 || l.red.length) alerts.push(item(`NEWS2 ${l.score}${l.red.length ? ` with a red score (${l.red.join(', ')})` : ''} at ${fmtWhen(l.t)} — ${band.action}`, recent.slice(-3).map(p => `NEWS2 ${p.score} at ${fmtWhen(p.t)}`), band.severity));
      assumptions.push(NEWS2_ASSUMPTION);
      if (ageYears == null) assumptions.push('Age is not recorded: adult ranges and NEWS2 were used.');
    } else if (rows.length) {
      gaps.push('NEWS2 cannot be calculated: no single set has all of respiratory rate, SpO2, temperature, systolic BP and pulse');
    }
  }

  // ── qSOFA (RR ≥ 22, SBP ≤ 100, altered mentation) ──
  let qsofa: VitalsAnalysis['qsofa'] = null;
  const qSet = lastSetWith('rr', 'sbp');
  if (qSet && adult) {
    const r = vitalValue(qSet.s, 'rr')!, s = vitalValue(qSet.s, 'sbp')!;
    const q = calculateQSOFA(r, s, 15);
    qsofa = { score: q.score, at: qSet.t!, rr: r, sbp: s };
    scores.push(item(`qSOFA ${q.score}/2 recorded criteria (RR ${r}, SBP ${s}; mentation not recorded)${q.score >= 2 ? ' — ≥ 2: high risk of poor outcome if infection is present' : ''}`,
      [`RR ${r}/min and SBP ${s} mmHg at ${fmtWhen(qSet.t!)}`], q.score >= 2 ? 'significant' : 'normal'));
    assumptions.push(QSOFA_ASSUMPTION);
  }

  // ── Gaps ──
  if (!times.length) gaps.push(admitted ? 'No vital signs recorded for an admitted patient' : 'No vital signs on record');
  else {
    const last = times[times.length - 1];
    if (admitted && now.getTime() - last > DAY) gaps.push(`No vital signs in the last 24 h for an admitted patient (last set ${fmtWhen(last)})`);
    if (!series.rr) gaps.push('Respiratory rate never recorded — the most sensitive early sign of deterioration');
    if (!series.spo2) gaps.push('SpO2 never recorded');
    if (!series.weight) gaps.push('No weight recorded — needed for drug dosing, fluids and nutrition');
    if (times.length === 1) gaps.push('Only one set of vital signs — no trend can be assessed');
  }
  const implausible = sets.filter(s => {
    const t = s.temperature, p = s.pulse;
    return (typeof t === 'number' && t > 0 && vitalValue(s, 'temperature') == null) || (typeof p === 'number' && p > 0 && vitalValue(s, 'pulse') == null);
  }).length;
  if (implausible) gaps.push(`${implausible} vital-signs set(s) with an implausible temperature or pulse were left out — check for entry errors`);

  return { rows, statements, scores, alerts, gaps, assumptions, latestAt, news2, qsofa, shockIndex, map, latest, series, fever };
}
