/**
 * Wound healing tracker (owner request 30 Dec 2026): every open wound or
 * ulcer in the Wound Progress Monitor, its area over time and how much
 * smaller it is since the first measurement, with four flags:
 *
 *   amber  less than 40% smaller at 4 weeks
 *   red    not healed at 12 weeks: biopsy to exclude malignant change
 *          (Marjolin ulcer) and reconsider the cause
 *   red    25% or more bigger than at the last measurement (the size since the
 *          last measurement is shown in cm2; every percentage shown is from
 *          the first measurement, owner rule 31 Dec 2026)
 *   amber  no new measurement or photograph for 14 days
 *
 * The area is the traced area (areaCm2, from the calibrated photograph or the
 * monitor's tracing); when an assessment has none, length x width. A point
 * from length x width is marked, because it over-reads a traced area.
 * The clock starts at the first measurement in the monitor (the start of
 * care here), not the date the wound began. Pure: no database.
 *
 * Owner-confirmed 31 Dec 2026 (all PR #308 items; percentages from the first
 * measurement, owner rule 31 Dec 2026).
 */
import type { MonitoredWound, WoundAssessment } from '../monitorTypes';

/** Owner-confirmed 31 Dec 2026: no "Draft rules" badge. */
export const HEALING_TRACKER_CONFIRMED = true;

export const HEALING_TRACKER_RULES = {
  /** Expected reduction by week 4, % (owner, 30 Dec 2026). */
  reductionPctBy4Weeks: 40,
  /** The 4-week check reads the measurement nearest day 28, no earlier than this day. */
  fourWeekEarliestDay: 21,
  /** Not healed after this many days: biopsy prompt. */
  biopsyAfterDays: 84,
  /** Growth between the last two measurements that turns the wound red, %. */
  growthPct: 25,
  /** No measurement or photograph for this many days: amber. */
  staleDays: 14,
} as const;

const DAY = 86_400_000;

export interface AreaPoint {
  t: number;
  at: string;
  area: number;
  /** 'traced' = areaCm2; 'lxw' = length x width. */
  source: 'traced' | 'lxw';
  assessmentId: string;
}

export type TrackerFlagId = 'under_40_at_4wk' | 'not_healed_12wk' | 'growing' | 'not_measured';

export interface TrackerFlag {
  id: TrackerFlagId;
  level: 'red' | 'amber';
  text: string;
}

export interface WoundTrackerRow {
  woundId: string;
  patientId: string;
  points: AreaPoint[];
  baselineArea: number | null;
  latestArea: number | null;
  /** Positive = smaller since the first measurement. Null with fewer than two points. */
  pctSmaller: number | null;
  /** Days since the first measurement. */
  daysInCare: number | null;
  /** Newest measurement or photograph (ISO). */
  lastSeenAt: string | null;
  healed: boolean;
  flags: TrackerFlag[];
  /** Some points are length x width, not traced. */
  mixedSources: boolean;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The wound's area points, oldest first. */
export function areaPoints(assessments: WoundAssessment[]): AreaPoint[] {
  const out: AreaPoint[] = [];
  for (const a of assessments) {
    const t = a.assessedAt ? new Date(a.assessedAt).getTime() : NaN;
    if (!Number.isFinite(t)) continue;
    const traced = num(a.areaCm2);
    const l = num(a.lengthCm);
    const w = num(a.widthCm);
    if (traced != null && traced >= 0) out.push({ t, at: a.assessedAt!, area: traced, source: 'traced', assessmentId: a.id });
    else if (l != null && w != null && l >= 0 && w >= 0) out.push({ t, at: a.assessedAt!, area: Math.round(l * w * 100) / 100, source: 'lxw', assessmentId: a.id });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** The newest assessment that carries a measurement or a photograph. */
function lastSeen(assessments: WoundAssessment[], points: AreaPoint[]): number | null {
  let best = points.length ? points[points.length - 1].t : null;
  for (const a of assessments) {
    const photoTimes = (a.photos ?? []).map(p => new Date(p.takenAt ?? a.assessedAt ?? '').getTime()).filter(Number.isFinite);
    for (const t of photoTimes) if (best == null || t > best) best = t;
  }
  return best;
}

/**
 * The 4-week reading: the measurement nearest day 28 from the first one, no
 * earlier than day 21, and how much smaller it is (%; negative = bigger).
 * Null when the first area is 0 or nothing was measured from day 21 on.
 * Used by trackWound and by the monthly outcome audit.
 */
export function fourWeekReading(points: AreaPoint[]): { point: AreaPoint; day: number; pctSmaller: number } | null {
  const first = points[0];
  if (!first || !(first.area > 0)) return null;
  const candidates = points.filter(p => (p.t - first.t) / DAY >= HEALING_TRACKER_RULES.fourWeekEarliestDay);
  if (!candidates.length) return null;
  const at4 = candidates.reduce((a, b) => (Math.abs((a.t - first.t) / DAY - 28) <= Math.abs((b.t - first.t) / DAY - 28) ? a : b));
  return { point: at4, day: Math.round((at4.t - first.t) / DAY), pctSmaller: ((first.area - at4.area) / first.area) * 100 };
}

const round = (n: number) => Math.round(n);
const cm2 = (n: number) => `${n >= 10 ? n.toFixed(0) : n.toFixed(1)} cm²`;

/** The tracker row for one wound. */
export function trackWound(
  wound: Pick<MonitoredWound, 'id' | 'patientId' | 'status'>,
  assessments: WoundAssessment[],
  now: Date = new Date(),
): WoundTrackerRow {
  const R = HEALING_TRACKER_RULES;
  const points = areaPoints(assessments);
  const first = points[0];
  const last = points[points.length - 1];
  const healed = wound.status === 'healed' || (last != null && last.area === 0);
  const seen = lastSeen(assessments, points);
  const row: WoundTrackerRow = {
    woundId: wound.id, patientId: wound.patientId, points,
    baselineArea: first?.area ?? null, latestArea: last?.area ?? null,
    pctSmaller: first && last && points.length >= 2 && first.area > 0 ? ((first.area - last.area) / first.area) * 100 : null,
    daysInCare: first ? Math.floor((now.getTime() - first.t) / DAY) : null,
    lastSeenAt: seen != null ? new Date(seen).toISOString() : null,
    healed, flags: [], mixedSources: new Set(points.map(p => p.source)).size > 1,
  };
  if (healed) return row;

  // Not healed at 12 weeks: biopsy.
  if (row.daysInCare != null && row.daysInCare >= R.biopsyAfterDays) {
    row.flags.push({ id: 'not_healed_12wk', level: 'red', text: `Not healed after ${Math.floor(row.daysInCare / 7)} weeks: biopsy the edge to exclude malignant change (Marjolin ulcer) and reconsider the cause` });
  }

  // 25% or more bigger between the last two measurements.
  if (points.length >= 2) {
    const prev = points[points.length - 2];
    if (prev.area > 0 && (last.area - prev.area) / prev.area * 100 >= R.growthPct) {
      const vsFirst = (p: AreaPoint) => {
        const v = ((first.area - p.area) / first.area) * 100;
        return v >= 0 ? `${round(v)}% smaller than at the first measurement` : `${round(-v)}% bigger than at the first measurement`;
      };
      const fromFirst = first.area > 0
        ? `; now ${vsFirst(last)} (${cm2(first.area)})${prev !== first ? `, was ${vsFirst(prev)}` : ''}`
        : '';
      row.flags.push({ id: 'growing', level: 'red', text: `Bigger since the last measurement (${cm2(prev.area)} to ${cm2(last.area)})${fromFirst}: look for infection, pressure, poor blood supply or the wrong diagnosis` });
    }
  }

  // Less than 40% smaller at 4 weeks: the measurement nearest day 28, from day 21 on.
  {
    const reading = fourWeekReading(points);
    if (reading) {
      const pct = reading.pctSmaller;
      if (pct < R.reductionPctBy4Weeks) {
        row.flags.push({ id: 'under_40_at_4wk', level: 'amber', text: `${pct >= 0 ? `Only ${round(pct)}% smaller` : `${round(-pct)}% bigger`} at about 4 weeks (expected ${R.reductionPctBy4Weeks}%): review the cause, infection, offloading or compression, nutrition and blood supply` });
      }
    }
  }

  // No measurement or photograph for 14 days.
  const sinceSeen = seen != null ? Math.floor((now.getTime() - seen) / DAY) : null;
  if (sinceSeen == null || sinceSeen > R.staleDays) {
    row.flags.push({ id: 'not_measured', level: 'amber', text: sinceSeen == null ? 'Never measured or photographed: measure it at the next visit' : `Not measured or photographed for ${sinceSeen} days` });
  }
  return row;
}

/** Red first, then amber, then the rest; within a level the longest in care first. */
export function sortRows<T extends Pick<WoundTrackerRow, 'flags' | 'daysInCare'>>(rows: T[]): T[] {
  const level = (r: T) => (r.flags.some(f => f.level === 'red') ? 0 : r.flags.length ? 1 : 2);
  return [...rows].sort((a, b) => level(a) - level(b) || (b.daysInCare ?? -1) - (a.daysInCare ?? -1));
}
