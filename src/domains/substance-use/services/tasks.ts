/**
 * Withdrawal-monitoring tasks for other screens (ward round, Today). Pure:
 * pass in the episodes and records (see ../hooks.ts for the Dexie loaders).
 *
 *   monitoringDue(episodes, records, now)            every active episode, most urgent first
 *   substanceUseTasksFor(patientIds, episodes, records, now)
 *                                                    the same, for the given patients only,
 *                                                    as task lines with a link
 */
import type { DetoxMonitoringRecord } from '../../../types';
import type { DetoxEpisode } from '../episodeTypes';
import { interpretScale } from './withdrawalScales';
import {
  detectRedFlags, episodeRecords, findingsOf, isObservation, nextObservationDue, recordScore,
  type DueStatus, type NextDue, type RedFlag,
} from './monitoringRules';

export interface MonitoringDueItem {
  episodeId: string;
  patientId: string;
  assessmentId: string;
  scale: DetoxEpisode['scale'];
  substanceCategory: DetoxEpisode['substanceCategory'];
  status: DueStatus;
  dueAt: Date;
  minutesLate: number;
  basis: string;
  lastScore?: number;
  lastBand?: string;
  lastObservationAt?: Date;
  /** Red flags on the latest observation. */
  redFlags: RedFlag[];
}

const STATUS_RANK: Record<DueStatus, number> = { overdue: 0, due_soon: 1, not_due: 2 };

/** The substance-use page for a patient: their monitoring (default) or their assessments. */
export const substanceUseHref = (patientId: string, episodeId?: string, tab: 'monitoring' | 'assessments' = 'monitoring') =>
  `/substance-use?patientId=${encodeURIComponent(patientId)}${tab === 'monitoring' ? '&tab=monitoring' : ''}${episodeId ? `&episode=${encodeURIComponent(episodeId)}` : ''}`;

export function monitoringDue(episodes: DetoxEpisode[], records: DetoxMonitoringRecord[], now: Date = new Date()): MonitoringDueItem[] {
  const out: MonitoringDueItem[] = [];
  for (const e of episodes) {
    const due: NextDue | null = nextObservationDue(e, records, now);
    if (!due) continue;
    const obs = episodeRecords(e.id, records).filter(isObservation);
    const last = obs[obs.length - 1];
    const s = last ? recordScore(last) : {};
    out.push({
      episodeId: e.id, patientId: e.patientId, assessmentId: e.assessmentId, scale: e.scale, substanceCategory: e.substanceCategory,
      status: due.status, dueAt: due.dueAt, minutesLate: due.minutesLate, basis: due.basis,
      lastScore: s.total, lastBand: s.scale && typeof s.total === 'number' ? interpretScale(s.scale, s.total).band : undefined,
      lastObservationAt: due.lastObservationAt,
      redFlags: last ? detectRedFlags(findingsOf(last), e.substanceCategory) : [],
    });
  }
  return out.sort((a, b) =>
    (b.redFlags.some(f => f.severity === 'critical') ? 1 : 0) - (a.redFlags.some(f => f.severity === 'critical') ? 1 : 0)
    || STATUS_RANK[a.status] - STATUS_RANK[b.status]
    || a.dueAt.getTime() - b.dueAt.getTime());
}

export interface SubstanceUseTask {
  id: string;
  patientId: string;
  priority: 'urgent' | 'due' | 'routine';
  title: string;
  detail: string;
  href: string;
  dueAt: Date;
}

export function substanceUseTasksFor(patientIds: string[], episodes: DetoxEpisode[], records: DetoxMonitoringRecord[], now: Date = new Date()): SubstanceUseTask[] {
  const want = new Set(patientIds);
  const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return monitoringDue(episodes.filter(e => want.has(e.patientId)), records, now).map(d => {
    const critical = d.redFlags.find(f => f.severity === 'critical');
    const scale = d.scale === 'none' ? 'Withdrawal' : d.scale;
    const title = critical ? `${scale} red flag: ${critical.label}`
      : d.status === 'overdue' ? `${scale} observation overdue by ${d.minutesLate} min`
        : d.status === 'due_soon' ? `${scale} observation due at ${hhmm(d.dueAt)}`
          : `${scale} observation next at ${hhmm(d.dueAt)}`;
    return {
      id: `substance:${d.episodeId}`, patientId: d.patientId,
      priority: critical || d.redFlags.length || d.status === 'overdue' ? 'urgent' : d.status === 'due_soon' ? 'due' : 'routine',
      title,
      detail: [d.basis, d.lastScore != null && d.lastBand ? `last ${d.lastScore} (${d.lastBand})` : null, critical?.action].filter(Boolean).join(' · '),
      href: substanceUseHref(d.patientId, d.episodeId),
      dueAt: d.dueAt,
    };
  });
}
