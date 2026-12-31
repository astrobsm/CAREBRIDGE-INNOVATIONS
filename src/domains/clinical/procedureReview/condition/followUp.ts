/**
 * Follow-up visits for the condition reviews (owner request 26 Dec 2026).
 * The wording and thresholds are owner-confirmed 27 Dec 2026
 * (FOLLOW_UP_OWNER_CONFIRMED).
 *
 * A follow-up is the module's ordinary `follow_up` phase. It reuses the
 * framework's follow-up machinery and adds no second system:
 *   - the earlier reviews come from `ctx.prior` (records.priorReviewsFrom),
 *     now carrying each review's stored plan and linked wound;
 *   - the shared plan rules (diagnoses, VTE, fluids, nutrition, analgesia)
 *     run again on today's answers, so the meal plan and the fluid target
 *     are rebuilt from today's weight and results;
 *   - this file adds the "Since the last review" questions and the rules
 *     that compare today with the last review of the same condition:
 *       1. prescriptions on the last plan carry forward as "Continue" lines
 *          (no second prescription on approval), unless a rule below stops
 *          or changes them;
 *       2. antibiotics: stop when resolved, step down IV to oral, escalate
 *          when worse or the culture is resistant, a course length check;
 *       3. DVT: enoxaparin stops when the patient is walking normally or is
 *          an outpatient without leg immobilisation;
 *       4. the wound area trend from the Wound Progress Monitor, with the
 *          healing-rate check for diabetic foot ulcers and pressure sores;
 *       5. tests requested at the last review: back, or still awaited;
 *       6. tendon injuries: the therapy stage by weeks since the repair.
 * A blank answer is never read as normal: the plan asks for it instead.
 */
import type { EncounterSection } from '../../data/encounterModel';
import type { PlanLine, PlanRx, ScribePlan } from '../../scribe/scribePlan';
import type { PlanContext, PlanContribution, PlanHeading, PriorReview, RuleLine, WoundSeriesPoint } from '../types';
import { PLAN_HEADINGS } from '../types';
import { G, L } from '../ruleKit';
import { answered, hasAny, isOneOf, isYes, numOf, YES_NO } from '../core/answers';
import { STATUS_PREFIX, parseStatus } from '../../../investigations/fieldStatus';
import { catalogEntry } from '../../../investigations/fieldRequests';
import { normaliseLine } from '../planBuilder';
import { RX } from './rx';

/** The follow-up wording and thresholds: owner-confirmed 27 Dec 2026 (items 1–9 of PR #263). */
export const FOLLOW_UP_OWNER_CONFIRMED = true;

const BASIS = 'Condition review follow-up';

/** Module ids (kept here so this file does not import the module files). */
export const FU_MODULES = {
  dfu: 'diabetic_foot_ulcer_review',
  pressure: 'pressure_sore_review',
  hand: 'hand_infection_review',
  tendonUL: 'tendon_injury_upper_limb_review',
  tendonLL: 'tendon_injury_lower_limb_review',
  vlu: 'venous_leg_ulcer_review',
  cellulitis: 'cellulitis_abscess_review',
  // Stage 1 of the owner's 12 reviews (28 Dec 2026, DRAFT).
  hs: 'hidradenitis_review',
  fournier: 'fournier_gangrene_review',
  scalp: 'scalp_tumour_review',
  albinism: 'albinism_skin_review',
  // Stage 2 (29 Dec 2026, owner sign-off pending).
  sjs: 'sjs_ten_review',
  drugReaction: 'drug_reaction_review',
  abdominal: 'abdominal_wound_review',
  openFracture: 'open_fracture_review',
  // Stage 3 (29 Dec 2026, owner sign-off pending).
  cleft: 'cleft_lip_palate_review',
  congenitalHand: 'congenital_hand_review',
  spinaBifida: 'spina_bifida_review',
  vaginalAtresia: 'vaginal_atresia_review',
  // Chronic leg ulcer, any cause (30 Dec 2026, owner sign-off pending).
  clu: 'chronic_leg_ulcer_review',
} as const;

const INFECTION_MODULES: string[] = [FU_MODULES.dfu, FU_MODULES.pressure, FU_MODULES.hand, FU_MODULES.vlu, FU_MODULES.cellulitis, FU_MODULES.hs, FU_MODULES.fournier, FU_MODULES.sjs, FU_MODULES.abdominal, FU_MODULES.openFracture, FU_MODULES.spinaBifida, FU_MODULES.clu];

/**
 * Healing-rate check (owner-confirmed): area reduction expected by 4 weeks.
 * Diabetic foot ulcer: 50% (IWGDF 2023 wound healing guideline; Sheehan et
 * al. Diabetes Care 2003). Pressure sore: 40% (PUSH-based studies; NPIAP 2019
 * asks for reassessment when there is no progress within 2 weeks).
 */
export const HEALING_TARGET: Record<string, { pct: number; weeks: number; basis: string }> = {
  [FU_MODULES.dfu]: { pct: 50, weeks: 4, basis: 'IWGDF 2023: under 50% smaller after 4 weeks of good care' },
  [FU_MODULES.pressure]: { pct: 40, weeks: 4, basis: 'NPIAP/EPUAP/PPPIA 2019; PUSH studies: under 40% smaller after 4 weeks' },
  // Venous leg ulcer (owner-confirmed 27 Dec 2026): Phillips 1994; Kantor & Margolis 2000; SIGN 120.
  [FU_MODULES.vlu]: { pct: 40, weeks: 4, basis: 'Venous leg ulcer: under 40% smaller after 4 weeks of compression predicts failure to heal (Kantor & Margolis 2000; SIGN 120)' },
  // Chronic leg ulcer, any cause (30 Dec 2026, owner sign-off pending): the venous figure, the commonest cause.
  [FU_MODULES.clu]: { pct: 40, weeks: 4, basis: 'Chronic leg ulcer: under 40% smaller after 4 weeks of good care predicts failure to heal (Kantor & Margolis 2000; SIGN 120); recheck the cause and biopsy' },
};

const ANTIBIOTIC_IDS = new Set([
  'cloxacillin', 'amoxicillin_clavulanate', 'clindamycin', 'doxycycline', 'cotrimoxazole',
  'ciprofloxacin', 'ceftriaxone', 'metronidazole', 'meropenem', 'vancomycin', 'aciclovir',
]);

// ── The questions ───────────────────────────────────────────────────────────

/** "Since the last review", namespaced to the module. Added to the follow-up phase only. */
export function followUpSection(moduleId: string): EncounterSection {
  const f = (id: string) => `${moduleId}.${id}`;
  const infection = INFECTION_MODULES.includes(moduleId);
  const onAbx = { field: f('fu_antibiotic'), equals: ['iv', 'oral'] };
  return {
    id: f('fu_since'),
    title: 'Since the last review',
    intent: 'What changed since the last review of this condition. The plan compares today with that review: what to continue, stop, step down or escalate.',
    fields: [
      {
        id: f('fu_infection'), label: 'Infection since the last review', kind: 'select', important: infection,
        options: [
          { value: 'no_infection', label: 'No infection then or now' },
          { value: 'resolved', label: 'Resolved' },
          { value: 'better', label: 'Better' },
          { value: 'same', label: 'No change', flag: 'amber', flagReason: 'Infection not improving: check the source (collection, bone, dead tissue, blood supply) and the culture.' },
          { value: 'worse', label: 'Worse', flag: 'red', flagReason: 'Worsening infection: escalate treatment and surgical review today.' },
        ],
      },
      {
        id: f('fu_culture'), label: 'Culture result', kind: 'select',
        options: [
          { value: 'not_sent', label: 'Not sent' },
          { value: 'pending', label: 'Sent, result awaited' },
          { value: 'no_growth', label: 'No growth' },
          { value: 'sensitive', label: 'Grew an organism sensitive to the current antibiotic' },
          { value: 'resistant', label: 'Grew an organism NOT covered by the current antibiotic', flag: 'red', flagReason: 'Change the antibiotic to one the organism is sensitive to.' },
        ],
      },
      { id: f('fu_organism'), label: 'Organism and sensitivities', kind: 'text', showWhen: { field: f('fu_culture'), equals: ['sensitive', 'resistant'] } },
      {
        id: f('fu_antibiotic'), label: 'Antibiotic now', kind: 'select', important: infection,
        options: [
          { value: 'none', label: 'Not on an antibiotic' },
          { value: 'iv', label: 'IV antibiotic' },
          { value: 'oral', label: 'Oral antibiotic' },
        ],
      },
      { id: f('fu_antibiotic_days'), label: 'Days of antibiotic so far', kind: 'number', unit: 'days', min: 0, max: 365, showWhen: onAbx },
      { id: f('fu_oral_ok'), label: 'Can take and absorb tablets', kind: 'select', options: YES_NO, showWhen: { field: f('fu_antibiotic'), equals: ['iv'] } },
      { id: f('fu_afebrile'), label: 'Temperature normal for the last 24–48 hours', kind: 'select', options: YES_NO, showWhen: { field: f('fu_antibiotic'), equals: ['iv'] } },
      {
        id: f('fu_adverse'), label: 'Side effects of the medicines', kind: 'multiselect', showWhen: onAbx,
        options: [
          { value: 'none', label: 'None' },
          { value: 'rash', label: 'Rash, no swelling or breathing problem', flag: 'amber', flagReason: 'Rash on an antibiotic: decide whether to stop it and record the reaction.' },
          { value: 'allergic', label: 'Swelling of the face or lips, wheeze or collapse', flag: 'red', flagReason: 'Allergic reaction: stop the antibiotic now and record the allergy.' },
          { value: 'diarrhoea', label: 'Diarrhoea (3 or more loose stools a day)', flag: 'amber', flagReason: 'Antibiotic diarrhoea: test the stool for C. difficile.' },
          { value: 'kidney', label: 'Kidney function worse', flag: 'amber', flagReason: 'Kidney function worse: recheck creatinine and adjust doses.' },
          { value: 'other', label: 'Other (write it in the notes)' },
        ],
      },
      {
        id: f('fu_mobility'), label: 'Mobility now', kind: 'select', important: true,
        options: [
          { value: 'full', label: 'Walking about normally' },
          { value: 'partly', label: 'Up for part of the day' },
          { value: 'bed', label: 'In bed or a chair most of the day' },
        ],
      },
    ],
  };
}

// ── Reading the last review ─────────────────────────────────────────────────

/** The newest earlier review of the same condition (any phase), or undefined. */
export const lastReviewOf = (ctx: Pick<PlanContext, 'prior' | 'module'>): PriorReview | undefined =>
  ctx.prior.find(p => p.moduleId === ctx.module.id);

/** Every line of a stored plan, with the heading it sat under. */
export function planLinesOf(plan: ScribePlan | undefined): { heading: string; condition?: string; line: PlanLine }[] {
  if (!plan) return [];
  const out: { heading: string; condition?: string; line: PlanLine }[] = [];
  for (const p of plan.problems ?? []) {
    for (const k of ['goals', 'investigations', 'treatment', 'monitoring', 'referrals'] as const) {
      for (const l of p[k] ?? []) out.push({ heading: k, line: l });
    }
  }
  for (const g of plan.general ?? []) for (const l of g.items ?? []) out.push({ heading: g.heading, line: l });
  for (const c of plan.comorbidities ?? []) for (const l of c.actions ?? []) out.push({ heading: 'comorbidity', condition: c.condition, line: l });
  return out;
}

/** A prescription running on the last plan: prescribed there, or carried there as "Continue". */
export interface ActiveRx {
  /** The line's text without any "Continue (prescribed …): " prefix. */
  text: string;
  rx: PlanRx;
  /** The day it was first prescribed. */
  since: string;
  /** Where it sat on that plan: a problem section, a general heading, or 'comorbidity'. */
  heading: string;
  /** The comorbidity it sat under (e.g. "Diabetes"), when heading is 'comorbidity'. */
  condition?: string;
}

const CONTINUE_PREFIX = /^Continue \(prescribed [^)]*\): /;

/**
 * The prescriptions still running on the last plan (not declined): new ones
 * from that review, and the ones it carried forward as "Continue" (so a
 * second follow-up still sees a medicine first prescribed two reviews ago).
 */
export function activePrescriptions(plan: ScribePlan | undefined, at: string): ActiveRx[] {
  const out: ActiveRx[] = [];
  for (const { heading, condition, line: l } of planLinesOf(plan)) {
    if (l.declined) continue;
    const where = { heading, ...(condition ? { condition } : {}) };
    // A once-only dose ("stat", e.g. one triamcinolone session) is given, not running: it is never carried.
    if (l.rx) { if (l.rx.frequency !== 'stat') out.push({ text: l.text, rx: l.rx, since: at.slice(0, 10), ...where }); }
    else if (l.continued) out.push({ text: l.text.replace(CONTINUE_PREFIX, ''), rx: l.continued.rx, since: l.continued.since, ...where });
  }
  return out;
}

const isAntibiotic = (l: { rx?: PlanRx }) => !!l.rx && ANTIBIOTIC_IDS.has(l.rx.drugId);
const isEnoxaparin = (l: { rx?: PlanRx }) => l.rx?.drugId === 'enoxaparin';

/** "7 days" → 7, "1–2 weeks" → 14 (the longer end), "6 weeks if …" → 42; null when it gives no length. */
export function courseDays(duration: string | undefined): number | null {
  if (!duration) return null;
  const m = [...duration.matchAll(/(\d+)\s*(days?|weeks?)/gi)];
  if (!m.length) return null;
  const last = m[0];
  const n = Number(last[1]);
  return /week/i.test(last[2]) ? n * 7 : n;
}

// ── Wound trend ─────────────────────────────────────────────────────────────

export interface WoundTrend {
  baseline: { at: string; area: number };
  lastVisit?: { at: string; area: number };
  now: { at: string; area: number };
  /** Percent smaller than the baseline (negative = larger). */
  sinceBaselinePct: number;
  /**
   * The last review's measurement as a percent smaller than the BASELINE
   * (negative = larger). Every wound-size percentage is from the first
   * measurement (owner rule 31 Dec 2026); the change since the last review is
   * shown in cm2.
   */
  lastVisitPct?: number;
  weeks: number;
}

const areaOf = (p: WoundSeriesPoint): number | null =>
  p.areaCm2 ?? (p.lengthCm != null && p.widthCm != null ? Math.round(p.lengthCm * p.widthCm * 0.785 * 10) / 10 : null);

const pct = (from: number, to: number) => Math.round(((from - to) / from) * 100);

/**
 * The healing trend from a monitored wound's series: first measurement
 * (baseline), the measurement nearest before the last review, and the
 * newest. Null with fewer than two measured points.
 */
export function woundTrend(series: WoundSeriesPoint[] | undefined, lastReviewAt?: string): WoundTrend | null {
  const pts = (series ?? [])
    .map(p => ({ at: p.at, area: areaOf(p) }))
    .filter((p): p is { at: string; area: number } => p.area != null && p.area > 0)
    .sort((a, b) => a.at.localeCompare(b.at));
  if (pts.length < 2) return null;
  const baseline = pts[0], now = pts[pts.length - 1];
  // The measurement on or before the last review's day (not the newest one).
  const cut = lastReviewAt ? lastReviewAt.slice(0, 10) : null;
  const before = cut ? pts.filter(p => p.at.slice(0, 10) <= cut && p !== now) : [];
  const lastVisit = before.length ? before[before.length - 1] : undefined;
  const weeks = Math.round(((Date.parse(now.at) - Date.parse(baseline.at)) / (7 * 86_400_000)) * 10) / 10;
  return {
    baseline, now, weeks,
    sinceBaselinePct: pct(baseline.area, now.area),
    ...(lastVisit && lastVisit !== baseline ? { lastVisit, lastVisitPct: pct(baseline.area, lastVisit.area) } : {}),
  };
}

const day = (iso: string) => iso.slice(0, 10);
const signed = (p: number) => (p >= 0 ? `${p}% smaller` : `${-p}% larger`);

function trendLines(ctx: PlanContext, last: PriorReview): RuleLine[] {
  const id = ctx.module.id;
  if (id !== FU_MODULES.dfu && id !== FU_MODULES.pressure && id !== FU_MODULES.hand && id !== FU_MODULES.vlu && id !== FU_MODULES.clu) return [];
  const t = woundTrend(ctx.protocolExtra?.woundSeries, last.at);
  if (!t) {
    return [L('Measure the wound on the Wound Progress Monitor today: the healing trend needs at least two measurements', 'Follow-up: wound trend')];
  }
  const out: RuleLine[] = [L(
    `Wound area ${t.baseline.area} cm2 on ${day(t.baseline.at)} → ${t.now.area} cm2 on ${day(t.now.at)}: ${signed(t.sinceBaselinePct)} over ${t.weeks} weeks${t.lastVisit && t.lastVisitPct != null ? `; at the last review ${t.lastVisit.area} cm2 on ${day(t.lastVisit.at)} (${signed(t.lastVisitPct)} than the first measurement)` : ''}`,
    'Wound Progress Monitor measurements')];
  const target = HEALING_TARGET[id];
  if (target && t.weeks >= target.weeks && t.sinceBaselinePct < target.pct) {
    out.push(L(
      `Healing slower than expected (${t.sinceBaselinePct}% smaller after ${t.weeks} weeks; target ${target.pct}% by ${target.weeks} weeks): reassess — infection or osteomyelitis, blood supply, offloading or pressure relief actually followed, nutrition, glucose control; consider biopsy of a non-healing wound and a change of treatment`,
      target.basis, 'urgent'));
  }
  if (t.lastVisit && t.now.area > t.lastVisit.area) {
    out.push(L('The wound is larger than at the last review: look for infection, pressure or friction, and the dressing in use', 'Wound area increased since the last review', 'urgent'));
  }
  return out;
}

// ── Tests requested at the last review ──────────────────────────────────────

function requestedTestLines(ctx: PlanContext, last: PriorReview): RuleLine[] {
  const out: RuleLine[] = [];
  for (const [key, raw] of Object.entries(last.answers)) {
    if (!key.startsWith(STATUS_PREFIX)) continue;
    const s = parseStatus(raw);
    if (!s || s.kind !== 'req') continue;
    const field = key.slice(STATUS_PREFIX.length);
    const names = s.codes.map(c => catalogEntry(c)?.item.name ?? c).join(', ');
    const value = ctx.answers[field];
    if (answered(ctx.answers, field)) {
      out.push(L(`Result back since the last review: ${names} — ${String(value)}`, `Requested on ${day(last.at)}`));
    } else {
      out.push(L(`Still awaited: ${names} (requested on ${day(last.at)}) — chase the result or request it again`, 'Requested at the last review; no result in this review'));
    }
  }
  return out;
}

// ── Antibiotics ─────────────────────────────────────────────────────────────

interface AbxDecision {
  lines: RuleLine[];
  /** The antibiotic on the last plan is stopped or replaced: do not carry it as "Continue". */
  replaceLast: boolean;
  /** Nothing to say about continuing (no antibiotic now). */
  noAntibiotic: boolean;
}

function antibioticDecision(ctx: PlanContext, last: PriorReview): AbxDecision {
  const a = ctx.answers;
  const f = (x: string) => `${ctx.module.id}.${x}`;
  const lastAbx = activePrescriptions(last.plan, last.at).filter(isAntibiotic);
  const route = a[f('fu_antibiotic')];
  const out: AbxDecision = { lines: [], replaceLast: false, noAntibiotic: route === 'none' };
  if (route == null || route === '') {
    if (lastAbx.length) out.lines.push(L('Record whether the patient is still on the antibiotic (and IV or oral) to decide whether to continue, step down or stop', `Antibiotic on the plan of ${day(last.at)}`));
    return out;
  }
  if (route === 'none') return out;
  const infection = a[f('fu_infection')];
  const days = numOf(a, f('fu_antibiotic_days'));
  const planned = lastAbx.map(l => courseDays(l.rx.duration)).filter((n): n is number => n != null);
  const plannedDays = planned.length ? Math.max(...planned) : null;
  const boneCourse = plannedDays != null && plannedDays >= 28;
  const why = BASIS;

  if (hasAny(a, f('fu_adverse'), 'allergic')) {
    out.lines.push(L('Stop the antibiotic now: allergic reaction — record the allergy and choose an antibiotic of another class', 'Allergic reaction on the antibiotic', 'urgent'));
    out.replaceLast = true;
  }
  if (infection === 'worse' || isOneOf(a, f('fu_culture'), 'resistant')) {
    const organism = typeof a[f('fu_organism')] === 'string' && a[f('fu_organism')] ? ` (${a[f('fu_organism')]})` : '';
    out.lines.push(L(
      isOneOf(a, f('fu_culture'), 'resistant')
        ? `Change the antibiotic to one the organism is sensitive to${organism}; IV if the patient is unwell or the infection is spreading`
        : 'Escalate: infection worse on treatment — IV antibiotics and admission if spreading or systemically unwell; check the culture and cover the organism grown',
      infection === 'worse' ? 'Infection worse since the last review' : 'Culture: organism not covered', 'urgent'));
    out.lines.push(L('Same-day surgical review: drain any collection and remove dead tissue — antibiotics fail without source control', 'Infection not controlled', 'urgent'));
    if (!answered(a, f('fu_culture')) || isOneOf(a, f('fu_culture'), 'not_sent')) {
      out.lines.push(L('Send a deep tissue or pus culture before changing the antibiotic (not a surface swab)', 'Worsening infection with no culture', 'urgent'));
    }
    out.replaceLast = true;
    return out;
  }
  if (infection === 'resolved' || infection === 'no_infection') {
    if (boneCourse) {
      out.lines.push(L(`Continue the antibiotic to complete the osteomyelitis course (${Math.round(plannedDays! / 7)} weeks${days != null ? `; ${days} days so far` : ''}) unless the infected bone was removed`, `${why}: bone infection needs the full course`));
    } else {
      out.lines.push(L('Stop the antibiotic: the soft-tissue infection has resolved', `${why} (IWGDF-IDSA 2023: stop when the signs of infection have resolved)`));
      out.replaceLast = true;
    }
    return out;
  }
  if (route === 'iv' && (infection === 'better')) {
    if (isYes(a, f('fu_oral_ok')) && isYes(a, f('fu_afebrile'))) {
      const coamox = lastAbx.find(l => l.rx.drugId === 'amoxicillin_clavulanate');
      out.lines.push(coamox
        ? RX({ name: 'Co-amoxiclav (amoxicillin–clavulanate)', drugId: 'amoxicillin_clavulanate', dose: '625 mg', frequency: 'tds', route: 'oral', duration: 'the rest of the course' },
          'Step down IV to oral: infection better, afebrile 24–48 h and taking tablets (IWGDF-IDSA 2023)')
        : L('Step down IV to an oral antibiotic with the same cover (by the culture when there is one); stop the IV once the first oral dose is given', 'Infection better, afebrile and taking tablets (IWGDF-IDSA 2023)'));
      out.replaceLast = true;
    } else if (!answered(a, f('fu_oral_ok')) || !answered(a, f('fu_afebrile'))) {
      out.lines.push(L('Record whether the patient can take tablets and has been afebrile for 24–48 hours: if both, step down IV to oral', 'IV antibiotic, infection better'));
    }
  }
  if (days == null) {
    out.lines.push(L('Record the days of antibiotic so far to check the course length', 'On an antibiotic'));
  } else if (plannedDays != null && days >= plannedDays && !boneCourse) {
    out.lines.push(L(`Planned course reached (${days} of ${plannedDays} days): stop if the signs of infection have settled; if not, look for the cause (collection, bone, dead tissue, blood supply) rather than simply extending the course`, `${why}: course length`));
  }
  if (isOneOf(a, f('fu_culture'), 'sensitive')) {
    out.lines.push(L('Culture shows the organism is sensitive to the current antibiotic: continue; narrow to the simplest effective agent when possible', 'Culture result'));
  }
  if (hasAny(a, f('fu_adverse'), 'diarrhoea')) out.lines.push(L('Diarrhoea on antibiotics: stool test for C. difficile; review whether the antibiotic is still needed', 'Side effect', 'urgent'));
  if (hasAny(a, f('fu_adverse'), 'kidney')) out.lines.push(L('Kidney function worse: recheck creatinine and adjust the antibiotic and enoxaparin doses', 'Side effect', 'urgent'));
  if (hasAny(a, f('fu_adverse'), 'rash')) out.lines.push(L('Rash on the antibiotic: decide whether to stop it; record the reaction in the allergy list', 'Side effect'));
  return out;
}

// ── DVT ─────────────────────────────────────────────────────────────────────

/** Why enoxaparin on the last plan should stop today, or null. */
export function enoxaparinStopReason(ctx: PlanContext, setting: string | null, immobilised: string | null): string | null {
  const f = (x: string) => `${ctx.module.id}.${x}`;
  if (isOneOf(ctx.answers, f('fu_mobility'), 'full') && !immobilised) return 'walking about normally';
  if (setting === 'outpatient' && !immobilised) return 'an outpatient with no leg immobilisation';
  if (ctx.module.id === FU_MODULES.tendonLL && isOneOf(ctx.answers, f('immobilised'), 'no')) return 'out of the boot, cast or brace';
  return null;
}

// ── Tendon therapy stage ────────────────────────────────────────────────────

/** The therapy stage for a tendon injury by weeks since the repair (owner-confirmed). */
export function tendonTherapyLine(ctx: PlanContext): RuleLine | null {
  const id = ctx.module.id;
  if (id !== FU_MODULES.tendonUL && id !== FU_MODULES.tendonLL) return null;
  const a = ctx.answers;
  const f = (x: string) => `${id}.${x}`;
  const w = numOf(a, f('weeks'));
  if (w == null) return L('Record the weeks since the repair or the start of splinting to set the therapy stage', 'Tendon follow-up');
  const t = a[f('tendon')];
  const why = (what: string) => `${what}, week ${w} (therapy protocols vary — follow the treating surgeon and therapist)`;
  if (id === FU_MODULES.tendonUL) {
    const zone = a[f('extensor_zone')];
    const closed = a[f('injury_type')] === 'closed';
    if ((t === 'extensor' || t === 'both') && closed && zone === 'I') {
      return L(w < 6 ? 'Mallet finger: keep the splint on day and night; the tip must not bend, even for skin care'
        : w < 8 ? 'Mallet finger: splint at night only for 2 more weeks; recheck for a droop' : 'Mallet finger: splint finished; if the tip droops again, splint again for 4 weeks', why('Closed mallet'));
    }
    if ((t === 'extensor' || t === 'both') && closed && zone === 'III') {
      return L(w < 6 ? 'Boutonnière: middle joint splinted straight full time; bend the fingertip actively many times a day'
        : 'Boutonnière: splint weaned; gentle active bending of the middle joint with the therapist', why('Closed central slip injury'));
    }
    if (t === 'flexor' || t === 'both') {
      return L(
        w < 3 ? 'Flexor repair weeks 0–3: dorsal blocking splint full time; therapist-led early active motion; no passive stretching into straightening, no gripping'
          : w < 6 ? 'Flexor repair weeks 3–6: splint between exercises; full active fist exercises; no resisted gripping'
            : w < 8 ? 'Flexor repair weeks 6–8: splint off by day (night splint if needed); light use; blocking exercises; no heavy lifting'
              : w < 12 ? 'Flexor repair weeks 8–12: gentle strengthening; gradual return to activity'
                : 'Flexor repair from 12 weeks: full strength and unrestricted use, heavy manual work as tolerated',
        why('Flexor tendon rehabilitation'));
    }
    if (t === 'extensor') {
      return L(
        w < 4 ? 'Extensor repair weeks 0–4: splint as set for the zone, full time; relative-motion or early active exercises as taught'
          : w < 6 ? 'Extensor repair weeks 4–6: splint weaned to between exercises and at night; bending increased gradually'
            : w < 8 ? 'Extensor repair weeks 6–8: splint off by day; light use; gentle full bending'
              : 'Extensor repair from 8 weeks: strengthening; full use by about 12 weeks',
        why('Extensor tendon rehabilitation'));
    }
    return L('Record which tendon (flexor or extensor) to set the therapy stage', 'Tendon follow-up');
  }
  if (t === 'achilles') {
    return L(
      w < 2 ? 'Achilles weeks 0–2: below-knee equinus cast, or a boot with wedges (foot fully pointed down); weight-bear as the surgeon allows in the cast, as comfortable in a functional boot'
        : w < 4 ? 'Achilles weeks 2–4: cast or boot with the foot still pointed down; gentle active pointing of the foot if the protocol allows'
          : w < 8 ? 'Achilles weeks 4–8: bring the ankle towards neutral step by step (the cast changed to a less pointed position, or the wedges removed one at a time)'
            : w < 10 ? 'Achilles weeks 8–10: cast or boot off; heel raise in the shoe; physiotherapy for calf strength'
              : 'Achilles from 10 weeks: progressive strengthening; jogging around 4–6 months, sport around 6–9 months',
      why('Achilles rehabilitation (UKSTAR protocol)'));
  }
  if (t === 'patellar' || t === 'quadriceps') {
    return L(
      w < 6 ? 'Knee extensor repair weeks 0–6: brace locked straight; full weight-bearing in the brace; straight-leg raises'
        : w < 12 ? 'Knee extensor repair weeks 6–12: brace unlocked step by step (about 30° more bend every 2 weeks) with physiotherapy'
          : 'Knee extensor repair from 12 weeks: brace off; strengthening; return to sport around 6 months',
      why('Patellar or quadriceps tendon rehabilitation'));
  }
  if (t == null || t === '') return L('Record which tendon was injured to set the therapy stage', 'Tendon follow-up');
  return L(
    w < 6 ? 'Weeks 0–6: cast or boot as set at the repair'
      : w < 12 ? 'Weeks 6–12: out of the cast or boot; walking and range-of-motion physiotherapy'
        : 'From 12 weeks: strengthening and return to activity',
    why('Lower-limb tendon rehabilitation'));
}

// ── Carrying the last plan's prescriptions ──────────────────────────────────

type Section = keyof NonNullable<PlanContribution['problem']>;

/** Walk every RuleLine of a contribution, replacing each with `fn(line)` (null removes it). */
export function mapLines(c: PlanContribution, fn: (l: RuleLine) => RuleLine | null): PlanContribution {
  const mapArr = (ls?: RuleLine[]) => ls?.map(fn).filter((x): x is RuleLine => !!x);
  const out: PlanContribution = { ...c };
  if (c.problem) {
    out.problem = {};
    for (const [k, v] of Object.entries(c.problem)) out.problem[k as Section] = mapArr(v);
  }
  if (c.problems) out.problems = c.problems.map(p => ({ ...p, lines: Object.fromEntries(Object.entries(p.lines).map(([k, v]) => [k, mapArr(v)])) }));
  if (c.general) out.general = c.general.map(g => ({ ...g, items: mapArr(g.items) ?? [] }));
  if (c.comorbidities) out.comorbidities = c.comorbidities.map(x => ({ ...x, actions: mapArr(x.actions) ?? [] }));
  return out;
}

const sameRx = (a: PlanRx | undefined, b: PlanRx | undefined) =>
  !!a && !!b && a.drugId === b.drugId && a.dose === b.dose && a.frequency === b.frequency && (a.route ?? '') === (b.route ?? '');

/**
 * A prescription already running becomes a "Continue" line with no
 * prescription, so approving the follow-up does not prescribe it twice; the
 * prescription is kept as `continued` for the next follow-up.
 */
export function continueInsteadOfRepeat(c: PlanContribution, running: ActiveRx[]): PlanContribution {
  return mapLines(c, l => {
    const was = l.rx ? running.find(x => sameRx(x.rx, l.rx)) : undefined;
    if (!was || !l.rx) return l;
    const { rx, ...rest } = l;
    return { ...rest, text: `Continue (prescribed ${was.since}): ${l.text}`, continued: { rx, since: was.since } };
  });
}

/** Lines whose text appears in a contribution (normalised), to avoid repeating a carried line. */
function textsOf(c: PlanContribution | null): Set<string> {
  const s = new Set<string>();
  if (!c) return s;
  mapLines(c, l => { s.add(normaliseLine(l.text.replace(CONTINUE_PREFIX, ''))); return l; });
  return s;
}

// ── Everything for one follow-up ────────────────────────────────────────────

export interface FollowUpInputs {
  setting: string | null;
  /** Why the leg is immobilised (spec.immobilisation), or null. */
  immobilised: string | null;
}

/**
 * The follow-up adjustments, given the shared outputs already built for
 * today (`shared`). Returns the shared outputs adjusted (repeats become
 * "Continue", stopped enoxaparin removed) merged with the follow-up lines.
 */
export function followUpPlan(ctx: PlanContext, shared: PlanContribution | null, inp: FollowUpInputs): PlanContribution | null {
  if (ctx.phase !== 'follow_up') return shared;
  const last = lastReviewOf(ctx);
  if (!last) {
    return mergeAll(shared, { problem: { goals: [L(
      'No earlier review of this condition was found: this follow-up has nothing to compare with — use "new episode" for a first review',
      'Follow-up without an earlier review')] } });
  }
  const since = day(last.at);
  const lastRx = activePrescriptions(last.plan, last.at);
  let adjusted = shared ? continueInsteadOfRepeat(shared, lastRx) : null;

  const general: { heading: Parameters<typeof G>[0]; items: RuleLine[] }[] = [];
  const problemMonitoring: RuleLine[] = [];
  const problemInvestigations: RuleLine[] = [];

  // Antibiotics.
  const abx = antibioticDecision(ctx, last);
  if (abx.lines.length) general.push(G('Antibiotic prophylaxis and infection', ...abx.lines));

  // DVT: stop enoxaparin when no longer needed.
  const stop = lastRx.some(isEnoxaparin) ? enoxaparinStopReason(ctx, inp.setting, inp.immobilised) : null;
  if (stop && adjusted) {
    adjusted = { ...adjusted, general: adjusted.general?.filter(g => g.heading !== 'VTE prophylaxis') };
  }
  if (stop) general.push(G('VTE prophylaxis', L(`Stop enoxaparin: ${stop}`, `${BASIS}: prophylaxis continues only while mobility is reduced or the leg is immobilised (NICE NG89)`)));

  // Prescriptions on the last plan that today's plan does not mention: continue, unless stopped above.
  const present = textsOf(adjusted);
  // Each carried line goes back where it sat on the last plan (a comorbidity such as Diabetes, a
  // problem section, or a general heading).
  const carriedProblem: NonNullable<PlanContribution['problem']> = {};
  const carriedComorbidities: { condition: string; actions: RuleLine[] }[] = [];
  const place = (l: ActiveRx, line: RuleLine) => {
    if (l.condition) {
      const c = carriedComorbidities.find(x => x.condition === l.condition);
      if (c) c.actions.push(line); else carriedComorbidities.push({ condition: l.condition, actions: [line] });
    } else if ((PROBLEM_SECTIONS as readonly string[]).includes(l.heading)) {
      const k = l.heading as typeof PROBLEM_SECTIONS[number];
      carriedProblem[k] = [...(carriedProblem[k] ?? []), line];
    } else {
      const heading: PlanHeading = (PLAN_HEADINGS as readonly string[]).includes(l.heading) ? l.heading as PlanHeading
        : isAntibiotic(l) ? 'Antibiotic prophylaxis and infection' : isEnoxaparin(l) ? 'VTE prophylaxis' : 'Analgesia';
      general.push(G(heading, line));
    }
  };
  const today = ctx.now ?? new Date();
  for (const l of lastRx) {
    if (present.has(normaliseLine(l.text))) continue;
    if (isAntibiotic(l) && (abx.replaceLast || abx.noAntibiotic)) continue;
    if (isEnoxaparin(l) && stop) continue;
    // A fixed course (e.g. the diabetic wound support set, "3 weeks") runs to its end and is not
    // restarted (owner 27 Dec 2026). Antibiotics and enoxaparin have their own rules above.
    const course = isAntibiotic(l) || isEnoxaparin(l) ? null : courseDays(l.rx.duration);
    if (course != null && daysSince(l.since, today) >= course) {
      place(l, L(`Course finished (started ${l.since}, ${l.rx.duration}): ${l.text} — not restarted`, `On the plan of ${since}; the course length has passed`));
      continue;
    }
    place(l, { ...L(`Continue (prescribed ${l.since}): ${l.text}`, `On the plan of ${since}; no change today`), continued: { rx: l.rx, since: l.since } });
  }

  // Meal plan: rebuilt from today's weight.
  const wNow = numOf(ctx.answers, 'core.weight_kg');
  const wThen = numOf(last.answers, 'core.weight_kg');
  if (wNow != null && wThen != null && wNow !== wThen) {
    const change = Math.round(((wNow - wThen) / wThen) * 1000) / 10;
    general.push(G('Nutrition', L(
      `Meal plan rebuilt for today's weight ${wNow} kg (${wThen} kg on ${since}; ${change > 0 ? '+' : ''}${change}%)${change <= -5 ? ': weight loss of 5% or more — dietitian review' : ''}`,
      'Weight change since the last review', change <= -5 ? 'urgent' : 'routine')));
  } else if (wNow == null) {
    general.push(G('Nutrition', L('Weigh the patient today: the meal plan and fluid target are rebuilt from today\'s weight', 'Follow-up without a weight')));
  }

  // Tendon therapy stage.
  const therapy = tendonTherapyLine(ctx);
  if (therapy) general.push(G('Rehabilitation (physiotherapy / OT)', therapy));

  problemMonitoring.push(...trendLines(ctx, last));
  problemInvestigations.push(...requestedTestLines(ctx, last));

  return mergeAll(mergeAll(adjusted, {
    general,
    problem: {
      ...(problemMonitoring.length ? { monitoring: problemMonitoring } : {}),
      ...(problemInvestigations.length ? { investigations: problemInvestigations } : {}),
    },
  }), { problem: carriedProblem, comorbidities: carriedComorbidities });
}

const PROBLEM_SECTIONS = ['goals', 'investigations', 'treatment', 'monitoring', 'referrals'] as const;

/** Whole days from a YYYY-MM-DD date to `now`. */
function daysSince(isoDay: string, now: Date): number {
  return Math.floor((now.getTime() - Date.parse(`${isoDay}T00:00:00Z`)) / 86_400_000);
}

function mergeAll(a: PlanContribution | null, b: PlanContribution): PlanContribution {
  if (!a) return b;
  const problem = { ...(a.problem ?? {}) };
  for (const [k, v] of Object.entries(b.problem ?? {})) problem[k as Section] = [...(problem[k as Section] ?? []), ...(v ?? [])];
  const comorbidities = (a.comorbidities ?? []).map(c => ({ ...c, actions: [...c.actions] }));
  for (const c of b.comorbidities ?? []) {
    const x = comorbidities.find(y => y.condition === c.condition);
    if (x) x.actions.push(...c.actions); else comorbidities.push({ ...c, actions: [...c.actions] });
  }
  return { ...a, problem, general: [...(a.general ?? []), ...(b.general ?? [])], ...(comorbidities.length ? { comorbidities } : {}) };
}

/** For the live panel: "Follow-up of the review on 2027-01-02", or null. */
export function followUpOf(ctx: Pick<PlanContext, 'prior' | 'module' | 'phase'>): string | null {
  if (ctx.phase !== 'follow_up') return null;
  const last = lastReviewOf(ctx);
  return last ? `Follow-up of the review on ${day(last.at)}` : null;
}

/** Answers ids the follow-up reads (for tests and the narrative). */
export const followUpFieldIds = (moduleId: string): string[] =>
  followUpSection(moduleId).fields.map(f => f.id);

