/**
 * Loads a patient's briefing from this device's records and rebuilds it
 * whenever any of them change (useLiveQuery), so the deck is always current.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { buildBriefing } from './buildBriefing';
import { loadBriefingData, type BriefingTarget } from './load';
import type { Briefing } from './types';

export type { BriefingTarget } from './load';

/** undefined while loading; null when the patient, enrolment or active admission is not found. */
export function useBriefing(target: BriefingTarget): Briefing | null | undefined {
  const key = target.setting === 'home_care' ? `h:${target.enrolmentId}` : `w:${target.patientId}`;
  return useLiveQuery(async () => {
    const data = await loadBriefingData(target);
    return data ? buildBriefing(data, new Date()) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
