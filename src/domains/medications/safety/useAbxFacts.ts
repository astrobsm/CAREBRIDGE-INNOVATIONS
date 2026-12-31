/**
 * What the antibiotic stewardship rules read (antibioticRules.ts), live from
 * the device: the patient's results (cultures, WBC, CRP), temperatures, age,
 * and the record text searched for a deep infection (conditions and the
 * active admission's diagnosis). null while loading.
 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import { ageInYears } from '../../../utils/safeDate';
import { abxFacts, type AbxFacts } from './antibioticRules';

export function useAbxFacts(patientId: string | undefined, now?: Date): AbxFacts | null {
  const data = useLiveQuery(async () => {
    if (!patientId) return null;
    const [patient, investigations, vitals, admissions] = await Promise.all([
      db.patients.get(patientId),
      db.investigations.where('patientId').equals(patientId).toArray(),
      db.vitalSigns.where('patientId').equals(patientId).toArray(),
      db.admissions.where('patientId').equals(patientId).toArray(),
    ]);
    return { patient, investigations, vitals, admissions };
  }, [patientId]);
  const nowMs = now?.getTime();
  return useMemo(() => {
    if (!data) return null;
    const age = data.patient?.dateOfBirth ? ageInYears(data.patient.dateOfBirth) : null;
    const active = data.admissions.filter(a => a.status === 'active');
    const recordText = [
      ...(data.patient?.chronicConditions ?? []),
      ...active.flatMap(a => [a.admissionDiagnosis, ...(a.provisionalDiagnosis ?? []), a.indicationForAdmission]),
    ].filter(Boolean).join('; ');
    return abxFacts({
      investigations: data.investigations,
      temperatures: data.vitals
        .filter(v => typeof v.temperature === 'number')
        .map(v => ({ at: new Date(v.recordedAt).getTime(), value: v.temperature as number })),
      recordText,
      ageYears: typeof age === 'number' && Number.isFinite(age) ? age : null,
      dateOfBirth: data.patient?.dateOfBirth ?? null,
      dobEstimated: !!data.patient?.dobEstimated,
      sex: data.patient?.gender ?? null,
    }, nowMs != null ? new Date(nowMs) : new Date());
  }, [data, nowMs]);
}
