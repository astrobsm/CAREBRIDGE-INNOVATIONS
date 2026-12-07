/**
 * The procedure review's prefill, live: reads the patient's record from the
 * device database (the patient-record loaders and mdt loadMedContext) and
 * builds what each core field would be filled with (recordPrefill.ts).
 * `undefined` while loading.
 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import { loadFactsSources, loadLabSources } from '../../patient-record/service';
import { loadMedContext } from '../../mdt/service';
import { buildReviewPrefill, type RecordPrefill } from './recordPrefill';

export function useRecordPrefill(patientId: string | undefined): RecordPrefill | undefined {
  const rows = useLiveQuery(async () => {
    if (!patientId) return null;
    const [facts, labs, calculatorResults, assessments, measurements, med] = await Promise.all([
      loadFactsSources(patientId),
      loadLabSources(patientId),
      db.calculatorResults.where('patientId').equals(patientId).toArray(),
      db.preoperativeAssessments.where('patientId').equals(patientId).toArray(),
      db.nutritionMeasurements.where('patientId').equals(patientId).toArray(),
      // The current medicines are a help, not a requirement: a failure leaves them out.
      loadMedContext(patientId).catch(() => null),
    ]);
    return {
      ...facts, ...labs, calculatorResults, assessments, measurements,
      medicines: (med?.current ?? []).map(m => [m.drug, m.dose].filter(Boolean).join(' ')),
    };
  }, [patientId]);
  return useMemo(() => {
    if (!rows || !rows.patient) return undefined;
    return buildReviewPrefill({ ...rows, patient: rows.patient }, new Date());
  }, [rows]);
}
