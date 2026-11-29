/**
 * Practice-level substance-use analytics, computed on the device (offline)
 * from the assessments, monitoring episodes and their records.
 *
 * Aggregates only: the result carries counts, never a patient id, name or
 * hospital number, so it can be shown and exported as CSV safely.
 */
import type { DetoxMonitoringRecord, SubstanceCategory, SubstanceUseAssessment } from '../../../types';
import type { DetoxEpisode, EpisodeOutcome } from '../episodeTypes';
import { dsm5Severity, type Dsm5Severity } from './dsm5';
import { interpretScale, type ScaleType } from './withdrawalScales';
import { isDose, isObservation, recordScore, toTime } from './monitoringRules';

export const SUBSTANCE_LABEL: Record<SubstanceCategory, string> = {
  opioids: 'Opioids', cannabinoids: 'Cannabis', sedatives: 'Sedatives / benzodiazepines', stimulants: 'Stimulants',
  alcohol: 'Alcohol', hallucinogens: 'Hallucinogens', inhalants: 'Inhalants', tobacco: 'Tobacco / nicotine', other: 'Other',
};

/** Red-flag ids that count as complications of withdrawal. */
export const COMPLICATION_FLAGS: Record<string, string> = {
  seizure: 'Seizure', delirium_tremens: 'Delirium tremens', wernicke: 'Wernicke encephalopathy', hallucinations: 'Hallucinations',
  over_sedation: 'Over-sedation', resp_depression: 'Respiratory depression', hypoxia: 'Hypoxia', hypoglycaemia: 'Hypoglycaemia',
  suicidal: 'Suicidal ideation', severe_hypertension: 'Severe hypertension',
};

export interface DateRange { from?: Date | null; to?: Date | null }

export type Counts = Record<string, number>;

export interface SubstanceAnalytics {
  assessments: number;
  patientsAssessed: number;
  bySubstance: Counts;
  polySubstance: number;
  dsmSeverity: Record<Dsm5Severity | 'not_recorded', number>;
  compositeSeverity: Counts;
  withdrawalRisk: Counts;
  careSetting: Counts;
  specialistReferralFlagged: number;
  episodes: { started: number; active: number; closed: number; averageLengthHours: number | null; observations: number; dosesGiven: number };
  /** Peak withdrawal score band per episode, by scale ("CIWA-Ar: Moderate withdrawal (10–15)"). */
  peakScoreBands: Counts;
  escalatedEpisodes: number;
  complications: Counts;
  outcomes: Record<EpisodeOutcome, number>;
  referredOrTransferred: number;
}

const inRange = (t: number, r: DateRange) =>
  Number.isFinite(t) && (!r.from || t >= r.from.getTime()) && (!r.to || t <= r.to.getTime());

const bump = (c: Counts, k: string) => { c[k] = (c[k] ?? 0) + 1; };

export function primaryCategory(a: Pick<SubstanceUseAssessment, 'substances'>): SubstanceCategory | undefined {
  const s = a.substances ?? [];
  return (s.find(x => x.isPrimaryConcern) ?? s[0])?.substanceCategory;
}

export function substanceAnalytics(
  input: { assessments: SubstanceUseAssessment[]; episodes: DetoxEpisode[]; records: DetoxMonitoringRecord[] },
  range: DateRange = {},
): SubstanceAnalytics {
  const assessments = input.assessments.filter(a => inRange(toTime(a.assessmentDate ?? a.createdAt), range));
  const bySubstance: Counts = {};
  const compositeSeverity: Counts = {};
  const withdrawalRisk: Counts = {};
  const careSetting: Counts = {};
  const dsm: SubstanceAnalytics['dsmSeverity'] = { none: 0, mild: 0, moderate: 0, severe: 0, not_recorded: 0 };
  let poly = 0;
  let referral = 0;
  for (const a of assessments) {
    const cat = primaryCategory(a);
    bump(bySubstance, cat ? SUBSTANCE_LABEL[cat] ?? cat : 'Not recorded');
    if (a.polySubstanceUse || (a.substances?.length ?? 0) > 1) poly++;
    if (a.addictionSeverityScore?.severityLevel) bump(compositeSeverity, a.addictionSeverityScore.severityLevel);
    if (a.withdrawalRiskPrediction?.overallRisk) bump(withdrawalRisk, a.withdrawalRiskPrediction.overallRisk);
    const setting = a.clinicianOverride?.overriddenTo ?? a.careSettingDecision?.recommendation;
    if (setting) bump(careSetting, setting);
    if (a.exclusionCriteriaFlags?.requiresSpecialistReferral) referral++;
    if (Array.isArray(a.dsmCriteria)) dsm[dsm5Severity(a.dsmCriteria)]++;
    else dsm.not_recorded++;
  }

  const episodes = input.episodes.filter(e => inRange(toTime(e.startedAt), range));
  const ids = new Set(episodes.map(e => e.id));
  const recs = input.records.filter(r => r.episodeId && ids.has(r.episodeId));
  const byEpisode = new Map<string, DetoxMonitoringRecord[]>();
  for (const r of recs) byEpisode.set(r.episodeId!, [...(byEpisode.get(r.episodeId!) ?? []), r]);

  const outcomes: SubstanceAnalytics['outcomes'] = { completed: 0, transferred: 0, self_discharged: 0, referred: 0 };
  const peakScoreBands: Counts = {};
  const complications: Counts = {};
  let lengthSum = 0; let lengthN = 0; let escalated = 0; let active = 0; let closed = 0;
  for (const e of episodes) {
    if (e.status === 'active') active++;
    else {
      closed++;
      if (e.outcome && e.outcome in outcomes) outcomes[e.outcome]++;
      const len = toTime(e.closedAt) - toTime(e.startedAt);
      if (Number.isFinite(len) && len >= 0) { lengthSum += len; lengthN++; }
    }
    const rs = byEpisode.get(e.id) ?? [];
    if (rs.some(r => r.requiresEscalation)) escalated++;
    const flags = new Set(rs.flatMap(r => r.redFlags ?? []));
    for (const f of flags) if (COMPLICATION_FLAGS[f]) bump(complications, COMPLICATION_FLAGS[f]);
    let peak: { scale: ScaleType; total: number } | null = null;
    for (const r of rs.filter(isObservation)) {
      const s = recordScore(r);
      if (s.scale && typeof s.total === 'number' && (!peak || s.total > peak.total)) peak = { scale: s.scale, total: s.total };
    }
    if (peak) bump(peakScoreBands, `${peak.scale}: ${interpretScale(peak.scale, peak.total).band}`);
  }

  return {
    assessments: assessments.length,
    patientsAssessed: new Set(assessments.map(a => a.patientId)).size,
    bySubstance, polySubstance: poly, dsmSeverity: dsm, compositeSeverity, withdrawalRisk, careSetting,
    specialistReferralFlagged: referral,
    episodes: {
      started: episodes.length, active, closed,
      averageLengthHours: lengthN ? Math.round((lengthSum / lengthN / 3_600_000) * 10) / 10 : null,
      observations: recs.filter(isObservation).length,
      dosesGiven: recs.filter(isDose).length,
    },
    peakScoreBands, escalatedEpisodes: escalated, complications, outcomes,
    referredOrTransferred: outcomes.referred + outcomes.transferred,
  };
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The analytics as CSV (section, measure, value). No patient identifiers. */
export function analyticsCsv(a: SubstanceAnalytics, range: DateRange = {}): string {
  const rows: Array<[string, string, string | number]> = [];
  const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : 'all');
  rows.push(['Period', 'From', day(range.from)], ['Period', 'To', day(range.to)]);
  rows.push(['Assessments', 'Assessments', a.assessments], ['Assessments', 'Patients assessed', a.patientsAssessed], ['Assessments', 'Poly-substance use', a.polySubstance], ['Assessments', 'Specialist referral flagged', a.specialistReferralFlagged]);
  for (const [k, v] of Object.entries(a.bySubstance)) rows.push(['Primary substance', k, v]);
  for (const [k, v] of Object.entries(a.dsmSeverity)) rows.push(['DSM-5 severity', k, v]);
  for (const [k, v] of Object.entries(a.compositeSeverity)) rows.push(['Composite severity', k, v]);
  for (const [k, v] of Object.entries(a.withdrawalRisk)) rows.push(['Predicted withdrawal risk', k, v]);
  for (const [k, v] of Object.entries(a.careSetting)) rows.push(['Care setting', k, v]);
  rows.push(['Episodes', 'Started', a.episodes.started], ['Episodes', 'Active', a.episodes.active], ['Episodes', 'Closed', a.episodes.closed],
    ['Episodes', 'Average length (h)', a.episodes.averageLengthHours ?? ''], ['Episodes', 'Observations', a.episodes.observations],
    ['Episodes', 'Doses given', a.episodes.dosesGiven], ['Episodes', 'Escalated', a.escalatedEpisodes]);
  for (const [k, v] of Object.entries(a.peakScoreBands)) rows.push(['Peak withdrawal score', k, v]);
  for (const [k, v] of Object.entries(a.complications)) rows.push(['Complications', k, v]);
  for (const [k, v] of Object.entries(a.outcomes)) rows.push(['Outcome', k, v]);
  return ['Section,Measure,Value', ...rows.map(r => r.map(csvCell).join(','))].join('\n');
}
