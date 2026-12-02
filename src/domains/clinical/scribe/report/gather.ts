/**
 * Gather one patient's case from this device's database for the Medical
 * Scribe. Everything downstream (analyseCase, the Claude payload, the PDFs)
 * is pure and takes the CaseRecord this returns.
 */
import { db } from '../../../../database';
import { loadScribeSources } from '../scribeSources';
import type { CaseRecord } from './types';

export async function gatherCaseRecord(patientId: string, opts: { now?: Date; hospitalId?: string } = {}): Promise<CaseRecord | null> {
  const sources = await loadScribeSources(patientId);
  if (!sources) return null;
  const patient = sources.patient;
  const [labRequests, wounds, hospital] = await Promise.all([
    db.labRequests.where('patientId').equals(patientId).toArray().catch(() => []),
    db.monitoredWounds.where('patientId').equals(patientId).toArray().catch(() => []),
    (async () => {
      const id = patient.registeredHospitalId || patient.hospitalId || opts.hospitalId;
      return id ? (await db.hospitals.get(id).catch(() => undefined)) ?? null : null;
    })(),
  ]);
  const now = opts.now ?? new Date();
  return {
    now,
    patient,
    sources: { ...sources, now },
    // loadScribeSources returns vitals newest first; the analysis wants oldest first.
    vitals: [...(sources.vitals || [])].reverse(),
    investigations: sources.investigations || [],
    labRequests,
    wounds,
    hospital,
  };
}
