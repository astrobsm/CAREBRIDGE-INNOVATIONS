/**
 * The patient's entered results (db.investigations, the Results tab) as the
 * clerking rules read them: latest value per analyte inside its recency
 * window, canonical units (clerking/labs.ts). Live, so a result entered while
 * the clerking is open reaches the suggestions.
 */
import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../../database';
import type { Investigation } from '../../../../types';
import { labsFromInvestigations, type PatientLabs } from '../../clerking/labs';
import type { PatientContext } from '../../clerking/engine';

/** `at`: the clerking time for a signed note; omitted while clerking (now). */
export function usePatientLabs(patientId: string | undefined, sex?: string | null, at?: string | Date | null): PatientLabs | undefined {
  const investigations = useLiveQuery(
    () => (patientId ? db.investigations.where('patientId').equals(patientId).toArray() : Promise.resolve([] as Investigation[])),
    [patientId],
  );
  const atKey = at ? new Date(at).toISOString() : '';
  return useMemo(() => {
    if (!investigations?.length) return undefined;
    const labs = labsFromInvestigations(investigations, { at: atKey || Date.now(), sex });
    return Object.keys(labs).length ? labs : undefined;
  }, [investigations, sex, atKey]);
}

/** The context the rules run with: the patient's, plus their recent results. Never stored. */
export function withLabs(ctx: PatientContext, labs?: PatientLabs): PatientContext {
  return labs ? { ...ctx, labs } : ctx;
}
