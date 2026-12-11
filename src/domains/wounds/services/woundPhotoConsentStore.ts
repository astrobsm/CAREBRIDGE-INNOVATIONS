/**
 * Reads a patient's photography-consent answers from the device (Dexie) for
 * the Wound Monitor, and remembers a confirmation given in this session until
 * a photo saved with it carries it (the rule is in woundPhotoConsent.ts).
 *
 * No new column: every source is a table that already syncs.
 */
import { db } from '../../../database';
import { photographyConsentStatus, type PhotoConsentEvidence, type PhotoConsentStatus } from './woundPhotoConsent';

// Confirmed on this device in this session: patientId -> ISO time. A trace or
// guided frame is only stored when the assessment is saved, so until then the
// confirmation lives here (a reload before saving asks again: nothing was stored).
const confirmedThisSession = new Map<string, string>();

export function rememberConsentConfirmed(patientId: string, at = new Date().toISOString()): void {
  confirmedThisSession.set(patientId, at);
}

export function resetConsentSessionForTests(): void {
  confirmedThisSession.clear();
}

/** The records the rule reads, for one patient. A table that cannot be read counts as empty. */
export async function loadPhotoConsentEvidence(patientId: string): Promise<PhotoConsentEvidence> {
  const read = async <T,>(f: () => Promise<T[]>): Promise<T[]> => { try { return await f(); } catch { return []; } };
  const [photos, woundAssessments, encounters, surgeries] = await Promise.all([
    read(() => db.patientPhotos.where('patientId').equals(patientId).toArray()),
    read(() => db.woundAssessments.where('patientId').equals(patientId).toArray()),
    read(() => db.clinicalEncounters.where('patientId').equals(patientId).toArray()),
    read(() => db.surgeries.where('patientId').equals(patientId).toArray()),
  ]);
  return {
    photos, woundAssessments, encounters, surgeries,
    confirmedAt: confirmedThisSession.get(patientId) ?? null,
  } as PhotoConsentEvidence;
}

export async function loadPhotoConsentStatus(patientId: string): Promise<PhotoConsentStatus> {
  return photographyConsentStatus(await loadPhotoConsentEvidence(patientId));
}
