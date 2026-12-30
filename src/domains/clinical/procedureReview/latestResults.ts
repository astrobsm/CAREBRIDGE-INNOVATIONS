/**
 * "Latest results and corrections" in every condition review and its care
 * plan summary (owner 30 Dec 2026): the latest reviewed result panels from the
 * results review (results/labReview.ts reviewLatestPanels and
 * results/labReviewMore.ts reviewMorePanels), cut down to what a reviewer must
 * see: the abnormal values, the values held as impossible, and the key
 * correction lines.
 *
 * Rules:
 *   - only panels from the last 7 days are used (HbA1c alone: 90 days); an
 *     older panel is listed as "last result N days ago", never used;
 *   - a held value is shown as held and is never used;
 *   - a child (under 18, or age not recorded) gets the BNF for Children line,
 *     never an adult dose: any line carrying a dose is left out for a child;
 *   - suggestions only: the review's own plan is still the clinician's.
 *
 * Wording DRAFT until the owner confirms it (LATEST_RESULTS_WORDING_CONFIRMED).
 * Pure.
 */
import { format } from 'date-fns';
import type { Investigation } from '../../../types';
import { allSeries, buildSeries } from '../../results/series';
import { BNFC, isChildAge, reviewLatestPanels, type PanelReview, type ReviewPatient } from '../../results/labReview';
import { reviewMorePanels } from '../../results/labReviewMore';

/** Not yet confirmed by the owner: the block shows a "Draft wording" badge on screen. */
export const LATEST_RESULTS_WORDING_CONFIRMED = false;

export const LATEST_RESULTS_TITLE = 'Latest results and corrections';
/** Panels older than this are listed, not used (owner 30 Dec 2026). */
export const LATEST_RESULTS_DAYS = 7;
/** A glucose panel holding only an HbA1c describes three months. */
export const LATEST_HBA1C_DAYS = 90;
/** Correction steps shown per action (the full plan is on the Results page). */
const MAX_STEPS = 3;

const DAY = 86_400_000;
const DOSE_RE = /\b\d+(?:\.\d+)?\s*(?:mg|mcg|micrograms?|g|mmol|mL|ml|units?|IU)\b(?!\s*\/\s*(?:L|dL|day|kg))/i;

export interface LatestPanel {
  panel: PanelReview['panel'];
  label: string;
  at: string;
  /** The results review marks this panel's rules as draft. */
  draft: boolean;
  /** Abnormal and held values, then the key correction lines. */
  lines: string[];
  /** Something here is critical. */
  critical: boolean;
}

export interface LatestResults {
  panels: LatestPanel[];
  /** Panels older than the window: "Full blood count: last result 12 days ago (3 Dec) — not used." */
  older: string[];
  isChild: boolean;
}

const dayText = (iso: string, now: Date) => {
  const d = new Date(iso);
  return format(d, d.getFullYear() === now.getFullYear() ? 'd MMM' : 'd MMM yyyy');
};

function panelLines(rv: PanelReview, child: boolean): string[] {
  const lines: string[] = [];
  const off = rv.rows.filter(r => r.status === 'low' || r.status === 'high');
  if (off.length) lines.push(off.map(r => `${r.label} ${r.shown} ${r.unit}`.trim() + ` (${r.status})`).join('; '));
  for (const r of rv.rows.filter(x => x.status === 'held')) {
    lines.push(`${r.label} ${r.shown} ${r.unit}`.trim() + `: HELD, not used — ${r.note ?? 'an impossible value: correct the result first.'}`);
  }
  if (!off.length && !rv.rows.some(x => x.status === 'held') && rv.rows.every(x => x.status === 'normal')) lines.push('All values within range.');
  let bnfc = false;
  for (const a of rv.actions.filter(x => x.severity !== 'info')) {
    const head = `${a.severity === 'critical' ? 'CRITICAL: ' : ''}${a.title}`;
    const steps = (a.steps ?? []).map(s => s.text);
    const body = (steps.length ? steps : a.lines.slice(0, 1)).filter(t => {
      if (child && DOSE_RE.test(t) && t !== BNFC) { bnfc = true; return false; }
      return true;
    }).slice(0, MAX_STEPS);
    lines.push(body.length ? `${head}: ${body.join(' ')}` : head);
  }
  if (child && (bnfc || rv.actions.some(a => a.steps?.length))) lines.push(BNFC);
  return [...new Set(lines)];
}

/**
 * The latest reviewed results of this patient, for a condition review. Every
 * panel the results review produces is considered; each is used only inside
 * its window.
 */
export function buildLatestResults(investigations: Investigation[], p: ReviewPatient, now: Date = new Date()): LatestResults {
  const series = allSeries(buildSeries(investigations ?? [], { sex: p.sex ?? 'unspecified' }));
  const reviews = [...reviewLatestPanels(series, p), ...reviewMorePanels(series, p)];
  const child = isChildAge(p);
  const panels: LatestPanel[] = [];
  const older: string[] = [];
  for (const rv of reviews) {
    const t = new Date(rv.at).getTime();
    const onlyHba1c = rv.panel === 'glucose' && rv.rows.every(r => r.key === 'hba1c');
    const days = onlyHba1c ? LATEST_HBA1C_DAYS : LATEST_RESULTS_DAYS;
    const age = Math.floor((now.getTime() - t) / DAY);
    if (!Number.isFinite(t) || t > now.getTime() + 3600_000) continue;
    if (age > days) {
      older.push(`${rv.label}: last result ${age} days ago (${dayText(rv.at, now)}) — not used; repeat it if it is needed.`);
      continue;
    }
    panels.push({
      panel: rv.panel, label: rv.label, at: rv.at, draft: !!rv.draft,
      lines: panelLines(rv, child), critical: rv.actions.some(a => a.severity === 'critical'),
    });
  }
  panels.sort((a, b) => Number(b.critical) - Number(a.critical) || b.at.localeCompare(a.at));
  return { panels, older, isChild: child };
}

/** The block as bullets for the care plan summary and the saved note. */
export function latestResultsBullets(r: LatestResults | null | undefined, now: Date = new Date()): string[] {
  if (!r || (!r.panels.length && !r.older.length)) return [];
  const out: string[] = [];
  for (const p of r.panels) out.push(`${p.label} (${dayText(p.at, now)}): ${p.lines.join(' ')}`);
  out.push(...r.older);
  return out;
}
