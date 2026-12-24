/**
 * Loads a patient's briefing from this device's records and rebuilds it
 * whenever any of them change (useLiveQuery), so the deck is always current.
 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { buildBriefing } from './buildBriefing';
import { loadBriefingData, type BriefingTarget } from './load';
import type { Briefing } from './types';
import { useVideoVisitsForBriefing } from '../teleconsult/record/usePatientVideoVisits';

export type { BriefingTarget } from './load';

/** undefined while loading; null when the patient, enrolment or active admission is not found. */
export function useBriefing(target: BriefingTarget): Briefing | null | undefined {
  const key = target.setting === 'home_care' ? `h:${target.enrolmentId}` : `w:${target.patientId}`;
  const data = useLiveQuery(() => loadBriefingData(target),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]);
  // Video consultations are kept online: added when they arrive, never waited for.
  const videoVisits = useVideoVisitsForBriefing(data?.patient.id);
  return useMemo(() => (data === undefined ? undefined : data ? buildBriefing({ ...data, videoVisits }, new Date()) : null), [data, videoVisits]);
}
