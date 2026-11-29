/**
 * Substance-use entries for the patient timeline (patients/patientTimeline.ts).
 * Pure.
 *
 *   one item per assessment                       (kind 'visit')
 *   one item when an episode starts, one when it ends   (kind 'progress')
 *   one item per episode per day for its observations and doses, with the
 *   count, the peak and last score, doses given and any red flags
 *                                                 (kind 'progress')
 *
 * The timeline's existing kinds are reused (the patient page keys its icons by
 * kind), so these sit in the Visits tab.
 */
import type { DetoxMonitoringRecord, SubstanceUseAssessment } from '../../../types';
import type { TimelineItem } from '../../patients/patientTimeline';
import { OUTCOME_LABEL, PROTOCOL_LABEL, SETTING_LABEL, type DetoxEpisode } from '../episodeTypes';
import { interpretScale } from './withdrawalScales';
import { isDose, isObservation, recordScore, toTime } from './monitoringRules';
import { COMPLICATION_FLAGS } from './analytics';
import { substanceUseHref } from './tasks';

type Item = Omit<TimelineItem, 'at'> & { at: Date | null };

const words = (s?: string) => (s || '').replace(/[_-]+/g, ' ').trim();
const join = (...parts: (string | undefined | null | false)[]) => parts.filter(Boolean).join(' · ') || undefined;
const dateOf = (v: unknown) => { const t = toTime(v); return Number.isFinite(t) ? new Date(t) : null; };
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function substanceTimelineItems(
  patientId: string,
  assessments: SubstanceUseAssessment[] = [],
  episodes: DetoxEpisode[] = [],
  records: DetoxMonitoringRecord[] = [],
): Item[] {
  const out: Item[] = [];
  for (const a of assessments) {
    if (a.patientId !== patientId) continue;
    const setting = a.clinicianOverride?.overriddenTo ?? a.careSettingDecision?.recommendation;
    out.push({
      id: a.id, kind: 'visit', at: dateOf(a.assessmentDate ?? a.createdAt),
      title: `Substance-use assessment: ${a.primarySubstance || 'substance'}${a.polySubstanceUse ? ' (poly-substance)' : ''}`,
      detail: join(
        a.addictionSeverityScore?.severityLevel && `${a.addictionSeverityScore.severityLevel} severity`,
        a.withdrawalRiskPrediction?.overallRisk && `withdrawal risk ${words(a.withdrawalRiskPrediction.overallRisk)}`,
        setting && words(setting), a.assessedByName && `by ${a.assessedByName}`,
      ),
      status: a.status, href: substanceUseHref(patientId, undefined, 'assessments'),
    });
  }

  const byId = new Map<string, DetoxEpisode>();
  for (const e of episodes) {
    if (e.patientId !== patientId) continue;
    byId.set(e.id, e);
    const scale = e.scale === 'none' ? 'vital signs' : e.scale;
    out.push({
      id: e.id, kind: 'progress', at: dateOf(e.startedAt),
      title: `Withdrawal monitoring started: ${e.substanceName || words(e.substanceCategory)} (${scale})`,
      detail: join(PROTOCOL_LABEL[e.protocol], SETTING_LABEL[e.setting], e.startedByName && `by ${e.startedByName}`),
      status: e.status === 'active' ? 'active' : undefined, href: substanceUseHref(patientId, e.id),
    });
    if (e.status === 'closed') {
      out.push({
        id: `${e.id}:closed`, kind: 'progress', at: dateOf(e.closedAt ?? e.updatedAt),
        title: `Withdrawal monitoring ended: ${e.outcome ? OUTCOME_LABEL[e.outcome] : 'closed'}`,
        detail: join(e.referredTo && `to ${e.referredTo}`, e.summary, e.closedByName && `by ${e.closedByName}`),
        status: e.outcome, href: substanceUseHref(patientId, e.id),
      });
    }
  }

  // Observations and doses: one entry per episode (or, for older records, per
  // assessment) per day.
  const groups = new Map<string, DetoxMonitoringRecord[]>();
  for (const r of records) {
    if (r.patientId !== patientId) continue;
    const at = dateOf(r.recordedAt);
    if (!at) continue;
    const key = `${r.episodeId ?? `a:${r.assessmentId}`}|${dayKey(at)}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  for (const [key, rs] of groups) {
    rs.sort((a, b) => toTime(a.recordedAt) - toTime(b.recordedAt));
    const [owner, day] = key.split('|');
    const ep = byId.get(owner);
    const obs = rs.filter(isObservation);
    const doses = rs.filter(isDose);
    const scores = obs.map(recordScore).filter(s => s.scale && typeof s.total === 'number') as Array<{ scale: NonNullable<ReturnType<typeof recordScore>['scale']>; total: number }>;
    const last = scores[scores.length - 1];
    const peak = scores.reduce<typeof last | undefined>((p, s) => (!p || s.total > p.total ? s : p), undefined);
    const flags = [...new Set(rs.flatMap(r => r.redFlags ?? []))].map(f => COMPLICATION_FLAGS[f] ?? words(f));
    const scaleName = last?.scale ?? (ep && ep.scale !== 'none' ? ep.scale : 'Withdrawal');
    const title = obs.length
      ? `${scaleName} observations: ${obs.length}${doses.length ? `, ${doses.length} dose(s) given` : ''}`
      : `Withdrawal medication: ${doses.length} dose(s) given`;
    out.push({
      id: `detox:${owner}:${day}`, kind: 'progress', at: dateOf(rs[rs.length - 1].recordedAt),
      title,
      detail: join(
        peak && scores.length > 1 && `peak ${peak.total}`,
        last && `last ${last.total} (${interpretScale(last.scale, last.total).band})`,
        doses.length ? doses.flatMap(d => d.medicationsGiven ?? []).map(m => `${m.medication} ${m.dose}`).slice(0, 3).join(', ') : null,
        flags.length > 0 && `red flags: ${flags.join(', ')}`,
      ),
      status: rs.some(r => r.requiresEscalation) ? 'escalated' : undefined,
      href: substanceUseHref(patientId, ep?.id),
    });
  }
  return out;
}
