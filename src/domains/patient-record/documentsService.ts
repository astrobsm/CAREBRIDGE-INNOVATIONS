/**
 * Reading the patient's documents and pictures (documents.ts) from the device
 * database, which the cloud sync keeps current. Nothing here writes.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../database';
import { buildPatientDocuments, type DocumentQuery, type DocumentSources, type PatientDocument } from './documents';
import { filterHiddenScanPages } from '../scan-queue/hiddenPages';

/** The rows the list is built from. Scanned documents by patient, plus any stored under the surgery without a patient id. */
export async function loadDocumentSources(patientId: string, surgeryId?: string | null): Promise<DocumentSources> {
  const [byPatient, bySurgery, photos, encounters, surgeries] = await Promise.all([
    db.scannedDocuments.where('patientId').equals(patientId).toArray(),
    surgeryId ? db.scannedDocuments.where('encounterId').equals(surgeryId).toArray() : Promise.resolve([]),
    db.patientPhotos.where('patientId').equals(patientId).toArray(),
    db.clinicalEncounters.where('patientId').equals(patientId).toArray(),
    db.surgeries.where('patientId').equals(patientId).toArray(),
  ]);
  const scanned = [...byPatient, ...bySurgery.filter(d => !d.patientId || d.patientId === patientId)];
  const surgery = surgeryId ? surgeries.find(s => s.id === surgeryId) ?? (await db.surgeries.get(surgeryId)) : undefined;
  return {
    scanned, encounters,
    // Pages of a discarded scan are hidden (kept, never deleted): scan-queue/hiddenPages.ts.
    photos: await filterHiddenScanPages(photos, patientId),
    surgeryIds: surgeries.map(s => s.id),
    attached: surgery?.preopPackage?.attachedDocuments ?? [],
  };
}

/** One list of the patient's documents and pictures (see buildPatientDocuments). */
export async function getPatientDocuments(patientId: string, q: DocumentQuery = {}): Promise<PatientDocument[]> {
  return buildPatientDocuments(await loadDocumentSources(patientId, q.surgeryId), q);
}

/** Live version: a document saved anywhere in the app reaches every open page. `undefined` while loading. */
export function usePatientDocuments(patientId: string | undefined | null, q: DocumentQuery = {}): PatientDocument[] | undefined {
  const key = JSON.stringify({ k: q.kinds ?? null, s: q.since ? new Date(q.since).toISOString() : null, g: q.surgeryId ?? null, w: !!q.includeWithdrawn });
  return useLiveQuery(
    async () => (patientId ? getPatientDocuments(patientId, q) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [patientId, key],
  );
}
