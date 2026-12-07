/**
 * Reading the patient's record context (recordContext.ts) from the device
 * database, through the patient-record readers. Each read degrades on its
 * own: a table that fails to read leaves its section empty rather than
 * failing the assistant. Nothing here writes.
 */
import { db } from '../../database';
import { buildPatientFacts } from './facts';
import { resolvePatientLabs } from './labs';
import { latestRisks, loadFactsSources, loadLabSources } from './service';
import { buildRecordContext, type RecordContext, type RecordContextSources } from './recordContext';

const safe = async <T,>(p: Promise<T>, fallback: T): Promise<T> => { try { return await p; } catch { return fallback; } };

export async function loadRecordContextSources(patientId: string, now: Date = new Date()): Promise<RecordContextSources> {
  // Loaded on use: mdt/service pulls in the cloud sync service, which the pure modules and their tests must not.
  const loadMedContext = async (id: string, at: Date) => (await import('../mdt/service')).loadMedContext(id, at);
  const [factsSrc, labSrc, med, risks, wounds, woundAssessments, documents] = await Promise.all([
    safe(loadFactsSources(patientId), null),
    safe(loadLabSources(patientId), { investigations: [], labRequests: [] }),
    safe(loadMedContext(patientId, now), null),
    safe(latestRisks(patientId), null),
    safe(db.monitoredWounds.where('patientId').equals(patientId).toArray(), []),
    safe(db.woundAssessments.where('patientId').equals(patientId).toArray(), []),
    safe(db.scannedDocuments.where('patientId').equals(patientId).toArray(), []),
  ]);
  const patient = factsSrc?.patient ?? null;
  return {
    patient,
    facts: factsSrc ? buildPatientFacts(factsSrc) : null,
    labs: resolvePatientLabs(labSrc.investigations, labSrc.labRequests, { at: now, sex: patient?.gender ?? null, anyAge: true }),
    meds: med?.current ?? [],
    risks,
    problems: factsSrc?.problems ?? [],
    wounds, woundAssessments, documents,
    now,
  };
}

/** The patient's record, de-identified, for an assistant (see recordContext.ts). */
export async function getRecordContext(patientId: string, now: Date = new Date()): Promise<RecordContext> {
  return buildRecordContext(await loadRecordContextSources(patientId, now));
}
