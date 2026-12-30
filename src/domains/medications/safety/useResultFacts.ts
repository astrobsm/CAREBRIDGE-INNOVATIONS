/**
 * The patient's latest results for results-aware prescribing (resultRules.ts):
 * investigations, the latest height (a child's eGFR) and booked operations,
 * read live from the device. null while loading.
 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import { ageInYears } from '../../../utils/safeDate';
import { resultFacts, type ResultFacts } from './resultRules';

export function useResultFacts(patientId: string | undefined, now?: Date): ResultFacts | null {
  const data = useLiveQuery(async () => {
    if (!patientId) return null;
    const [patient, investigations, vitals, surgeries] = await Promise.all([
      db.patients.get(patientId),
      db.investigations.where('patientId').equals(patientId).toArray(),
      db.vitalSigns.where('patientId').equals(patientId).toArray(),
      db.surgeries.where('patientId').equals(patientId).toArray(),
    ]);
    return { patient, investigations, vitals, surgeries };
  }, [patientId]);
  const nowMs = now?.getTime();
  return useMemo(() => {
    if (!data) return null;
    const heights = data.vitals
      .filter(v => typeof v.height === 'number' && v.height > 0)
      .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
    const age = data.patient?.dateOfBirth ? ageInYears(data.patient.dateOfBirth) : null;
    return resultFacts(data.investigations, {
      ageYears: typeof age === 'number' && Number.isFinite(age) ? age : null,
      sex: data.patient?.gender,
      heightCm: heights[0]?.height ?? null,
      surgeries: data.surgeries,
    }, nowMs != null ? new Date(nowMs) : new Date());
  }, [data, nowMs]);
}
