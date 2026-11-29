/**
 * Live Dexie hooks and loaders for other screens (ward round, Today, patient
 * hub, surgery). The logic is in the pure services; these only read.
 *
 *   useSubstanceMonitoringDue(patientIds?)  MonitoringDueItem[] for active episodes
 *   useSubstanceUseTasks(patientIds)        SubstanceUseTask[] for those patients
 *   useSubstanceUseSummary(patientId)       the patient's assessments, episodes and due state
 *   loadSubstanceUseForPatients(ids)        the raw rows, for loaders that batch
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../database';
import type { DetoxMonitoringRecord, SubstanceUseAssessment } from '../../types';
import type { DetoxEpisode } from './episodeTypes';
import { monitoringDue, substanceUseTasksFor, type MonitoringDueItem, type SubstanceUseTask } from './services/tasks';

export interface SubstanceUseRows {
  assessments: SubstanceUseAssessment[];
  episodes: DetoxEpisode[];
  records: DetoxMonitoringRecord[];
}

/** Every substance-use row for these patients (or, with no ids, for active episodes). */
export async function loadSubstanceUseForPatients(patientIds?: string[]): Promise<SubstanceUseRows> {
  if (patientIds && !patientIds.length) return { assessments: [], episodes: [], records: [] };
  const ids = patientIds ? [...new Set(patientIds)] : null;
  const episodes = ids
    ? await db.detoxEpisodes.where('patientId').anyOf(ids).toArray()
    : await db.detoxEpisodes.where('status').equals('active').toArray();
  const pids = ids ?? [...new Set(episodes.map(e => e.patientId))];
  const [assessments, records] = await Promise.all([
    pids.length ? db.substanceUseAssessments.where('patientId').anyOf(pids).toArray() : Promise.resolve([]),
    episodes.length ? db.detoxMonitoringRecords.where('episodeId').anyOf(episodes.map(e => e.id)).toArray() : Promise.resolve([]),
  ]);
  return { assessments, episodes, records };
}

/** Observations due / overdue for active episodes (all, or these patients). */
export function useSubstanceMonitoringDue(patientIds?: string[], now?: Date): MonitoringDueItem[] | undefined {
  const key = patientIds ? [...patientIds].sort().join(',') : '*';
  return useLiveQuery(async () => {
    const rows = await loadSubstanceUseForPatients(patientIds);
    return monitoringDue(rows.episodes, rows.records, now ?? new Date());
  }, [key, now?.getTime()]);
}

export function useSubstanceUseTasks(patientIds: string[], now?: Date): SubstanceUseTask[] | undefined {
  const key = [...patientIds].sort().join(',');
  return useLiveQuery(async () => {
    const rows = await loadSubstanceUseForPatients(patientIds);
    return substanceUseTasksFor(patientIds, rows.episodes, rows.records, now ?? new Date());
  }, [key, now?.getTime()]);
}

export interface PatientSubstanceUseSummary extends SubstanceUseRows {
  activeEpisode?: DetoxEpisode;
  due?: MonitoringDueItem;
}

export function useSubstanceUseSummary(patientId: string | undefined): PatientSubstanceUseSummary | undefined {
  return useLiveQuery(async () => {
    if (!patientId) return undefined;
    const rows = await loadSubstanceUseForPatients([patientId]);
    const activeEpisode = rows.episodes.find(e => e.status === 'active');
    const due = activeEpisode ? monitoringDue([activeEpisode], rows.records)[0] : undefined;
    return { ...rows, activeEpisode, due };
  }, [patientId]);
}
