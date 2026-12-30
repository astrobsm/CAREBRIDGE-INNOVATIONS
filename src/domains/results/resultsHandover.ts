/**
 * The results handover block (owner, 30 Dec 2026): when a patient moves —
 * discharge, the ward round handover, a referral or consult letter — the
 * latest reviewed results go with them, short:
 *
 *   - results of the last 7 days (HbA1c 90) that are abnormal or held, each
 *     with its key correction (the action and its first step; a child gets
 *     the BNF for Children line, never an adult dose); panels that were all
 *     within range are named once, so nothing reads as "not done";
 *   - open trend warnings from the last 7 days (labTrends.ts);
 *   - repeat tests still waiting, due or overdue (repeatRequests.ts).
 *
 * Reuses the results review (labReview.ts / labReviewMore.ts), the trend
 * alerts and the pending repeats; no second engine. Missing results are
 * never read as normal: no recent result says so. Wording DRAFT until the
 * owner confirms it (RESULTS_HANDOVER_WORDING_CONFIRMED). Pure.
 */
import type { Investigation, InvestigationRequestBundle } from '../../types';
import { allSeries, buildSeries } from './series';
import { BNFC, isChildAge, reviewLatestPanels, riskFromText, type PanelReview, type ReviewPatient, type SurgeryForRisk } from './labReview';
import { reviewMorePanels } from './labReviewMore';
import { LAB_TREND_RULES, trendAlertsFromInvestigations } from './labTrends';
import { pendingRepeats, pendingText } from './repeatRequests';

/** Not yet confirmed by the owner: "Draft wording" on screen and a note in PDFs. */
export const RESULTS_HANDOVER_WORDING_CONFIRMED = false;
export const RESULTS_HANDOVER_TITLE = 'Results to hand over';
export const RESULTS_HANDOVER_DRAFT_NOTE = 'Draft wording, awaiting clinical sign-off.';
/** Results older than this are not handed over as current (HbA1c alone: 90 days). */
export const RESULTS_HANDOVER_DAYS = 7;
export const RESULTS_HANDOVER_HBA1C_DAYS = 90;

const DAY = 86_400_000;
const DOSE_RE = /\b\d+(?:\.\d+)?\s*(?:mg|mcg|micrograms?|g|mmol|mL|ml|units?|IU)\b(?!\s*\/\s*(?:L|dL|day|kg))/i;

export interface HandoverPatient {
  id?: string;
  dateOfBirth?: Date | string | null;
  gender?: string | null;
  chronicConditions?: string[];
}

export interface ResultsHandoverInput {
  investigations: Investigation[];
  patient: HandoverPatient;
  surgeries?: Array<SurgeryForRisk & { patientId?: string }>;
  bundles?: InvestigationRequestBundle[];
  now?: Date;
}

export interface ResultsHandover {
  /** Abnormal or held results with their key correction, one line per panel. */
  results: string[];
  /** Panels whose latest result was all within range ("Full blood count (28 Dec)"). */
  normal: string[];
  /** Panels whose latest result is older than the window. */
  older: string[];
  /** Open trend warnings. */
  warnings: string[];
  /** Repeat tests still waiting. */
  repeats: string[];
  /** No result at all within the window. */
  noRecentResults: boolean;
  isChild: boolean;
  draft: boolean;
}

const dayText = (t: number, now: Date) => {
  const d = new Date(t);
  return d.toLocaleDateString('en-GB', d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
};

function ageYearsOf(dob: HandoverPatient['dateOfBirth'], now: Date): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime()) || d.getTime() > now.getTime()) return null;
  let y = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) y -= 1;
  return y;
}

const sexOf = (g: HandoverPatient['gender']): 'male' | 'female' | null => {
  const s = String(g ?? '').toLowerCase();
  return s === 'male' || s === 'female' ? s : null;
};

/** One panel, short: the off values, held values, then each action with its first step. */
function panelLine(rv: PanelReview, child: boolean, now: Date): string {
  const parts: string[] = [];
  const off = rv.rows.filter(r => r.status === 'low' || r.status === 'high');
  if (off.length) parts.push(off.map(r => `${r.label} ${r.shown} ${r.unit}`.trim() + ` (${r.status})`).join(', '));
  for (const r of rv.rows.filter(x => x.status === 'held')) parts.push(`${r.label} ${r.shown} ${r.unit}`.trim() + ' HELD, not used: check the value');
  let bnfc = false;
  const actions = [...rv.actions.filter(a => a.severity !== 'info')].sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical'));
  for (const a of actions) {
    const steps = (a.steps ?? []).map(s => s.text).filter(t => {
      if (child && DOSE_RE.test(t) && t !== BNFC) { bnfc = true; return false; }
      return true;
    });
    if (child && a.steps?.length) bnfc = true;
    parts.push(`${a.severity === 'critical' ? 'CRITICAL: ' : ''}${a.title}${steps[0] ? ` — ${steps[0]}` : ''}`);
  }
  if (bnfc) parts.push(BNFC);
  return `${rv.label} (${dayText(new Date(rv.at).getTime(), now)}): ${parts.join('. ').replace(/\.\./g, '.')}`;
}

export function buildResultsHandover(input: ResultsHandoverInput): ResultsHandover {
  const now = input.now ?? new Date();
  const sex = sexOf(input.patient.gender);
  const recordText = (input.patient.chronicConditions ?? []).join('; ');
  const p: ReviewPatient = {
    ageYears: ageYearsOf(input.patient.dateOfBirth, now), sex, weightKg: null, heightCm: null,
    naHighRisk: recordText ? riskFromText(recordText).naHighRisk : null, transfusionRisk: null, activeBleeding: null,
  };
  const child = isChildAge(p);
  const invs = (input.investigations ?? []).filter(i => {
    const t = new Date(String(i.completedAt ?? i.updatedAt ?? i.createdAt ?? '')).getTime();
    return !Number.isFinite(t) || t <= now.getTime() + 3600_000; // nothing "from the future" of the handover time
  });
  const series = allSeries(buildSeries(invs, { sex: sex ?? 'unspecified' }));
  const reviews = [...reviewLatestPanels(series, p), ...reviewMorePanels(series, p)];
  const results: string[] = [];
  const normal: string[] = [];
  const older: string[] = [];
  const critical: string[] = [];
  for (const rv of reviews) {
    const t = new Date(rv.at).getTime();
    if (!Number.isFinite(t) || t > now.getTime() + 3600_000) continue;
    const onlyHba1c = rv.panel === 'glucose' && rv.rows.every(r => r.key === 'hba1c');
    const days = onlyHba1c ? RESULTS_HANDOVER_HBA1C_DAYS : RESULTS_HANDOVER_DAYS;
    if (now.getTime() - t > days * DAY) { older.push(`${rv.label} (${dayText(t, now)})`); continue; }
    const allNormal = rv.rows.length > 0 && rv.rows.every(r => r.status === 'normal') && !rv.actions.some(a => a.severity !== 'info');
    if (allNormal) { normal.push(`${rv.label} (${dayText(t, now)})`); continue; }
    const line = panelLine(rv, child, now);
    (rv.actions.some(a => a.severity === 'critical') ? critical : results).push(line);
  }
  const warnings = trendAlertsFromInvestigations(invs, {
    sex: sex ?? undefined, recordText, surgeries: input.surgeries, now, maxAgeHours: LAB_TREND_RULES.bannerHours,
  }).map(a => `${a.severity === 'critical' ? 'CRITICAL: ' : ''}${a.title} (${dayText(a.at, now)})`);
  const pid = input.patient.id;
  const repeats = pendingRepeats((input.bundles ?? []).filter(b => !pid || b.patientId === pid), invs, now)
    .map(r => `${pendingText(r, now)}${r.overdue ? ' (OVERDUE)' : ''}`);
  return {
    results: [...critical, ...results], normal, older, warnings, repeats,
    noRecentResults: !critical.length && !results.length && !normal.length,
    isChild: child, draft: !RESULTS_HANDOVER_WORDING_CONFIRMED,
  };
}

/**
 * The block as plain lines (discharge PDF, referral and consult letters, the
 * ward round copy). With `draftNote`, the draft notice ends the block while
 * the wording is unconfirmed.
 */
export function resultsHandoverLines(h: ResultsHandover, opts: { draftNote?: boolean } = {}): string[] {
  const out: string[] = [];
  if (h.noRecentResults) out.push(`No results in the last ${RESULTS_HANDOVER_DAYS} days.`);
  out.push(...h.results);
  if (h.normal.length) out.push(`Within range: ${h.normal.join(', ')}.`);
  if (h.older.length) out.push(`Older than ${RESULTS_HANDOVER_DAYS} days, not used: ${h.older.join(', ')}.`);
  for (const w of h.warnings) out.push(`Warning: ${w}`);
  for (const r of h.repeats) out.push(`Repeat test: ${r}`);
  if (opts.draftNote && h.draft) out.push(RESULTS_HANDOVER_DRAFT_NOTE);
  return out;
}

/** The block as text for copying (ward round handover): a heading per patient. */
export function resultsHandoverText(entries: Array<{ heading: string; handover: ResultsHandover }>): string {
  const blocks = entries.map(e => [e.heading, ...resultsHandoverLines(e.handover).map(l => `  - ${l}`)].join('\n'));
  const draft = entries.some(e => e.handover.draft) ? `\n\n(${RESULTS_HANDOVER_DRAFT_NOTE})` : '';
  return `${RESULTS_HANDOVER_TITLE.toUpperCase()}\n\n${blocks.join('\n\n')}${draft}`;
}

/**
 * The time a past document's block is built for: the end of that day (a
 * discharge on 28 Dec shows the results as they stood on 28 Dec), never
 * later than now. An unreadable date gives now.
 */
export function handoverAtFor(date: Date | string | null | undefined, now: Date = new Date()): Date {
  const d = date ? new Date(date) : null;
  if (!d || Number.isNaN(d.getTime())) return now;
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  return end.getTime() < now.getTime() ? end : now;
}
