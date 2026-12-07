/**
 * Readiness from the database: gathers the records surgicalReadiness reads.
 * Exposed for other screens (Today, patient page) as useSurgeryReadiness /
 * useReadinessMap and the async loadReadiness.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import type { Surgery } from '../../../types';
import { surgicalReadiness, type Readiness, type ReadinessStage } from './readiness';
import { preOpReviewFor } from './procedureLink';
import { periopSubstanceRisks } from '../../substance-use/services/periopRisk';
import type { ClerkingData } from '../../clinical/clerking/types';
import type { ClinicalEncounter } from '../../../types';
import { buildPatientDocuments } from '../../patient-record/documents';

/** Investigation reports by patient (wherever they were scanned) and photographed lab slips. */
async function reportSourcesFor(patientIds: string[]) {
  const ids = [...new Set(patientIds)];
  const [scanned, slips] = await Promise.all([
    db.scannedDocuments.where('patientId').anyOf(ids).toArray(),
    db.patientPhotos.where('patientId').anyOf(ids).filter(p => p.kind === 'lab_slip').toArray(),
  ]);
  return { scanned, slips };
}

/** Social history from the patient's latest initial clerking (not entered in error). */
function latestSocial(encounters: ClinicalEncounter[], patientId: string): Record<string, unknown> | null {
  const e = encounters
    .filter(x => x.patientId === patientId && x.clerking?.kind === 'initial' && x.clerking.status !== 'entered_in_error')
    .sort((a, b) => new Date(b.createdAt as unknown as string).getTime() - new Date(a.createdAt as unknown as string).getTime())[0];
  return ((e?.clerking?.data as ClerkingData | undefined)?.history?.social as Record<string, unknown> | undefined) ?? null;
}

async function inputsFor(patientIds: string[]) {
  const ids = [...new Set(patientIds)];
  const [encounters, investigations, preAnaesthetic, substanceAssessments, detoxEpisodes] = await Promise.all([
    db.clinicalEncounters.where('patientId').anyOf(ids).toArray(),
    db.investigations.where('patientId').anyOf(ids).toArray(),
    db.preoperativeAssessments.where('patientId').anyOf(ids).toArray(),
    db.substanceUseAssessments.where('patientId').anyOf(ids).toArray(),
    db.detoxEpisodes.where('patientId').anyOf(ids).toArray(),
  ]);
  return { encounters, investigations, preAnaesthetic, substanceAssessments, detoxEpisodes };
}

/** Readiness for several surgeries at once (one query per table). */
export async function loadReadinessMap(surgeries: Surgery[], stage: ReadinessStage = 'theatre'): Promise<Map<string, Readiness>> {
  const out = new Map<string, Readiness>();
  if (!surgeries.length) return out;
  const { encounters, investigations, preAnaesthetic, substanceAssessments, detoxEpisodes } = await inputsFor(surgeries.map(s => s.patientId));
  const documents = await db.scannedDocuments.where('encounterId').anyOf(surgeries.map(s => s.id)).toArray();
  const reports = await reportSourcesFor(surgeries.map(s => s.patientId));
  for (const surgery of surgeries) {
    const rev = preOpReviewFor(surgery, encounters);
    out.set(surgery.id, surgicalReadiness({
      surgery,
      review: rev ? { encounterId: rev.id, review: rev.procedureReview } : null,
      investigations: investigations.filter(i => i.patientId === surgery.patientId),
      documents: documents.filter(d => d.encounterId === surgery.id),
      // Found by PATIENT: a report scanned on a ward round counts; one stored under or attached to this surgery comes first.
      patientDocuments: buildPatientDocuments({
        scanned: [...reports.scanned.filter(d => d.patientId === surgery.patientId), ...documents.filter(d => d.encounterId === surgery.id && !d.patientId)],
        photos: reports.slips.filter(p => p.patientId === surgery.patientId),
        surgeryIds: surgeries.filter(s => s.patientId === surgery.patientId).map(s => s.id),
        attached: surgery.preopPackage?.attachedDocuments ?? [],
      }, { surgeryId: surgery.id }),
      preAnaesthetic: preAnaesthetic.filter(a => a.surgeryId === surgery.id),
      substanceRisks: periopSubstanceRisks({
        assessments: substanceAssessments.filter(a => a.patientId === surgery.patientId),
        episodes: detoxEpisodes.filter(e => e.patientId === surgery.patientId),
        social: latestSocial(encounters, surgery.patientId),
      }),
      stage,
    }));
  }
  return out;
}

export async function loadReadiness(surgeryId: string, stage: ReadinessStage = 'theatre'): Promise<Readiness | null> {
  const s = await db.surgeries.get(surgeryId);
  if (!s) return null;
  return (await loadReadinessMap([s], stage)).get(s.id) ?? null;
}

/** Live readiness of one surgery (undefined while loading, null when there is no surgery). */
export function useSurgeryReadiness(surgeryId: string | undefined, stage: ReadinessStage = 'theatre'): Readiness | null | undefined {
  return useLiveQuery(async () => (surgeryId ? loadReadiness(surgeryId, stage) : null), [surgeryId, stage]);
}

/** Live readiness of many surgeries, keyed by surgery id. */
export function useReadinessMap(surgeries: Surgery[] | undefined, stage: ReadinessStage = 'theatre'): Map<string, Readiness> | undefined {
  const key = (surgeries ?? []).map(s => `${s.id}:${new Date(s.updatedAt).getTime()}`).join(',');
  return useLiveQuery(async () => loadReadinessMap(surgeries ?? [], stage), [key, stage]);
}
