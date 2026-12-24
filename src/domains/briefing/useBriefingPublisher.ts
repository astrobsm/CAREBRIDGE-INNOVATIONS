/**
 * Keeps the team links' copy of a patient's briefing current: watches the
 * records on this device and, a few seconds after they change, publishes the
 * rebuilt deck (publish.ts loads only then, so the page stays light).
 */
import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { loadBriefingData, type BriefingTarget } from './load';
import { useVideoVisitsForBriefing } from '../teleconsult/record/usePatientVideoVisits';

export const PUBLISH_DELAY_MS = 4000;

export function useBriefingPublisher(target: BriefingTarget | null): void {
  const key = !target ? '' : target.setting === 'home_care' ? `h:${target.enrolmentId}` : `w:${target.patientId}`;
  const data = useLiveQuery(async () => (target ? loadBriefingData(target) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key]);
  const videoVisits = useVideoVisitsForBriefing(data?.patient.id);
  useEffect(() => {
    if (!data) return;
    const t = setTimeout(() => {
      import('./publish').then(m => m.publishBriefings({ ...data, videoVisits })).catch(() => undefined);
    }, PUBLISH_DELAY_MS);
    return () => clearTimeout(t);
  }, [data, videoVisits]);
}
