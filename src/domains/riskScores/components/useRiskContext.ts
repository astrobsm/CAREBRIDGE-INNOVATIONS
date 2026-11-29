/** What the risk block and the panels read about one patient, live from Dexie. */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import { confirmedReactions } from '../adverseEvents';
import { latestOf } from '../riskAssessments';
import type { PlannedOperation } from '../scoring';

export function useRiskContext(patientId: string | undefined) {
  const records = useLiveQuery(() => (patientId ? db.calculatorResults.where('patientId').equals(patientId).toArray() : []), [patientId]);
  const events = useLiveQuery(() => (patientId ? db.adverseEvents.where('patientId').equals(patientId).toArray() : []), [patientId]);
  const surgeries = useLiveQuery(() => (patientId ? db.surgeries.where('patientId').equals(patientId).toArray() : []), [patientId]);
  const admissions = useLiveQuery(() => (patientId ? db.admissions.where('patientId').equals(patientId).toArray() : []), [patientId]);
  return useMemo(() => {
    const r = (records ?? []).filter(x => x.calculatorType === 'caprini' || x.calculatorType === 'braden');
    const now = Date.now();
    const next = (surgeries ?? [])
      .filter(s => !['cancelled', 'completed', 'postponed'].includes(s.status) && new Date(s.scheduledDate).getTime() >= now - 86_400_000)
      .sort((a, b) => new Date(a.scheduledDate).getTime() - new Date(b.scheduledDate).getTime())[0];
    const planned: PlannedOperation | null = next ? { category: next.category, name: next.procedureName } : null;
    return {
      loaded: records !== undefined && events !== undefined,
      records: r,
      events: events ?? [],
      reactions: confirmedReactions(events ?? []),
      lastCaprini: latestOf(r, 'caprini'),
      lastBraden: latestOf(r, 'braden'),
      planned,
      surgeries: surgeries ?? [],
      activeAdmission: (admissions ?? []).find(a => a.status === 'active') ?? null,
    };
  }, [records, events, surgeries, admissions]);
}
