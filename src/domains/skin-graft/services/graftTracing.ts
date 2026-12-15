/**
 * What a traced graft or donor-site photograph means, in figures.
 *
 * Pure: planimetry in, figures out. The capture screen calls these on every
 * stroke for the live panel, and the service calls the same functions when the
 * assessment is saved, so what is shown is exactly what is recorded.
 *
 * Recipient site (owner's request, 15 Dec 2026): the grafted area is traced,
 * then patches of good take, suspicious graft, and graft that has gone (raw,
 * slough, necrotic, granulating). Every percentage is over the site's PRESERVED
 * baseline area, never over today's outline, so a shrinking graft cannot look
 * like full take of its own smaller self. Before a baseline exists (the first
 * assessment), today's outline is the denominator and becomes the baseline.
 *
 * Donor site: the dressing stage and day are named first, then the harvest
 * outline and its raw and epithelialised patches.
 */

import type { PlanimetryResult, SurfaceKind } from '../../../services/planimetry';

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;
const clampPct = (v: number) => Math.max(0, Math.min(100, v));

/** Patches offered on a recipient site, in palette order. */
export const RECIPIENT_TRACE_KINDS: SurfaceKind[] = [
  'graft_take', 'suspicious', 'raw', 'slough', 'necrotic', 'granulation',
];

/** Patches offered on a donor site, in palette order. */
export const DONOR_TRACE_KINDS: SurfaceKind[] = ['raw', 'epithelialised', 'slough'];

/** Graft that is no longer there: the bed shows through. */
const LOST_KINDS: SurfaceKind[] = ['raw', 'slough', 'necrotic', 'granulation'];

// ── Donor dressing stage ────────────────────────────────────────────────────

export type DonorDressingStage = 'bulky' | 'debulked' | 'exposed';

export const DONOR_DRESSING_STAGES: { value: DonorDressingStage; label: string; hint: string }[] = [
  {
    value: 'bulky',
    label: 'Bulky dressing still on',
    hint: 'The site cannot be seen, so nothing is traced. The photo is kept for the record.',
  },
  {
    value: 'debulked',
    label: 'Debulked — inner layer still on',
    hint: 'Trace what can be seen through or around the inner layer. Figures are less certain.',
  },
  {
    value: 'exposed',
    label: 'Inner layer off — site exposed',
    hint: 'Trace the whole donor site, then each raw and epithelialised patch.',
  },
];

export const donorStageLabel = (s?: DonorDressingStage | null) =>
  DONOR_DRESSING_STAGES.find(x => x.value === s)?.label ?? null;

// ── Recipient ───────────────────────────────────────────────────────────────

export interface RecipientFigures {
  /** Today's traced grafted area. */
  totalAreaCm2: number | null;
  /** What the percentages are over: the baseline, or today's outline when there is none yet. */
  denominatorCm2: number | null;
  /** True when there was no baseline and today's outline was used. */
  denominatorIsToday: boolean;
  goodTakeAreaCm2: number | null;
  /** True when good take was not traced and is the outline less everything else. */
  goodTakeInferred: boolean;
  suspiciousAreaCm2: number | null;
  /** Raw, slough, necrotic and granulating patches added together. */
  lostAreaCm2: number | null;
  /** Everything not closed: the lost area (granulation is open too). */
  openAreaCm2: number | null;
  takePercent: number | null;
  suspiciousPercent: number | null;
  lostPercent: number | null;
  /** Share of the site that is closed (good take plus suspicious graft still in place). */
  healedPercent: number | null;
}

export function recipientFigures(p: PlanimetryResult, baselineAreaCm2: number | null | undefined): RecipientFigures {
  const total = p.totalAreaCm2;
  const hasBaseline = baselineAreaCm2 != null && Number.isFinite(baselineAreaCm2) && baselineAreaCm2 > 0;
  const denom = hasBaseline ? (baselineAreaCm2 as number) : (total && total > 0 ? total : null);
  const area = (k: SurfaceKind) => p.surfaces[k].areaCm2 ?? 0;

  if (total === null) {
    return {
      totalAreaCm2: null, denominatorCm2: denom, denominatorIsToday: !hasBaseline,
      goodTakeAreaCm2: null, goodTakeInferred: false, suspiciousAreaCm2: null,
      lostAreaCm2: null, openAreaCm2: null,
      takePercent: null, suspiciousPercent: null, lostPercent: null, healedPercent: null,
    };
  }

  const suspicious = round2(area('suspicious'));
  const lost = round2(LOST_KINDS.reduce((s, k) => s + area(k), 0));
  const inferred = p.surfaces.graft_take.patches === 0;
  const goodTake = inferred
    ? round2(Math.max(0, total - suspicious - lost))
    : round2(area('graft_take'));
  const pct = (v: number) => (denom ? round1(clampPct((v / denom) * 100)) : null);

  return {
    totalAreaCm2: total,
    denominatorCm2: denom,
    denominatorIsToday: !hasBaseline,
    goodTakeAreaCm2: goodTake,
    goodTakeInferred: inferred,
    suspiciousAreaCm2: suspicious,
    lostAreaCm2: lost,
    openAreaCm2: lost,
    takePercent: pct(goodTake),
    suspiciousPercent: pct(suspicious),
    lostPercent: pct(lost),
    healedPercent: denom ? round1(clampPct(((denom - lost) / denom) * 100)) : null,
  };
}

// ── Donor ───────────────────────────────────────────────────────────────────

export interface DonorFigures {
  totalAreaCm2: number | null;
  epithelializedAreaCm2: number | null;
  /** True when epithelium was not traced and is the outline less what is open. */
  epithelializedInferred: boolean;
  /** Raw and sloughy patches added together. */
  rawAreaCm2: number | null;
  epithelializedPercent: number | null;
  rawPercent: number | null;
}

export function donorFigures(p: PlanimetryResult): DonorFigures {
  const total = p.totalAreaCm2;
  if (total === null || !(total > 0)) {
    return {
      totalAreaCm2: total, epithelializedAreaCm2: null, epithelializedInferred: false,
      rawAreaCm2: null, epithelializedPercent: null, rawPercent: null,
    };
  }
  const open = round2(Math.min(total, p.openAreaCm2 ?? 0));
  const inferred = p.surfaces.epithelialised.patches === 0;
  const epi = inferred
    ? round2(Math.max(0, total - open))
    : round2(Math.min(total, p.surfaces.epithelialised.areaCm2 ?? 0));
  return {
    totalAreaCm2: total,
    epithelializedAreaCm2: epi,
    epithelializedInferred: inferred,
    rawAreaCm2: open,
    epithelializedPercent: round1(clampPct((epi / total) * 100)),
    rawPercent: round1(clampPct((open / total) * 100)),
  };
}

// ── Rate of healing ─────────────────────────────────────────────────────────

export interface HealingRate {
  fromPod: number;
  toPod: number;
  /** Percentage points closed per day over the span (negative: getting worse). */
  percentPerDay: number;
  /** Open area closed per day, cm² (negative: open area growing). Null without areas. */
  areaCm2PerDay: number | null;
  /** The same, over the last two measured points only. */
  recentPercentPerDay: number | null;
}

/**
 * Rate of healing from the measured series (oldest first): the change in the
 * closed percentage, and in the open area, per postoperative day — over the
 * whole series and over the last interval. Null with fewer than two dated,
 * measured points on different days.
 */
export function healingRate(
  series: { postOpDay: number; healedPercent: number | null; openAreaCm2: number | null }[],
): HealingRate | null {
  const pts = series
    .filter(s => s.healedPercent != null && Number.isFinite(s.postOpDay))
    .sort((a, b) => a.postOpDay - b.postOpDay);
  if (pts.length < 2) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const days = last.postOpDay - first.postOpDay;
  if (days <= 0) return null;
  const prev = pts[pts.length - 2];
  const recentDays = last.postOpDay - prev.postOpDay;
  return {
    fromPod: first.postOpDay,
    toPod: last.postOpDay,
    percentPerDay: round1(((last.healedPercent as number) - (first.healedPercent as number)) / days),
    areaCm2PerDay: first.openAreaCm2 != null && last.openAreaCm2 != null
      ? round2((first.openAreaCm2 - last.openAreaCm2) / days)
      : null,
    recentPercentPerDay: recentDays > 0
      ? round1(((last.healedPercent as number) - (prev.healedPercent as number)) / recentDays)
      : null,
  };
}
