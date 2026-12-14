/**
 * Home-care fees: per visit, per week, the whole package, and what must be
 * paid up front before care starts. Pure; whole naira.
 *
 *  - Each team member costs feePerVisit × visitsPerWeek a week. A member who
 *    declined is left out; a member without a fee yet counts as ₦0 and is
 *    listed in `missingFees` (the lifecycle refuses to start without it).
 *  - Coordination, consumables and other items are 'one_off', 'per_week' or
 *    'per_month' (a month = 52 / 12 weeks).
 *  - The package runs `weeks` weeks: durationWeeks, else start → end date
 *    rounded up to whole weeks, else 4 weeks (assumed, and said so).
 *  - Up front: the whole package ('full_package'), or the first period of
 *    periodWeeks weeks plus every one-off item ('first_period'), never more
 *    than the package.
 */

import type { FeeBasis, HomeCareEnrolment, PlanChoiceId, TeamMember } from './types';
import { FEE_BASIS_LABEL, PLAN_OPTIONS, TEAM_ROLE_LABEL } from './types';

/** Plan options on: the plan in force (the one chosen, else the first: 2-weekly). */
export function planOf(fees: HomeCareEnrolment['fees'] | undefined): (typeof PLAN_OPTIONS)[number] | null {
  if (!fees?.planOptions) return null;
  return PLAN_OPTIONS.find(o => o.id === fees.planChoice) ?? PLAN_OPTIONS[0];
}

export const DEFAULT_WEEKS = 4;
export const WEEKS_PER_MONTH = 52 / 12;
export const MAX_FEE = 10_000_000;

const money = (n: unknown): number => {
  const x = typeof n === 'number' ? n : Number(n);
  return Number.isFinite(x) && x > 0 ? Math.min(x, MAX_FEE) : 0;
};
const count = (n: unknown): number => {
  const x = typeof n === 'number' ? n : Number(n);
  return Number.isFinite(x) && x > 0 ? Math.min(x, 50) : 0;
};

/** Weekly equivalent of an amount on a basis (one-off items are not weekly). */
export function weekly(amount: number, basis: FeeBasis): number {
  if (basis === 'per_week') return money(amount);
  if (basis === 'per_month') return money(amount) / WEEKS_PER_MONTH;
  return 0;
}

const dayMs = 86_400_000;
const parseDay = (s?: string) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) ? null : t;
};

/** How many weeks the package runs, and whether that was assumed. */
export function packageWeeks(schedule: HomeCareEnrolment['schedule'] | undefined): { weeks: number; assumed: boolean } {
  const d = Number(schedule?.durationWeeks);
  if (Number.isFinite(d) && d > 0) return { weeks: Math.min(Math.ceil(d), 104), assumed: false };
  const a = parseDay(schedule?.startDate);
  const b = parseDay(schedule?.endDate);
  if (a != null && b != null && b > a) return { weeks: Math.min(Math.ceil((b - a + dayMs) / (7 * dayMs)), 104), assumed: false };
  return { weeks: DEFAULT_WEEKS, assumed: true };
}

export const activeMembers = (team: TeamMember[] | undefined) =>
  (team ?? []).filter(m => m.response?.decision !== 'decline');

export interface FeeLine {
  label: string;
  /** For the package (members: per visit; items: as charged). */
  amount: number;
  basis: 'per_visit' | FeeBasis;
  /** Per week (0 for one-off items). */
  perWeek: number;
  note?: string;
  memberId?: string;
}

export interface FeeSummary {
  lines: FeeLine[];
  visitsPerWeek: number;
  /** Member visits a week, in naira. */
  visitsPerWeekCost: number;
  /** Everything weekly (members + weekly/monthly items). */
  perWeek: number;
  /** Average cost of one visit (member fees only). */
  perVisitAverage: number;
  oneOff: number;
  weeks: number;
  weeksAssumed: boolean;
  packageTotal: number;
  requiredUpfront: number;
  upfrontLabel: string;
  missingFees: string[];
}

const r = (n: number) => Math.round(n);

export function feeSummary(e: Pick<HomeCareEnrolment, 'team' | 'fees' | 'schedule'>): FeeSummary {
  const lines: FeeLine[] = [];
  const missingFees: string[] = [];
  let visits = 0;
  let visitsCost = 0;
  for (const m of activeMembers(e.team)) {
    const v = count(m.visitsPerWeek);
    const fee = money(m.feePerVisit);
    if (m.feePerVisit == null || !(Number(m.feePerVisit) >= 0)) missingFees.push(m.name || TEAM_ROLE_LABEL[m.role]);
    visits += v;
    visitsCost += fee * v;
    lines.push({
      label: `${TEAM_ROLE_LABEL[m.role] ?? 'Team member'}${m.name ? ` — ${m.name}` : ''}`,
      amount: r(fee), basis: 'per_visit', perWeek: r(fee * v), memberId: m.id,
      note: `${v} visit${v === 1 ? '' : 's'} a week`,
    });
  }
  let itemsWeekly = 0;
  let oneOff = 0;
  const item = (label: string, amount: number | undefined, basis: FeeBasis | undefined) => {
    const a = money(amount);
    if (!a) return;
    const b: FeeBasis = basis ?? 'one_off';
    const w = weekly(a, b);
    itemsWeekly += w;
    if (b === 'one_off') oneOff += a;
    lines.push({ label, amount: r(a), basis: b, perWeek: r(w), note: FEE_BASIS_LABEL[b] });
  };
  item('Care coordination (practice)', e.fees?.coordinationFee?.amount, e.fees?.coordinationFee?.basis);
  item('Consumables (estimate)', e.fees?.consumables?.amount, e.fees?.consumables?.basis);
  for (const it of e.fees?.otherItems ?? []) item(it.label?.trim() || 'Other', it.amount, it.basis);

  // Plan options: the plan's period, all paid up front (renewed before it ends).
  const plan = planOf(e.fees);
  const { weeks, assumed } = plan ? { weeks: plan.weeks, assumed: false } : packageWeeks(e.schedule);
  const perWeek = visitsCost + itemsWeekly;
  const packageTotal = r(perWeek * weeks + oneOff);
  const terms = plan ? 'full_package' : (e.fees?.terms ?? 'full_package');
  const period = Math.max(1, Math.min(Math.ceil(Number(e.fees?.periodWeeks) || 0) || 1, weeks));
  const requiredUpfront = terms === 'first_period'
    ? Math.min(packageTotal, r(perWeek * period + oneOff))
    : packageTotal;
  const upfrontLabel = plan
    ? `The whole ${plan.weeks}-week plan${oneOff ? ' (with the one-off items)' : ''}, paid before care starts; each renewal is paid before the next ${plan.weeks} weeks start`
    : terms === 'first_period' && period < weeks
      ? `The first ${period} week${period === 1 ? '' : 's'} of care${oneOff ? ' and one-off items' : ''}, paid before care starts; each later period is paid before it starts`
      : 'The whole package, paid before care starts';

  return {
    lines,
    visitsPerWeek: visits,
    visitsPerWeekCost: r(visitsCost),
    perWeek: r(perWeek),
    perVisitAverage: visits ? r(visitsCost / visits) : 0,
    oneOff: r(oneOff),
    weeks,
    weeksAssumed: assumed,
    packageTotal,
    requiredUpfront,
    upfrontLabel,
    missingFees,
  };
}

/** Plan options: each plan's first payment (with one-off items) and its renewal price (without them). */
export function planOptionTotals(e: Pick<HomeCareEnrolment, 'team' | 'fees' | 'schedule'>): { id: PlanChoiceId; label: string; weeks: number; total: number; renewal: number; perWeek: number }[] {
  return PLAN_OPTIONS.map(o => {
    const f = feeSummary({ ...e, fees: { ...e.fees, planOptions: true, planChoice: o.id } });
    return { id: o.id, label: o.label, weeks: o.weeks, total: f.packageTotal, renewal: r(f.perWeek * o.weeks), perWeek: f.perWeek };
  });
}

/** Payments that count (not voided). */
export function paidTotal(payments: HomeCareEnrolment['payments'] | undefined): number {
  return r((payments ?? []).filter(p => !p.voidedAt).reduce((s, p) => s + money(p.amount), 0));
}

/** "₦45,000" — whole naira. */
export function naira(n: number): string {
  return `₦${r(n).toLocaleString('en-GB')}`;
}

/** For PDFs (Helvetica has no ₦ glyph): "NGN 45,000". */
export function nairaPdf(n: number): string {
  return `NGN ${r(n).toLocaleString('en-GB')}`;
}
