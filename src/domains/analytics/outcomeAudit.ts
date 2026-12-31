/**
 * Monthly outcome audit (owner, 30 Dec 2026, part 6 of the pre-op and
 * stewardship phase): activity, wound outcomes and complications for a month
 * or a range of months, from the records on this device.
 *
 *   (a) activity: patients seen, admissions, operations, reviews signed, per
 *       month, with reviews by type, operations by procedure and admissions by
 *       diagnosis;
 *   (b) wound outcomes by condition, read through the wound healing tracker
 *       (wounds/services/healingTracker.ts): healing rate, median time to heal,
 *       and how many met "40% smaller by 4 weeks";
 *   (c) complications: surgical site infection, return to theatre, graft loss,
 *       amputations (major and minor), readmission within 30 days, deaths.
 *
 * A measure with nothing to count in the period says "Not recorded in the app"
 * with the reason; it never shows 0 for "we don't know". Hospital numbers only:
 * no names leave this module. Pure: no database (outcomeAuditData.ts loads).
 *
 * Owner-confirmed 31 Dec 2026 (all PR #313 items; an amputation with no level
 * recorded is its own line, counted as neither major nor minor).
 */
import { areaPoints, fourWeekReading, HEALING_TRACKER_RULES } from '../wounds/services/healingTracker';
import { chronicityOf } from '../../data/woundClassification';
import type { MonitoredWound, WoundAssessment } from '../wounds/monitorTypes';

/** Owner-confirmed 31 Dec 2026: no "Draft definitions" badge, no DRAFT line in the exports. */
export const OUTCOME_AUDIT_CONFIRMED = true;

export const OUTCOME_AUDIT_RULES = {
  /** Readmission window after a discharge, days. */
  readmissionDays: 30,
  /** A graft whose latest measured take is below this % counts as graft loss (partial). */
  graftLossTakePct: 80,
  /** A limb-salvage amputation within this many days of an amputation operation is the same event. */
  amputationMatchDays: 30,
  /** Rows shown per breakdown before "All others". */
  topRows: 15,
} as const;

const DAY = 86_400_000;

// ── Inputs (the fields the report reads; the loader maps the tables to these) ──

type When = Date | string | number | null | undefined;

export interface AuditPatient { id: string; hospitalNumber?: string }
export interface AuditEncounter {
  id: string; patientId: string; status?: string; startedAt?: When;
  procedureReview?: { moduleId: string; status?: string; signedAt?: string } | null;
}
export interface AuditAdmission {
  id: string; patientId: string; admissionDate?: When; dischargeDate?: When;
  status?: string; dischargeType?: string; admissionDiagnosis?: string; dischargeSummaryId?: string;
}
export interface AuditDischargeSummary { id: string; patientId: string; dischargeDate?: When; dischargeDisposition?: string }
export interface AuditSurgery { id: string; patientId: string; procedureName?: string; status?: string; scheduledDate?: When; actualStartTime?: When }
export interface AuditSurgicalOutcome {
  id: string; surgeryId: string; patientId: string; procedureName?: string; operationDate?: When;
  ssi?: string; returnToTheatre?: boolean; readmission?: boolean; death?: boolean;
}
export interface AuditLimbSalvage { id: string; patientId: string; actualOutcome?: string; actualAmputationLevel?: string; outcomeDate?: When }
export interface AuditGraftEpisode { id: string; patientId: string; status?: string; graftedAt?: When; label?: string }
/** One recipient-site take reading (a reviewer's corrected take wins over the measured one). */
export interface AuditGraftTake { episodeId: string; capturedAt?: When; takePercent: number | null }
export interface AuditWound { wound: MonitoredWound; assessments: WoundAssessment[] }

export interface AuditInput {
  patients: AuditPatient[];
  encounters: AuditEncounter[];
  admissions: AuditAdmission[];
  dischargeSummaries: AuditDischargeSummary[];
  surgeries: AuditSurgery[];
  surgicalOutcomes: AuditSurgicalOutcome[];
  limbSalvage: AuditLimbSalvage[];
  graftEpisodes: AuditGraftEpisode[];
  graftTakes: AuditGraftTake[];
  wounds: AuditWound[];
  /** Tables this device could not read: their measures say so. */
  unavailable?: string[];
  /** The review's name from its module id (the procedure review registry); else the id. */
  reviewName?: (moduleId: string) => string | undefined;
}

/** Months as 'YYYY-MM', inclusive. */
export interface AuditRange { from: string; to: string }

// ── Output ──

export interface ActivityMonth { month: string; patientsSeen: number; admissions: number; operations: number; reviewsSigned: number }
export interface CountRow { label: string; byMonth: Record<string, number>; total: number }

export type WoundCondition = 'dfu' | 'vlu' | 'pressure' | 'sickle' | 'burns' | 'chronic_leg' | 'other';
export const WOUND_CONDITION_LABELS: Record<WoundCondition, string> = {
  dfu: 'Diabetic foot ulcer',
  vlu: 'Venous leg ulcer',
  pressure: 'Pressure sore',
  sickle: 'Sickle cell ulcer',
  burns: 'Burns',
  chronic_leg: 'Chronic leg ulcer (other cause)',
  other: 'Other wounds',
};
const CONDITION_ORDER: WoundCondition[] = ['dfu', 'vlu', 'pressure', 'sickle', 'burns', 'chronic_leg', 'other'];

export interface WoundOutcomeRow {
  condition: WoundCondition | 'all';
  label: string;
  /** Wounds measured in the period, or healed in it. */
  underCare: number;
  healed: number;
  healingRatePct: number | null;
  medianDaysToHeal: number | null;
  /** Wounds whose 4-week reading fell in the period. */
  fourWeekAssessed: number;
  fourWeekMet: number;
  fourWeekPct: number | null;
}

export interface CaseRow { date: string; hospitalNumber: string; detail: string }

export type MeasureId = 'ssi' | 'return_to_theatre' | 'graft_loss' | 'amputation_major' | 'amputation_minor' | 'amputation_level_unknown' | 'readmission_30d' | 'death';

export interface ComplicationMeasure {
  id: MeasureId;
  label: string;
  /** How it is counted (owner-confirmed wording). */
  definition: string;
  status: 'recorded' | 'not_recorded';
  /** Shown instead of a number when not recorded. */
  notRecordedReason?: string;
  count?: number;
  denominator?: number;
  denominatorLabel?: string;
  pct?: number | null;
  note?: string;
  cases: CaseRow[];
}

export interface OutcomeAuditReport {
  range: AuditRange;
  months: string[];
  activity: { months: ActivityMonth[]; totals: ActivityMonth; reviewsByType: CountRow[]; operationsByProcedure: CountRow[]; admissionsByDiagnosis: CountRow[] };
  wounds: WoundOutcomeRow[];
  complications: ComplicationMeasure[];
  notes: string[];
}

export const NOT_RECORDED = 'Not recorded in the app';

// ── Helpers ──

export function toTime(v: When): number {
  if (v == null || v === '') return NaN;
  const t = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : new Date(v).getTime();
  return Number.isFinite(t) ? t : NaN;
}

const pad = (n: number) => String(n).padStart(2, '0');
/** 'YYYY-MM' of a time, in the device's local time. */
export const monthOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const isoDay = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** Every month from `from` to `to`, inclusive (swapped when given backwards; at most 60). */
export function monthsBetween(range: AuditRange): string[] {
  const [a, b] = [range.from, range.to].sort();
  const out: string[] = [];
  let [y, m] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  if (![y, m, by, bm].every(Number.isFinite)) return out;
  while ((y < by || (y === by && m <= bm)) && out.length < 60) {
    out.push(`${y}-${pad(m)}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** Start (inclusive) and end (exclusive) of the range, local time. */
export function rangeBounds(range: AuditRange): { start: number; end: number } {
  const months = monthsBetween(range);
  if (!months.length) return { start: NaN, end: NaN };
  const [y0, m0] = months[0].split('-').map(Number);
  const [y1, m1] = months[months.length - 1].split('-').map(Number);
  return { start: new Date(y0, m0 - 1, 1).getTime(), end: new Date(y1, m1, 1).getTime() };
}

const pctOf = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const tidy = (s: string | undefined | null) => String(s ?? '').replace(/\s+/g, ' ').trim();
const sentence = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Group labelled, dated items into rows by month; the biggest first, then "All others". */
function countRows(items: { label: string; month: string }[], months: string[], top: number = OUTCOME_AUDIT_RULES.topRows): CountRow[] {
  const map = new Map<string, CountRow>();
  for (const it of items) {
    const key = it.label.toLowerCase();
    let row = map.get(key);
    if (!row) { row = { label: it.label, byMonth: Object.fromEntries(months.map(m => [m, 0])), total: 0 }; map.set(key, row); }
    row.byMonth[it.month] = (row.byMonth[it.month] ?? 0) + 1;
    row.total += 1;
  }
  const rows = [...map.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label));
  if (rows.length <= top) return rows;
  const rest = rows.slice(top);
  const others: CountRow = { label: `All others (${rest.length})`, byMonth: Object.fromEntries(months.map(m => [m, 0])), total: 0 };
  for (const r of rest) { for (const m of months) others.byMonth[m] += r.byMonth[m] ?? 0; others.total += r.total; }
  return [...rows.slice(0, top), others];
}

// ── Wound condition ──

/** The audit condition a monitored wound belongs to, from its type, cause and site (owner-confirmed grouping). */
export function woundCondition(w: Pick<MonitoredWound, 'woundType' | 'etiology' | 'cause' | 'label' | 'anatomicalLocation' | 'woundChronicity'>): WoundCondition {
  const text = [w.woundType, w.etiology, w.cause, w.label].map(tidy).join(' ').toLowerCase();
  if (/sickle/.test(text)) return 'sickle';
  if (/diabet|charcot|\bdfu\b/.test(text)) return 'dfu';
  if (/pressure|decubit|bed ?sore/.test(text)) return 'pressure';
  if (/burn|scald|frostbite|cold injury/.test(text)) return 'burns';
  if (/venous|lipodermato|\bvlu\b/.test(text)) return 'vlu';
  const chronic = (w.woundChronicity ?? chronicityOf(w.woundType)) === 'chronic';
  const leg = /\b(leg|shin|calf|ankle|malleol|gaiter|lower limb)/.test(`${text} ${tidy(w.anatomicalLocation).toLowerCase()}`);
  if ((chronic && leg) || /leg ulcer/.test(text)) return 'chronic_leg';
  return 'other';
}

interface WoundFacts { condition: WoundCondition; inPeriod: boolean; healedAt: number | null; daysToHeal: number | null; fourWeek: { t: number; met: boolean } | null }

/** One wound, read through the healing tracker's area points and 4-week reading. */
export function woundFacts(w: AuditWound, start: number, end: number): WoundFacts {
  const points = areaPoints(w.assessments);
  const zero = points.find(p => p.area === 0);
  let healedAt: number | null = zero ? zero.t : null;
  if (healedAt == null && w.wound.status === 'healed') {
    // Marked healed without a 0 cm² measurement: the day the record was last changed.
    const t = toTime(w.wound.updatedAt);
    healedAt = Number.isFinite(t) ? t : null;
  }
  const first = points[0];
  const daysToHeal = healedAt != null && first && healedAt >= first.t ? Math.round((healedAt - first.t) / DAY) : null;
  const inside = (t: number) => t >= start && t < end;
  const measuredBeforeHealing = points.filter(p => healedAt == null || p.t <= healedAt);
  const inPeriod = measuredBeforeHealing.some(p => inside(p.t)) || (healedAt != null && inside(healedAt));
  const reading = fourWeekReading(points);
  const fourWeek = reading ? { t: reading.point.t, met: reading.pctSmaller >= HEALING_TRACKER_RULES.reductionPctBy4Weeks } : null;
  return { condition: woundCondition(w.wound), inPeriod, healedAt, daysToHeal, fourWeek };
}

function woundRows(wounds: AuditWound[], start: number, end: number): WoundOutcomeRow[] {
  const facts = wounds.filter(w => w.wound.status !== 'archived').map(w => woundFacts(w, start, end));
  const inside = (t: number | null) => t != null && t >= start && t < end;
  const row = (condition: WoundCondition | 'all', list: WoundFacts[]): WoundOutcomeRow => {
    const under = list.filter(f => f.inPeriod);
    const healed = under.filter(f => inside(f.healedAt));
    const four = list.filter(f => f.fourWeek && inside(f.fourWeek.t));
    const met = four.filter(f => f.fourWeek!.met).length;
    return {
      condition, label: condition === 'all' ? 'All wounds' : WOUND_CONDITION_LABELS[condition],
      underCare: under.length, healed: healed.length, healingRatePct: pctOf(healed.length, under.length),
      medianDaysToHeal: median(healed.map(f => f.daysToHeal).filter((d): d is number => d != null)),
      fourWeekAssessed: four.length, fourWeekMet: met, fourWeekPct: pctOf(met, four.length),
    };
  };
  return [...CONDITION_ORDER.map(c => row(c, facts.filter(f => f.condition === c))), row('all', facts)];
}

// ── Amputation level ──

const MAJOR_LEVELS = new Set(['bka', 'through_knee', 'aka']);
const MAJOR_TEXT = /above[- ]?knee|below[- ]?knee|through[- ]?knee|\bAKA\b|\bBKA\b|trans-?femoral|trans-?tibial|knee disarticulation|hip disarticulation|hindquarter|forequarter|above[- ]?elbow|below[- ]?elbow|trans-?humeral|trans-?radial|shoulder disarticulation|elbow disarticulation|wrist disarticulation|leg amputation|arm amputation|forearm amputation|thigh amputation/i;
export const AMPUTATION_TEXT = /amput|disarticulat|\bray (resection|excision)\b|\bAKA\b|\bBKA\b/i;

/** Major = through or above the ankle-knee line for the leg (below-knee and higher), forearm or higher for the arm; Syme is minor (owner, 31 Dec 2026). */
export function amputationClass(levelOrName: string | undefined | null): 'major' | 'minor' {
  const s = tidy(levelOrName);
  if (MAJOR_LEVELS.has(s)) return 'major';
  return MAJOR_TEXT.test(s) ? 'major' : 'minor';
}

const LEVEL_LABEL: Record<string, string> = {
  toe_disarticulation: 'Toe disarticulation', ray_amputation: 'Ray amputation', transmetatarsal: 'Transmetatarsal',
  lisfranc: 'Lisfranc', chopart: 'Chopart', syme: 'Syme', bka: 'Below knee', through_knee: 'Through knee', aka: 'Above knee',
};

// ── The report ──

export function buildOutcomeAudit(input: AuditInput, range: AuditRange, now: Date = new Date()): OutcomeAuditReport {
  const months = monthsBetween(range);
  const { start, end } = rangeBounds(range);
  const inside = (t: number) => Number.isFinite(t) && t >= start && t < end;
  const hn = new Map(input.patients.map(p => [p.id, tidy(p.hospitalNumber)]));
  const hospNo = (patientId: string) => hn.get(patientId) || 'No hospital number';
  const unavailable = new Set(input.unavailable ?? []);
  const notes: string[] = [];

  // (a) Activity
  const seen = new Map<string, Set<string>>(months.map(m => [m, new Set<string>()]));
  const seenAll = new Set<string>();
  const reviewItems: { label: string; month: string }[] = [];
  for (const e of input.encounters) {
    if (e.status === 'cancelled') continue;
    const t = toTime(e.startedAt);
    if (inside(t)) { seen.get(monthOf(t))?.add(e.patientId); seenAll.add(e.patientId); }
    const r = e.procedureReview;
    if (r && r.status === 'signed') {
      const st = toTime(r.signedAt);
      if (inside(st)) reviewItems.push({ label: input.reviewName?.(r.moduleId) || r.moduleId, month: monthOf(st) });
    }
  }
  const admissionItems: { label: string; month: string }[] = [];
  for (const a of input.admissions) {
    const t = toTime(a.admissionDate);
    if (inside(t)) admissionItems.push({ label: sentence(tidy(a.admissionDiagnosis)) || 'Diagnosis not written', month: monthOf(t) });
  }
  const opDate = (s: AuditSurgery) => { const a = toTime(s.actualStartTime); return Number.isFinite(a) ? a : toTime(s.scheduledDate); };
  const completedOps = input.surgeries.filter(s => s.status === 'completed' && inside(opDate(s)));
  const opItems = completedOps.map(s => ({ label: sentence(tidy(s.procedureName)) || 'Procedure not named', month: monthOf(opDate(s)) }));

  const count = (items: { month: string }[], m: string) => items.filter(i => i.month === m).length;
  const activityMonths: ActivityMonth[] = months.map(m => ({
    month: m, patientsSeen: seen.get(m)?.size ?? 0, admissions: count(admissionItems, m),
    operations: count(opItems, m), reviewsSigned: count(reviewItems, m),
  }));
  const totals: ActivityMonth = {
    month: 'Total', patientsSeen: seenAll.size, admissions: admissionItems.length,
    operations: opItems.length, reviewsSigned: reviewItems.length,
  };
  if (months.length > 1) notes.push('Patients seen: the total counts each patient once, so it can be less than the sum of the months.');

  // (b) Wound outcomes
  const wounds = woundRows(input.wounds, start, end);

  // (c) Complications
  const complications: ComplicationMeasure[] = [];
  const outcomes = input.surgicalOutcomes.filter(o => inside(toTime(o.operationDate)));
  const opsWithForm = new Set(outcomes.map(o => o.surgeryId));
  const formNote = `30-day outcome form filled for ${completedOps.filter(s => opsWithForm.has(s.id)).length} of ${completedOps.length} completed operation${completedOps.length === 1 ? '' : 's'} in the period.`;
  const caseOf = (t: number, patientId: string, detail: string): CaseRow => ({ date: Number.isFinite(t) ? isoDay(t) : '', hospitalNumber: hospNo(patientId), detail });
  const notRec = (m: Omit<ComplicationMeasure, 'status' | 'cases'>, reason: string): ComplicationMeasure => ({ ...m, status: 'not_recorded', notRecordedReason: reason, cases: [] });
  const tableGone = (t: string) => `${NOT_RECORDED}: the ${t} records could not be read on this device.`;

  // SSI and return to theatre: the 30-day outcome form.
  const fromForms = (id: MeasureId, label: string, definition: string, hit: (o: AuditSurgicalOutcome) => string | null): ComplicationMeasure => {
    const base = { id, label, definition };
    if (unavailable.has('surgicalOutcomes')) return notRec(base, tableGone('surgical outcome'));
    if (!outcomes.length) {
      return notRec(base, `${NOT_RECORDED}: no 30-day outcome form was filled for ${completedOps.length ? `the ${completedOps.length} operation${completedOps.length === 1 ? '' : 's'}` : 'any operation'} in this period.`);
    }
    const cases = outcomes.flatMap(o => { const d = hit(o); return d ? [caseOf(toTime(o.operationDate), o.patientId, d)] : []; });
    return { ...base, status: 'recorded', count: cases.length, denominator: outcomes.length, denominatorLabel: 'operations with an outcome form', pct: pctOf(cases.length, outcomes.length), note: formNote, cases };
  };
  const SSI_LABEL: Record<string, string> = { superficial_incisional: 'superficial incisional', deep_incisional: 'deep incisional', organ_space: 'organ/space' };
  complications.push(fromForms('ssi', 'Surgical site infection',
    'Operations in the period whose 30-day outcome form (90 days with an implant) records a surgical site infection, by the CDC/NHSN categories.',
    o => (o.ssi && o.ssi !== 'none' ? `${tidy(o.procedureName) || 'Operation'}: ${SSI_LABEL[o.ssi] ?? o.ssi} SSI` : null)));
  complications.push(fromForms('return_to_theatre', 'Return to theatre',
    'Operations in the period whose 30-day outcome form records an unplanned return to theatre.',
    o => (o.returnToTheatre ? `${tidy(o.procedureName) || 'Operation'}: returned to theatre` : null)));

  // Graft loss: the skin graft monitor.
  {
    const base = { id: 'graft_loss' as const, label: 'Graft loss', definition: `Skin grafts done in the period that were marked failed, or whose latest measured take is below ${OUTCOME_AUDIT_RULES.graftLossTakePct}%.` };
    if (unavailable.has('skinGraftEpisodes')) complications.push(notRec(base, tableGone('skin graft')));
    else {
      const eps = input.graftEpisodes.filter(e => e.status !== 'planned' && e.status !== 'archived' && inside(toTime(e.graftedAt)));
      if (!eps.length) complications.push(notRec(base, `${NOT_RECORDED}: no skin graft in the skin graft monitor was dated in this period.`));
      else {
        const latest = new Map<string, AuditGraftTake>();
        for (const t of input.graftTakes) {
          if (t.takePercent == null || !Number.isFinite(t.takePercent)) continue;
          const prev = latest.get(t.episodeId);
          if (!prev || toTime(t.capturedAt) > toTime(prev.capturedAt)) latest.set(t.episodeId, t);
        }
        let unmeasured = 0;
        const cases: CaseRow[] = [];
        for (const e of eps) {
          const take = latest.get(e.id)?.takePercent;
          const what = tidy(e.label) || 'Skin graft';
          if (e.status === 'failed') cases.push(caseOf(toTime(e.graftedAt), e.patientId, `${what}: marked failed${take != null ? ` (latest take ${Math.round(take)}%)` : ''}`));
          else if (take != null && take < OUTCOME_AUDIT_RULES.graftLossTakePct) cases.push(caseOf(toTime(e.graftedAt), e.patientId, `${what}: latest take ${Math.round(take)}%`));
          else if (take == null) unmeasured += 1;
        }
        complications.push({
          ...base, status: 'recorded', count: cases.length, denominator: eps.length, denominatorLabel: 'skin grafts in the period',
          pct: pctOf(cases.length, eps.length), cases,
          note: unmeasured ? `${unmeasured} graft${unmeasured === 1 ? ' has' : 's have'} no take measured and ${unmeasured === 1 ? 'is' : 'are'} not counted as lost.` : undefined,
        });
      }
    }
  }

  // Amputations: amputation operations, plus limb-salvage outcomes with no matching operation.
  {
    const ampOps = completedOps.filter(s => AMPUTATION_TEXT.test(tidy(s.procedureName)));
    const lsAmps = input.limbSalvage.filter(l => l.actualOutcome === 'amputated' && inside(toTime(l.outcomeDate)));
    // A limb salvage amputation with no level recorded is neither major nor minor (owner, 31 Dec 2026).
    const events: { t: number; patientId: string; cls: 'major' | 'minor' | 'unknown'; detail: string }[] = ampOps.map(s => ({
      t: opDate(s), patientId: s.patientId, cls: amputationClass(s.procedureName), detail: `${tidy(s.procedureName)} (operation)`,
    }));
    for (const l of lsAmps) {
      const t = toTime(l.outcomeDate);
      const allOps = input.surgeries.filter(s => s.status === 'completed' && AMPUTATION_TEXT.test(tidy(s.procedureName)));
      const matched = allOps.some(s => s.patientId === l.patientId && Math.abs(opDate(s) - t) <= OUTCOME_AUDIT_RULES.amputationMatchDays * DAY);
      if (matched) continue;
      const level = tidy(l.actualAmputationLevel);
      events.push({ t, patientId: l.patientId, cls: level ? amputationClass(level) : 'unknown', detail: `${LEVEL_LABEL[level] ?? (level || 'Level not recorded')} (limb salvage outcome)` });
    }
    const noSource = !completedOps.length && !lsAmps.length;
    const AMP: Record<'major' | 'minor' | 'unknown', { id: MeasureId; label: string; definition: string }> = {
      major: { id: 'amputation_major', label: 'Major amputation',
        definition: 'Amputation operations in the period at or above below-knee (leg) or forearm (arm), plus limb salvage records marked amputated at those levels with no matching operation.' },
      minor: { id: 'amputation_minor', label: 'Minor amputation',
        definition: 'Amputation operations in the period below the knee-line: toe, ray, forefoot, midfoot or Syme (ankle), and digits; plus matching limb salvage outcomes.' },
      unknown: { id: 'amputation_level_unknown', label: 'Amputation, level not recorded',
        definition: 'Limb salvage records marked amputated with no level recorded and no matching operation: counted as neither major nor minor. Record the level to place them.' },
    };
    for (const cls of ['major', 'minor', 'unknown'] as const) {
      const base = AMP[cls];
      if (unavailable.has('surgeries')) { complications.push(notRec(base, tableGone('operation'))); continue; }
      if (noSource) { complications.push(notRec(base, `${NOT_RECORDED}: no completed operation or limb salvage outcome in this period.`)); continue; }
      const cases = events.filter(e => e.cls === cls).sort((a, b) => a.t - b.t).map(e => caseOf(e.t, e.patientId, e.detail));
      complications.push({
        ...base, status: 'recorded', count: cases.length, denominator: completedOps.length, denominatorLabel: 'completed operations', pct: null, cases,
      });
    }
  }

  // Readmission within 30 days: discharges in the period, then a new admission for the same patient.
  {
    const base = { id: 'readmission_30d' as const, label: `Readmission within ${OUTCOME_AUDIT_RULES.readmissionDays} days`, definition: `Patients discharged alive in the period who were admitted again within ${OUTCOME_AUDIT_RULES.readmissionDays} days of going home.` };
    if (unavailable.has('admissions')) complications.push(notRec(base, tableGone('admission')));
    else {
      const discharges = input.admissions.filter(a => inside(toTime(a.dischargeDate)) && a.dischargeType !== 'death' && a.status !== 'deceased');
      if (!discharges.length) complications.push(notRec(base, `${NOT_RECORDED}: no discharge was recorded in this period.`));
      else {
        const cases: CaseRow[] = [];
        for (const d of discharges) {
          const dt = toTime(d.dischargeDate);
          const next = input.admissions
            .filter(a => a.id !== d.id && a.patientId === d.patientId)
            .map(a => toTime(a.admissionDate))
            .filter(t => Number.isFinite(t) && t >= dt && t - dt <= OUTCOME_AUDIT_RULES.readmissionDays * DAY)
            .sort((a, b) => a - b)[0];
          if (next != null) cases.push(caseOf(dt, d.patientId, `Discharged ${isoDay(dt)}, admitted again ${isoDay(next)} (${Math.round((next - dt) / DAY)} days)`));
        }
        const openWindow = discharges.filter(d => now.getTime() - toTime(d.dischargeDate) < OUTCOME_AUDIT_RULES.readmissionDays * DAY).length;
        const formFlags = outcomes.filter(o => o.readmission).length;
        const bits = [
          openWindow ? `${openWindow} discharge${openWindow === 1 ? ' is' : 's are'} less than ${OUTCOME_AUDIT_RULES.readmissionDays} days old, so a readmission may still come.` : '',
          formFlags ? `${formFlags} 30-day outcome form${formFlags === 1 ? '' : 's'} also mark${formFlags === 1 ? 's' : ''} a readmission (possibly to another hospital).` : '',
          'Admissions to other hospitals are not seen here.',
        ].filter(Boolean);
        complications.push({ ...base, status: 'recorded', count: cases.length, denominator: discharges.length, denominatorLabel: 'discharges alive', pct: pctOf(cases.length, discharges.length), cases, note: bits.join(' ') });
      }
    }
  }

  // Deaths: admissions ended by death, discharge summaries "deceased", outcome forms.
  {
    const base = { id: 'death' as const, label: 'Deaths', definition: 'Patients whose admission ended in death in the period (admission or discharge summary), or whose 30-day outcome form for an operation in the period records death. Each patient once.' };
    if (unavailable.has('admissions') && unavailable.has('surgicalOutcomes')) complications.push(notRec(base, tableGone('admission and outcome')));
    else {
      const ended = input.admissions.filter(a => inside(toTime(a.dischargeDate)));
      const summaries = input.dischargeSummaries.filter(s => inside(toTime(s.dischargeDate)));
      if (!ended.length && !summaries.length && !outcomes.length) complications.push(notRec(base, `${NOT_RECORDED}: no discharge and no 30-day outcome form in this period.`));
      else {
        const byPatient = new Map<string, CaseRow>();
        const add = (t: number, patientId: string, detail: string) => { if (!byPatient.has(patientId)) byPatient.set(patientId, caseOf(t, patientId, detail)); };
        for (const a of ended) if (a.dischargeType === 'death' || a.status === 'deceased') add(toTime(a.dischargeDate), a.patientId, `Died in hospital${tidy(a.admissionDiagnosis) ? `: admitted with ${tidy(a.admissionDiagnosis)}` : ''}`);
        for (const s of summaries) if (s.dischargeDisposition === 'deceased') add(toTime(s.dischargeDate), s.patientId, 'Discharge summary: deceased');
        for (const o of outcomes) if (o.death) add(toTime(o.operationDate), o.patientId, `Died within the outcome window after ${tidy(o.procedureName) || 'an operation'}`);
        const cases = [...byPatient.values()].sort((a, b) => a.date.localeCompare(b.date));
        const denom = new Set([...ended.map(a => a.patientId), ...summaries.map(s => s.patientId), ...outcomes.map(o => o.patientId)]).size;
        complications.push({
          ...base, status: 'recorded', count: cases.length, denominator: denom, denominatorLabel: 'patients discharged or followed after an operation', pct: pctOf(cases.length, denom), cases,
          note: 'Deaths at home or in another hospital are counted only when a 30-day outcome form records them.',
        });
      }
    }
  }

  if (unavailable.size) notes.push(`Could not be read on this device: ${[...unavailable].join(', ')}.`);
  notes.push('From the records on this device: sync before running the report so other devices\' records are included.');
  notes.push('Hospital numbers only; no names are shown or exported.');

  return {
    range: { from: months[0] ?? range.from, to: months[months.length - 1] ?? range.to }, months,
    activity: {
      months: activityMonths, totals,
      reviewsByType: countRows(reviewItems, months),
      operationsByProcedure: countRows(opItems, months),
      admissionsByDiagnosis: countRows(admissionItems, months),
    },
    wounds, complications, notes,
  };
}

/** 'YYYY-MM' to "December 2026". */
export function monthLabel(m: string): string {
  const [y, mo] = m.split('-').map(Number);
  if (!y || !mo) return m;
  return new Date(y, mo - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

/** "December 2026" or "October to December 2026". */
export function rangeLabel(r: AuditRange): string {
  if (r.from === r.to) return monthLabel(r.from);
  const [a, b] = [monthLabel(r.from), monthLabel(r.to)];
  const [ay] = r.from.split('-');
  const [byr] = r.to.split('-');
  return ay === byr ? `${a.replace(` ${ay}`, '')} to ${b}` : `${a} to ${b}`;
}
