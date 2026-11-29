/**
 * Substance use in the review-share snapshot (review-share/summaryBuilder.ts):
 * each assessment and each monitoring episode as one summarised item, instead
 * of every raw row under "Other records". Pure; no database, no EMR imports.
 */
import type { DetoxMonitoringRecord, SubstanceUseAssessment } from '../../../types';
import type { SnapItem } from '../../review-share/snapshotTypes';
import { OUTCOME_LABEL, PROTOCOL_LABEL, SETTING_LABEL, type DetoxEpisode } from '../episodeTypes';
import { dsm5Count, dsm5Severity, DSM5_SEVERITY_LABEL } from './dsm5';
import { interpretScale } from './withdrawalScales';
import { isDose, isObservation, recordScore, toTime } from './monitoringRules';
import { COMPLICATION_FLAGS } from './analytics';

/** Tables this section summarises (left out of "Other records"). */
export const SUBSTANCE_SNAPSHOT_TABLES = ['substanceUseAssessments', 'detoxEpisodes', 'detoxMonitoringRecords'];

const words = (s?: unknown) => String(s ?? '').replace(/[_-]+/g, ' ').trim();
const iso = (v: unknown) => { const t = toTime(v); return Number.isFinite(t) ? new Date(t).toISOString() : undefined; };

export function substanceUseSnapshotItems(assessmentRows: unknown[], episodeRows: unknown[], recordRows: unknown[]): SnapItem[] {
  const assessments = assessmentRows as SubstanceUseAssessment[];
  const episodes = episodeRows as DetoxEpisode[];
  const records = recordRows as DetoxMonitoringRecord[];
  const items: Array<SnapItem & { _t: number }> = [];

  for (const a of assessments) {
    const subs = (a.substances ?? []).map(s => `${s.substanceName || words(s.substanceCategory)} (${words(s.substanceCategory)}, ${words(s.routeOfAdministration)}${s.durationOfUseMonths ? `, ${s.durationOfUseMonths} months` : ''})`);
    const setting = a.clinicianOverride?.overriddenTo ?? a.careSettingDecision?.recommendation;
    const lines = [
      subs.length ? `Substances: ${subs.join('; ')}` : '',
      a.addictionSeverityScore ? `Composite severity: ${a.addictionSeverityScore.totalCompositeScore}/88 (${a.addictionSeverityScore.severityLevel})` : '',
      Array.isArray(a.dsmCriteria) ? `DSM-5 criteria met: ${dsm5Count(a.dsmCriteria)} of 11, ${DSM5_SEVERITY_LABEL[dsm5Severity(a.dsmCriteria)]}` : '',
      a.withdrawalRiskPrediction?.overallRisk ? `Predicted withdrawal risk: ${words(a.withdrawalRiskPrediction.overallRisk)}` : '',
      setting ? `Care setting: ${words(setting)}${a.clinicianOverride ? ` (clinician override: ${a.clinicianOverride.reason})` : ''}` : '',
      ...(a.withdrawalRiskPrediction?.redFlagComplications ?? []).slice(0, 3).map(r => `Red flag to watch: ${r}`),
    ].filter(Boolean);
    items.push({
      _t: toTime(a.assessmentDate ?? a.createdAt),
      title: `Substance-use assessment: ${a.primarySubstance || 'substance'}`,
      date: iso(a.assessmentDate ?? a.createdAt), status: words(a.status),
      subtitle: a.assessedByName ? `Assessed by ${a.assessedByName}` : undefined, lines,
    });
  }

  for (const e of episodes) {
    const rs = records.filter(r => r.episodeId === e.id).sort((x, y) => toTime(x.recordedAt) - toTime(y.recordedAt));
    const obs = rs.filter(isObservation);
    const doses = rs.filter(isDose);
    const scores = obs.map(recordScore).filter((s): s is { scale: NonNullable<typeof s.scale>; total: number } => !!s.scale && typeof s.total === 'number');
    const peak = scores.reduce<(typeof scores)[number] | undefined>((p, s) => (!p || s.total > p.total ? s : p), undefined);
    const last = scores[scores.length - 1];
    const flags = [...new Set(rs.flatMap(r => r.redFlags ?? []))].map(f => COMPLICATION_FLAGS[f] ?? words(f));
    const meds = new Map<string, number>();
    for (const d of doses) for (const m of d.medicationsGiven ?? []) meds.set(`${m.medication} (${m.route})`, (meds.get(`${m.medication} (${m.route})`) ?? 0) + 1);
    const lines = [
      `${PROTOCOL_LABEL[e.protocol] ?? words(e.protocol)}; ${SETTING_LABEL[e.setting] ?? words(e.setting)}`,
      `${obs.length} observation(s)${peak ? `; peak ${peak.scale} ${peak.total} (${interpretScale(peak.scale, peak.total).band})` : ''}${last ? `; last ${last.total}` : ''}`,
      doses.length ? `Doses given: ${[...meds].map(([k, n]) => `${k} ×${n}`).join(', ')}` : 'No doses recorded',
      flags.length ? `Red flags during the episode: ${flags.join(', ')}` : '',
      e.status === 'closed' ? `Outcome: ${e.outcome ? OUTCOME_LABEL[e.outcome] : 'closed'}${e.referredTo ? ` (${e.referredTo})` : ''}` : 'Monitoring active',
      e.summary ? `Summary: ${e.summary}` : '',
    ].filter(Boolean);
    items.push({
      _t: toTime(e.startedAt),
      title: `Withdrawal monitoring: ${e.substanceName || words(e.substanceCategory)}${e.scale !== 'none' ? ` (${e.scale})` : ''}`,
      date: iso(e.startedAt), status: e.status === 'active' ? 'Active' : 'Closed',
      subtitle: e.closedAt ? `Ended ${iso(e.closedAt)?.slice(0, 10)}` : undefined, lines,
    });
  }

  return items.sort((a, b) => (b._t || 0) - (a._t || 0)).map(({ _t, ...i }) => i);
}

/** A draft closing summary for an episode (the clinician edits it). */
export function episodeSummaryText(e: DetoxEpisode, records: DetoxMonitoringRecord[], now: Date = new Date()): string {
  const rs = records.filter(r => r.episodeId === e.id).sort((x, y) => toTime(x.recordedAt) - toTime(y.recordedAt));
  const obs = rs.filter(isObservation);
  const doses = rs.filter(isDose);
  const scores = obs.map(recordScore).filter((s): s is { scale: NonNullable<typeof s.scale>; total: number } => !!s.scale && typeof s.total === 'number');
  const peak = scores.reduce<(typeof scores)[number] | undefined>((p, s) => (!p || s.total > p.total ? s : p), undefined);
  const last = scores[scores.length - 1];
  const hours = Math.round((now.getTime() - toTime(e.startedAt)) / 3_600_000);
  const flags = [...new Set(rs.flatMap(r => r.redFlags ?? []))].map(f => COMPLICATION_FLAGS[f] ?? words(f));
  return [
    `${e.substanceName || words(e.substanceCategory)} withdrawal monitored for about ${hours} h (${PROTOCOL_LABEL[e.protocol] ?? words(e.protocol)}, ${SETTING_LABEL[e.setting] ?? words(e.setting)}).`,
    `${obs.length} observation(s)${peak ? `; peak ${peak.scale} ${peak.total}, last ${last.total} (${interpretScale(last.scale, last.total).band})` : ''}.`,
    `${doses.length} dose(s) given.`,
    flags.length ? `Red flags: ${flags.join(', ')}.` : 'No red flags recorded.',
  ].join(' ');
}
