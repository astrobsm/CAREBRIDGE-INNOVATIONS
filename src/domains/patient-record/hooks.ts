/**
 * Live versions of the patient-record readers (dexie-react-hooks): a result,
 * an allergy or a risk assessment saved anywhere in the app reaches every
 * open page that reads it. `undefined` while loading.
 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../database';
import { loadMedContext, type MedContext } from '../mdt/service';
import { buildPatientFacts, type PatientFacts } from './facts';
import { latestRisksFrom, type LatestRisks } from './risks';
import { loadFactsSources } from './service';

export { usePatientLabs } from './usePatientLabs';

export function usePatientFacts(patientId: string | undefined): PatientFacts | undefined {
  const src = useLiveQuery(() => (patientId ? loadFactsSources(patientId) : Promise.resolve(null)), [patientId]);
  return useMemo(() => (src === undefined ? undefined : buildPatientFacts(src ?? {})), [src]);
}

/** Current medicines from every source, and the facts the prescribing checks use (mdt loadMedContext). */
export function useMedContext(patientId: string | undefined): MedContext | null | undefined {
  return useLiveQuery(() => (patientId ? loadMedContext(patientId) : Promise.resolve(null)), [patientId]);
}

/** Latest Caprini, Braden and ASA (this surgery's assessment first, when a surgery is given). */
export function useLatestRisks(patientId: string | undefined, surgeryId?: string | null): LatestRisks | undefined {
  const src = useLiveQuery(async () => {
    if (!patientId) return null;
    const [calculatorResults, assessments] = await Promise.all([
      db.calculatorResults.where('patientId').equals(patientId).toArray(),
      db.preoperativeAssessments.where('patientId').equals(patientId).toArray(),
    ]);
    return { calculatorResults, assessments };
  }, [patientId]);
  return useMemo(() => (src === undefined ? undefined : latestRisksFrom({ ...(src ?? {}), surgeryId })), [src, surgeryId]);
}
