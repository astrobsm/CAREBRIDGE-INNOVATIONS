/**
 * The patient's results from investigations AND the Laboratory page, latest
 * per analyte, live. Kept apart from the other hooks so the clerking forms
 * (which re-export it) load only the results code.
 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../database';
import { resolvePatientLabs, type RecordLabs } from './labs';

/**
 * `at`: the moment described (a signed clerking's time; omitted: now).
 * `anyAge`: every analyte's latest value however old (default: only values
 * inside the analyte's recency window, as the clerking rules read them).
 * `undefined` while loading or when there are none.
 */
export function usePatientLabs(patientId: string | undefined, sex?: string | null, at?: string | Date | null, opts: { anyAge?: boolean } = {}): RecordLabs | undefined {
  const src = useLiveQuery(async () => {
    if (!patientId) return null;
    const [investigations, labRequests] = await Promise.all([
      db.investigations.where('patientId').equals(patientId).toArray(),
      db.labRequests.where('patientId').equals(patientId).toArray(),
    ]);
    return { investigations, labRequests };
  }, [patientId]);
  const atKey = at ? new Date(at).toISOString() : '';
  const anyAge = !!opts.anyAge;
  return useMemo(() => {
    if (!src || (!src.investigations.length && !src.labRequests.length)) return undefined;
    const labs = resolvePatientLabs(src.investigations, src.labRequests, { at: atKey || Date.now(), sex, anyAge });
    return Object.keys(labs).length ? labs : undefined;
  }, [src, sex, atKey, anyAge]);
}
