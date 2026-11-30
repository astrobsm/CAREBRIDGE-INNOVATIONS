/**
 * "Is the patient getting enough?" Pure.
 *
 *   Intake: what has gone in since 08:00 against the pro-rata share of the
 *     daily target for the hours gone (burns: against the ATLS schedule from
 *     the time of the burn). Behind under 80%; ahead over 120%. Not judged in
 *     the first 3 hours of the chart day — too little time has passed.
 *   Urine: mL/kg/h over the last 6 h (from the first entry on the chart, if
 *     that is more recent). Adults 0.5, children 1, infants 2 (burns: adult
 *     0.5, child 1, electrical 1). No urine at all for 6 h is its own alert.
 *   Balance: net since 08:00 above +1.5 L (adult) or +20 mL/kg (child).
 *   Sparse data: nothing charted today means "not enough recorded", never
 *   "on track".
 */
import type { FluidBalanceEntry } from './types';
import { addChartDays, chartDayStart, clock, entrySpan, fmtMl, fmtNet, HOUR_MS, isInOut, totalsBetween } from './chart';
import type { FluidRequirement } from './requirement';

export const BEHIND_BELOW = 0.8;
export const AHEAD_ABOVE = 1.2;
/** "Well behind", for the Today list. */
export const WELL_BEHIND_BELOW = 0.6;
export const JUDGE_INTAKE_AFTER_HOURS = 3;
export const URINE_WINDOW_HOURS = 6;
export const MIN_URINE_WINDOW_HOURS = 2;
export const POSITIVE_BALANCE_ADULT_ML = 1500;
export const POSITIVE_BALANCE_CHILD_ML_PER_KG = 20;

export type VerdictCode =
  | 'on_track' | 'behind' | 'ahead' | 'positive_balance' | 'low_urine' | 'no_urine'
  | 'not_enough_data' | 'too_early' | 'no_weight' | 'no_target';
export type Tone = 'ok' | 'info' | 'warn' | 'alert';

export interface Verdict { code: VerdictCode; tone: Tone; text: string }

export interface StatusInput {
  now: Date;
  entries: FluidBalanceEntry[];
  requirement: FluidRequirement;
  weightKg?: number | null;
}

export interface FluidStatus {
  chartStart: Date;
  chartEnd: Date;
  hoursElapsed: number;
  intakeMl: number;
  outputMl: number;
  netMl: number;
  /** The intake compared with the target: since 08:00, or since the burn. */
  intakeForTargetMl: number;
  /** What should have gone in by now. */
  expectedMl: number | null;
  /** intake / expected. */
  fractionOfExpected: number | null;
  /** Still to give to reach the target by the end (08:00, or 24 h from the burn). */
  remainingMl: number | null;
  remainingBy: Date | null;
  urine: { ml: number; hours: number; from: Date; mlPerKgPerHour: number | null; target: number; entries: number };
  verdicts: Verdict[];
  /** Anything a doctor should look at now. */
  alert: boolean;
}

const round50 = (n: number) => Math.round(n / 50) * 50;

export function fluidStatus(i: StatusInput): FluidStatus {
  const { now, requirement: req } = i;
  const live = i.entries.filter(isInOut);
  const chartStart = chartDayStart(now);
  const chartEnd = addChartDays(chartStart, 1);
  const hoursElapsed = (now.getTime() - chartStart.getTime()) / HOUR_MS;
  const day = totalsBetween(live, chartStart, now.getTime() + 1, now);
  const w = typeof i.weightKg === 'number' && i.weightKg > 0 ? i.weightKg : null;
  const verdicts: Verdict[] = [];

  // Anything on the chart today (or an infusion running into today)?
  const touchesToday = live.some(e => { const s = entrySpan(e, now); return !!s && s.to >= chartStart.getTime() && s.from <= now.getTime(); });

  // ── Intake against the target ────────────────────────────────────────────
  let expectedMl: number | null = null;
  let fraction: number | null = null;
  let remainingMl: number | null = null;
  let remainingBy: Date | null = null;
  let intakeForTarget = day.inMl;
  if (req.burn) {
    intakeForTarget = totalsBetween(live, req.burn.burnAt, now.getTime() + 1, now).inMl;
    expectedMl = req.burn.expectedByNowMl;
    remainingMl = Math.max(0, req.burn.total24hMl - intakeForTarget);
    remainingBy = req.burn.endsAt;
  } else if (req.targetMlPerDay != null) {
    expectedMl = req.targetMlPerDay * Math.min(24, hoursElapsed) / 24;
    remainingMl = Math.max(0, req.targetMlPerDay - day.inMl);
    remainingBy = chartEnd;
  }
  if (expectedMl != null && expectedMl > 0) fraction = intakeForTarget / expectedMl;

  // ── Urine over the last 6 h ──────────────────────────────────────────────
  const firstOnChart = Math.min(...live.map(e => entrySpan(e, now)?.from ?? Infinity));
  const windowFrom = new Date(Math.max(now.getTime() - URINE_WINDOW_HOURS * HOUR_MS, Number.isFinite(firstOnChart) ? firstOnChart : now.getTime()));
  const urineHours = (now.getTime() - windowFrom.getTime()) / HOUR_MS;
  const urineEntries = live.filter(e => e.category === 'urine');
  const inWindow = urineEntries.filter(e => { const t = new Date(e.at).getTime(); return t >= windowFrom.getTime() && t <= now.getTime(); });
  const urineMl = totalsBetween(urineEntries, windowFrom, now.getTime() + 1, now).urineMl;
  const urineRate = w && urineHours >= MIN_URINE_WINDOW_HOURS ? urineMl / w / urineHours : null;
  const urine = { ml: urineMl, hours: urineHours, from: windowFrom, mlPerKgPerHour: urineRate, target: req.urineTargetMlPerKgPerHour, entries: inWindow.length };

  const base: FluidStatus = {
    chartStart, chartEnd, hoursElapsed, intakeMl: day.inMl, outputMl: day.outMl, netMl: day.netMl,
    intakeForTargetMl: intakeForTarget, expectedMl, fractionOfExpected: fraction, remainingMl, remainingBy, urine, verdicts, alert: false,
  };

  if (req.status === 'no_weight' && req.targetMlPerDay == null) {
    verdicts.push({ code: 'no_weight', tone: 'info', text: 'Record a weight to calculate the requirement and urine output per kg.' });
  }

  if (!touchesToday) {
    verdicts.push({ code: 'not_enough_data', tone: 'info', text: 'Not enough recorded to judge — nothing charted since 08:00.' });
    return base;
  }

  // Intake.
  if (expectedMl != null && remainingBy) {
    const by = req.burn ? clock(remainingBy) : '08:00';
    if (!req.burn && hoursElapsed < JUDGE_INTAKE_AFTER_HOURS) {
      verdicts.push({ code: 'too_early', tone: 'info', text: `Too early in the chart day to judge intake (the day began at 08:00).` });
    } else if (fraction != null && fraction < BEHIND_BELOW) {
      verdicts.push({ code: 'behind', tone: fraction < WELL_BEHIND_BELOW ? 'alert' : 'warn', text: `Behind on intake (needs ~${fmtMl(round50(remainingMl ?? 0))} more by ${by})` });
    } else if (fraction != null && fraction > AHEAD_ABOVE) {
      verdicts.push({ code: 'ahead', tone: 'warn', text: `Ahead of the target: ${Math.round(fraction * 100)}% of what was due by now — check it is intended` });
    }
  } else if (req.status === 'ok') {
    verdicts.push({ code: 'no_target', tone: 'info', text: 'No target to compare intake with.' });
  }

  // Urine.
  const fullWindow = urineHours >= URINE_WINDOW_HOURS - 0.01;
  if (fullWindow && inWindow.length === 0 && urineMl === 0) {
    verdicts.push({ code: 'no_urine', tone: 'alert', text: `No urine recorded for ${URINE_WINDOW_HOURS} h — check the catheter / bladder and review` });
  } else if (urineRate != null && urineRate < urine.target) {
    verdicts.push({ code: 'low_urine', tone: 'alert', text: `Low urine output (${urineRate.toFixed(1)} mL/kg/h over ${Math.round(urineHours)} h) — review` });
  }

  // Balance.
  const overloadAt = req.group === 'child' || req.group === 'infant'
    ? (w ? POSITIVE_BALANCE_CHILD_ML_PER_KG * w : null)
    : POSITIVE_BALANCE_ADULT_ML;
  if (overloadAt != null && day.netMl > overloadAt) {
    verdicts.push({ code: 'positive_balance', tone: 'alert', text: `Positive balance ${fmtNet(day.netMl)} — check for overload` });
  }

  if (!verdicts.some(v => v.tone === 'warn' || v.tone === 'alert') && fraction != null && verdicts.every(v => v.code !== 'too_early')) {
    verdicts.unshift({ code: 'on_track', tone: 'ok', text: 'On track' });
  }
  base.alert = verdicts.some(v => v.tone === 'alert');
  return base;
}

/** The verdicts that put a patient on the Today list. */
export const TODAY_ALERT_CODES: VerdictCode[] = ['low_urine', 'no_urine', 'positive_balance', 'behind'];

/** Alerts worth a task: low / no urine, a big positive balance, intake WELL behind (under 60%) after 6 h. */
export function todayAlerts(s: FluidStatus): Verdict[] {
  return s.verdicts.filter(v => v.code === 'low_urine' || v.code === 'no_urine' || v.code === 'positive_balance'
    || (v.code === 'behind' && s.fractionOfExpected != null && s.fractionOfExpected < WELL_BEHIND_BELOW && s.hoursElapsed >= 6));
}
