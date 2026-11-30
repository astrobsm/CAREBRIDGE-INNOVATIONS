/**
 * The whole fluid picture for one patient, from records already loaded, and
 * the places it is shown outside the Fluids tab: the ward round, the shared
 * ward-round link (as plain lines), and the Today list. Pure.
 */
import type { BurnAssessment, Patient, VitalSigns } from '../../types';
import type { NutritionMeasurement } from '../nutrition/types';
import { weightHistory } from '../nutrition/services/measurementService';
import type { FluidBalanceEntry } from './types';
import { addChartDays, buildChartDay, chartDayStart, currentTarget, fmtMl, fmtNet, previousDayLossesMl, runningInfusions, type ChartDay } from './chart';
import { fluidRequirement, type BurnInput, type FluidRequirement } from './requirement';
import { fluidStatus, todayAlerts, type FluidStatus, type VerdictCode } from './status';

export interface FluidFacts {
  ageYears: number | null;
  ageMonths: number | null;
  sex: 'male' | 'female' | null;
  weightKg: number | null;
  weightAt: string | null;
  heightCm: number | null;
  latestTempC: number | null;
  tempAt: string | null;
  conditions: string[];
  burn: BurnInput | null;
}

export function ageAt(dob: Date | string | undefined | null, now: Date): { years: number | null; months: number | null } {
  const d = dob ? new Date(dob) : null;
  if (!d || Number.isNaN(d.getTime())) return { years: null, months: null };
  let years = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) years--;
  const months = (now.getFullYear() - d.getFullYear()) * 12 + m - (now.getDate() < d.getDate() ? 1 : 0);
  return { years: Math.max(0, years), months: Math.max(0, months) };
}

const time = (v: unknown) => { const t = new Date(v as string).getTime(); return Number.isFinite(t) ? t : -Infinity; };

/** A temperature older than this is not used for the fever note. */
const TEMP_MAX_AGE_MS = 24 * 3_600_000;

export interface FactsInput {
  patient?: Pick<Patient, 'dateOfBirth' | 'gender'> & Partial<Pick<Patient, 'comorbidities' | 'chronicConditions'>> | null;
  vitals?: Pick<VitalSigns, 'weight' | 'height' | 'temperature' | 'recordedAt'>[];
  measurements?: NutritionMeasurement[];
  burnAssessments?: Pick<BurnAssessment, 'tbsaPercentage' | 'timeOfInjury' | 'burnType' | 'createdAt'>[];
  /** Extra condition text (e.g. the admission's diagnosis). */
  extraConditions?: string[];
  now: Date;
}

export function factsFrom(i: FactsInput): FluidFacts {
  const age = ageAt(i.patient?.dateOfBirth, i.now);
  const weights = weightHistory(i.measurements ?? [], (i.vitals ?? []) as { weight?: number | null; height?: number | null; recordedAt: Date | string }[]);
  const lastW = weights[weights.length - 1];
  const heights = [
    ...(i.vitals ?? []).filter(v => typeof v.height === 'number' && v.height! > 0).map(v => ({ at: time(v.recordedAt), cm: v.height as number })),
    ...(i.measurements ?? []).filter(m => m.kind === 'height' && m.value > 0).map(m => ({ at: time(m.measuredAt), cm: m.value })),
  ].sort((a, b) => b.at - a.at);
  const temps = (i.vitals ?? []).filter(v => typeof v.temperature === 'number' && v.temperature > 30 && v.temperature < 45)
    .map(v => ({ at: time(v.recordedAt), c: v.temperature })).sort((a, b) => b.at - a.at);
  const lastT = temps[0] && i.now.getTime() - temps[0].at <= TEMP_MAX_AGE_MS ? temps[0] : null;
  const p = i.patient;
  const conditions = [
    ...(p?.comorbidities ?? []).map(c => [c?.condition, c?.notes].filter(Boolean).join(' ')),
    ...(Array.isArray(p?.chronicConditions) ? p!.chronicConditions : []),
    ...(i.extraConditions ?? []),
  ].filter(s => typeof s === 'string' && s.trim());
  const burn = [...(i.burnAssessments ?? [])].filter(b => b.timeOfInjury && Number(b.tbsaPercentage) > 0)
    .sort((a, b) => time(b.timeOfInjury) - time(a.timeOfInjury))[0];
  return {
    ageYears: age.years, ageMonths: age.months,
    sex: p?.gender === 'male' || p?.gender === 'female' ? p.gender : null,
    weightKg: lastW?.weightKg ?? null, weightAt: lastW?.at ?? null,
    heightCm: heights[0]?.cm ?? null,
    latestTempC: lastT?.c ?? null, tempAt: lastT ? new Date(lastT.at).toISOString() : null,
    conditions,
    burn: burn ? { tbsa: Number(burn.tbsaPercentage), timeOfInjury: burn.timeOfInjury as unknown as string, electrical: burn.burnType === 'electrical' } : null,
  };
}

export interface FluidPicture {
  facts: FluidFacts;
  requirement: FluidRequirement;
  status: FluidStatus;
  today: ChartDay;
  yesterday: ChartDay;
  running: FluidBalanceEntry[];
  target: FluidBalanceEntry | null;
}

export function buildFluidPicture(entries: FluidBalanceEntry[], facts: FluidFacts, now: Date): FluidPicture {
  const target = currentTarget(entries);
  const requirement = fluidRequirement({
    now, ageYears: facts.ageYears, ageMonths: facts.ageMonths, sex: facts.sex, weightKg: facts.weightKg, weightAt: facts.weightAt,
    heightCm: facts.heightCm, conditions: facts.conditions, latestTempC: facts.latestTempC, tempAt: facts.tempAt,
    previousDayLossesMl: previousDayLossesMl(entries, now), burn: facts.burn, override: target,
  });
  const status = fluidStatus({ now, entries, requirement, weightKg: facts.weightKg });
  const start = chartDayStart(now);
  return {
    facts, requirement, status, target,
    today: buildChartDay(entries, start, now),
    yesterday: buildChartDay(entries, addChartDays(start, -1), now),
    running: runningInfusions(entries),
  };
}

const dayLine = (label: string, d: ChartDay) =>
  `${label}: in ${fmtMl(d.totals.inMl)}, out ${fmtMl(d.totals.outMl)} (urine ${fmtMl(d.totals.urineMl)}), net ${fmtNet(d.totals.netMl)}`;

/** Plain lines for the ward round and the shared link. Empty when nothing has ever been charted. */
export function fluidSummaryLines(p: FluidPicture): string[] {
  const any = p.yesterday.entries.length > 0 || p.today.entries.length > 0;
  if (!any) return [];
  const lines: string[] = [];
  if (p.yesterday.entries.length) lines.push(dayLine('Last chart day (08:00–08:00)', p.yesterday));
  lines.push(dayLine('Since 08:00 today', p.today));
  const r = p.requirement;
  if (r.targetMlPerDay != null) {
    lines.push(`${r.basis === 'doctor' ? (r.doctor?.kind === 'restriction' ? 'Fluid restriction' : "Doctor's target") : r.basis === 'burns' ? 'Burns target (first 24 h)' : 'Requirement'}: ${fmtMl(r.targetMlPerDay)}${r.basis === 'burns' ? '' : '/day'}`);
  } else if (r.message) lines.push(r.message);
  const u = p.status.urine;
  if (u.mlPerKgPerHour != null) lines.push(`Urine ${u.mlPerKgPerHour.toFixed(1)} mL/kg/h over the last ${Math.round(u.hours)} h (target ${u.target})`);
  if (p.running.length) lines.push(`${p.running.length} infusion${p.running.length === 1 ? '' : 's'} running`);
  for (const v of p.status.verdicts) if (v.tone !== 'info' || v.code === 'not_enough_data') lines.push(v.text);
  return lines;
}

/** A Today task, shaped as dashboard/todayAgenda's TodayTask (kept structural to avoid an import cycle). */
export interface FluidTask {
  key: string;
  source: 'fluid_alert';
  title: string;
  patientId: string;
  why: string;
  dueDay: string;
  href: string;
}

/** The most urgent first, for the task's title. */
const PRIORITY: VerdictCode[] = ['no_urine', 'low_urine', 'positive_balance', 'behind'];

export const fluidsHref =(patientId: string) => `/patients/${encodeURIComponent(patientId)}?tab=fluids`;

/** One task per admitted patient whose chart shows low / no urine, intake well behind or a big positive balance. */
export function fluidAlertTasks(rows: { patientId: string; picture: FluidPicture; where?: string }[], today: string): FluidTask[] {
  const out: FluidTask[] = [];
  for (const r of rows) {
    const alerts = todayAlerts(r.picture.status).sort((a, b) => PRIORITY.indexOf(a.code) - PRIORITY.indexOf(b.code));
    if (!alerts.length) continue;
    const first = alerts[0];
    const title = first.code === 'no_urine' ? 'Fluids: no urine for 6 h'
      : first.code === 'low_urine' ? 'Fluids: low urine output'
        : first.code === 'positive_balance' ? 'Fluids: large positive balance'
          : 'Fluids: intake well behind';
    out.push({
      key: `fluid:${r.patientId}`, source: 'fluid_alert', title: `⚠ ${title}`, patientId: r.patientId,
      why: [r.where, ...alerts.map(a => a.text)].filter(Boolean).join(' · '),
      dueDay: today, href: fluidsHref(r.patientId),
    });
  }
  return out;
}

/**
 * Fluid figures typed on post-op observations in a window — shown on the
 * chart as read-only context, never added to its totals (they would be
 * counted twice when the nurse also charts them).
 */
export function postOpFluidContext(observations: { recordedAt: Date | string; observation: Record<string, unknown> }[], from: Date, to: Date) {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  const t = { count: 0, oralMl: 0, ivMl: 0, urineMl: 0, drainMl: 0 };
  for (const o of observations) {
    const at = time(o.recordedAt);
    if (at < from.getTime() || at >= to.getTime()) continue;
    const ob = o.observation || {};
    const add = { oral: n(ob.oralIntake), iv: n(ob.ivFluidIntake), urine: n(ob.urineOutput), drain: n(ob.drainOneOutput) + n(ob.drainTwoOutput) };
    if (!add.oral && !add.iv && !add.urine && !add.drain) continue;
    t.count++; t.oralMl += add.oral; t.ivMl += add.iv; t.urineMl += add.urine; t.drainMl += add.drain;
  }
  return t;
}
