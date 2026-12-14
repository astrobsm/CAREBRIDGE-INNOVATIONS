/**
 * Item-by-item scoring tools for every place that used to ask staff to type
 * a total (Braden, MUST, GCS, 4AT, DASI…). Pure.
 *
 * Each tool is the admission risk tools' shape (src/domains/admissions/risk/
 * tools.ts): a list of items, each with scored options; the total is the sum;
 * band() turns a COMPLETE total into a risk band with recommendations. The
 * bands and the recommendation text come from the app's existing engines —
 * nothing is re-decided here:
 *
 *   Braden   riskScores/scoring.ts (bradenBand, BRADEN_OPTION_LABELS) and
 *            riskScores/planLines.ts (pressurePlanLines)
 *   MUST     nutrition engine thresholds (nutritionConfig) and
 *            clinician-assistant interpretMust
 *   4AT      surgery/fitness/domainsSpecial.ts (the 4AT findings)
 *   DASI     surgery/fitness/domainsCore.ts (DASI ≤ 34 = poor capacity)
 *   GCS      component descriptors as in burns VitalsMonitor; the airway line
 *            as in the ATLS examination (clerking examinationOrtho.ts)
 *   MNA-SF, STRONGkids, Morse, Braden Q…   admissions/risk/tools.ts as is
 */

import { ITEM_TOOLS, type ToolBand, type ToolContext, type ToolItem } from '../../domains/admissions/risk/tools';
import { ACTIVE_NUTRITION_CONFIG } from '../../domains/nutrition/engine/config';
import { interpretMust } from '../../domains/clinician-assistant/services/riskCalculators';
import { BRADEN_BAND_LABEL, BRADEN_KEYS, BRADEN_LABEL, BRADEN_MAX, BRADEN_OPTION_LABELS, bradenBand, type BradenScores } from '../../domains/riskScores/scoring';
import { BRADEN_FROM_YEARS, pressurePlanLines } from '../../domains/riskScores/planLines';

export type ToolAnswers = Record<string, number>;

export interface ScoredContext extends ToolContext {
  /** Braden: false for home care (no "reassess daily" ward line). */
  inpatient?: boolean;
}

export interface ScoredTool {
  id: string;
  name: string;
  ages?: string;
  basis: string;
  thresholds: string;
  direction: 'higher_worse' | 'lower_worse';
  items: ToolItem[];
  /** The band for a COMPLETE total. The answers let a tool tailor its advice (Braden). */
  band: (score: number, ctx: ScoredContext, answers: ToolAnswers) => ToolBand;
}

export interface ScoredResult {
  score: number;
  complete: boolean;
  missing: string[];
  band?: ToolBand;
}

/** The total and band. An unanswered item keeps the band away (a blank is never counted as a 0). */
export function scoreTool(tool: ScoredTool, answers: ToolAnswers | null | undefined, ctx: ScoredContext = {}): ScoredResult {
  const a = answers ?? {};
  let score = 0;
  const missing: string[] = [];
  for (const item of tool.items) {
    const v = a[item.id];
    if (v == null || !item.options.some(o => o.value === v)) { missing.push(item.id); continue; }
    score += v;
  }
  score = Math.round(score * 100) / 100;
  const complete = missing.length === 0;
  return { score, complete, missing, ...(complete ? { band: tool.band(score, ctx, a) } : {}) };
}

export function scoredRange(tool: ScoredTool): [number, number] {
  let lo = 0; let hi = 0;
  for (const i of tool.items) {
    const vs = i.options.map(o => o.value);
    lo += Math.min(...vs); hi += Math.max(...vs);
  }
  return [Math.round(lo * 100) / 100, Math.round(hi * 100) / 100];
}

/** The total to keep after a pick: the sum once every item is picked; an old typed total only while no item is picked; otherwise none. */
export function totalAfterPick(answers: ToolAnswers, r: ScoredResult, previous: number | null | undefined): number | null {
  if (r.complete) return r.score;
  return Object.keys(answers).length === 0 ? previous ?? null : null;
}

/** Answers kept only for the tool's items and valid values (a stored blob may be old or partial). */
export function cleanAnswers(tool: ScoredTool, answers: unknown): ToolAnswers {
  const out: ToolAnswers = {};
  if (!answers || typeof answers !== 'object') return out;
  for (const item of tool.items) {
    const v = Number((answers as Record<string, unknown>)[item.id]);
    if (Number.isFinite(v) && item.options.some(o => o.value === v)) out[item.id] = v;
  }
  return out;
}

// ── Braden (adults and children from 8 years) ──────────────────────────────

export const BRADEN_TOOL: ScoredTool = {
  id: 'braden', name: 'Braden scale (pressure injury)', ages: `${BRADEN_FROM_YEARS} years and over`, direction: 'lower_worse',
  basis: 'Braden scale (Bergstrom & Braden, 1987): six subscales.',
  thresholds: 'Total 6–23: 19–23 no risk, 15–18 mild, 13–14 moderate, 10–12 high, 9 or less very high.',
  items: BRADEN_KEYS.map(k => ({
    id: k, label: BRADEN_LABEL[k],
    options: Array.from({ length: BRADEN_MAX[k] }, (_, i) => ({ value: i + 1, label: `${i + 1} ${BRADEN_OPTION_LABELS[k][i]}` })),
  })),
  band: (score, ctx, answers) => {
    const band = bradenBand(score);
    const lines = pressurePlanLines({ score, band, scores: answers as BradenScores, ageYears: ctx.ageYears, inpatient: ctx.inpatient });
    const severity = band === 'no_risk' || band === 'mild' ? 'low' : band === 'moderate' ? 'moderate' : 'high';
    const label = band === 'no_risk' ? 'No risk' : BRADEN_BAND_LABEL[band][0].toUpperCase() + BRADEN_BAND_LABEL[band].slice(1);
    return {
      label, severity,
      recommendations: lines.length ? lines.map(l => (l.urgency === 'urgent' ? `Urgent: ${l.text}` : l.text)) : ['Routine skin care; reassess if the condition or mobility changes'],
    };
  },
};

// ── MUST (adults) ──────────────────────────────────────────────────────────

const mustCfg = ACTIVE_NUTRITION_CONFIG.screening.must.value;

export const MUST_TOOL: ScoredTool = {
  id: 'must', name: 'MUST (malnutrition screen)', ages: 'Adults', direction: 'higher_worse',
  basis: 'Malnutrition Universal Screening Tool (BAPEN): BMI, unplanned weight loss and acute disease effect.',
  thresholds: 'Total: 0 low, 1 medium, 2 or more high risk.',
  items: [
    { id: 'bmi_score', label: 'Step 1 — BMI (kg/m²)', options: [
      { value: 0, label: `0 Over ${mustCfg.bmi.score0Above}` },
      { value: 1, label: `1 ${mustCfg.bmi.score2Below} to ${mustCfg.bmi.score0Above}` },
      { value: 2, label: `2 Under ${mustCfg.bmi.score2Below}` }] },
    { id: 'weight_loss_score', label: 'Step 2 — unplanned weight loss in the past 3–6 months', options: [
      { value: 0, label: `0 Under ${mustCfg.weightLossPercent.score1From}%` },
      { value: 1, label: `1 ${mustCfg.weightLossPercent.score1From}–${mustCfg.weightLossPercent.score2Above}%` },
      { value: 2, label: `2 Over ${mustCfg.weightLossPercent.score2Above}%` }] },
    { id: 'acute_disease_score', label: 'Step 3 — acutely ill and no (or likely no) food for more than 5 days', options: [
      { value: 0, label: '0 No' }, { value: 2, label: '2 Yes' }] },
  ],
  band: (score) => {
    const r = interpretMust(score);
    const severity = r.riskLevel === 'high' ? 'high' : r.riskLevel === 'moderate' ? 'moderate' : 'low';
    return { label: `${severity === 'high' ? 'High' : severity === 'moderate' ? 'Medium' : 'Low'} risk of malnutrition`, severity, recommendations: [r.interpretation] };
  },
};

// ── 4AT (delirium and cognitive impairment) ───────────────────────────────

export const FOUR_AT_TOOL: ScoredTool = {
  id: 'fourAT', name: '4AT (delirium screen)', direction: 'higher_worse',
  basis: '4AT rapid assessment test for delirium (www.the4AT.com): alertness, AMT4, attention, acute change.',
  thresholds: 'Total 0–12: 4 or more possible delirium; 1–3 possible cognitive impairment; 0 delirium or severe cognitive impairment unlikely.',
  items: [
    { id: 'alertness', label: '1. Alertness', options: [
      { value: 0, label: '0 Normal (fully alert, not agitated) or mild sleepiness under 10 seconds after waking' },
      { value: 4, label: '4 Clearly abnormal' }] },
    { id: 'amt4', label: '2. AMT4 — age, date of birth, place, current year', options: [
      { value: 0, label: '0 No mistakes' }, { value: 1, label: '1 One mistake' }, { value: 2, label: '2 Two or more mistakes, or untestable' }] },
    { id: 'attention', label: '3. Attention — months of the year backwards', options: [
      { value: 0, label: '0 Seven or more months correctly' }, { value: 1, label: '1 Starts but fewer than seven, or refuses' }, { value: 2, label: '2 Untestable (cannot start: unwell, drowsy, inattentive)' }] },
    { id: 'acuteChange', label: '4. Acute change or fluctuating course (past 2 weeks, still present in the last 24 hours)', options: [
      { value: 0, label: '0 No' }, { value: 4, label: '4 Yes' }] },
  ],
  band: (score) => {
    if (score >= 4) return { label: 'Possible delirium', severity: 'high', recommendations: ['Possible delirium now — find and treat the cause before elective surgery.'] };
    if (score >= 1) return { label: 'Possible cognitive impairment', severity: 'moderate', recommendations: ['Possible cognitive impairment — formal cognitive assessment; involve family.'] };
    return { label: 'Delirium or severe cognitive impairment unlikely', severity: 'low', recommendations: [] };
  },
};

// ── DASI (functional capacity) ─────────────────────────────────────────────

const dasiItem = (id: string, label: string, weight: number): ToolItem => ({ id, label, options: [{ value: 0, label: 'No' }, { value: weight, label: `Yes (+${weight})` }] });

export const DASI_TOOL: ScoredTool = {
  id: 'dasi', name: 'DASI (Duke Activity Status Index)', ages: 'Adults', direction: 'lower_worse',
  basis: 'Duke Activity Status Index (Hlatky et al., Am J Cardiol 1989): twelve activities the patient CAN do.',
  thresholds: 'Total 0–58.2: 34 or less = poor functional capacity (METS study, Wijeysundera 2018).',
  items: [
    dasiItem('selfCare', 'Take care of yourself (eat, dress, bathe, use the toilet)', 2.75),
    dasiItem('walkIndoors', 'Walk indoors, such as around the house', 1.75),
    dasiItem('walkBlocks', 'Walk a block or two on level ground', 2.75),
    dasiItem('stairsHill', 'Climb a flight of stairs or walk up a hill', 5.5),
    dasiItem('run', 'Run a short distance', 8),
    dasiItem('lightHousework', 'Light housework (dusting, washing dishes)', 2.7),
    dasiItem('moderateHousework', 'Moderate housework (sweeping, carrying groceries)', 3.5),
    dasiItem('heavyHousework', 'Heavy housework (scrubbing floors, moving heavy furniture)', 8),
    dasiItem('yardwork', 'Yard or farm work (raking, weeding, pushing a mower)', 4.5),
    dasiItem('sexual', 'Have sexual relations', 5.25),
    dasiItem('moderateRecreation', 'Moderate recreation (dancing, doubles tennis, throwing a ball)', 6),
    dasiItem('strenuousSport', 'Strenuous sport (swimming, singles tennis, football, cycling)', 7.5),
  ],
  band: (score) => (score <= 34
    ? { label: 'Poor functional capacity', severity: 'high', recommendations: ['DASI 34 or less: poor functional capacity — this raises the cardiac risk of surgery (ESC 2022).'] }
    : { label: 'Functional capacity ≥ 4 METs', severity: 'low', recommendations: [] }),
};

// ── Glasgow Coma Scale ─────────────────────────────────────────────────────

export const GCS_TOOL: ScoredTool = {
  id: 'gcs', name: 'Glasgow Coma Scale', direction: 'lower_worse',
  basis: 'Glasgow Coma Scale (Teasdale & Jennett, 1974): eye, verbal and motor responses.',
  thresholds: 'Total 3–15: 13–15 mild, 9–12 moderate, 8 or less severe impairment of consciousness.',
  items: [
    { id: 'eye', label: 'Eye opening (E)', options: [
      { value: 4, label: '4 Spontaneous' }, { value: 3, label: '3 To voice' }, { value: 2, label: '2 To pain' }, { value: 1, label: '1 None' }] },
    { id: 'verbal', label: 'Verbal response (V)', options: [
      { value: 5, label: '5 Oriented' }, { value: 4, label: '4 Confused' }, { value: 3, label: '3 Inappropriate words' }, { value: 2, label: '2 Incomprehensible sounds' }, { value: 1, label: '1 None' }] },
    { id: 'motor', label: 'Motor response (M)', options: [
      { value: 6, label: '6 Obeys commands' }, { value: 5, label: '5 Localises pain' }, { value: 4, label: '4 Withdraws from pain' }, { value: 3, label: '3 Abnormal flexion' }, { value: 2, label: '2 Extension' }, { value: 1, label: '1 None' }] },
  ],
  band: (score) => {
    if (score <= 8) return { label: 'Severe (GCS 8 or less)', severity: 'high', recommendations: ['Airway at risk (GCS ≤ 8): protect the airway and get urgent senior review.'] };
    if (score <= 12) return { label: 'Moderate (GCS 9–12)', severity: 'moderate', recommendations: ['GCS below 15 counts as altered mentation (qSOFA).'] };
    if (score < 15) return { label: 'Mild (GCS 13–14)', severity: 'low', recommendations: ['GCS below 15 counts as altered mentation (qSOFA).'] };
    return { label: 'Normal (GCS 15)', severity: 'low', recommendations: [] };
  },
};

// ── The admission item tools, as scored tools ─────────────────────────────

export const MNA_SF_TOOL: ScoredTool = ITEM_TOOLS.mnaSf;
export const STRONG_KIDS_TOOL: ScoredTool = ITEM_TOOLS.strongKids;
